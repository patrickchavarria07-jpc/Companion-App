import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  defaultDiagramMode, envKeyName, geminiModelOptions, models, requiresApiKey, usesApiKey,
  type DiagramMode, type KeySource, type Provider, type SavedPrompt, type Settings,
} from '../shared/protocol';
import { api, errorText, providerNames } from './api';
import { ThemeSettings } from './components/ThemeSettings';
import { defaultTheme, type Theme } from '../shared/themes';
import { defaultMotionMode, defaultRevealSpeed, type MotionMode, type RevealSpeed } from '../shared/protocol';
import { RevealSpeedSettings } from './components/RevealSpeedSettings';
import { PromptSettings } from './components/PromptSettings';
import { DiagramSettings } from './components/DiagramSettings';

type ProviderDraft = {
  model: string;
  keySource: KeySource;
  apiKey: string;
  clearKey: boolean;
};

/**
 * The settings pages. `chat` holds the connection, which is what most people open Settings for, so it
 * comes first and is the page shown on open. Each page is a radio in one group: the app already picks
 * single values this way for theme and text speed, so the keyboard behaviour and the styling match.
 */
const sections = [
  { id: 'chat', label: 'Chat' },
  { id: 'replies', label: 'Replies' },
  { id: 'diagrams', label: 'Diagrams' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'prompts', label: 'System prompt' },
] as const;

type Section = (typeof sections)[number]['id'];

function toDraft(settings: Settings): ProviderDraft {
  return {
    model: settings.model,
    keySource: settings.keySource,
    apiKey: '',
    clearKey: false,
  };
}

export function SettingsView({
  initial,
  onSave,
  onCancel,
  onThemePreview,
}: {
  initial?: Settings;
  onThemePreview?: (theme: Theme) => void;
  onSave: (settings: Settings) => void;
  onCancel?: () => void;
}) {
  const [theme, setTheme] = useState<Theme>(initial?.theme ?? defaultTheme);
  const [revealSpeed, setRevealSpeed] = useState<RevealSpeed>(initial?.revealSpeed ?? defaultRevealSpeed);
  const [motion, setMotion] = useState<MotionMode>(initial?.motion ?? defaultMotionMode);
  const [diagramMode, setDiagramMode] = useState<DiagramMode>(initial?.diagramMode ?? defaultDiagramMode);
  const [provider, setProvider] = useState<Provider | undefined>(initial?.provider);
  const [drafts, setDrafts] = useState<Partial<Record<Provider, ProviderDraft>>>(() =>
    initial ? { [initial.provider]: toDraft(initial) } : {},
  );
  const [searchKeySource, setSearchKeySource] = useState<KeySource>(initial?.searchKeySource ?? 'none');
  const [tavilyKey, setTavilyKey] = useState('');
  const [clearTavilyKey, setClearTavilyKey] = useState(false);
  const [ollamaHost, setOllamaHost] = useState(initial?.ollamaHost ?? '');
  const [customBaseUrl, setCustomBaseUrl] = useState(initial?.customBaseUrl ?? '');
  const [wasReset, setWasReset] = useState(Boolean(initial?.wasReset));
  // Saved prompts are shared by every provider, so they live outside the per-provider drafts.
  const [prompts, setPrompts] = useState<SavedPrompt[]>(initial?.prompts ?? []);
  const [activePromptId, setActivePromptId] = useState<string | null>(initial?.activePromptId ?? null);
  const [section, setSection] = useState<Section>('chat');
  const [dirty, setDirty] = useState(false);
  /** Back was pressed with unsaved changes: ask whether to save them before leaving. */
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  // Gemini suggestions live in the Model field's own dropdown (the native <datalist> arrow
  // proved unreliable in the app), not in a separate options list below the field.
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const modelInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (provider) return;
    void api.settings().then(loaded => {
      setTheme(loaded.theme);
      setRevealSpeed(loaded.revealSpeed);
      setMotion(loaded.motion);
      setDiagramMode(loaded.diagramMode);
      setProvider(loaded.provider);
      setDrafts(current => ({ [loaded.provider]: toDraft(loaded), ...current }));
      setSearchKeySource(loaded.searchKeySource);
      setOllamaHost(loaded.ollamaHost);
      setCustomBaseUrl(loaded.customBaseUrl);
      setWasReset(Boolean(loaded.wasReset));
      setPrompts(loaded.prompts);
      setActivePromptId(loaded.activePromptId);
    }).catch(err => setError(errorText(err)));
  }, [provider]);

  const active = provider ? drafts[provider] : undefined;

  function patchActive(patch: Partial<ProviderDraft>) {
    if (!provider || !active) return;
    setDirty(true);
    setDrafts(current => ({ ...current, [provider]: { ...active, ...patch } }));
  }

  async function select(next: Provider) {
    setError('');
    setModelMenuOpen(false);
    setDirty(true);
    if (drafts[next]) {
      setProvider(next);
      return;
    }
    setWorking(true);
    try {
      const loaded = await api.settings(next);
      setDrafts(current => ({ ...current, [next]: toDraft(loaded) }));
      setProvider(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setWorking(false);
    }
  }

  async function saveSettings(): Promise<boolean> {
    if (!provider || !active || working) return false;
    setWorking(true);
    setError('');
    try {
      const saved = await api.save({
        theme,
        revealSpeed,
        motion,
        diagramMode,
        provider,
        model: active.model,
        prompts,
        activePromptId,
        apiKey: active.apiKey,
        clearKey: active.clearKey,
        tavilyApiKey: tavilyKey,
        clearTavilyKey,
        ollamaHost,
        customBaseUrl,
        dismissReset: true,
      });
      onSave(saved);
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setWorking(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void saveSettings();
  }

  /** Back to chat: straight there when clean, but ask first when edits would be lost. */
  function goBack() {
    if (!dirty) onCancel?.();
    else setConfirmLeave(true);
  }

  return (
    <section className="settings" aria-label="Settings">
      <div className="settings-head">
        <button type="button" className="secondary settings-back" aria-label="Back to chat" title="Back to chat" onClick={goBack}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m7 7-7-7 7-7" /></svg>
        </button>
        <h2>Settings</h2>
      </div>
      {confirmLeave && (
        <div className="confirm-bar" role="alert">
          <span>You have unsaved changes. Save them before going back?</span>
          <div className="confirm-actions">
            <button type="button" className="primary" disabled={working}
              onClick={() => void saveSettings().then(saved => { if (saved) setConfirmLeave(false); })}>
              Save changes
            </button>
            <button type="button" className="secondary" disabled={working}
              onClick={() => { setConfirmLeave(false); onCancel?.(); }}>
              Discard
            </button>
            <button type="button" className="secondary" disabled={working} onClick={() => setConfirmLeave(false)}>
              Keep editing
            </button>
          </div>
        </div>
      )}
      {wasReset && (
        <div className="error" role="alert">
          Your settings file was unreadable and was reset to defaults. Re-enter any saved API keys and save.
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      {provider && active && (
        <form className="settings-form" onSubmit={event => void save(event)}>
          <fieldset disabled={working}>
            <div className="settings-tabs" role="radiogroup" aria-label="Settings section">
              {sections.map(item => (
                <label key={item.id} className="settings-tab">
                  <input
                    className="sr-only"
                    type="radio"
                    name="settingsSection"
                    value={item.id}
                    checked={section === item.id}
                    onChange={() => setSection(item.id)}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
            <div className="settings-scroll">
              {section === 'chat' && (
                <div className="settings-panel">
                  <label>Provider
                    <select value={provider} onChange={event => void select(event.target.value as Provider)}>
                      {Object.entries(providerNames).map(([value, name]) => (
                        <option key={value} value={value}>{name}</option>
                      ))}
                    </select>
                  </label>
                  {provider === 'custom' && (
                    <>
                      <label>Base URL
                        <input
                          maxLength={500}
                          value={customBaseUrl}
                          placeholder="https://api.openai.com/v1"
                          onChange={event => { setCustomBaseUrl(event.target.value); setDirty(true); }}
                        />
                      </label>
                      <p className="hint">
                        Any server with an OpenAI-style <code>/chat/completions</code> endpoint: OpenAI, LM Studio
                        (http://127.0.0.1:1234/v1), vLLM, llama.cpp, LocalAI, and others. Leave blank to use CUSTOM_BASE_URL.
                      </p>
                    </>
                  )}
                  <label>Model
                    <span
                      className="model-input-wrap"
                      onBlur={event => {
                        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                          setModelMenuOpen(false);
                        }
                      }}
                      onKeyDown={event => { if (event.key === 'Escape') setModelMenuOpen(false); }}
                    >
                      <input
                        ref={modelInputRef}
                        required
                        maxLength={200}
                        value={active.model}
                        placeholder={models[provider] || 'For example gpt-4o-mini or the model loaded in your server'}
                        onChange={event => patchActive({ model: event.target.value })}
                        onKeyDown={event => {
                          if (event.key === 'ArrowDown' && provider === 'gemini') {
                            event.preventDefault();
                            setModelMenuOpen(true);
                          }
                        }}
                      />
                      {provider === 'gemini' && (
                        <>
                          <button
                            type="button"
                            className="model-dropdown-toggle"
                            aria-haspopup="listbox"
                            aria-expanded={modelMenuOpen}
                            aria-label="Choose a Gemini model"
                            title="Choose a Gemini model"
                            onClick={() => setModelMenuOpen(open => !open)}
                          ><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
                          {modelMenuOpen && (
                            <ul className="model-dropdown" role="listbox" aria-label="Gemini models">
                              {geminiModelOptions.map(model => (
                                <li key={model} role="option" aria-selected={active.model === model}>
                                  <button
                                    type="button"
                                    className={active.model === model ? 'is-selected' : ''}
                                    onClick={() => {
                                      patchActive({ model });
                                      setModelMenuOpen(false);
                                      modelInputRef.current?.focus();
                                    }}
                                  >
                                    {model}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </>
                      )}
                    </span>
                  </label>
                  {provider === 'gemini' && (
                    <p className="hint">
                      Free-tier access and quotas depend on Google’s availability for your account and region. You can also enter any model ID above, or pick a suggested one from the ⌄ menu.
                    </p>
                  )}
                  {usesApiKey(provider) ? (
                    <>
                      <label>{requiresApiKey(provider) ? 'API key' : 'API key (optional)'}
                        <input
                          type="password"
                          autoComplete="off"
                          maxLength={2048}
                          value={active.apiKey}
                          placeholder={active.keySource === 'saved'
                            ? 'Key saved · enter to replace'
                            : active.keySource === 'environment'
                              ? 'Using environment key · enter to override'
                              : requiresApiKey(provider) ? 'Enter an API key' : 'Leave blank if your server needs no key'}
                          onChange={event => patchActive({ apiKey: event.target.value, clearKey: false })}
                        />
                      </label>
                      {active.keySource === 'saved' && (
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={active.clearKey}
                            onChange={event => patchActive({ clearKey: event.target.checked, apiKey: '' })}
                          /> Remove saved key
                        </label>
                      )}
                      {active.keySource === 'environment' && (
                        <p className="hint">
                          Using the key from the {envKeyName(provider)} environment variable. A key saved here takes precedence.
                        </p>
                      )}
                      <p className="hint">
                        {provider === 'custom'
                          ? 'Chat, attached text, and the API key are sent to the base URL above. Use https for remote servers.'
                          : 'Chat and attached text are sent to the selected provider when you send a message.'}
                      </p>
                    </>
                  ) : (
                    <>
                      <label>Ollama host
                        <input
                          maxLength={500}
                          value={ollamaHost}
                          placeholder="127.0.0.1:11434"
                          onChange={event => { setOllamaHost(event.target.value); setDirty(true); }}
                        />
                      </label>
                      <p className="hint">
                        Leave blank to use OLLAMA_HOST or 127.0.0.1:11434.
                      </p>
                    </>
                  )}
                  <label>Web search API key (Tavily)
                    <input
                      type="password"
                      autoComplete="off"
                      maxLength={2048}
                      value={tavilyKey}
                      placeholder={searchKeySource === 'saved'
                        ? 'Key saved · enter to replace'
                        : searchKeySource === 'environment'
                          ? 'Using TAVILY_API_KEY · enter to override'
                          : 'Optional · enter to enable Web search'}
                      onChange={event => { setTavilyKey(event.target.value); setClearTavilyKey(false); setDirty(true); }}
                    />
                  </label>
                  {searchKeySource === 'saved' && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={clearTavilyKey}
                        onChange={event => { setClearTavilyKey(event.target.checked); setTavilyKey(''); setDirty(true); }}
                      /> Remove saved Tavily key
                    </label>
                  )}
                </div>
              )}
              {section === 'replies' && (
                <div className="settings-panel">
                  <RevealSpeedSettings
                    value={revealSpeed}
                    motion={motion}
                    onChange={next => { setRevealSpeed(next); setDirty(true); }}
                    onMotionChange={next => { setMotion(next); setDirty(true); }}
                  />
                </div>
              )}
              {section === 'diagrams' && (
                <div className="settings-panel">
                  <DiagramSettings
                    value={diagramMode}
                    onChange={next => { setDiagramMode(next); setDirty(true); }}
                  />
                </div>
              )}
              {section === 'appearance' && (
                <div className="settings-panel">
                  <ThemeSettings
                    value={theme}
                    onChange={next => { setTheme(next); setDirty(true); onThemePreview?.(next); }}
                  />
                </div>
              )}
              {section === 'prompts' && (
                <div className="settings-panel">
                  <PromptSettings
                    prompts={prompts}
                    activeId={activePromptId}
                    onChange={(next, id) => { setPrompts(next); setActivePromptId(id); setDirty(true); }}
                  />
                </div>
              )}
            </div>
          </fieldset>
          {/* Save/Cancel only exist while there is something to save or cancel; a clean
              Settings exits via Back (or the header gear) with no dead buttons. */}
          {dirty && (
            <div className="settings-actions">
              <span className="hint">Unsaved changes</span>
              <button className="primary" disabled={working}>{working ? 'Working…' : 'Save settings'}</button>
              {onCancel && (
                <button type="button" className="secondary" disabled={working} onClick={onCancel}>Cancel</button>
              )}
            </div>
          )}
        </form>
      )}
    </section>
  );
}
