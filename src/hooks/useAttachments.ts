import { useRef, useState } from 'react';
import type { Attachment } from '../../shared/protocol';
import { api, errorText } from '../api';
import type { Activity } from './useActivity';

export const busyDropMessage = 'Wait for the current task to finish before attaching files.';

/** Extracts dropped or picked files one by one in the main process and tracks the attached list. */
export function useAttachments(activity: Activity, onStart: () => Promise<void> | void) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [attaching, setAttaching] = useState(false);
  const cancelled = useRef(false);

  async function attach(selected: File[]) {
    if (!selected.length) return;
    const { pending, setBusy, setError, setStatus } = activity;
    if (pending.current) {
      setError(busyDropMessage);
      return;
    }
    pending.current = true;
    cancelled.current = false;
    setBusy(true);
    setAttaching(true);
    setError('');
    await onStart();
    const errors: string[] = [];
    try {
      for (const file of selected) {
        if (cancelled.current) break;
        setStatus('Extracting text from ' + file.name + '…');
        try {
          const attached = await api.attach(file);
          setFiles(current => [...current, attached]);
        } catch (err) {
          const message = errorText(err);
          if (cancelled.current || message === 'Attachment cancelled.') break;
          errors.push(file.name + ' · ' + message);
        }
      }
      if (errors.length) setError(errors.join('\n'));
    } finally {
      const wasCancelled = cancelled.current;
      cancelled.current = false;
      pending.current = false;
      setAttaching(false);
      setBusy(false);
      setStatus(wasCancelled ? 'Attachment cancelled.' : '');
    }
  }

  async function remove(name: string) {
    try {
      await api.remove(name);
      setFiles(current => current.filter(file => file.name !== name));
    } catch (err) {
      activity.setError(errorText(err));
    }
  }

  /** Marks an in-flight extraction as cancelled; the caller also aborts it in the main process. */
  function cancel() {
    if (attaching) cancelled.current = true;
  }

  return { files, attaching, attach, remove, cancel };
}
