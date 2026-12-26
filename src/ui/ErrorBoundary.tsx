import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Arcane Foundry ErrorBoundary caught error:', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="fixed inset-0 flex items-center justify-center p-6 bg-[#16202e] text-[#f4efe6]"
        >
          <div className="max-w-md w-full bg-[#1e2c3e] border border-[#c29a57]/40 rounded-lg p-6 text-center shadow-2xl">
            <h1 className="font-display text-2xl text-[#f4efe6] mb-2">Unable to Start Scene</h1>
            <p className="text-sm text-[#c8d1dc] mb-6 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-6 py-2.5 rounded-md bg-[#c29a57] text-[#141c27] font-semibold text-sm hover:bg-[#d1ab68] transition-colors cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
