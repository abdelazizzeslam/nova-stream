import React, { useEffect, useRef } from 'react';
import { Clock, Globe, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { CinevaMark } from './CinevaLogo';

export const AccessBlockedModal: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const deviceId = useAppStore((s) => s.deviceId);
  const deviceAccess = useAppStore((s) => s.deviceAccess);
  const checkDeviceAccess = useAppStore((s) => s.checkDeviceAccess);
  const t = getTranslator(lang);
  const retryBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (deviceAccess.allowed) return;
    const timer = window.setTimeout(() => {
      retryBtnRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [deviceAccess.allowed]);

  if (deviceAccess.allowed) return null;

  const isExpired =
    deviceAccess.status === 'active' &&
    Boolean(deviceAccess.expires_at) &&
    new Date(deviceAccess.expires_at!).getTime() <= Date.now();

  const title =
    deviceAccess.status === 'blocked'
      ? t.blockedTitleSuspended
      : deviceAccess.status === 'pending'
        ? t.blockedTitlePending
        : isExpired
          ? t.blockedTitleExpired
          : t.blockedTitleSuspended;

  const desc =
    deviceAccess.status === 'blocked'
      ? t.blockedDescSuspended
      : deviceAccess.status === 'pending'
        ? t.blockedDescPending
        : isExpired
          ? t.blockedDescExpired
          : t.blockedDescSuspended;

  return (
    <div
      data-focus-scope="modal"
      data-testid="access-blocked-modal"
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[120] bg-[#070B14] text-white flex items-center justify-center p-4 sm:p-8 overflow-y-auto"
    >
      <div className="w-full max-w-xl bg-[#0F172A] border border-[#2A3B5C] rounded-3xl p-6 sm:p-8 space-y-6 text-center shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CinevaMark className="w-10 h-10 shrink-0" />
            <span className="text-lg font-extrabold tracking-wider text-white">{t.appName}</span>
          </div>
          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            onClick={() => setLanguage(lang === 'ar' ? 'en' : 'ar')}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] text-xs font-bold text-[#67E8F9]"
          >
            <Globe className="w-4 h-4" />
            <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
          </button>
        </div>

        <div className="w-16 h-16 mx-auto rounded-2xl bg-[#4C0519] border border-[#F43F5E] flex items-center justify-center text-[#FDA4AF]">
          {deviceAccess.status === 'pending' || isExpired ? (
            <Clock className="w-8 h-8 text-[#FDE68A]" />
          ) : (
            <ShieldAlert className="w-8 h-8" />
          )}
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">{title}</h1>
          <p className="text-sm sm:text-base text-[#CBD5E1] leading-relaxed">{desc}</p>
        </div>

        <div className="bg-[#0B1221] border-2 border-[#06B6D4] rounded-2xl p-4 space-y-1.5">
          <div className="text-xs font-bold uppercase tracking-wider text-[#67E8F9]">
            {t.deviceIdLabel}
          </div>
          <div
            dir="ltr"
            data-testid="blocked-device-id"
            className="text-2xl sm:text-3xl font-mono font-extrabold tracking-widest text-white select-all"
          >
            {deviceId}
          </div>
        </div>

        {deviceAccess.support_contact && (
          <div
            data-testid="blocked-support-contact"
            className="bg-[#162033] border border-[#2A3B5C] rounded-2xl px-4 py-3 text-sm text-[#E2E8F0]"
          >
            <span className="font-bold text-[#67E8F9]">{t.supportContactLabel}: </span>
            <span dir="auto" className="font-semibold text-white">
              {deviceAccess.support_contact}
            </span>
          </div>
        )}

        <button
          ref={retryBtnRef}
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-testid="btn-check-activation"
          disabled={deviceAccess.checking}
          onClick={() => void checkDeviceAccess()}
          className="w-full py-4 px-6 rounded-2xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] font-extrabold text-base inline-flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {deviceAccess.checking ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <RefreshCw className="w-5 h-5" />
          )}
          <span>{deviceAccess.checking ? t.checkingActivation : t.checkActivationBtn}</span>
        </button>
      </div>
    </div>
  );
};
