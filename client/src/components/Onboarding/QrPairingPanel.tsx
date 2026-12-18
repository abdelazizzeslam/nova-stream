import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertCircle, CheckCircle2, RefreshCw, Smartphone } from 'lucide-react';
import {
  ackPairingSession,
  createPairingSession,
  getNetworkInfo,
  getPairingStatus,
} from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { isDirectStandaloneApp, resolveEffectiveProxyBase } from '../../utils/platform';

export type PairingReceivedPayload =
  | {
      type: 'xtream';
      name?: string;
      serverUrl: string;
      username: string;
      password: string;
    }
  | {
      type: 'm3u';
      name?: string;
      m3uUrl: string;
    };

interface QrPairingPanelProps {
  onCredentialsReceived?: (payload: PairingReceivedPayload) => void;
}

export const QrPairingPanel: React.FC<QrPairingPanelProps> = ({ onCredentialsReceived }) => {
  const lang = useAppStore((s) => s.language);
  const customProxyBase = useAppStore((s) => s.customProxyBase);
  const pairingServerUrl = useAppStore((s) => s.pairingServerUrl);
  const addToast = useAppStore((s) => s.addToast);
  const t = getTranslator(lang);

  const standaloneApp = isDirectStandaloneApp();
  const pairingBase = resolveEffectiveProxyBase(pairingServerUrl || customProxyBase);
  const standaloneNoPairing = standaloneApp && !pairingBase;

  const [code, setCode] = useState<string>('');
  const [lanUrl, setLanUrl] = useState<string>('');
  const [status, setStatus] = useState<
    'loading' | 'pending' | 'received' | 'expired' | 'error'
  >('loading');
  const [pairError, setPairError] = useState<string>('');

  const inFlightRef = useRef(false);
  const handledCodeRef = useRef<string>('');
  const callbackRef = useRef(onCredentialsReceived);
  callbackRef.current = onCredentialsReceived;

  const initSession = useCallback(async () => {
    if (standaloneNoPairing) return;
    setStatus('loading');
    setPairError('');
    handledCodeRef.current = '';
    inFlightRef.current = false;
    try {
      const [session, net] = await Promise.all([
        createPairingSession(pairingBase),
        getNetworkInfo(pairingBase).catch(() => ({ lanIps: [], port: 7860 })),
      ]);
      setCode(session.code);

      let originHost = pairingBase;
      if (!originHost) {
        originHost =
          window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
            ? net.lanIps[0]
              ? `${window.location.protocol}//${net.lanIps[0]}:${window.location.port || net.port}`
              : window.location.origin
            : window.location.origin;
      }

      setLanUrl(`${originHost}/#/pair/${session.code}`);
      setStatus('pending');
    } catch {
      setStatus('error');
    }
  }, [pairingBase, standaloneNoPairing]);

  useEffect(() => {
    if (!standaloneNoPairing) {
      void initSession();
    }
  }, [initSession, standaloneNoPairing]);

  useEffect(() => {
    if (standaloneNoPairing || status !== 'pending' || !code) return;
    let cancelled = false;

    const pollOnce = async () => {
      if (cancelled || inFlightRef.current || handledCodeRef.current === code) return;
      inFlightRef.current = true;
      try {
        const res = await getPairingStatus(code, pairingBase);
        if (cancelled) return;
        if (res.status === 'expired' || res.status === 'not_found') {
          setStatus('expired');
          return;
        }
        if (res.status === 'completed' && res.payload) {
          handledCodeRef.current = code;
          const receivedPayload = res.payload;
          await ackPairingSession(code, pairingBase).catch(() => {});
          if (cancelled) return;
          setStatus('received');
          setPairError('');
          addToast(t.qrReceivedSuccess, 'success');
          callbackRef.current?.(receivedPayload);
        }
      } catch {
        // transient polling error, wait for next tick
      } finally {
        inFlightRef.current = false;
      }
    };

    const timer = window.setInterval(() => {
      void pollOnce();
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [standaloneNoPairing, status, code, pairingBase, addToast, t]);

  if (standaloneNoPairing) {
    return null;
  }

  return (
    <div className="bg-[#0B1221]/90 border border-[#2A3B5C] rounded-2xl p-3.5 sm:p-4 flex flex-row items-center tv-row-gap-md">
      {status === 'received' ? (
        <div
          data-testid="qr-received-badge"
          className="w-full rounded-xl bg-emerald-500/15 border border-emerald-500/40 p-3 flex flex-row items-center justify-between tv-row-gap-sm"
        >
          <div className="flex flex-row items-center tv-row-gap-sm min-w-0">
            <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
            <p className="text-xs sm:text-sm font-bold text-emerald-200 leading-snug">
              {t.qrReceivedSuccess}
            </p>
          </div>
          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-testid="btn-qr-new-code"
            onClick={() => void initSession()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#162033] hover:bg-[#1E293B] text-xs font-bold text-white border border-[#2A3B5C] shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t.qrNewCode}</span>
          </button>
        </div>
      ) : (
        <>
          <div className="p-2.5 rounded-xl bg-white shadow-lg shrink-0">
            {lanUrl && status === 'pending' ? (
              <QRCodeSVG value={lanUrl} size={108} level="M" />
            ) : (
              <div className="w-[108px] h-[108px] flex items-center justify-center bg-slate-100 text-slate-600 text-xs font-semibold rounded-lg px-2 text-center">
                <span>{status === 'expired' ? t.qrExpired : '...'}</span>
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-1.5 text-start">
            <div className="flex flex-row items-center tv-row-gap-sm text-[#22D3EE]">
              <Smartphone className="w-4 h-4 shrink-0" />
              <h3 className="font-extrabold text-sm text-white truncate">{t.qrLoginTitle}</h3>
            </div>

            <p className="text-[11px] sm:text-xs text-[#CBD5E1] leading-snug line-clamp-2">
              {t.qrLoginSubtitle}
            </p>

            {pairError && (
              <div
                role="alert"
                data-testid="qr-login-error"
                className="rounded-lg bg-rose-500/15 border border-rose-500/40 px-2 py-1 text-[11px] text-rose-200 flex items-center gap-1.5"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                <span className="truncate">{pairError}</span>
              </div>
            )}

            <div className="flex flex-row flex-wrap items-center tv-row-gap-sm pt-0.5">
              {code && (
                <div
                  dir="ltr"
                  data-testid="pairing-code"
                  className="text-base sm:text-lg font-mono font-extrabold tracking-[0.22em] text-[#67E8F9] bg-[#070B14] border border-[#06B6D4]/50 rounded-xl px-3 py-1"
                >
                  {code}
                </div>
              )}

              <button
                type="button"
                tabIndex={0}
                data-focusable="true"
                onClick={() => void initSession()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] text-xs font-bold text-[#67E8F9] border border-[#2A3B5C]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t.qrRefresh}</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
