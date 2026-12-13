import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';

export const ToastContainer: React.FC = () => {
  const toasts = useAppStore((s) => s.toasts);
  const removeToast = useAppStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-5 end-5 z-[120] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      {toasts.map((toast) => {
        const toneStyles = {
          info: 'border-cyan-500/40 text-cyan-100',
          success: 'border-emerald-500/40 text-emerald-100',
          warning: 'border-amber-500/40 text-amber-100',
          error: 'border-rose-500/40 text-rose-100',
        }[toast.tone];

        const Icon = {
          info: Info,
          success: CheckCircle2,
          warning: AlertTriangle,
          error: XCircle,
        }[toast.tone];

        return (
          <div
            key={toast.id}
            className={`glass-card-elevated pointer-events-auto rounded-xl px-4 py-3 flex items-center gap-3 shadow-glass border ${toneStyles}`}
          >
            <Icon className="w-5 h-5 shrink-0" />
            <span className="text-sm font-medium flex-1">{toast.text}</span>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              className="text-slate-400 hover:text-white p-1"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
