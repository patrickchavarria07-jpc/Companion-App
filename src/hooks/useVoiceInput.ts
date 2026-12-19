import { useCallback, useEffect, useRef, useState } from 'react';
import { audioLimits, type AudioPayload } from '../../shared/protocol';
import { api } from '../api';

type Phase = 'idle' | 'requesting' | 'recording' | 'stopping' | 'processing';

type VoiceInputOptions = {
  enabled: boolean;
  shortcutReady: boolean;
  busy: boolean;
  onAudio: (audio: AudioPayload) => void;
  onError: (message: string) => void;
  onStatus: (message: string) => void;
  onShortcut?: () => void;
};

const releaseBufferMs = 250;

function stopTracks(stream: MediaStream | undefined) {
  stream?.getTracks().forEach(track => track.stop());
}

function readBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the recorded audio.'));
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not encode the recorded audio.'));
        return;
      }
      const comma = reader.result.indexOf(',');
      if (comma < 0) {
        reject(new Error('Could not encode the recorded audio.'));
        return;
      }
      resolve(reader.result.slice(comma + 1));
    };
    reader.readAsDataURL(blob);
  });
}

function microphoneError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Microphone access was denied. Allow microphone access for Agila in your system privacy settings, then try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found. Connect or enable a microphone and try again.';
  }
  return error instanceof Error && error.message
    ? 'Could not start microphone recording. ' + error.message
    : 'Could not start microphone recording. Check your microphone and try again.';
}

/** Records renderer-side WebM audio and sends the finished payload through the normal chat flow. */
export function useVoiceInput({ enabled, shortcutReady, busy, onAudio, onError, onStatus, onShortcut }: VoiceInputOptions) {
  const [recording, setRecording] = useState(false);
  const [starting, setStarting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const phase = useRef<Phase>('idle');
  const generation = useRef(0);
  const recorder = useRef<MediaRecorder | undefined>(undefined);
  const stream = useRef<MediaStream | undefined>(undefined);
  const releaseTimer = useRef<number | undefined>(undefined);
  const durationTimer = useRef<number | undefined>(undefined);
  const releaseWhenReady = useRef(false);
  const options = useRef({ enabled, busy, onAudio, onError, onStatus, onShortcut });
  options.current = { enabled, busy, onAudio, onError, onStatus, onShortcut };

  const clearTimers = useCallback(() => {
    if (releaseTimer.current !== undefined) window.clearTimeout(releaseTimer.current);
    if (durationTimer.current !== undefined) window.clearTimeout(durationTimer.current);
    releaseTimer.current = undefined;
    durationTimer.current = undefined;
  }, []);

  const finishRecording = useCallback(() => {
    if (phase.current !== 'recording') return;
    clearTimers();
    phase.current = 'stopping';
    setRecording(false);
    setProcessing(true);
    options.current.onStatus('Preparing voice message…');
    try {
      const active = recorder.current;
      if (!active || active.state === 'inactive') throw new Error('The recording stopped unexpectedly. Try again.');
      active.stop();
    } catch (error) {
      const activeStream = stream.current;
      recorder.current = undefined;
      stream.current = undefined;
      stopTracks(activeStream);
      phase.current = 'idle';
      setProcessing(false);
      options.current.onStatus('');
      options.current.onError(error instanceof Error ? error.message : 'Could not stop the recording. Try again.');
    }
  }, [clearTimers]);

  const release = useCallback(() => {
    if (phase.current === 'requesting') {
      releaseWhenReady.current = true;
      return;
    }
    if (phase.current !== 'recording') return;
    if (releaseTimer.current !== undefined) window.clearTimeout(releaseTimer.current);
    releaseTimer.current = window.setTimeout(() => {
      releaseTimer.current = undefined;
      finishRecording();
    }, releaseBufferMs);
  }, [finishRecording]);

  const cancel = useCallback(() => {
    if (phase.current === 'idle') return;
    generation.current++;
    clearTimers();
    const activeRecorder = recorder.current;
    const activeStream = stream.current;
    recorder.current = undefined;
    stream.current = undefined;
    releaseWhenReady.current = false;
    if (activeRecorder && activeRecorder.state !== 'inactive') {
      try { activeRecorder.stop(); } catch { /* The tracks are stopped below regardless. */ }
    }
    stopTracks(activeStream);
    phase.current = 'idle';
    setRecording(false);
    setStarting(false);
    setProcessing(false);
    options.current.onStatus('Voice message cancelled.');
  }, [clearTimers]);

  const start = useCallback(async () => {
    if (phase.current === 'recording') {
      if (releaseTimer.current !== undefined) window.clearTimeout(releaseTimer.current);
      releaseTimer.current = undefined;
      return;
    }
    if (phase.current !== 'idle') return;
    if (!options.current.enabled) {
      options.current.onError('Voice input requires Gemini.');
      return;
    }
    if (options.current.busy) {
      options.current.onError('Wait for the current operation to finish before recording a voice message.');
      return;
    }
    const requestId = ++generation.current;
    phase.current = 'requesting';
    releaseWhenReady.current = false;
    setStarting(true);
    setRecording(false);
    setProcessing(false);
    options.current.onError('');
    options.current.onStatus('Requesting microphone access…');

    let acquired: MediaStream | undefined;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Microphone recording is not available in this window.');
      }
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm'].find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('This system cannot record audio/webm.');
      acquired = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (requestId !== generation.current) {
        stopTracks(acquired);
        return;
      }
      const activeRecorder = new MediaRecorder(acquired, { mimeType });
      const chunks: Blob[] = [];
      let recordedBytes = 0;
      activeRecorder.ondataavailable = event => {
        if (requestId !== generation.current || !event.data.size) return;
        recordedBytes += event.data.size;
        if (recordedBytes > audioLimits.bytes) {
          options.current.onError('That voice message is too large. Try recording a shorter message.');
          cancel();
          return;
        }
        chunks.push(event.data);
      };
      activeRecorder.onerror = () => {
        if (requestId === generation.current) {
          options.current.onError('Audio recording stopped unexpectedly. Try again.');
          cancel();
        }
      };
      activeRecorder.onstop = () => {
        if (requestId !== generation.current) return;
        stopTracks(acquired);
        if (recorder.current === activeRecorder) recorder.current = undefined;
        if (stream.current === acquired) stream.current = undefined;
        phase.current = 'processing';
        setRecording(false);
        setStarting(false);
        setProcessing(true);
        options.current.onStatus('Preparing voice message…');
        void (async () => {
          try {
            const blob = new Blob(chunks, { type: 'audio/webm' });
            if (!blob.size) throw new Error('No audio was recorded. Hold the microphone button while you speak, then try again.');
            if (blob.size > audioLimits.bytes) throw new Error('That voice message is too large. Try recording a shorter message.');
            const data = await readBase64(blob);
            if (requestId !== generation.current) return;
            phase.current = 'idle';
            setProcessing(false);
            options.current.onStatus('');
            options.current.onAudio({ mime: 'audio/webm', data });
          } catch (error) {
            if (requestId !== generation.current) return;
            phase.current = 'idle';
            setProcessing(false);
            options.current.onStatus('');
            options.current.onError(error instanceof Error ? error.message : 'Could not prepare the voice message. Try again.');
          }
        })();
      };

      recorder.current = activeRecorder;
      stream.current = acquired;
      activeRecorder.start(250);
      phase.current = 'recording';
      setStarting(false);
      setRecording(true);
      options.current.onStatus('Listening… Release to send · Esc to cancel');
      durationTimer.current = window.setTimeout(() => {
        options.current.onStatus('Two-minute limit reached. Sending voice message…');
        finishRecording();
      }, audioLimits.durationMs);
      if (releaseWhenReady.current) release();
    } catch (error) {
      if (requestId !== generation.current) {
        stopTracks(acquired);
        return;
      }
      stopTracks(acquired);
      recorder.current = undefined;
      stream.current = undefined;
      phase.current = 'idle';
      setStarting(false);
      setRecording(false);
      setProcessing(false);
      options.current.onStatus('');
      options.current.onError(microphoneError(error));
    }
  }, [cancel, finishRecording, release]);

  const toggleShortcut = useCallback(() => {
    options.current.onShortcut?.();
    if (phase.current === 'recording') release();
    else if (phase.current === 'requesting') cancel();
    else if (phase.current === 'idle') void start();
  }, [cancel, release, start]);

  useEffect(() => {
    if (!shortcutReady) return;
    return api.onVoiceShortcut(toggleShortcut);
  }, [shortcutReady, toggleShortcut]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || phase.current === 'idle') return;
      event.preventDefault();
      cancel();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [cancel]);

  useEffect(() => {
    if (!enabled && phase.current !== 'idle') cancel();
  }, [cancel, enabled]);

  useEffect(() => () => {
    generation.current++;
    clearTimers();
    const activeRecorder = recorder.current;
    if (activeRecorder && activeRecorder.state !== 'inactive') {
      try { activeRecorder.stop(); } catch { /* The stream is stopped below regardless. */ }
    }
    stopTracks(stream.current);
    recorder.current = undefined;
    stream.current = undefined;
    phase.current = 'idle';
  }, [clearTimers]);

  return { recording, starting, processing, start, release, cancel, toggleShortcut };
}
