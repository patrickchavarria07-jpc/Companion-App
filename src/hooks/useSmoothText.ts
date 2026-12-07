import { useEffect, useRef, useState } from 'react';
import { defaultMotionMode, defaultRevealSpeed, type MotionMode, type RevealSpeed } from '../../shared/protocol';

/** Longest a single frame may reveal for, so a stalled frame can't dump a whole reply at once. */
const maxFrameSeconds = 1 / 24;
/**
 * After a turn ends, a slow reveal may hold the transcript for at most this long before it hurries
 * to the end. Without it, the slowest setting could keep a long reply unrevealed for many seconds.
 */
const maxTailMs = 4000;
/** The pace used to finish a reveal once that limit passes. */
const hurrySpeed = 260;
/**
 * The fastest the reveal may work through a large backlog, in characters per second. A burst that
 * arrived in one gulp then cannot flash in.
 */
const burstRate = 400;
/**
 * How much faster than the chosen pace a backlog may be worked through. Bounded rather than
 * proportional: scaling the catch-up with the setting silently multiplied a slow pace, so a
 * "20 characters per second" choice painted several times that.
 */
const burstHeadroom = 2;
/**
 * A backlog worth more than this many seconds of the chosen pace counts as a burst and is worked
 * through faster. Measured in *time*, not characters, so it means the same at every speed: a
 * backlog of ordinary tokens at a slow pace stays under it and is painted at exactly that pace,
 * while a paragraph arriving at once is well over it.
 */
const burstSeconds = 1.5;
/** Characters of backlog that always count as a burst, even at the slowest pace. */
const burstFloor = 160;
/** How long the reveal takes to work through a backlog, before the ceiling above applies. */
const catchUpSeconds = 0.9;

/**
 * How many characters of `target` to reveal across a frame lasting `dt` seconds.
 *
 * `speed` is the reading pace in characters per second, and the reveal always moves at least that
 * fast — so the text flows steadily instead of stuttering on uneven chunks. A large backlog (a whole
 * paragraph arriving at once) is worked through over a short window, capped at a fixed maximum, so
 * it neither flashes in nor outruns the chosen pace.
 *
 * The step is computed from elapsed time rather than a frame count, so the pace is identical on
 * 60 Hz and 120 Hz displays and after a slow frame. It may legitimately be zero on a frame shorter
 * than the time needed for one character at a slow speed — the caller carries the remainder, so the
 * rate stays exact instead of being rounded up to a hidden minimum. Exported for tests.
 */
export function revealRate(shown: number, target: number, speed: number = defaultRevealSpeed): number {
  const backlog = target - shown;
  if (backlog <= 0) return 0;
  const pace = Number.isFinite(speed) && speed > 0 ? speed : defaultRevealSpeed;
  // While text is still arriving, paint at exactly the chosen pace — no hidden minimum on top of it.
  // (`finishPace` is deliberately *not* applied here: it would silently speed up a slow setting.)
  if (backlog <= Math.max(burstFloor, pace * burstSeconds)) return pace;
  // A real burst — a paragraph arriving at once — is worked through faster, but bounded.
  const ceiling = Math.min(burstRate, pace * burstHeadroom);
  return Math.max(pace, Math.min(backlog / catchUpSeconds, ceiling));
}

/** Characters to reveal this frame, given the fractional carry from previous frames. */
export function revealChunk(shown: number, target: number, dt: number, speed: number = defaultRevealSpeed): number {
  const seconds = Math.min(Math.max(dt, 0), maxFrameSeconds);
  return Math.min(Math.max(target - shown, 0), Math.floor(seconds * revealRate(shown, target, speed)));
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
export function useSmoothText(
  target: string,
  streaming: boolean,
  speed: RevealSpeed = defaultRevealSpeed,
  motion: MotionMode = defaultMotionMode,
): string {
  return useSmoothTextStatus(target, streaming, speed, motion).text;
}

/** What the reveal is doing, for callers that need to know when it has caught up. */
export type RevealStatus = {
  /** The text to paint right now. */
  text: string;
  /** True while characters are still being revealed. */
  streaming: boolean;
};

export function useSmoothTextStatus(
  target: string,
  streaming: boolean,
  speed: RevealSpeed = defaultRevealSpeed,
  motion: MotionMode = defaultMotionMode,
): RevealStatus {
  // A component mounted with text already present starts from nothing and reveals it: the effect
  // below eases towards the target from wherever `shown` is. Initializing to the full length would
  // paint everything at once and make a freshly mounted sample look frozen.
  const [shown, setShown] = useState(() => (streaming ? 0 : target.length));
  const shownRef = useRef(shown);
  /**
   * Fractional characters earned but not yet displayed. A slow speed needs more than one frame per
   * character, so the remainder has to carry across frames — otherwise rounding would silently
   * impose a much faster floor than the chosen speed.
   */
  const carry = useRef(0);
  const frame = useRef<number | null>(null);
  const lastTime = useRef<number | null>(null);
  /**
   * Whether a reveal is in progress. It outlives the effect re-runs that every chunk causes, so a
   * new chunk resumes the same reveal instead of restarting it — and, just as importantly, so the
   * cancelled frame is always rescheduled.
   */
  const active = useRef(false);
  /**
   * Whether the reveal may animate. Driven by the app's own motion setting rather than only the OS
   * preference: on a machine with "animation effects" switched off, deferring to the OS silently
   * disabled the whole reveal and made the text-speed setting look broken.
   */
  const animate = useRef(true);

  shownRef.current = shown;

  useEffect(() => {
    // 'system' follows the OS reduce-motion preference; 'on'/'off' are the user's explicit choice.
    const systemReduces = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    animate.current = motion === 'on' || (motion === 'system' && !systemReduces);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      active.current = false;
      lastTime.current = null;
    };
  }, [motion]);

  useEffect(() => {
    const halt = () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      active.current = false;
      lastTime.current = null;
      carry.current = 0;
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
      carry.current = 0;
    } else if (!animate.current || typeof requestAnimationFrame !== 'function') {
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
      if (previous !== null) {
        // Earn characters at the reveal rate, then spend whole ones and keep the fraction.
        const seconds = Math.min(Math.max((now - previous) / 1000, 0), maxFrameSeconds);
        carry.current += seconds * revealRate(current, target.length, speed);
        const whole = Math.floor(carry.current);
        carry.current -= whole;
        current = Math.min(current + whole, target.length);
      }
      current = Math.min(current, target.length);
      setShown(current);
      if (current < target.length) {
        frame.current = requestAnimationFrame(tick);
      } else {
        active.current = false;
        lastTime.current = null;
        carry.current = 0;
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
  }, [target, streaming, speed, motion]);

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
/** Everything the reveal needs from the turn it belongs to. */
export type RevealTurn = {
  /** The committed transcript, so the reply being revealed can be matched to its message. */
  messages?: Array<{ id: string; role: string; content: string }>;
  /** Changes for every turn, so a reveal that never finished can't leak into the next one. */
  turnId?: string;
  speed?: RevealSpeed;
  motion?: MotionMode;
};

export function useReveal(
  answer: string,
  busy: boolean,
  { messages = [], turnId = '', speed = defaultRevealSpeed, motion = defaultMotionMode }: RevealTurn = {},
): RevealStatus & { ending: boolean; endingId: string } {
  const [held, setHeld] = useState(answer);
  /**
   * The exact committed reply the held text belongs to. Only that one message may be held back while
   * the reveal finishes: hiding every assistant message instead blanked earlier replies out of the
   * transcript for the length of the animation.
   */
  const [heldId, setHeldId] = useState('');
  const [hurry, setHurry] = useState(false);

  // Keep the last non-empty answer, so clearing it at the end of a turn doesn't blank the reveal.
  useEffect(() => {
    if (answer) setHeld(answer);
  }, [answer]);

  // A new turn starts a fresh reveal: whatever was left over from the last one stops being hidden,
  // so a reply that never finished revealing can't keep a message hidden behind the new one.
  useEffect(() => {
    setHeldId('');
  }, [turnId]);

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
  const status = useSmoothTextStatus(held, busy || (endStreaming && held.length > 0), pace, motion);

  const caughtUp = status.text.length >= held.length;
  const ending = endStreaming && held.length > 0 && !caughtUp;

  // Once the held reply has been fully revealed, let it go so the committed message takes over.
  useEffect(() => {
    if (endStreaming && caughtUp) {
      setHeld('');
      setHeldId('');
    }
  }, [endStreaming, caughtUp]);

  /**
   * Adopts the committed copy of the reply that is being revealed, so the hand-off hides exactly
   * that message. It is always the last one, because a turn appends its reply as it ends, and only
   * a reply whose text matches the held text can be the same reply. Discovering it here — instead
   * of making callers report when a reveal has landed — means retrying an older reply needs no
   * special case: its message is replaced, so there is nothing to hide and nothing goes stale.
   */
  useEffect(() => {
    if (busy || !held || heldId) return;
    const last = messages.at(-1);
    if (last?.role === 'assistant' && last.content === held) setHeldId(last.id);
  }, [busy, held, heldId, messages]);

  return { ...status, ending, endingId: ending ? heldId : '' };
}
