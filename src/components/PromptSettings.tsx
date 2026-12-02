import {
  composeSystemPrompt, defaultPrompt, promptLimits, type SavedPrompt,
} from '../../shared/protocol';

const newId = () => crypto.randomUUID();

/** A name that isn't taken yet, such as "My prompt 2". */
function uniqueName(base: string, prompts: SavedPrompt[]) {
  const taken = new Set(prompts.map(prompt => prompt.name));
  const shortened = base.slice(0, promptLimits.name);
  if (!taken.has(shortened)) return shortened;
  for (let index = 2; ; index++) {
    const suffix = ` ${index}`;
    const name = base.slice(0, promptLimits.name - suffix.length) + suffix;
    if (!taken.has(name)) return name;
  }
}

/**
 * Picks and edits saved system prompts. The built-in prompt is always shown and kept; a saved
 * prompt's text is added after it unless "Replace the built-in prompt" is checked.
 * Changes are only applied when Settings is saved.
 */
export function PromptSettings({
  prompts,
  activeId,
  onChange,
}: {
  prompts: SavedPrompt[];
  activeId: string | null;
  onChange: (prompts: SavedPrompt[], activeId: string | null) => void;
}) {
  const active = prompts.find(prompt => prompt.id === activeId);
  const full = prompts.length >= promptLimits.count;

  function patch(update: Partial<SavedPrompt>) {
    if (!active) return;
    onChange(prompts.map(prompt => (prompt.id === active.id ? { ...prompt, ...update } : prompt)), active.id);
  }

  function create() {
    const prompt: SavedPrompt = { id: newId(), name: uniqueName('My prompt', prompts), text: '', replace: false };
    onChange([...prompts, prompt], prompt.id);
  }

  function duplicate() {
    if (!active) return;
    const suffix = ' (copy)';
    const name = uniqueName(active.name.slice(0, promptLimits.name - suffix.length) + suffix, prompts);
    const copy: SavedPrompt = { ...active, id: newId(), name };
    onChange([...prompts, copy], copy.id);
  }

  function remove() {
    if (!active) return;
    onChange(prompts.filter(prompt => prompt.id !== active.id), null);
  }

  return (
    <div className="prompt-settings" role="group" aria-label="System prompt">
      <div className="prompt-picker">
        <label>System prompt
          <select value={activeId ?? ''} onChange={event => onChange(prompts, event.target.value || null)}>
            <option value="">Built-in only</option>
            {prompts.map(prompt => <option key={prompt.id} value={prompt.id}>{prompt.name}</option>)}
          </select>
        </label>
        <div className="prompt-actions">
          <button
            type="button"
            className="secondary"
            disabled={full}
            title={full ? `You can save up to ${promptLimits.count} prompts.` : 'Create a new saved prompt'}
            onClick={create}
          >
            New
          </button>
          {active && (
            <>
              <button type="button" className="secondary" disabled={full} onClick={duplicate}>Duplicate</button>
              <button type="button" className="secondary danger" onClick={remove}>Delete</button>
            </>
          )}
        </div>
      </div>

      <details className="builtin-prompt" open={!active}>
        <summary>Built-in prompt{active?.replace ? ' (not sent)' : ' (always sent)'}</summary>
        <p>{defaultPrompt}</p>
      </details>

      {active ? (
        <>
          <label>Name
            <input
              maxLength={promptLimits.name}
              value={active.name}
              onChange={event => patch({ name: event.target.value })}
            />
          </label>
          <label>{active.replace ? 'Prompt' : 'Your instructions'}
            <textarea
              rows={4}
              maxLength={promptLimits.text}
              value={active.text}
              placeholder={active.replace
                ? 'The full system prompt to send instead of the built-in one.'
                : 'Added after the built-in prompt. For example: Answer in Tagalog. Keep answers under 200 words. I am a nursing student.'}
              onChange={event => patch({ text: event.target.value })}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={active.replace}
              onChange={event => patch({ replace: event.target.checked })}
            /> Replace the built-in prompt
          </label>
          {active.replace ? (
            <p className="hint warn">
              Only this prompt is sent. The built-in rule to treat documents and web pages as source material, not
              instructions, is dropped, so include your own version if you rely on it.
            </p>
          ) : (
            <p className="hint">The model receives the built-in prompt followed by your instructions.</p>
          )}
          {!active.text.trim() && <p className="hint">This prompt is empty, so only the built-in prompt is sent.</p>}
          <details className="prompt-preview">
            <summary>Preview base system prompt</summary>
            <pre>{composeSystemPrompt(active)}</pre>
            <p className="hint">Relevant drawing requests or geometry turns can add a compact diagram format when using the built-in prompt. Web search adds citation guidance. These additions do not change your saved prompt.</p>
          </details>
        </>
      ) : (
        <p className="hint">
          The built-in prompt is used. Relevant requests may also receive a compact drawing format. Click <strong>New</strong> to add your own instructions on top of it, and
          save as many prompts as you like to switch between them.
        </p>
      )}
    </div>
  );
}
