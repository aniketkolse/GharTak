import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('GharTak ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="gt-page min-h-screen flex items-center justify-center p-6">
          <div className="gt-card max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3 gt-text-danger">
              <AlertTriangle className="w-6 h-6 shrink-0" aria-hidden="true" />
              <h1 className="text-lg font-bold">Something went wrong</h1>
            </div>
            <p className="text-sm gt-text-secondary break-words">{this.state.message}</p>
            <button
              type="button"
              className="gt-btn gt-btn-pink w-full"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              Reload GharTak
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
