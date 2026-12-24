import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Ocurrió un error inesperado en la aplicación.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6 text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F1F5F9]">
          <div className="w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm dark:border-[#1F2937] dark:bg-[#111827]">
            <div className="flex items-center gap-3 text-[#B91C1C] dark:text-[#EF4444]">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h2 className="font-display text-base font-semibold">
                Error de Conexión o Permisos
              </h2>
            </div>
            <p className="mt-3 break-words font-mono text-xs text-[#64748B] dark:text-[#94A3B8]">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-sm font-medium text-[#F8FAFC] hover:bg-[#1E293B] dark:bg-[#F1F5F9] dark:text-[#0B1120]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reintentar</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
