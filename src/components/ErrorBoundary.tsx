import { Component, type ErrorInfo, type ReactNode } from 'react';
import { appName } from '../../shared/protocol';

type ErrorBoundaryProps = { children: ReactNode };
type ErrorBoundaryState = { error: Error | null };

/**
 * Wraps the renderer so a single bad message render (malformed Markdown, a thrown render in any
 * row) shows a recoverable error instead of white-screening the whole widget. The only recovery is
 * a reload, which is the same reset the main process already offers for a crashed session.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    // Surface the failure to the console with the component stack for debugging.
    console.error(`${appName}: an error broke the panel`, error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="error-boundary" role="alert">
        <strong>{appName} hit a rendering error.</strong>
        <p>Your conversation is still saved. Reload the app to recover.</p>
        <pre>{error.message}</pre>
        <button type="button" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
