import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { getTranslator } from '../../i18n/translations';
import { useAppStore } from '../../store/useAppStore';
import { useBackHandler } from '../../hooks/useSpatialNavigation';

interface PinModalProps {
  mode: 'verify' | 'set';
  onSuccess: (pin: string) => void;
  onCancel: () => void;
}

export const PinModal: React.FC<PinModalProps> = ({ mode, onSuccess, onCancel }) => {
  const lang = useAppStore((s) => s.language);
  const parentalPin = useAppStore((s) => s.parentalPin);
  const t = getTranslator(lang);

  useBackHandler(true, onCancel);

  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const submit = (candidate: string) => {
    if (candidate.length !== 4) return;
    if (mode === 'set') {
      onSuccess(candidate);
      return;
    }
    if (candidate === parentalPin) {
      onSuccess(candidate);
    } else {
      setError(t.wrongPin);
      setPin('');
    }
  };

  const handleDigit = (d: string) => {
    if (pin.length >= 4) return;
    const next = pin + d;
    setError('');
    setPin(next);
    if (next.length === 4) {
      submit(next);
    }
  };

  return (
    <div
      data-focus-scope="modal"
      className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="glass-card-elevated rounded-3xl max-w-sm w-full p-6 space-y-5 shadow-glass">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-cyan-400">
            <Lock className="w-5 h-5" />
            <h2 className="text-lg font-bold">{t.parentalPinTitle}</h2>
          </div>
          <button
            type="button"
            data-focusable="true"
            onClick={onCancel}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-300">
          {mode === 'set' ? t.setPinPrompt : t.enterPinPrompt}
        </p>

        <div className="flex justify-center gap-3 py-2" dir="ltr">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className={`w-12 h-14 rounded-xl border flex items-center justify-center text-2xl font-bold ${
                pin[idx]
                  ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                  : 'border-white/15 bg-slate-900/70 text-slate-500'
              }`}
            >
              {pin[idx] ? '•' : ''}
            </div>
          ))}
        </div>

        {error && <p className="text-center text-sm text-rose-400 font-medium">{error}</p>}

        <div className="grid grid-cols-3 gap-2.5" dir="ltr">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '←'].map((key) => (
            <button
              key={key}
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-auto-focus={key === '1' ? 'true' : undefined}
              onClick={() => {
                if (key === 'C') {
                  setPin('');
                  setError('');
                } else if (key === '←') {
                  setPin((p) => p.slice(0, -1));
                } else {
                  handleDigit(key);
                }
              }}
              className="py-3 rounded-xl bg-white/5 hover:bg-cyan-500/20 border border-white/10 text-lg font-bold text-slate-100"
            >
              {key}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
