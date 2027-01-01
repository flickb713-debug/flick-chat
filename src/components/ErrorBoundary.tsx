import React from 'react';
import { RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; label?: string },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error(`[ErrorBoundary:${this.props.label || 'app'}]`, error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[200px] w-full flex-col items-center justify-center gap-3 rounded-2xl border border-white/12 bg-[#0D0D10] p-6 text-center text-white">
          <p className="text-sm font-semibold">
            {this.props.label ? `${this.props.label} encountered an issue` : 'Something went wrong'}
          </p>
          <p className="max-w-md text-xs text-neutral-400">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-bold text-black hover:bg-neutral-200 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Try Again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
