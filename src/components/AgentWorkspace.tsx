import type { AgentChangedFile, AgentRepository, AgentTaskResult } from '../../shared/protocol';

const fileStatusLabels: Record<AgentChangedFile['status'], string> = {
  added: 'Added', modified: 'Modified', deleted: 'Deleted', renamed: 'Renamed',
};

export function AgentWorkspace(props: {
  repository: AgentRepository | null;
  result: AgentTaskResult | null;
  busy: boolean;
  status: string;
  error: string;
  onApplyLocally: () => void;
  onRevertFile: (path: string) => void;
  onRefreshPullRequest: () => void;
  onCreatePullRequest: () => void;
  onMergePullRequest: () => void;
  onDiscard: () => void;
}) {
  const {
    repository, result, busy, status, error,
    onApplyLocally, onRevertFile, onRefreshPullRequest, onCreatePullRequest, onMergePullRequest, onDiscard,
  } = props;
  const checkLabels = { passed: 'Passed', failed: 'Failed', blocked: 'Not run', declined: 'Declined', cancelled: 'Cancelled' } as const;
  // Reverting edits the isolated worktree, so it is only meaningful before applying or publishing.
  const canRevert = Boolean(result) && !result?.readOnlySnapshot && !result?.appliedLocally && !result?.pullRequest;
  const mergeBlocked = Boolean(result?.pullRequest) && (
    result?.pullRequest?.state === 'CLOSED'
    || result?.pullRequest?.mergeable === 'CONFLICTING'
    || Boolean(result?.pullRequest?.checks?.failed)
  );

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
          <p>Choose a local Git repository in the composer below. Agila works in an isolated branch and only reads files from that repository.</p>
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
          <div className="agent-actions">
            {!result.readOnlySnapshot && !result.pullRequest && !result.appliedLocally && result.changedFiles.length > 0 && (
              <button type="button" className="primary" disabled={busy} onClick={onApplyLocally}>Apply changes locally</button>
            )}
            {!result.readOnlySnapshot && !result.pullRequest && !result.appliedLocally && result.changedFiles.length > 0 && (
              <button type="button" className="secondary" disabled={busy} onClick={onCreatePullRequest}>Create PR</button>
            )}
            {result.pullRequest && !result.merged && (
              <button
                type="button" className="primary" disabled={busy || mergeBlocked} onClick={onMergePullRequest}
                title={mergeBlocked
                  ? 'GitHub reports this pull request is closed, has conflicts, or has failing checks. Resolve it on GitHub first.'
                  : 'Merge this pull request on GitHub after re-checking its state.'}
              >Merge PR #{result.pullRequest.number}</button>
            )}
            <button type="button" className="secondary" disabled={busy}
              title={result.readOnlySnapshot
                ? 'Close the inspection; the selected checkout and local edits stay untouched.'
                : 'Remove the isolated Agent worktree and local branch; the original repository is not deleted'}
              onClick={onDiscard}>
              {result.readOnlySnapshot ? 'Close inspection' : 'Discard local workspace'}
            </button>
          </div>
          <div className="agent-changes">
            <strong>{result.files.length} {result.files.length === 1 ? 'file' : 'files'} changed</strong>
            {result.files.length > 0 && (
              <ul className="agent-file-list">
                {result.files.map(file => (
                  <li className="agent-file" key={file.path}>
                    <details>
                      <summary>
                        <span className={`agent-file-status is-${file.status}`}>{fileStatusLabels[file.status]}</span>
                        <code title={file.from ? `${file.from} → ${file.path}` : file.path}>
                          {file.from ? `${file.from} → ${file.path}` : file.path}
                        </code>
                        <span className="agent-file-counts" aria-label={`${file.additions} added, ${file.deletions} removed`}>
                          <span className="added">+{file.additions}</span>
                          <span className="removed">−{file.deletions}</span>
                        </span>
                      </summary>
                      {file.diff
                        ? <pre>{file.diff}</pre>
                        : <p className="agent-file-empty">No text diff for this file (binary or unchanged content).</p>}
                      {canRevert && (
                        <button type="button" className="secondary agent-file-revert" disabled={busy} onClick={() => onRevertFile(file.path)}>
                          Revert this file
                        </button>
                      )}
                    </details>
                  </li>
                ))}
              </ul>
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
          <p className="agent-diff-help">
            {result.readOnlySnapshot
              ? ''
              : canRevert
                ? 'Each file shows its own diff. Reverting restores that file in the isolated worktree from the commit this workspace started at; your checkout is never touched.'
                : 'Per-file diffs stay available for review after applying or publishing; reverting is disabled once the change has left this worktree.'}
          </p>
          <div className="agent-checks">
            <strong>Project checks</strong>
            {result.checks.length > 0 ? result.checks.map((check, index) => (
              <details className={'agent-check is-' + check.status} key={`${check.script}-${index}`}>
                <summary>
                  <span>{checkLabels[check.status]}</span>
                  <code>{check.command}</code>
                </summary>
                <pre>{check.output || 'No output.'}</pre>
              </details>
            )) : <p>No project checks were run.</p>}
          </div>
          {result.pullRequest && (
            <div className="agent-pr-card" role="status">
              <span>
                {result.merged || result.pullRequest.state === 'MERGED'
                  ? `PR #${result.pullRequest.number} merged`
                  : result.pullRequest.state === 'CLOSED'
                    ? `PR #${result.pullRequest.number} closed`
                    : `PR #${result.pullRequest.number} is open`}
                {result.pullRequest.mergeable === 'CONFLICTING' ? ' · merge conflicts' : ''}
                {result.pullRequest.mergeable === 'MERGEABLE' ? ' · mergeable' : ''}
                {result.pullRequest.checks
                  ? ` · checks: ${result.pullRequest.checks.passed} passed, ${result.pullRequest.checks.failed} failed, ${result.pullRequest.checks.pending} pending`
                  : ''}
              </span>
              <span className="agent-pr-actions">
                <a href={result.pullRequest.url} target="_blank" rel="noreferrer">Open pull request ↗</a>
                {!result.merged && (
                  <button type="button" className="secondary" disabled={busy} onClick={onRefreshPullRequest}>Refresh status</button>
                )}
              </span>
            </div>
          )}
          <p className="agent-discard-help">{result.readOnlySnapshot
            ? 'Closing this read-only inspection keeps the conversation for reference and leaves your checkout and local edits untouched.'
            : 'Discarding removes only this isolated worktree and its local branch; applied changes in your selected checkout are kept. An open pull request stays on GitHub. Use Switch in the composer to choose another repository.'}</p>
          {result.pullRequest && !result.merged && <p className="agent-caution">Review the pull request and its checks before merging. Discarding here only removes the local workspace; the open PR stays on GitHub.</p>}
        </div>
      )}
    </section>
  );
}
