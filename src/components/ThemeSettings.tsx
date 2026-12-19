import type { Theme } from '../../shared/themes';
import { Bot } from '../Bot';

const options = [
  { id: 'golden-eagle', name: 'Golden Eagle', description: 'Obsidian & gold', detail: 'The new default, inspired by the golden eagle emblem.' },
  { id: 'default', name: 'Default', description: 'Navy & mint', detail: 'The original Agila companion.' },
  { id: 'eagle', name: 'Agila Eagle', description: 'Earth & gold', detail: 'An eagle with a warmer palette.' },
] as const;

/** Real radio inputs keep theme selection keyboard- and screen-reader-accessible. */
export function ThemeSettings({ value, onChange }: { value: Theme; onChange: (theme: Theme) => void }) {
  return (
    <section className="theme-settings" aria-labelledby="theme-heading">
      <div className="theme-heading"><h3 id="theme-heading">Theme</h3><span>Make Agila yours</span></div>
      <div className="theme-options" role="radiogroup" aria-label="Theme">
        {options.map(option => (
          <label className="theme-option" key={option.id}>
            <input type="radio" name="theme" value={option.id} checked={value === option.id} onChange={() => onChange(option.id)} />
            <span className="theme-card-preview" data-theme={option.id} aria-hidden="true">
              <Bot theme={option.id} />
              <span className="theme-swatches"><i /><i /><i /></span>
            </span>
            <strong>{option.name}</strong>
            <span className="theme-description">{option.description}</span>
            <span className="sr-only">{option.detail}</span>
          </label>
        ))}
      </div>
      <p className="hint">Preview a theme here. Save settings to keep it, or Cancel to go back.</p>
    </section>
  );
}
