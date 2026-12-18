import React, { useEffect, useRef } from 'react';
import { LogOut, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { exitWebOsApp } from '../../utils/platform';

interface ExitConfirmModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm?: () => void;
}

export const ExitConfirmModal: React.FC<ExitConfirmModalProps> = ({
  open,
  onCancel,
  onConfirm,
}) => {
  const lang = useAppStore((s) => s.language);
  const t = getTranslator(lang);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  const handleConfirmExit = () => {
    onConfirm?.();
    onCancel();
    exitWebOsApp();
  };

  return (
    <div
      data-focus-scope="modal"
      data-testid="exit-confirm-modal"
      className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-[#0F172A] border border-[#2A3B5C] rounded-3xl p-6 sm:p-7 space-y-6 text-center shadow-2xl">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#162033] border border-[#2A3B5C] flex items-center justify-center text-[#22D3EE]">
          <LogOut className="w-7 h-7" />
        </div>

        <div className="space-y-2">
          <h2 className="text-xl sm:text-2xl font-extrabold text-white">{t.exitConfirmTitle}</h2>
          <p className="text-sm text-[#CBD5E1]">{t.exitConfirmSubtitle}</p>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            ref={cancelBtnRef}
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-auto-focus="true"
            data-testid="btn-exit-cancel"
            onClick={onCancel}
            className="py-3.5 px-4 rounded-2xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-base font-bold text-white inline-flex items-center justify-center gap-2"
          >
            <X className="w-4 h-4" />
            <span>{t.cancel}</span>
          </button>

          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-testid="btn-exit-confirm"
            onClick={handleConfirmExit}
            className="py-3.5 px-4 rounded-2xl bg-[#E11D48] hover:bg-[#F43F5E] border border-[#FB7185] text-base font-bold text-white inline-flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            <span>{t.exitConfirmYes}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
