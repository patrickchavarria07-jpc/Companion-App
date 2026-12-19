import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { whisperLimits } from '../shared/protocol';

export const whisperModel = 'Xenova/whisper-tiny';

export type WhisperTranscriber = (
  samples: Float32Array,
  options: { chunk_length_s: number; stride_length_s: number; task: 'transcribe' },
) => Promise<{ text: string } | string>;
export type WhisperLoader = (cacheDir: string) => Promise<WhisperTranscriber>;
type TransformersModule = {
  env: {
    cacheDir: string | null;
    allowRemoteModels: boolean;
    allowLocalModels: boolean;
    useFSCache: boolean;
  };
  pipeline: unknown;
  default?: TransformersModule;
};

function unwrapTransformersModule(module: TransformersModule): TransformersModule {
  return module.default ?? module;
}

/** Load the CommonJS runtime, with an explicit fallback for packaged ASAR apps. */
function loadTransformersModule(requireModule: NodeRequire): TransformersModule {
  const load = (id: string) => unwrapTransformersModule(requireModule(id) as TransformersModule);
  try {
    return load('@huggingface/transformers');
  } catch (error) {
    const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
    if (!resourcesPath) throw error;
    const modulePath = requireModule.resolve('@huggingface/transformers', {
      paths: [join(resourcesPath, 'app.asar.unpacked')],
    });
    return load(modulePath);
  }
}

let pipelinePromise: Promise<WhisperTranscriber> | undefined;

/** Loads Transformers.js and Whisper only on the first transcription, not at app startup. */
async function loadPipeline(cacheDir: string): Promise<WhisperTranscriber> {
  if (!pipelinePromise) {
    const loading = (async () => {
      // The package's CommonJS build avoids Electron's packaged-ESM/ASAR loader issues.
      const requireModule = createRequire(__filename);
      const { env, pipeline } = loadTransformersModule(requireModule);
      env.cacheDir = cacheDir;
      env.allowRemoteModels = true;
      env.allowLocalModels = true;
      env.useFSCache = true;
      const factory = pipeline as unknown as (
        task: 'automatic-speech-recognition',
        model: string,
        options: { dtype: 'q8'; device: 'cpu'; cache_dir: string },
      ) => Promise<WhisperTranscriber>;
      return factory('automatic-speech-recognition', whisperModel, {
        dtype: 'q8', device: 'cpu', cache_dir: cacheDir,
      });
    })();
    pipelinePromise = loading;
    loading.catch(error => {
      console.error('Agila: could not initialize local Whisper.', error);
      if (pipelinePromise === loading) pipelinePromise = undefined;
    });
  }
  return pipelinePromise;
}

function abortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error('Transcription cancelled.');
  error.name = 'AbortError';
  return error;
}

/** Runs work with an abort race while always removing the temporary event listener. */
async function withAbort<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work();
  if (signal.aborted) throw abortError(signal);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve().then(work).then(
      value => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      error => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/** Converts the IPC payload to owned PCM samples and enforces the recording limits. */
export function normalizeWhisperSamples(input: unknown): Float32Array {
  const maxSamples = whisperLimits.sampleRate * whisperLimits.maxSeconds;
  let samples: Float32Array;
  if (input instanceof Float32Array) {
    if (input.length > maxSamples) throw new Error('Recordings are limited to 60 seconds.');
    samples = new Float32Array(input);
  } else if (input instanceof ArrayBuffer) {
    if (input.byteLength > maxSamples * 4 || input.byteLength % 4 !== 0) {
      throw new Error('Invalid audio data.');
    }
    samples = new Float32Array(input.slice(0));
  } else if (ArrayBuffer.isView(input)) {
    if (input.byteLength > maxSamples * 4 || input.byteLength % 4 !== 0) {
      throw new Error('Invalid audio data.');
    }
    const bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    const copy = new Uint8Array(bytes);
    samples = new Float32Array(copy.buffer);
  } else if (Array.isArray(input) && input.every(value => typeof value === 'number')) {
    if (input.length > maxSamples) throw new Error('Recordings are limited to 60 seconds.');
    samples = new Float32Array(input);
  } else {
    throw new Error('Invalid audio data.');
  }
  if (!samples.length) throw new Error('No audio was recorded. Try again.');
  for (const sample of samples) {
    if (!Number.isFinite(sample)) throw new Error('Invalid audio data.');
  }
  return samples;
}

function errorDetail(error: unknown): string {
  const details: string[] = [];
  let current = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth++) {
    const code = (current as NodeJS.ErrnoException).code;
    const message = current.message || current.name;
    const detail = `${message}${code && !message.includes(code) ? ` (${code})` : ''}`;
    if (!details.includes(detail)) details.push(detail);
    current = current.cause;
  }
  if (details.length) return details.join('; ');
  return typeof error === 'string' ? error : 'Unknown error';
}

function isNetworkError(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth++) {
    const code = (current as NodeJS.ErrnoException).code ?? '';
    if (/^(ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|CERT_|UNABLE_TO_VERIFY)/.test(code)) return true;
    if (/fetch failed|network|socket|TLS|certificate|ECONNRESET|ENOTFOUND|ETIMEDOUT/i.test(current.message)) return true;
    current = current.cause;
  }
  return false;
}

function whisperLoadError(error: unknown): Error {
  const message = isNetworkError(error)
    ? 'Could not download the Whisper model. Check your internet connection and try again. The model is cached after a successful download.'
    : 'Could not load the local Whisper runtime. Reinstall Agila and try again.';
  return new Error(`${message} Details: ${errorDetail(error)}`, { cause: error });
}

/** Transcribes PCM samples with the cached local Whisper pipeline. */
export async function transcribeWithWhisper(
  input: unknown,
  cacheDir: string,
  signal?: AbortSignal,
  load: WhisperLoader = loadPipeline,
): Promise<string> {
  const samples = normalizeWhisperSamples(input);
  if (signal?.aborted) throw abortError(signal);
  await mkdir(cacheDir, { recursive: true });

  const text = await withAbort(async () => {
    let transcriber: WhisperTranscriber;
    try {
      transcriber = await load(cacheDir);
    } catch (error) {
      if (signal?.aborted) throw abortError(signal);
      throw whisperLoadError(error);
    }
    const result = await transcriber(samples, {
      chunk_length_s: 30,
      stride_length_s: 5,
      task: 'transcribe',
    });
    return typeof result === 'string' ? result : result.text;
  }, signal);

  const transcript = text.trim();
  if (!transcript) throw new Error('Whisper did not hear anything. Try recording again.');
  return transcript;
}
