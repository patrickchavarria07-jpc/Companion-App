import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The Web Speech API is not part of TypeScript's DOM library yet. These are the small parts of
 * SpeechRecognition that Agila uses, kept structural so a browser's prefixed implementation works.
 */
type RecognitionResult = {
  0: { transcript: string };
};
type RecognitionEvent = {
  results: {
    length: number;
    [index: number]: RecognitionResult;
  };
};
type RecognitionErrorEvent = { error?: string };
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionConstructor = new () => Recognition;

type Session = {
  recognition: Recognition;
  started: boolean;
  stopRequested: boolean;
  failed: boolean;
  transcript: string;
};

export type PushToTalkOptions = {
  disabled?: boolean;
  /** Captures the draft that the live transcript should be appended to. */
  onStart?: () => void;
  onTranscript: (text: string) => void;
  /** Asks the OS for microphone access before Chromium starts recognition (notably on macOS). */
  requestMicrophone?: () => Promise<boolean>;
};

const recognitionConstructor = (): RecognitionConstructor | undefined => {
  if (typeof window === 'undefined') return undefined;
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
};

export const isPushToTalkSupported = () => Boolean(recognitionConstructor());

/** Adds dictation without discarding a question the user had already typed. */
export function appendVoiceTranscript(draft: string, transcript: string): string {
  const spoken = transcript.trim();
  if (!spoken) return draft;
  if (!draft.trim()) return spoken;
  return draft + (/\s$/.test(draft) ? '' : ' ') + spoken;
}

function recognitionError(error: unknown): string {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      return 'Microphone access was denied. Allow microphone access in your system settings and try again.';
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return 'No microphone was found. Connect one and try again.';
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return 'Voice input could not start. Check your microphone and try again.';
}

function speechError(code: string | undefined): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access was denied. Allow microphone access in your system settings and try again.';
    case 'audio-capture':
      return 'No microphone was found. Connect one and try again.';
    case 'network':
      return 'Speech recognition could not connect. Check your connection and try again.';
    case 'language-not-supported':
      return 'Voice input does not support this language.';
    default:
      return 'Voice input failed. Please try again.';
  }
}

type VoiceState = 'idle' | 'starting' | 'listening' | 'stopping';

/**
 * Owns one dictation session. The recognition API supplies text only; no audio is sent to a chat
 * provider or persisted by Agila. Starting also probes the microphone so permission failures are
 * reported before the user starts speaking.
 */
export function usePushToTalk({ disabled = false, onStart, onTranscript, requestMicrophone }: PushToTalkOptions) {
  const [state, setState] = useState<VoiceState>('idle');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const session = useRef<Session | null>(null);
  const mounted = useRef(true);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ disabled, onStart, onTranscript, requestMicrophone });
  latest.current = { disabled, onStart, onTranscript, requestMicrophone };

  const clearStatusTimer = useCallback(() => {
    if (statusTimer.current !== null) clearTimeout(statusTimer.current);
    statusTimer.current = null;
  }, []);

  const finish = useCallback((active: Session, message = '') => {
    if (session.current !== active) return;
    clearStatusTimer();
    session.current = null;
    active.recognition.onresult = null;
    active.recognition.onerror = null;
    active.recognition.onend = null;
    if (!mounted.current) return;
    setState('idle');
    setStatus(message);
    if (message) {
      statusTimer.current = setTimeout(() => {
        statusTimer.current = null;
        if (mounted.current) setStatus('');
      }, 5000);
    }
  }, [clearStatusTimer]);

  const cancel = useCallback(() => {
    clearStatusTimer();
    if (mounted.current) setStatus('');
    const active = session.current;
    if (!active) return;
    active.stopRequested = true;
    session.current = null;
    active.recognition.onresult = null;
    active.recognition.onerror = null;
    active.recognition.onend = null;
    try { active.recognition.abort(); } catch { /* already stopped */ }
    if (mounted.current) setState('idle');
  }, [clearStatusTimer]);

  const start = useCallback(async () => {
    if (latest.current.disabled || session.current) return;
    const Constructor = recognitionConstructor();
    if (!Constructor) {
      setError('Voice input is not supported in this app. Try a browser with speech recognition support.');
      return;
    }

    clearStatusTimer();
    latest.current.onStart?.();
    setError('');
    setStatus('Requesting microphone…');
    setState('starting');

    let recognition: Recognition;
    try {
      recognition = new Constructor();
    } catch (err) {
      setError(recognitionError(err));
      setStatus('');
      setState('idle');
      return;
    }
    const active: Session = {
      recognition, started: false, stopRequested: false, failed: false, transcript: '',
    };
    session.current = active;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || 'en-US';

    recognition.onresult = event => {
      if (session.current !== active) return;
      let transcript = '';
      for (let index = 0; index < event.results.length; index++) {
        transcript += event.results[index][0].transcript;
      }
      active.transcript = transcript;
      if (transcript.trim()) latest.current.onTranscript(transcript);
      if (!active.stopRequested && mounted.current) setStatus('Listening…');
    };

    recognition.onerror = event => {
      if (session.current !== active) return;
      const code = event.error;
      if (code === 'aborted') {
        finish(active);
        return;
      }
      if (code === 'no-speech') {
        if (mounted.current) setStatus('No speech detected. Hold the microphone and try again.');
        return;
      }
      active.failed = true;
      if (mounted.current) {
        setError(speechError(code));
        setStatus('');
      }
      finish(active);
      try { recognition.abort(); } catch { /* already stopped */ }
    };

    recognition.onend = () => {
      if (session.current !== active) return;
      const message = active.failed
        ? ''
        : active.transcript.trim()
          ? 'Voice added to your message. Review it, then send.'
          : 'No speech detected. Try again.';
      finish(active, message);
    };

    try {
      if (latest.current.requestMicrophone && !await latest.current.requestMicrophone()) {
        throw new Error('Microphone access is disabled. Allow microphone access in your system settings and try again.');
      }
      if (session.current !== active || active.stopRequested) {
        finish(active);
        return;
      }

      // SpeechRecognition requests the microphone itself. This audio-only probe also makes the
      // permission prompt explicit in Electron and gives us a useful error if no device exists.
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(track => track.stop());
      }
      if (session.current !== active || active.stopRequested) {
        if (session.current === active) {
          try { recognition.stop(); } catch { /* not started yet */ }
          finish(active);
        }
        return;
      }
      recognition.start();
      active.started = true;
      if (session.current === active && mounted.current) {
        setState('listening');
        setStatus('Listening…');
      }
    } catch (err) {
      if (session.current !== active) return;
      if (!active.stopRequested && mounted.current) {
        setError(recognitionError(err));
        setStatus('');
      }
      finish(active);
    }
  }, [finish, clearStatusTimer]);

  const stop = useCallback(() => {
    clearStatusTimer();
    const active = session.current;
    if (!active || active.stopRequested) return;
    active.stopRequested = true;
    if (mounted.current) {
      setState('stopping');
      setStatus('Finishing…');
    }
    if (active.started) {
      try { active.recognition.stop(); } catch { finish(active, 'Voice input stopped.'); }
    } else {
      // The asynchronous permission probe may still be pending. start() checks stopRequested and
      // finishes the session as soon as it resumes.
      try { active.recognition.stop(); } catch { /* not started yet */ }
    }
  }, [finish, clearStatusTimer]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearStatusTimer();
      const active = session.current;
      if (active) {
        session.current = null;
        active.recognition.onresult = null;
        active.recognition.onerror = null;
        active.recognition.onend = null;
        try { active.recognition.abort(); } catch { /* already stopped */ }
      }
    };
  }, [clearStatusTimer]);

  useEffect(() => {
    if (disabled) cancel();
  }, [disabled, cancel]);

  return {
    supported: isPushToTalkSupported(),
    active: state !== 'idle',
    starting: state === 'starting',
    stopping: state === 'stopping',
    error,
    status,
    start,
    stop,
  };
}
