import { useState } from 'react';
import type { GitHubRepository } from '../../shared/protocol';
import { api, errorText } from '../api';

export function GitHubPicker({ onClose, onChoose }: {
  onClose: () => void;
  onChoose: (name: string, action: 'link' | 'clone') => Promise<boolean>;
}) {
  const [account, setAccount] = useState('');
  const [repositories, setRepositories] = useState<GitHubRepository[]>([]);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function connect() {
    setBusy(true);
    setError('');
    try {
      const result = await api.githubRepositories();
      setAccount(result.login);
      setRepositories(result.repositories);
      setSelected('');
    } catch (err) {
      setAccount('');
      setError(errorText(err));
    } finally { setBusy(false); }
  }
  async function choose(action: 'link' | 'clone') {
    setBusy(true);
    setError('');
    try {
      if (await onChoose(selected, action)) onClose();
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  const visible = repositories.filter(repository => repository.name.toLowerCase().includes(filter.toLowerCase()));
  return (
    <section className="github-picker" aria-label="GitHub repositories">
      <div className="github-picker-heading"><strong>GitHub repositories</strong><button type="button" onClick={onClose} disabled={busy} aria-label="Close GitHub picker">×</button></div>
      {!account ? <>
        <p>Install GitHub CLI, then sign in in a terminal using <code>gh auth login --hostname github.com</code>. Agila uses that login; it does not store your token.</p>
        <button type="button" onClick={() => void connect()} disabled={busy}>Connect GitHub</button>
      </> : <>
        <p>Connected as <strong>{account}</strong>. <button type="button" onClick={() => void connect()} disabled={busy}>Refresh</button></p>
        <label>Filter repositories <input autoFocus value={filter} placeholder="Type to filter by name…" onChange={event => { setFilter(event.target.value); setSelected(''); }} disabled={busy} /></label>
        <label>Repository <select value={selected} onChange={event => setSelected(event.target.value)} disabled={busy}>
          <option value="">Choose a repository</option>
          {visible.map(repository => <option key={repository.name} value={repository.name}>{repository.name}{repository.private ? ' · private' : ''}</option>)}
        </select></label>
        <div className="github-picker-actions">
          <button type="button" disabled={!selected || busy} onClick={() => void choose('link')}>Use existing local folder</button>
          <button type="button" disabled={!selected || busy} onClick={() => void choose('clone')}>Clone new copy</button>
        </div>
        <p>Link checks the folder’s GitHub origin. Clone creates a new folder in a parent folder you choose. If you cancel a later workspace switch, the cloned copy remains.</p>
      </>}
      {busy && <p role="status">Working…</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
