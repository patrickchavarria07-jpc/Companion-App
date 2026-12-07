import { useEffect, useRef, useState } from 'react';
import { defaultRevealSpeed, type RevealSpeed } from '../../shared/protocol';

/** Longest a single frame may reveal for, so a stalled frame can't dump a whole reply at once. */
const maxFrameSeconds = 1 / 24;
/** The reveal works through a backlog over roughly this long, within the burst ceiling. */
const catchUpSeconds = 0.9;
/**
 * After a turn ends, a slow reveal may hold the transcript for at most this long before it hurries
 * to the end. Without it, the slowest setting could keep a long reply unrevealed for many seconds.
 */
const maxTailMs = 4000;
/** The pace used to finish a reveal once that limit passes. */
const hurrySpeed = 260;
/**
 * The fastest the reveal may borrow a large backlog, in characters per second. This keeps text that
 * arrived in one gulp from flashing in, and it scales with the chosen speed so a slow setting is
 * genuinely slow rather than being outrun by the catch-up.
 */
const burstMultiplier = 3;

/** How many times its own reading speed the reveal may use to work through a large backlog. */
const catchUpFactor = 2.5;

/**
 * How many characters of `target` to reveal across a frame lasting `dt` seconds.
 *
 * `speed` is the reading pace in characters per second, and the reveal always moves at least that
 * fast — so the text flows steadily instead of stuttering on uneven chunks. A large backlog (a whole
 * paragraph arriving at once) is worked through at a multiple of that pace, never instantly, so the
 * chosen speed stays in control of how the reply feels.
 *
 * The step is computed from elapsed time rather than a frame count, so the pace is identical on
 * 60 Hz and 120 Hz displays and after a slow frame. Exported for tests.
 */
export function revealChunk(shown: number, target: number, dt: number, speed: number = defaultRevealSpeed): number {
  const backlog = target - shown;
  if (backlog <= 0) return 0;
  const seconds = Math.min(Math.max(dt, 0), maxFrameSeconds);
  const pace = Number.isFinite(speed) && speed > 0 ? speed : defaultRevealSpeed;
  // Space the backlog out over a short window, but never faster than the burst ceiling for this speed.
  const burstRate = Math.max(pace * burstMultiplier, pace * catchUpFactor);
  const catchUpRate = backlog / catchUpSeconds;
  const rate = Math.max(pace, Math.min(catchUpRate, burstRate));
  // Rounded, not ceilinged: a ceiling would hold the step one character above the intended rate and
  // stretch the tail out. At least one character always moves, or a reveal could stall.
  return Math.min(backlog, Math.max(1, Math.round(seconds * rate)));
}

/** Whole-string convenience wrapper around `revealChunk`, used by tests and non-rAF paths. */
export function revealStep(shown: number, target: number, speed: number = defaultRevealSpeed): number {
  return revealChunk(shown, target, 1 / 60, speed);
}

/**
 * Animates streamed text in smoothly.
 *
 * Tokens arrive in uneven bursts — sometimes a single word, sometimes a whole paragraph — so the
 * visible text chases the received text at an even, time-based pace instead of snapping to whatever
 * has arrived.
 *
 * A new chunk re-runs the effect mid-reveal. That must not restart the reveal: the running clock is
 * kept across the interruption so consecutive chunks flow into one continuous motion. (Resetting it
 * there made every token arrival a fresh start, which read as a stutter.) When streaming stops the
 * remainder is shown at once, so a finished reply is always complete.
 */
export function useSmoothText(target: string, streaming: boolean, speed: RevealSpeed = defaultRevealSpeed): string {
  return useSmoothTextStatus(target, streaming, speed).text;
}

/** What the reveal is doing, for callers that need to know when it has caught up. */
export type RevealStatus = {
  /** The text to paint right now. */
  text: string;
  /** True while characters are still being revealed. */
  streaming: boolean;
};

export function useSmoothTextStatus(target: string, streaming: boolean, speed: RevealSpeed = defaultRevealSpeed): RevealStatus {
  const [shown, setShown] = useState(target.length);
  const shownRef = useRef(shown);
  const frame = useRef<number | null>(null);
  const lastTime = useRef<number | null>(null);
  /**
   * Whether a reveal is in progress. It outlives the effect re-runs that every chunk causes, so a
   * new chunk resumes the same reveal instead of restarting it — and, just as importantly, so the
   * cancelled frame is always rescheduled.
   */
  const active = useRef(false);
  const reduceMotion = useRef(false);

  shownRef.current = shown;

  useEffect(() => {
    // Respect the OS "reduce motion" setting (and environments without rAF): show text as it lands.
    reduceMotion.current = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      active.current = false;
      lastTime.current = null;
    };
  }, []);

  useEffect(() => {
    const halt = () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      active.current = false;
      lastTime.current = null;
    };

    if (!streaming) {
      halt();
      setShown(target.length);
      return;
    }

    // A new turn (text shrank or restarted) jumps to the start rather than replaying backwards.
    let current = shownRef.current;
    if (target.length < current) {
      halt();
      setShown(0);
      current = 0;
    } else if (reduceMotion.current || typeof requestAnimationFrame !== 'function') {
      halt();
      setShown(target.length);
      return;
    }

    const resuming = active.current;
    // Only a fresh reveal starts its clock on the first frame; an interrupted one keeps the clock it
    // already had, so the pace does not reset on each token.
    if (!resuming) lastTime.current = null;
    active.current = true;

    const tick = (now: number) => {
      frame.current = null;
      const previous = lastTime.current;
      lastTime.current = now;
      if (previous !== null) current += revealChunk(current, target.length, (now - previous) / 1000, speed);
      current = Math.min(current, target.length);
      setShown(current);
      if (current < target.length) {
        frame.current = requestAnimationFrame(tick);
      } else {
        active.current = false;
        lastTime.current = null;
      }
    };

    // Always (re)schedule: the cleanup of the previous run cancelled its frame, and skipping this
    // would end the reveal for good — the text would then only jump in on the next chunk.
    frame.current = requestAnimationFrame(tick);
    return () => {
      // Drop the pending frame only; the clock and `active` stay so the next chunk resumes.
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [target, streaming, speed]);

  const text = streaming ? target.slice(0, Math.min(shown, target.length)) : target;
  return { text, streaming: streaming && text.length < target.length };
}

/**
 * Reveals the streamed answer, and keeps showing it until the reveal has caught up with the text
 * that arrived before the turn ended.
 *
 * `answer` is cleared the moment a turn finishes — in the same batch that commits the reply to the
 * transcript. A fast model can deliver a whole reply in a fraction of a second, so the reveal would
 * be cut off with most of the text still unseen: the reply would simply appear, and the animation
 * would be invisible. Instead the last non-empty answer is held here, revealed to completion while
 * the committed copy of the same reply is hidden, then handed over cleanly.
 */
export function useReveal(answer: string, busy: boolean, speed: RevealSpeed = defaultRevealSpeed): RevealStatus & { ending: boolean } {
  const [held, setHeld] = useState(answer);
  const [hurry, setHurry] = useState(false);

  // Keep the last non-empty answer, so clearing it at the end of a turn doesn't blank the reveal.
  useEffect(() => {
    if (answer) setHeld(answer);
  }, [answer]);

  const endStreaming = !busy;

  // Keep revealing while busy, and while an ended turn still has text left to reveal.
  // Once the turn has ended, don't let a slow setting hold the transcript for long.
  useEffect(() => {
    if (!endStreaming || !held) {
      setHurry(false);
      return;
    }
    const timer = setTimeout(() => setHurry(true), maxTailMs);
    return () => clearTimeout(timer);
  }, [endStreaming, held]);

  const pace = hurry ? (hurrySpeed as RevealSpeed) : speed;
  const status = useSmoothTextStatus(held, busy || (endStreaming && held.length > 0), pace);

  const caughtUp = status.text.length >= held.length;
  const ending = endStreaming && held.length > 0 && !caughtUp;

  // Once the held reply has been fully revealed, let it go so the committed message takes over.
  useEffect(() => {
    if (endStreaming && caughtUp) setHeld('');
  }, [endStreaming, caughtUp]);

  return { ...status, ending };
}
