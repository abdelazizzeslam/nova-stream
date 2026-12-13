import React, { useCallback, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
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
  const [status, setStatus] = useState<'loading' | 'pending' | 'expired' | 'error'>('loading');

  const initSession = useCallback(async () => {
    if (standaloneNoPairing) return;
    setStatus('loading');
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
    const timer = window.setInterval(async () => {
      try {
        const res = await getPairingStatus(code, pairingBase);
        if (res.status === 'expired' || res.status === 'not_found') {
          setStatus('expired');
          return;
        }
        if (res.status === 'completed' && res.payload) {
          window.clearInterval(timer);
          await ackPairingSession(code, pairingBase);
          if (res.payload.type === 'xtream') {
            const loginRes = await loginXtreamProfile({
              name: res.payload.name,
              serverUrl: res.payload.serverUrl,
              username: res.payload.username,
              password: res.payload.password,
            });
            if (!loginRes.ok) {
              addToast(t.errors[loginRes.error.code], 'error');
              void initSession();
            }
          } else {
            const loginRes = await loginM3uProfile({
              name: res.payload.name,
              m3uUrl: res.payload.m3uUrl,
            });
            if (!loginRes.ok) {
              addToast(t.errors[loginRes.error.code], 'error');
              void initSession();
            }
          }
        }
      } catch {
        // transient polling error, keep waiting
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [
    standaloneNoPairing,
    status,
    code,
    pairingBase,
    loginXtreamProfile,
    loginM3uProfile,
    addToast,
    t,
    initSession,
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
          <div className="w-[156px] h-[156px] flex items-center justify-center bg-slate-100 text-slate-500 text-xs font-semibold rounded-xl">
            {status === 'expired' ? t.qrExpired : '...'}
          </div>
        )}
      </div>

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
    </div>
  );
};
