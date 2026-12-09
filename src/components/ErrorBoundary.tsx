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
        <div className="flex min-h-screen items-center justify-center bg-[#F6F5F2] p-6 text-[#1C1B18] dark:bg-[#141413] dark:text-[#F4F4F0]">
          <div className="w-full max-w-md rounded-2xl border border-[#E5E2DC] bg-white p-6 shadow-sm dark:border-[#32322E] dark:bg-[#20201E]">
            <div className="flex items-center gap-3 text-[#9C3B22] dark:text-[#E07A5F]">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h2 className="font-display text-base font-semibold">
                Error de Conexión o Permisos
              </h2>
            </div>
            <p className="mt-3 break-words font-mono text-xs text-[#64615A] dark:text-[#A3A199]">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#1C1B18] px-4 py-2 text-sm font-medium text-[#F6F5F2] hover:bg-[#33312C] dark:bg-[#F4F4F0] dark:text-[#141413]"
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
