import { useEffect, useRef, useState } from 'react';

/** Longest a single frame may reveal for, so a stalled frame can't dump a whole reply at once. */
const maxFrameSeconds = 1 / 24;
/** The reveal closes whatever backlog has arrived within roughly this long. */
const catchUpSeconds = 0.3;
/** Characters per second that always flow, so the tail of a reveal never drags. */
const floorRate = 110;

/**
 * How many characters of `target` to reveal across a frame lasting `dt` seconds.
 *
 * Time-based rather than per-frame, so the pace is identical on 60 Hz and 120 Hz displays and after
 * a slow frame. Each frame reveals a fixed share of the outstanding backlog, which reads as an even,
 * continuous flow — every frame adds something, and no frame adds a whole paragraph. Exported for
 * tests.
 */
export function revealChunk(shown: number, target: number, dt: number): number {
  const backlog = target - shown;
  if (backlog <= 0) return 0;
  const seconds = Math.min(Math.max(dt, 0), maxFrameSeconds);
  // Proportional catch-up for big backlogs, with a steady floor so the last characters never drag.
  // Rounded, not ceilinged: a ceiling would hold the step one character above the intended rate
  // and stretch the tail out. At least one character always moves, or a reveal could stall.
  const share = Math.max(1, Math.round(Math.max(backlog * (seconds / catchUpSeconds), seconds * floorRate)));
  return Math.min(backlog, share);
}

/** Whole-string convenience wrapper around `revealChunk`, used by tests and non-rAF paths. */
export function revealStep(shown: number, target: number): number {
  return revealChunk(shown, target, 1 / 60);
}

/**
 * Animates streamed text in smoothly.
 *
 * Tokens arrive in uneven bursts — sometimes a single word, sometimes a whole paragraph — so the
 * visible text chases the received text at an even, time-based pace instead of snapping to whatever
 * has arrived. The final frame lands exactly on the target, and when streaming stops the remainder
 * is shown at once, so a finished reply is always complete.
 */
export function useSmoothText(target: string, streaming: boolean): string {
  const [shown, setShown] = useState(target.length);
  const shownRef = useRef(shown);
  const frame = useRef<number | null>(null);
  const lastTime = useRef<number | null>(null);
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
      lastTime.current = null;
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

    const tick = (now: number) => {
      frame.current = null;
      // The first frame after a change only starts the clock, so it never reveals too much at once.
      const previous = lastTime.current;
      lastTime.current = now;
      if (previous !== null) current += revealChunk(current, target.length, (now - previous) / 1000);
      // Never let the reveal run past the text that has actually arrived.
      current = Math.min(current, target.length);
      setShown(current);
      if (current < target.length) frame.current = requestAnimationFrame(tick);
    };
    if (frame.current === null) frame.current = requestAnimationFrame(tick);
    return stop;
  }, [target, streaming]);

  return streaming ? target.slice(0, Math.min(shown, target.length)) : target;
}
