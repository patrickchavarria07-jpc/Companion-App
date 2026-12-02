import { useEffect, useRef, useState, type ReactNode } from 'react';

type CopyStatus = 'idle' | 'copying' | 'copied' | 'error';

/** A separate toolbar keeps Copy visible while long code/prompt lines scroll. */
export function CodeBlock({ text, language, children }: { text: string; language?: string; children: ReactNode }) {
  const [status, setStatus] = useState<CopyStatus>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef({ id: 0 });

  useEffect(() => {
    const lifecycle = request.current;
    setStatus('idle');
    return () => {
      lifecycle.id++;
      clearTimeout(timer.current);
    };
  }, [text]);

  async function copy() {
    const id = ++request.current.id;
    clearTimeout(timer.current);
    setStatus('copying');
    try {
      // Use the native desktop bridge, not the permission-restricted browser clipboard API.
      await window.buddy.writeClipboard(text);
      if (id !== request.current.id) return;
      setStatus('copied');
      timer.current = setTimeout(() => setStatus('idle'), 1500);
    } catch {
      if (id === request.current.id) setStatus('error');
    }
  }

  return (
    <div className="code-block">
      <div className="code-block-toolbar">
        <span className="code-language" title={language || 'Text'}>{language || 'Text'}</span>
        <button
          type="button" className="code-copy" aria-label="Copy code block" title="Copy only this block"
          disabled={status === 'copying'} onClick={() => void copy()}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4H4v12h4" />
          </svg>
          {status === 'copied' ? 'Copied' : status === 'copying' ? 'Copying…' : 'Copy'}
        </button>
      </div>
      <pre>{children}</pre>
      <span className="sr-only" role="status">{status === 'copied' ? 'Block copied to clipboard.' : ''}</span>
      {status === 'error' && <div className="code-copy-error" role="alert">Could not copy this block. Try Copy again.</div>}
    </div>
  );
}
