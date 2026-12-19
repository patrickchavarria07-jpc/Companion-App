import { useCallback, useEffect, useRef, useState } from 'react';
import { whisperLimits } from '../../shared/protocol';
import { decodeRecordedAudio, recordingMimeType } from '../audio';
import { api, errorText } from '../api';

type WhisperCallbacks = {
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
  onStatus: (message: string) => void;
};

/** Records microphone audio and returns a reviewed transcript through the composer callback. */
export function useWhisper(callbacks: WhisperCallbacks) {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const callbacksRef = useRef(callbacks);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generationRef = useRef(0);
  const activeRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => { callbacksRef.current = callbacks; });

  const clearTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);
  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      activeRef.current = false;
      clearTimer();
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== 'inactive') recorder.stop();
      }
      releaseStream();
    };
  }, [clearTimer, releaseStream]);

  const cancel = useCallback(() => {
    if (!activeRef.current) return;
    generationRef.current += 1;
    activeRef.current = false;
    clearTimer();
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== 'inactive') recorder.stop();
    }
    releaseStream();
    recorderRef.current = null;
    chunksRef.current = [];
    if (mountedRef.current) {
      setRecording(false);
      setTranscribing(false);
      callbacksRef.current.onStatus('Voice input cancelled.');
    }
    void api.cancel();
  }, [clearTimer, releaseStream]);

  const start = useCallback(async () => {
    if (activeRef.current) return;
    activeRef.current = true;
    const generation = ++generationRef.current;
    callbacksRef.current.onError('');
    callbacksRef.current.onStatus('Requesting microphone access…');
    let stream: MediaStream | undefined;
    try {
      const allowed = await api.requestMicrophone();
      if (!allowed) throw new Error('Microphone access is required for local Whisper transcription.');
      if (generation !== generationRef.current) return;
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Microphone recording is not available in this Electron version.');
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (generation !== generationRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      const chunks: Blob[] = [];
      chunksRef.current = chunks;
      const mimeType = recordingMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        if (generation !== generationRef.current) return;
        generationRef.current += 1;
        activeRef.current = false;
        clearTimer();
        releaseStream();
        recorderRef.current = null;
        chunksRef.current = [];
        if (mountedRef.current) {
          setRecording(false);
          setTranscribing(false);
          callbacksRef.current.onError('The microphone recording failed. Check your microphone and try again.');
          callbacksRef.current.onStatus('');
        }
      };
      recorder.onstop = () => {
        void (async () => {
          if (generation !== generationRef.current) return;
          clearTimer();
          setRecording(false);
          releaseStream();
          setTranscribing(true);
          callbacksRef.current.onStatus('Transcribing locally with Whisper…');
          try {
            const type = chunks[0]?.type || recorder.mimeType || 'audio/webm';
            const blob = new Blob(chunks, { type });
            if (!blob.size) throw new Error('No audio was recorded. Try again.');
            const samples = await decodeRecordedAudio(blob);
            if (generation !== generationRef.current) return;
            const text = await api.transcribe(samples);
            if (generation !== generationRef.current) return;
            const transcript = text.trim();
            if (!transcript) throw new Error('Whisper did not hear anything. Try recording again.');
            callbacksRef.current.onTranscript(transcript);
            callbacksRef.current.onStatus('Transcript added. Review it and press Send.');
          } catch (error) {
            if (generation === generationRef.current) {
              callbacksRef.current.onError(errorText(error));
              callbacksRef.current.onStatus('');
            }
          } finally {
            if (generation === generationRef.current) {
              activeRef.current = false;
              recorderRef.current = null;
              chunksRef.current = [];
              setTranscribing(false);
            }
          }
        })();
      };
      // A single final blob avoids timesliced WebM files with missing duration metadata.
      recorder.start();
      setRecording(true);
      callbacksRef.current.onStatus('Recording… click the microphone again to stop.');
      timerRef.current = setTimeout(() => {
        if (generation === generationRef.current && recorder.state === 'recording') recorder.stop();
      }, whisperLimits.maxSeconds * 1000);
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop());
      if (generation === generationRef.current) {
        generationRef.current += 1;
        activeRef.current = false;
        clearTimer();
        releaseStream();
        const recorder = recorderRef.current;
        if (recorder) {
          recorder.onstop = null;
          recorder.onerror = null;
        }
        recorderRef.current = null;
        chunksRef.current = [];
        if (mountedRef.current) {
          setRecording(false);
          setTranscribing(false);
          callbacksRef.current.onError(errorText(error));
          callbacksRef.current.onStatus('');
        }
      }
    }
  }, [clearTimer, releaseStream]);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      callbacksRef.current.onStatus('Finishing recording…');
      recorder.stop();
      return;
    }
    if (activeRef.current) cancel();
  }, [cancel]);

  return { recording, transcribing, start, stop, cancel };
}
