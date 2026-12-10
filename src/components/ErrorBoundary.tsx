import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportError } from '@/lib/monitoring';

interface Props { children: ReactNode; resetKey?: string }
interface State { error: Error | null; key?: string }

/** Catches a crash in one screen so the rest of the app keeps working. Saved records are not affected. */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    // Moving to another screen clears the error.
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(error, { componentStack: info.componentStack ?? '' });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card p-6 max-w-lg mx-auto mt-8 text-center space-y-3">
        <p className="text-sm font-semibold text-slate-900">This page ran into a problem</p>
        <p className="text-sm text-slate-600">Your saved records are safe. Reload the page to continue; anything not yet saved on this screen may need to be entered again.</p>
        <div className="flex justify-center gap-2">
          <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
          <button className="btn btn-secondary" onClick={() => this.setState({ error: null })}>Try again</button>
        </div>
      </div>
    );
  }
}
