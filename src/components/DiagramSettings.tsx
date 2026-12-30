import { defaultDiagramMode, type DiagramMode } from '../../shared/protocol';

const options: { value: DiagramMode; name: string; detail: string }[] = [
  { value: 'off', name: 'Off', detail: 'Never ask for diagrams and show diagram blocks as code.' },
  { value: 'request', name: 'On request', detail: 'Draw only when you ask to draw, show, plot, sketch, or diagram something.' },
  { value: 'auto', name: 'Automatic', detail: 'Also suggest figures on math and geometry lessons, which can draw things you did not ask for.' },
];

/** Controls when Agila adds drawing instructions and renders diagrams. */
export function DiagramSettings({ value, onChange }: { value: DiagramMode; onChange: (next: DiagramMode) => void }) {
  return (
    <section className="reveal-settings diagram-settings" aria-labelledby="diagram-heading">
      <div className="theme-heading">
        <h3 id="diagram-heading">Diagrams</h3>
        <span>When Agila draws figures</span>
      </div>
      <div className="reveal-options diagram-options" role="radiogroup" aria-label="Diagram mode">
        {options.map(option => (
          <label className="reveal-option" key={option.value}>
            <input
              type="radio"
              name="diagramMode"
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span className="reveal-name">
              {option.name}
              {option.value === defaultDiagramMode && <small>default</small>}
            </span>
            <span className="reveal-detail">{option.detail}</span>
          </label>
        ))}
      </div>
      <p className="hint">Save settings to keep it.</p>
    </section>
  );
}
