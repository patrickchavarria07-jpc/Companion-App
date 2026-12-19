import type { AgentRepository, AgentTaskResult } from '../../shared/protocol';

export function AgentWorkspace(props: {
  repository: AgentRepository | null;
  result: AgentTaskResult | null;
  busy: boolean;
  status: string;
  error: string;
  onApplyLocally: () => void;
  onCreatePullRequest: () => void;
  onMergePullRequest: () => void;
  onDiscard: () => void;
}) {
  const { repository, result, busy, status, error, onApplyLocally, onCreatePullRequest, onMergePullRequest, onDiscard } = props;
  const checkLabels = { passed: 'Passed', failed: 'Failed', blocked: 'Not run', declined: 'Declined', cancelled: 'Cancelled' } as const;

  return (
    <section className="agent-workspace" aria-label="Agent workspace">
      <div className="agent-workspace-heading">
        <span className="agent-mark" aria-hidden="true">A</span>
        <div>
          <strong>Agila Agent</strong>
          <span>{repository ? `${repository.name} · ${repository.branch}` : 'No repository selected'}</span>
        </div>
      </div>

      {!repository && !result ? (
        <div className="agent-empty">
          <h2>Start with a repository</h2>
          <p>Choose a local Git repository above. Agila works in an isolated branch and only reads files from that repository.</p>
          <p>Relevant code and approved check output may be sent to your configured model provider. Project checks require your approval. Applying locally is separate from publishing or merging on GitHub.</p>
        </div>
      ) : null}

      {repository && !result && !busy && (
        <div className="agent-repo-card">
          <strong>{repository.name}</strong>
          <code title={repository.path}>{repository.path}</code>
          <p>Agent changes stay in a separate Git worktree until you review them and choose whether to apply locally or publish them to GitHub.</p>
        </div>
      )}

      {busy && (
        <div className="agent-progress" role="status" aria-live="polite">
          <span className="agent-spinner" aria-hidden="true" />
          <span>{status || 'Working in the isolated repository…'}</span>
        </div>
      )}

      {error && <div className="error agent-error" role="alert">{error}</div>}
      {result && (
        <div className="agent-result">
          <div className="agent-task-label">Task</div>
          <p className="agent-task">{result.task}</p>
          <div className="agent-branch">{result.readOnlySnapshot ? 'Read-only checkout' : 'Branch'} <code>{result.branch}</code> · {result.repositoryName}</div>
          <p className="agent-worktree-note">
            {result.readOnlySnapshot
              ? 'This is a read-only inspection of your current checkout, including uncommitted local edits. The Agent cannot write files or run project scripts here.'
              : result.appliedLocally
                ? 'Changes are now applied to your selected checkout as unstaged local edits; this isolated worktree remains separate.'
                : result.changedFiles.length
                ? 'The files listed below are present in this isolated worktree; the selected checkout stays unchanged until you apply them locally. A PR is a separate GitHub workflow and does not update this checkout.'
                : 'No file changes are verified in this isolated worktree; the original repository stays unchanged.'}
          </p>
          {result.appliedLocally && <p className="agent-applied-note" role="status">Applied locally. Nothing was committed or pushed.</p>}
          {result.error && <div className="error agent-error" role="alert">{result.error}</div>}
          {result.verificationWarning && <p className="agent-verification-warning" role="status">{result.verificationWarning}</p>}
          <div className="agent-changes">
            <strong>{result.changedFiles.length} {result.changedFiles.length === 1 ? 'file' : 'files'} changed</strong>
            {result.changedFiles.length > 0 && (
              <ul>{result.changedFiles.map(file => <li key={file}><code>{file}</code></li>)}</ul>
            )}
          </div>
          {result.diff ? (
            <details className="agent-diff">
              <summary>Review diff</summary>
              <pre>{result.diff}</pre>
            </details>
          ) : (
            <p className="agent-no-diff">{result.readOnlySnapshot
              ? 'Read-only inspection: file changes and project scripts are disabled.'
              : 'No file changes yet. You can refine the task or discard this workspace.'}</p>
          )}
          <div className="agent-checks">
            <strong>Project checks</strong>
            {result.checks.length > 0 ? result.checks.map((check, index) => (
              <details className={'agent-check is-' + check.status} key={`${check.script}-${index}`}>
                <summary>
                  <span>{checkLabels[check.status]}</span>
                  <code>npm run {check.script}</code>
                </summary>
                <pre>{check.output || 'No output.'}</pre>
              </details>
            )) : <p>No project checks were run.</p>}
          </div>
          {result.pullRequest && (
            <div className="agent-pr-card" role="status">
              <span>{result.merged ? `PR #${result.pullRequest.number} merged` : `PR #${result.pullRequest.number} is open`}</span>
              <a href={result.pullRequest.url} target="_blank" rel="noreferrer">Open pull request ↗</a>
            </div>
          )}
          <div className="agent-actions">
            {!result.readOnlySnapshot && !result.pullRequest && !result.appliedLocally && result.changedFiles.length > 0 && (
              <button type="button" className="primary" disabled={busy} onClick={onApplyLocally}>Apply changes locally</button>
            )}
            {!result.readOnlySnapshot && !result.pullRequest && !result.appliedLocally && result.changedFiles.length > 0 && (
              <button type="button" className="secondary" disabled={busy} onClick={onCreatePullRequest}>Create PR</button>
            )}
            {result.pullRequest && !result.merged && (
              <button type="button" className="primary" disabled={busy} onClick={onMergePullRequest}>Merge PR #{result.pullRequest.number}</button>
            )}
            <button type="button" className="secondary" disabled={busy}
              title={result.readOnlySnapshot
                ? 'Close the inspection; the selected checkout and local edits stay untouched.'
                : 'Remove the isolated Agent worktree and local branch; the original repository is not deleted'}
              onClick={onDiscard}>
              {result.readOnlySnapshot ? 'Close inspection' : 'Discard local workspace'}
            </button>
          </div>
          <p className="agent-discard-help">{result.readOnlySnapshot
            ? 'Closing this read-only inspection keeps the conversation for reference and leaves your checkout and local edits untouched.'
            : 'Discarding removes only this isolated worktree and its local branch; applied changes in your selected checkout are kept. An open pull request stays on GitHub. Use Switch in the composer to choose another repository.'}</p>
          {result.pullRequest && !result.merged && <p className="agent-caution">Review the pull request and its checks before merging. Discarding here only removes the local workspace; the open PR stays on GitHub.</p>}
        </div>
      )}
    </section>
  );
}
