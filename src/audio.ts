import { whisperLimits } from '../shared/protocol';

/**
 * Downmixes decoded audio and linearly resamples it to the rate expected by Whisper.
 * Keeping this separate from MediaRecorder makes the conversion deterministic and testable.
 */
export function resampleToMono(
  channels: readonly Float32Array[],
  inputRate: number,
  outputRate: number = whisperLimits.sampleRate,
): Float32Array {
  if (!channels.length || channels.some(channel => !channel.length)) {
    throw new Error('The recording did not contain any audio.');
  }
  if (!Number.isFinite(inputRate) || inputRate <= 0 || !Number.isFinite(outputRate) || outputRate <= 0) {
    throw new Error('The recording has an invalid audio sample rate.');
  }

  const length = Math.min(...channels.map(channel => channel.length));
  const mono = new Float32Array(length);
  for (let index = 0; index < length; index++) {
    let sum = 0;
    for (const channel of channels) sum += channel[index];
    mono[index] = sum / channels.length;
  }
  if (inputRate === outputRate) return mono;

  const outputLength = Math.max(1, Math.round(length * outputRate / inputRate));
  const output = new Float32Array(outputLength);
  const step = inputRate / outputRate;
  for (let index = 0; index < outputLength; index++) {
    const position = index * step;
    const left = Math.min(Math.floor(position), length - 1);
    const right = Math.min(left + 1, length - 1);
    const fraction = Math.max(0, Math.min(1, position - left));
    output[index] = mono[left] + (mono[right] - mono[left]) * fraction;
  }
  return output;
}

/** Decodes a MediaRecorder blob in Chromium, then returns mono 16 kHz PCM samples. */
export async function decodeRecordedAudio(blob: Blob): Promise<Float32Array> {
  if (typeof window.AudioContext !== 'function') {
    throw new Error('This Electron version cannot decode microphone audio.');
  }
  // Let Chromium perform the resample during decode; retain the fallback below
  // for browsers that return a different sample rate.
  const context = new window.AudioContext({ sampleRate: whisperLimits.sampleRate });
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const channels = Array.from(
      { length: decoded.numberOfChannels },
      (_, index) => decoded.getChannelData(index),
    );
    return resampleToMono(channels, decoded.sampleRate);
  } finally {
    await context.close().catch(() => undefined);
  }
}

/** Chooses a Chromium-supported recording format without requiring a particular codec. */
export function recordingMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
    .find(type => MediaRecorder.isTypeSupported(type));
}
