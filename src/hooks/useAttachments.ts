import { useEffect, useRef, useState } from 'react';
import { imageLimits, isImageName, type Attachment } from '../../shared/protocol';
import { api, errorText } from '../api';
import { encodeImage, releaseImage, toAttachedImage } from '../image';
import type { AttachedImage } from '../types';
import type { Activity } from './useActivity';

export const busyDropMessage = 'Wait for the current task to finish before attaching files.';
const imageReadyStatus = 'Image ready. Ask a question about it and press Send.';
const screenshotReadyStatus = 'Screenshot added. Ask a question about it and press Send.';
const tooManyImages = `You can send up to ${imageLimits.perMessage} images with one message.`;

/** Whether a dropped, picked, or pasted file should be handled as an image. */
const isImage = (file: File) => isImageName(file.name) || /^image\/(png|jpe?g|webp|gif|bmp)$/i.test(file.type);

/**
 * Two kinds of attachments:
 * - documents (PDF/text) are extracted in the main process and stay available for the whole session;
 * - images are downscaled here in the sandboxed renderer and wait in the composer until the next
 *   message is sent, then move into that message (see `useChat`).
 */
export function useAttachments(activity: Activity, onStart: () => Promise<void> | void) {
  const [files, setFiles] = useState<Attachment[]>([]);
  const [images, setImages] = useState<AttachedImage[]>([]);
  const [attaching, setAttaching] = useState(false);
  const cancelled = useRef(false);
  const imagesRef = useRef(images);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancelled.current = true;
      imagesRef.current.forEach(releaseImage);
    };
  }, []);

  function updateImages(next: AttachedImage[]) {
    imagesRef.current = next;
    setImages(next);
  }

  async function attach(selected: File[], source: 'file' | 'capture' = 'file') {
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
    const errors: string[] = [];
    let addedImages = false;
    try {
      await onStart();
      for (const file of selected) {
        if (cancelled.current) break;
        try {
          if (isImage(file)) {
            if (imagesRef.current.length >= imageLimits.perMessage) {
              errors.push(file.name + ' · ' + tooManyImages);
              continue;
            }
            setStatus('Preparing image ' + file.name + '…');
            const payload = source === 'capture' ? await encodeImage(file, 'capture') : await encodeImage(file);
            if (cancelled.current) break;
            const image = toAttachedImage(file.name, payload);
            addedImages = true;
            updateImages([...imagesRef.current, image]);
          } else {
            setStatus('Extracting text from ' + file.name + '…');
            const attached = await api.attach(file);
            if (mounted.current) setFiles(current => [...current.filter(file => file.name !== attached.name), attached]);
          }
        } catch (err) {
          const message = errorText(err);
          if (cancelled.current || message === 'Attachment cancelled.') break;
          errors.push(file.name + ' · ' + message);
        }
      }
      if (errors.length) setError(errors.join('\n'));
    } catch (err) {
      setError(errorText(err));
    } finally {
      const wasCancelled = cancelled.current;
      cancelled.current = false;
      pending.current = false;
      setAttaching(false);
      setBusy(false);
      setStatus(wasCancelled
        ? 'Attachment cancelled.'
        : addedImages ? (source === 'capture' ? screenshotReadyStatus : imageReadyStatus) : '');
    }
  }

  function attachScreenshot(png: Uint8Array) {
    const file = new File([png as BlobPart], 'Eagle Eye screenshot.png', { type: 'image/png' });
    return attach([file], 'capture');
  }

  /** Adds the image on the OS clipboard (e.g. a screenshot) to the next message. Resolves false if there isn't one. */
  async function addClipboardImage(): Promise<boolean> {
    const { setError, setStatus } = activity;
    try {
      const payload = await api.clipboardImage();
      if (!mounted.current) return true;
      if (!payload) return false;
      if (imagesRef.current.length >= imageLimits.perMessage) {
        setError(tooManyImages);
        return true;
      }
      const image = toAttachedImage('Clipboard image.jpg', payload);
      updateImages([...imagesRef.current, image]);
      setError('');
      setStatus(screenshotReadyStatus);
    } catch (err) {
      setError(errorText(err));
    }
    return true;
  }

  async function remove(name: string) {
    try {
      await api.remove(name);
      setFiles(current => current.filter(file => file.name !== name));
    } catch (err) {
      activity.setError(errorText(err));
    }
  }

  function removeImage(id: string) {
    const image = imagesRef.current.find(item => item.id === id);
    if (!image) return;
    releaseImage(image);
    const remaining = imagesRef.current.filter(item => item.id !== id);
    updateImages(remaining);
    // This status describes pending images, not the last attachment action.
    // Preserve it while another image remains, and never erase unrelated task status.
    if (!remaining.length && (activity.status === imageReadyStatus || activity.status === screenshotReadyStatus)) {
      activity.setStatus('');
    }
  }

  /** Called when the pending images were sent: they now belong to the message, so keep their thumbnails. */
  function clearImages() {
    updateImages([]);
  }

  /** Puts images back in the composer when the message they were sent with failed. */
  function restoreImages(restored: AttachedImage[]) {
    if (!mounted.current) {
      restored.forEach(releaseImage);
      return;
    }
    if (!restored.length) return;
    const combined = [...restored, ...imagesRef.current];
    combined.slice(imageLimits.perMessage).forEach(releaseImage);
    updateImages(combined.slice(0, imageLimits.perMessage));
  }

  /** Marks an in-flight extraction as cancelled; the caller also aborts it in the main process. */
  function cancel() {
    if (attaching) cancelled.current = true;
  }

  return {
    files, images, attaching,
    attach, attachScreenshot, addClipboardImage, remove, removeImage, clearImages, restoreImages, cancel,
  };
}
