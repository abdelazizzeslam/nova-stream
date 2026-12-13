import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Tv } from 'lucide-react';
import { submitPairingCredentials } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { cleanCredential, sanitizeM3uUrl, sanitizeServerUrl } from '../../utils/xtream';

interface PairSubmitPageProps {
  code: string;
}

export const PairSubmitPage: React.FC<PairSubmitPageProps> = ({ code }) => {
  const lang = useAppStore((s) => s.language);
  const t = getTranslator(lang);

  const [mode, setMode] = useState<'xtream' | 'm3u'>('xtream');
  const [name, setName] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [m3uUrl, setM3uUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const sanitizedPreview = useMemo(() => {
    if (!serverUrl.trim()) return '';
    try {
      return sanitizeServerUrl(serverUrl);
    } catch {
      return '';
    }
  }, [serverUrl]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      // Always submit to same-origin (the host that served /#/pair/:code)
      if (mode === 'xtream') {
        const cleanUrl = sanitizeServerUrl(serverUrl);
        const cleanUser = cleanCredential(username);
        const cleanPass = cleanCredential(password);
        const cleanName = cleanCredential(name);
        if (!cleanUser || !cleanPass) {
          throw new Error(t.errors.UNAUTHORIZED);
        }
        await submitPairingCredentials(
          code,
          {
            type: 'xtream',
            name: cleanName || undefined,
            serverUrl: cleanUrl,
            username: cleanUser,
            password: cleanPass,
          },
          '',
        );
      } else {
        const cleanM3u = sanitizeM3uUrl(m3uUrl);
        const cleanName = cleanCredential(name);
        await submitPairingCredentials(
          code,
          {
            type: 'm3u',
            name: cleanName || undefined,
            m3uUrl: cleanM3u,
          },
          '',
        );
      }
      setDone(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'expired' || msg === 'not_found') {
        setError(t.qrExpired);
      } else if (/Invalid server URL|Unsupported URL|required/i.test(msg)) {
        setError(t.errors.INVALID_URL);
      } else {
        setError(msg || t.errors.UNREACHABLE);
      }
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
          <div
            data-testid="pair-success"
            className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 text-center space-y-2"
          >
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
                data-testid="pair-input-name"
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
                    data-testid="pair-input-server-url"
                    type="text"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder={t.serverUrlPlaceholder}
                    className="w-full rounded-xl bg-slate-900/80 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                  {sanitizedPreview && sanitizedPreview !== serverUrl && (
                    <div dir="ltr" className="text-[11px] text-cyan-400 mt-1 break-all">
                      {t.sanitizedPreview} {sanitizedPreview}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">{t.username}</label>
                  <input
                    dir="ltr"
                    data-testid="pair-input-username"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={t.usernamePlaceholder}
                    className="w-full rounded-xl bg-slate-900/80 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">{t.password}</label>
                  <div className="relative">
                    <input
                      dir="ltr"
                      data-testid="pair-input-password"
                      type={showPassword ? 'text' : 'password'}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t.passwordPlaceholder}
                      className="w-full rounded-xl bg-slate-900/80 border border-white/10 px-3.5 py-2.5 pe-11 text-sm text-white focus:border-cyan-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute inset-y-0 end-2 flex items-center px-2 text-slate-400 hover:text-cyan-300"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div>
                <label className="block text-xs text-slate-300 mb-1">{t.m3uUrl}</label>
                <input
                  dir="ltr"
                  data-testid="pair-input-m3u-url"
                  type="text"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={m3uUrl}
                  onChange={(e) => setM3uUrl(e.target.value)}
                  placeholder={t.m3uUrlPlaceholder}
                  className="w-full rounded-xl bg-slate-900/80 border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>
            )}

            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              data-testid="pair-btn-submit"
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
