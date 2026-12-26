import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && typeof parsed.error === 'string') {
        readable = parsed.error;
      }
    } catch {
      // Keep original message
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error) {
    console.error('Uncaught application error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#f6f6f3] text-[#141413] flex items-center justify-center px-6 py-16">
          <div className="max-w-md w-full bg-white border border-[#e5e5e0] rounded-2xl p-8">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#141413]">
              Something interrupted this page
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#5c5c57]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 px-4 py-2 text-sm font-medium text-white bg-[#141413] rounded-lg hover:bg-[#2a2a28] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
