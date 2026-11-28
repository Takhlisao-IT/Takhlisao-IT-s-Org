import { Component, type ErrorInfo, type ReactNode } from 'react';
import { OfficialLogo } from './OfficialLogo';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    let message = error.message;
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed.error) {
        message = `${parsed.error} (${parsed.operationType ?? 'operation'} @ ${parsed.path ?? 'firestore'})`;
      }
    } catch {
      // plain error string
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
            <div className="flex justify-center">
              <OfficialLogo size="lg" />
            </div>
            <h1 className="text-lg font-bold text-[#0F294A]">เกิดข้อผิดพลาดในการเชื่อมต่อข้อมูล</h1>
            <p className="text-sm text-slate-600 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-[#0F294A] text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              โหลดหน้าใหม่
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
