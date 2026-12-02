import { useRef, useState } from 'react';
import { isImageName, type Attachment } from '../../shared/protocol';
import { api, errorText } from '../api';
import { encodeImage } from '../image';
import type { Activity } from './useActivity';

export const busyDropMessage = 'Wait for the current task to finish before attaching files.';

/** Whether a dropped, picked, or pasted file should be handled as an image. */
const isImage = (file: File) => isImageName(file.name) || /^image\/(png|jpe?g|webp|gif|bmp)$/i.test(file.type);

/**
 * Attaches dropped, picked, or pasted files one by one: documents are extracted in the main
 * process, images are downscaled here in the sandboxed renderer first. Tracks the attached list.
 */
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
        try {
          let attached: Attachment;
          if (isImage(file)) {
            setStatus('Preparing image ' + file.name + '…');
            const image = await encodeImage(file);
            if (cancelled.current) break;
            attached = await api.attach(file, image);
          } else {
            setStatus('Extracting text from ' + file.name + '…');
            attached = await api.attach(file);
          }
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

  /** Attaches the image on the OS clipboard (e.g. a screenshot). Resolves false if there isn't one. */
  async function attachClipboardImage(): Promise<boolean> {
    const { pending, setBusy, setError, setStatus } = activity;
    if (pending.current) {
      setError(busyDropMessage);
      return true;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    setStatus('Attaching image from clipboard…');
    let found = false;
    let message = '';
    try {
      const attached = await api.attachClipboardImage();
      if (attached) {
        found = true;
        setFiles(current => [...current, attached]);
        message = 'Attached ' + attached.name + '. Ask a question about it.';
      }
    } catch (err) {
      found = true;
      setError(errorText(err));
    } finally {
      pending.current = false;
      setBusy(false);
      setStatus(message);
    }
    return found;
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

  return { files, attaching, attach, attachClipboardImage, remove, cancel };
}
