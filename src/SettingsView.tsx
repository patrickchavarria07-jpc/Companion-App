import { useEffect, useState, type FormEvent } from 'react';
import {
  envKeyName, models, requiresApiKey, usesApiKey, type KeySource, type Provider, type SavedPrompt, type Settings,
} from '../shared/protocol';
import { api, errorText, providerNames } from './api';
import { ThemeSettings } from './components/ThemeSettings';
import type { Theme } from '../shared/themes';
import { defaultMotionMode, defaultRevealSpeed, type MotionMode, type RevealSpeed } from '../shared/protocol';
import { RevealSpeedSettings } from './components/RevealSpeedSettings';
import { PromptSettings } from './components/PromptSettings';

const geminiFreeModels = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
];

type ProviderDraft = {
  model: string;
  keySource: KeySource;
  apiKey: string;
  clearKey: boolean;
};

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
  const [theme, setTheme] = useState<Theme>(initial?.theme ?? 'default');
  const [revealSpeed, setRevealSpeed] = useState<RevealSpeed>(initial?.revealSpeed ?? defaultRevealSpeed);
  const [motion, setMotion] = useState<MotionMode>(initial?.motion ?? defaultMotionMode);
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
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (provider) return;
    void api.settings().then(loaded => {
      setTheme(loaded.theme);
      setRevealSpeed(loaded.revealSpeed);
      setMotion(loaded.motion);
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
    setDrafts(current => ({ ...current, [provider]: { ...active, ...patch } }));
  }

  async function select(next: Provider) {
    setError('');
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

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!provider || !active || working) return;
    setWorking(true);
    setError('');
    try {
      const saved = await api.save({
        theme,
        revealSpeed,
        motion,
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
    } catch (err) {
      setError(errorText(err));
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="settings" aria-label="Settings">
      <h2>Settings</h2>
      {wasReset && (
        <div className="error" role="alert">
          Your settings file was unreadable and was reset to defaults. Re-enter any saved API keys and save.
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      {provider && active && (
        <form onSubmit={event => void save(event)}>
          <fieldset disabled={working}>
            <ThemeSettings value={theme} onChange={next => { setTheme(next); onThemePreview?.(next); }} />
            <RevealSpeedSettings
              value={revealSpeed}
              motion={motion}
              onChange={setRevealSpeed}
              onMotionChange={setMotion}
            />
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
                    onChange={event => setCustomBaseUrl(event.target.value)}
                  />
                </label>
                <p className="hint">
                  Any server with an OpenAI-style <code>/chat/completions</code> endpoint: OpenAI, LM Studio
                  (http://127.0.0.1:1234/v1), vLLM, llama.cpp, LocalAI, and others. Leave blank to use CUSTOM_BASE_URL.
                </p>
              </>
            )}
            <label>Model
              <input
                required
                maxLength={200}
                list={provider === 'gemini' ? 'gemini-free-models' : undefined}
                value={active.model}
                placeholder={models[provider] || 'For example gpt-4o-mini or the model loaded in your server'}
                onChange={event => patchActive({ model: event.target.value })}
              />
              {provider === 'gemini' && <datalist id="gemini-free-models">
                {geminiFreeModels.map(model => <option key={model} value={model} />)}
              </datalist>}
            </label>
            {provider === 'gemini' && <>
              <div className="gemini-model-options" aria-label="Free Gemini model options">
                <span>Free Gemini model options</span>
                <ul>
                  {geminiFreeModels.map(model => (
                    <li key={model}>
                      <button
                        type="button"
                        aria-pressed={active.model === model}
                        onClick={() => patchActive({ model })}
                      >
                        {model}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="hint">
                Free-tier access and quotas depend on Google’s availability for your account and region. You can also enter any model ID above.
              </p>
            </>}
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
                    onChange={event => setOllamaHost(event.target.value)}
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
                onChange={event => { setTavilyKey(event.target.value); setClearTavilyKey(false); }}
              />
            </label>
            {searchKeySource === 'saved' && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={clearTavilyKey}
                  onChange={event => { setClearTavilyKey(event.target.checked); setTavilyKey(''); }}
                /> Remove saved Tavily key
              </label>
            )}
            <PromptSettings
              prompts={prompts}
              activeId={activePromptId}
              onChange={(next, id) => { setPrompts(next); setActivePromptId(id); }}
            />
            <div className="settings-actions">
              <button className="primary">{working ? 'Working…' : 'Save settings'}</button>
              {onCancel && (
                <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
              )}
            </div>
          </fieldset>
        </form>
      )}
    </section>
  );
}
