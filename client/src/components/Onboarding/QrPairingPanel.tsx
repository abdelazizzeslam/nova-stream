import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertCircle, CheckCircle2, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import {
  ackPairingSession,
  createPairingSession,
  getNetworkInfo,
  getPairingStatus,
} from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { isDirectStandaloneApp } from '../../utils/platform';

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
  const pairingBase = (pairingServerUrl || customProxyBase || '').trim().replace(/\/+$/, '');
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
    return (
      <div
        data-testid="qr-standalone-notice"
        className="glass-card rounded-3xl p-6 flex flex-col items-center text-center space-y-4 border border-emerald-500/25"
      >
        <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <h3 className="font-bold text-base text-white">{t.qrStandaloneTitle}</h3>
        <p className="text-xs text-slate-300 leading-relaxed max-w-xs">{t.qrStandaloneDesc}</p>
      </div>
    );
  }

  return (
    <div className="glass-card rounded-3xl p-6 flex flex-col items-center text-center space-y-4">
      <div className="flex items-center gap-2 text-cyan-400">
        <Smartphone className="w-5 h-5" />
        <h3 className="font-bold text-base">{t.qrLoginTitle}</h3>
      </div>

      <p className="text-xs text-slate-400 leading-relaxed max-w-xs">{t.qrLoginSubtitle}</p>

      {status === 'received' ? (
        <div
          data-testid="qr-received-badge"
          className="w-full rounded-2xl bg-emerald-500/15 border border-emerald-500/40 p-4 space-y-3"
        >
          <CheckCircle2 className="w-9 h-9 text-emerald-400 mx-auto" />
          <p className="text-sm font-bold text-emerald-200 leading-relaxed">
            {t.qrReceivedSuccess}
          </p>
          <button
            type="button"
            data-focusable="true"
            data-testid="btn-qr-new-code"
            onClick={() => void initSession()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white border border-white/15"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t.qrNewCode}</span>
          </button>
        </div>
      ) : (
        <>
          <div className="p-3.5 rounded-2xl bg-white shadow-lg">
            {lanUrl && status === 'pending' ? (
              <QRCodeSVG value={lanUrl} size={156} level="M" />
            ) : (
              <div className="w-[156px] h-[156px] flex items-center justify-center bg-slate-100 text-slate-600 text-xs font-semibold rounded-xl px-2">
                <span>{status === 'expired' ? t.qrExpired : '...'}</span>
              </div>
            )}
          </div>

          {pairError && (
            <div
              role="alert"
              data-testid="qr-login-error"
              className="w-full rounded-xl bg-rose-500/15 border border-rose-500/40 p-2.5 text-xs text-rose-200 flex items-start gap-2 text-start"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{pairError}</span>
            </div>
          )}

          {code && (
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                {t.qrCodeLabel}
              </div>
              <div
                dir="ltr"
                data-testid="pairing-code"
                className="text-2xl font-extrabold tracking-[0.3em] text-cyan-300 bg-slate-900/90 border border-cyan-500/30 rounded-xl px-4 py-1.5"
              >
                {code}
              </div>
            </div>
          )}

          {lanUrl && (
            <div
              dir="ltr"
              className="text-[11px] text-slate-400 break-all max-w-[260px] bg-black/25 rounded-lg px-2.5 py-1.5 border border-white/5"
            >
              {lanUrl}
            </div>
          )}

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>{status === 'expired' ? t.qrExpired : t.qrWaiting}</span>
            <button
              type="button"
              data-focusable="true"
              onClick={() => void initSession()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-cyan-300 border border-white/10"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t.qrRefresh}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};
