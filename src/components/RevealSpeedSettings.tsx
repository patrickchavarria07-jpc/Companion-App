import { useEffect, useRef, useState } from 'react';
import { defaultRevealSpeed, revealSpeeds, type RevealSpeed } from '../../shared/protocol';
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

/**
 * Text-reveal speed, chosen the way a visual novel does it: named presets with a sample that plays
 * at the selected pace, so the difference between settings is visible before saving.
 */
export function RevealSpeedSettings({ value, onChange }: { value: RevealSpeed; onChange: (speed: RevealSpeed) => void }) {
  const [run, setRun] = useState(0);
  const preview = useSmoothText(sample, true, value);
  const done = preview.length >= sample.length;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Replay the sample once it finishes, so the pace is continuously visible.
  useEffect(() => {
    clearTimeout(timer.current);
    if (!done) return;
    timer.current = setTimeout(() => setRun(n => n + 1), 700);
    return () => clearTimeout(timer.current);
  }, [done, run, value]);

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
              onChange={() => onChange(speed)}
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
      <div className="reveal-preview" aria-hidden="true">
        <p>
          {/* Keyed on `run` so the reveal restarts from the beginning on each replay. */}
          <span key={run}>{preview}</span>
          {!done && <span className="reveal-caret" />}
        </p>
        <button type="button" className="secondary" onClick={() => setRun(n => n + 1)}>Play again</button>
      </div>
      <p className="hint">This sample uses the same reveal as a real reply. Save settings to keep it.</p>
    </section>
  );
}
