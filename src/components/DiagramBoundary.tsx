import { Component, type ReactNode } from 'react';

/** A last resort for unexpected renderer errors; input validation remains mandatory. */
export class DiagramBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) {
    if (import.meta.env.DEV) console.warn('Diagram renderer failed:', error.message);
  }
  render() {
    return this.state.failed ? <div className="diagram-error" role="status">Could not render this diagram.</div> : this.props.children;
  }
}
