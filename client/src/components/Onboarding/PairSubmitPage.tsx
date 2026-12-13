import React, { useState } from 'react';
import { CheckCircle2, Tv } from 'lucide-react';
import { submitPairingCredentials } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { sanitizeServerUrl } from '../../utils/xtream';

interface PairSubmitPageProps {
  code: string;
}

export const PairSubmitPage: React.FC<PairSubmitPageProps> = ({ code }) => {
  const lang = useAppStore((s) => s.language);
  const customProxyBase = useAppStore((s) => s.customProxyBase);
  const t = getTranslator(lang);

  const [mode, setMode] = useState<'xtream' | 'm3u'>('xtream');
  const [name, setName] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'xtream') {
        const cleanUrl = sanitizeServerUrl(serverUrl);
        await submitPairingCredentials(
          code,
          {
            type: 'xtream',
            name: name.trim() || undefined,
            serverUrl: cleanUrl,
            username: username.trim(),
            password: password.trim(),
          },
          customProxyBase,
        );
      } else {
        const cleanM3u = sanitizeServerUrl(m3uUrl);
        await submitPairingCredentials(
          code,
          {
            type: 'm3u',
            name: name.trim() || undefined,
            m3uUrl: cleanM3u,
          },
          customProxyBase,
        );
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex items-center justify-center p-4">
      <div className="glass-card-elevated rounded-3xl max-w-md w-full p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-500 to-indigo-500 flex items-center justify-center shadow-lg shadow-cyan-500/20">
            <Tv className="w-6 h-6 text-slate-950" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold">{t.qrPhoneTitle}</h1>
            <p className="text-xs text-slate-400">
              {t.qrCodeLabel}: <span className="text-cyan-400 font-bold">{code}</span>
            </p>
          </div>
        </div>

        {done ? (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
            <p className="font-bold text-emerald-200">{t.qrSentSuccess}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-xs text-slate-400">{t.qrPhoneSubtitle}</p>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-900/90 border border-white/10">
              <button
                type="button"
                onClick={() => setMode('xtream')}
                className={`py-2 rounded-lg text-xs font-bold ${
                  mode === 'xtream' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
                }`}
              >
                {t.tabXtream}
              </button>
              <button
                type="button"
                onClick={() => setMode('m3u')}
                className={`py-2 rounded-lg text-xs font-bold ${
                  mode === 'm3u' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
                }`}
              >
                {t.tabM3u}
              </button>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">{t.profileName}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t.profileNamePlaceholder}
                className="w-full rounded-xl bg-slate-900/80 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>

            {mode === 'xtream' ? (
              <>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">{t.serverUrl}</label>
                  <input
                    dir="ltr"
                    type="text"
                    required
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder={t.serverUrlPlaceholder}
                    className="w-full rounded-xl bg-slate-900/80 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">{t.username}</label>
                  <input
                    dir="ltr"
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={t.usernamePlaceholder}
                    className="w-full rounded-xl bg-slate-900/80 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">{t.password}</label>
                  <input
                    dir="ltr"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t.passwordPlaceholder}
                    className="w-full rounded-xl bg-slate-900/80 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs text-slate-300 mb-1">{t.m3uUrl}</label>
                <input
                  dir="ltr"
                  type="text"
                  required
                  value={m3uUrl}
                  onChange={(e) => setM3uUrl(e.target.value)}
                  placeholder={t.m3uUrlPlaceholder}
                  className="w-full rounded-xl bg-slate-900/80 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>
            )}

            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 hover:from-cyan-400 hover:to-indigo-400 text-slate-950 font-extrabold text-sm disabled:opacity-60"
            >
              {submitting ? t.connecting : t.qrSendToTv}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
