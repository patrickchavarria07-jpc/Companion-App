import { useRef, useState, type RefObject } from 'react';

/**
 * Cross-cutting state shared by chat streaming and attachment extraction: only one of them may run
 * at a time (`pending` is the synchronous lock, `busy` its rendered mirror), and both report
 * progress through the same status line and error banner.
 */
export type Activity = {
  pending: RefObject<boolean>;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  status: string;
  setStatus: (status: string) => void;
  error: string;
  setError: (error: string) => void;
};

export function useActivity(): Activity {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  return { pending, busy, setBusy, status, setStatus, error, setError };
}
