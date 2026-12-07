import { useEffect, useState } from 'react';
import { defaultMotionMode, defaultRevealSpeed, revealSpeeds, type MotionMode, type RevealSpeed } from '../../shared/protocol';
import { useSmoothText } from '../hooks/useSmoothText';

/** Plain-language names for each speed, in the style of a visual novel's text-speed setting. */
const labels: Record<RevealSpeed, { name: string; detail: string }> = {
  20: { name: 'Novel', detail: 'A character at a time — slow enough to read every letter.' },
  35: { name: 'Relaxed', detail: 'Gentle, sentence-by-sentence pacing.' },
  60: { name: 'Natural', detail: 'About as fast as conversational typing.' },
  100: { name: 'Brisk', detail: 'Default. Keeps up with most models.' },
  160: { name: 'Fast', detail: 'Barely trails the stream.' },
  260: { name: 'Instant', detail: 'Almost no reveal: text appears as it arrives.' },
};

const sample = 'Agila reveals each reply at this pace. Pick the speed that feels right.';
/** How long the finished sample rests before it replays. */
const replayDelayMs = 900;

/**
 * One run of the sample. Keyed by the caller so a replay starts from an empty string: the reveal
 * animates *newly arrived* text, so re-rendering a finished sample does nothing at all — that is
 * what made "Play again" look broken.
 */
function SampleText({ speed, motion, onFinished }: { speed: RevealSpeed; motion: MotionMode; onFinished: () => void }) {
  const preview = useSmoothText(sample, true, speed, motion);
  const done = preview.length >= sample.length;

  // Linger on the finished sentence, then ask for a fresh run so the pace keeps playing.
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(onFinished, replayDelayMs);
    return () => clearTimeout(timer);
  }, [done, onFinished]);

  return (
    <p>
      {preview}
      {!done && <span className="reveal-caret" aria-hidden="true" />}
    </p>
  );
}

/**
 * Text-reveal speed, chosen the way a visual novel does it: named presets with a sample that plays
 * at the selected pace, so the difference between settings is visible before saving.
 */
export function RevealSpeedSettings({ value, motion, onChange, onMotionChange }: {
  value: RevealSpeed;
  motion: MotionMode;
  onChange: (speed: RevealSpeed) => void;
  onMotionChange: (motion: MotionMode) => void;
}) {
  /** Bumped by "Play again" and by picking a speed; remounts the sample from the beginning. */
  const [run, setRun] = useState(0);
  const replay = () => setRun(current => current + 1);

  return (
    <section className="reveal-settings" aria-labelledby="reveal-heading">
      <div className="theme-heading">
        <h3 id="reveal-heading">Text speed</h3>
        <span>How fast replies are revealed</span>
      </div>
      <div className="reveal-options" role="radiogroup" aria-label="Text reveal speed">
        {revealSpeeds.map(speed => (
          <label className="reveal-option" key={speed}>
            <input
              type="radio"
              name="revealSpeed"
              value={speed}
              checked={value === speed}
              onChange={() => { onChange(speed); replay(); }}
            />
            <span className="reveal-name">
              {labels[speed].name}
              {speed === defaultRevealSpeed && <small>default</small>}
            </span>
            <span className="reveal-detail">{labels[speed].detail}</span>
            <span className="reveal-rate">{speed} chars/s</span>
          </label>
        ))}
      </div>
      <div className="reveal-preview">
        <div className="reveal-sample">
          <SampleText key={`${run}:${value}:${motion}`} speed={value} motion={motion} onFinished={replay} />
        </div>
        <button type="button" className="secondary" onClick={replay}>Play again</button>
      </div>
      <label className="reveal-motion">
        <input
          type="checkbox"
          checked={motion !== 'off'}
          onChange={event => onMotionChange(event.target.checked ? defaultMotionMode : 'off')}
        />
        <span>
          Animate replies
          <small>
            {motion === 'system'
              ? 'Following your system’s reduce-motion setting.'
              : 'Turn off to have replies appear at once. Windows’ “Animation effects” setting does not affect this.'}
          </small>
        </span>
      </label>
      <p className="hint">
        This sample uses the same reveal as a real reply, and replies are revealed at exactly this
        pace. The one exception: if a long reply is still being revealed four seconds after the model
        finished, it gently speeds up so it doesn’t keep you waiting — you never have to sit through
        a minute of text at the slowest setting.
      </p>
      <p className="hint">Save settings to keep it.</p>
    </section>
  );
}
