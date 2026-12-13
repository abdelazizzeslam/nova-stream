import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertCircle, Loader2, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import {
  ackPairingSession,
  createPairingSession,
  getNetworkInfo,
  getPairingStatus,
} from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { isNativePlatform } from '../../utils/platform';

export const QrPairingPanel: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const customProxyBase = useAppStore((s) => s.customProxyBase);
  const pairingServerUrl = useAppStore((s) => s.pairingServerUrl);
  const loginXtreamProfile = useAppStore((s) => s.loginXtreamProfile);
  const loginM3uProfile = useAppStore((s) => s.loginM3uProfile);
  const addToast = useAppStore((s) => s.addToast);
  const t = getTranslator(lang);

  const isNative = isNativePlatform();
  const pairingBase = (pairingServerUrl || customProxyBase || '').trim().replace(/\/+$/, '');
  const standaloneNoPairing = isNative && !pairingBase;

  const [code, setCode] = useState<string>('');
  const [lanUrl, setLanUrl] = useState<string>('');
  const [status, setStatus] = useState<
    'loading' | 'pending' | 'connecting' | 'expired' | 'error'
  >('loading');
  const [pairError, setPairError] = useState<string>('');

  const inFlightRef = useRef(false);
  const handledCodeRef = useRef<string>('');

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
          setStatus('connecting');
          setPairError('');

          let timeoutId: number | undefined;
          const timeoutPromise = new Promise<never>((_resolve, reject) => {
            timeoutId = window.setTimeout(() => reject(new Error('QR_LOGIN_TIMEOUT')), 30_000);
          });

          try {
            await ackPairingSession(code, pairingBase);
            const payload = res.payload;
            const loginPromise =
              payload.type === 'xtream'
                ? loginXtreamProfile({
                    name: payload.name,
                    serverUrl: payload.serverUrl,
                    username: payload.username,
                    password: payload.password,
                  })
                : loginM3uProfile({
                    name: payload.name,
                    m3uUrl: payload.m3uUrl,
                  });

            const loginRes = await Promise.race([loginPromise, timeoutPromise]);
            if (!cancelled && !loginRes.ok) {
              const msg = t.errors[loginRes.error.code] || loginRes.error.message;
              setPairError(msg);
              setStatus('error');
              handledCodeRef.current = '';
              addToast(msg, 'error');
            }
          } catch (loginErr) {
            if (!cancelled) {
              const isTimeout =
                loginErr instanceof Error && loginErr.message === 'QR_LOGIN_TIMEOUT';
              const msg = isTimeout ? t.qrTimeoutError : t.errors.UNREACHABLE;
              setPairError(msg);
              setStatus('error');
              handledCodeRef.current = '';
              addToast(msg, 'error');
            }
          } finally {
            if (timeoutId !== undefined) window.clearTimeout(timeoutId);
            inFlightRef.current = false;
          }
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
  }, [
    standaloneNoPairing,
    status,
    code,
    pairingBase,
    loginXtreamProfile,
    loginM3uProfile,
    addToast,
    t,
  ]);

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

      <div className="p-3.5 rounded-2xl bg-white shadow-lg">
        {lanUrl && status === 'pending' ? (
          <QRCodeSVG value={lanUrl} size={156} level="M" />
        ) : (
          <div className="w-[156px] h-[156px] flex flex-col items-center justify-center gap-2 bg-slate-100 text-slate-600 text-xs font-semibold rounded-xl px-2">
            {status === 'connecting' ? (
              <>
                <Loader2 className="w-6 h-6 animate-spin text-cyan-600" />
                <span>{t.connecting}</span>
              </>
            ) : (
              <span>{status === 'expired' ? t.qrExpired : '...'}</span>
            )}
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
        <span>
          {status === 'connecting'
            ? t.connecting
            : status === 'expired'
              ? t.qrExpired
              : t.qrWaiting}
        </span>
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
    </div>
  );
};
