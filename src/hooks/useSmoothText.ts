import { useEffect, useRef, useState } from 'react';

/** Characters shown immediately after a burst, so a reply never appears half-empty. */
const minStep = 6;
/** Share of the remaining backlog revealed per frame — produces the gentle ease-out. */
const catchUp = 0.16;
/** Tokens can arrive faster than any reading speed; cap how fast new text can appear. */
const maxStep = 90;

/**
 * How many characters of `target` to show this frame, easing towards the full length instead of
 * snapping to it. Once the backlog is small the step never drops below one character, so streaming
 * always finishes. Exported for tests.
 */
export function revealStep(shown: number, target: number): number {
  const backlog = target - shown;
  if (backlog <= 0) return 0;
  const eased = Math.ceil(backlog * catchUp);
  return Math.min(backlog, Math.max(1, Math.min(maxStep, Math.max(minStep, eased))));
}

/**
 * Animates streamed text in smoothly. Tokens arrive in uneven bursts (and can jump by a whole
 * paragraph), so the visible text chases the received text a few characters per animation frame.
 * The final frame ends on the exact target, and when streaming stops the remainder is shown at
 * once — a completed reply is always complete.
 */
export function useSmoothText(target: string, streaming: boolean): string {
  const [shown, setShown] = useState(target.length);
  const shownRef = useRef(shown);
  const frame = useRef<number | null>(null);
  const reduceMotion = useRef(false);

  shownRef.current = shown;

  useEffect(() => {
    // Respect the OS "reduce motion" setting (and environments without rAF): show text as it lands.
    reduceMotion.current = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, []);

  useEffect(() => {
    const stop = () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };

    if (!streaming) {
      stop();
      setShown(target.length);
      return stop;
    }

    // A new turn (text shrank or restarted) jumps to the start rather than replaying backwards.
    let current = shownRef.current;
    if (target.length < current) {
      setShown(0);
      current = 0;
    } else if (reduceMotion.current || typeof requestAnimationFrame !== 'function') {
      setShown(target.length);
      return stop;
    }

    const tick = () => {
      frame.current = null;
      current += revealStep(current, target.length);
      setShown(current);
      if (current < target.length) frame.current = requestAnimationFrame(tick);
    };
    if (frame.current === null) frame.current = requestAnimationFrame(tick);
    return stop;
  }, [target, streaming]);

  return streaming ? target.slice(0, Math.min(shown, target.length)) : target;
}
