import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Globe,
  Link2,
  Loader2,
  Play,
  Trash2,
  Tv,
  Users,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { formatExpiryDate, isSubscriptionExpired, sanitizeServerUrl } from '../../utils/xtream';
import { QrPairingPanel, type PairingReceivedPayload } from './QrPairingPanel';

export const OnboardingScreen: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const isSyncing = useAppStore((s) => s.isSyncing);
  const loginXtreamProfile = useAppStore((s) => s.loginXtreamProfile);
  const loginM3uProfile = useAppStore((s) => s.loginM3uProfile);
  const switchProfile = useAppStore((s) => s.switchProfile);
  const deleteProfile = useAppStore((s) => s.deleteProfile);
  const navigate = useAppStore((s) => s.navigate);
  const t = getTranslator(lang);

  const [tab, setTab] = useState<'xtream' | 'm3u' | 'profiles'>('xtream');
  const [profileName, setProfileName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [errorText, setErrorText] = useState('');
  const xtreamSubmitRef = useRef<HTMLButtonElement | null>(null);
  const m3uSubmitRef = useRef<HTMLButtonElement | null>(null);

  const handleCredentialsReceived = useCallback((payload: PairingReceivedPayload) => {
    setErrorText('');
    setProfileName(payload.name || '');
    if (payload.type === 'xtream') {
      setTab('xtream');
      setServerUrl(payload.serverUrl);
      setUsername(payload.username);
      setPassword(payload.password);
      window.requestAnimationFrame(() => {
        const btn = xtreamSubmitRef.current;
        if (btn) {
          btn.focus();
          btn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    } else {
      setTab('m3u');
      setM3uUrl(payload.m3uUrl);
      window.requestAnimationFrame(() => {
        const btn = m3uSubmitRef.current;
        if (btn) {
          btn.focus();
          btn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    }
  }, []);

  const sanitizedPreview = useMemo(() => {
    if (!serverUrl.trim()) return '';
    try {
      return sanitizeServerUrl(serverUrl);
    } catch {
      return '';
    }
  }, [serverUrl]);

  const handleXtreamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    const res = await loginXtreamProfile({
      name: profileName,
      serverUrl,
      username,
      password,
    });
    if (!res.ok) {
      setErrorText(t.errors[res.error.code] || res.error.message);
    }
  };

  const handleM3uSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText('');
    const res = await loginM3uProfile({
      name: profileName,
      m3uUrl,
    });
    if (!res.ok) {
      setErrorText(t.errors[res.error.code] || res.error.message);
    }
  };

  return (
    <div className="min-h-screen bg-[#070B14] relative overflow-x-hidden flex flex-col justify-between p-4 sm:p-8">
      {/* Ambient Obsidian Aurora */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-32 start-1/4 w-[520px] h-[520px] rounded-full bg-cyan-500/10 blur-[120px]" />
        <div className="absolute -bottom-40 end-1/4 w-[520px] h-[520px] rounded-full bg-indigo-500/10 blur-[120px]" />
      </div>

      {/* Top Header */}
      <header className="relative z-10 max-w-6xl w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-400 to-indigo-500 flex items-center justify-center shadow-lg shadow-cyan-500/25">
            <Play className="w-5 h-5 text-slate-950 fill-slate-950" />
          </div>
          <div>
            <div className="text-xl font-extrabold tracking-wide bg-gradient-to-r from-white via-cyan-200 to-indigo-300 bg-clip-text text-transparent">
              {t.appName}
            </div>
            <div className="text-xs text-slate-400">{t.tagline}</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {activeProfileId && (
            <button
              type="button"
              data-focusable="true"
              onClick={() => navigate('dashboard')}
              className="px-4 py-2 rounded-xl glass-card text-xs font-bold text-slate-200 hover:border-cyan-400/50"
            >
              {t.back}
            </button>
          )}
          <button
            type="button"
            data-focusable="true"
            onClick={() => setLanguage(lang === 'ar' ? 'en' : 'ar')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl glass-card text-xs font-bold text-cyan-300 hover:border-cyan-400/50"
          >
            <Globe className="w-4 h-4" />
            <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 max-w-6xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Login Card */}
        <section className="lg:col-span-8 glass-card-elevated rounded-3xl p-6 sm:p-8 shadow-glass space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white">{t.welcomeTitle}</h1>
            <p className="text-sm text-slate-400">{t.welcomeSubtitle}</p>
          </div>

          {/* Playlist Type Selector */}
          <div className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-slate-900/90 border border-white/10">
            <button
              type="button"
              data-focusable="true"
              onClick={() => {
                setTab('xtream');
                setErrorText('');
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition ${
                tab === 'xtream'
                  ? 'bg-gradient-to-r from-cyan-500 to-indigo-500 text-slate-950 shadow-md'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Tv className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.tabXtream}</span>
            </button>

            <button
              type="button"
              data-focusable="true"
              onClick={() => {
                setTab('m3u');
                setErrorText('');
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition ${
                tab === 'm3u'
                  ? 'bg-gradient-to-r from-cyan-500 to-indigo-500 text-slate-950 shadow-md'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Link2 className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.tabM3u}</span>
            </button>

            <button
              type="button"
              data-focusable="true"
              onClick={() => {
                setTab('profiles');
                setErrorText('');
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition ${
                tab === 'profiles'
                  ? 'bg-gradient-to-r from-cyan-500 to-indigo-500 text-slate-950 shadow-md'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {t.tabProfiles} ({profiles.length})
              </span>
            </button>
          </div>

          {errorText && (
            <div
              role="alert"
              data-testid="login-error"
              className="rounded-2xl bg-rose-500/15 border border-rose-500/40 px-4 py-3 flex items-start gap-3 text-rose-200 text-sm"
            >
              <AlertCircle className="w-5 h-5 shrink-0 text-rose-400 mt-0.5" />
              <span>{errorText}</span>
            </div>
          )}

          {tab === 'xtream' && (
            <form onSubmit={handleXtreamSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {t.profileName}
                  </label>
                  <input
                    data-focusable="true"
                    data-testid="input-profile-name"
                    type="text"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    placeholder={t.profileNamePlaceholder}
                    className="w-full rounded-xl bg-slate-900/90 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {t.serverUrl}
                  </label>
                  <input
                    dir="ltr"
                    data-focusable="true"
                    data-testid="input-server-url"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder={t.serverUrlPlaceholder}
                    className="w-full rounded-xl bg-slate-900/90 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-slate-500"
                  />
                  {sanitizedPreview && sanitizedPreview !== serverUrl && (
                    <div dir="ltr" className="text-[11px] text-cyan-400 mt-1">
                      {t.sanitizedPreview} {sanitizedPreview}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {t.username}
                  </label>
                  <input
                    dir="ltr"
                    data-focusable="true"
                    data-testid="input-username"
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={t.usernamePlaceholder}
                    className="w-full rounded-xl bg-slate-900/90 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {t.password}
                  </label>
                  <div className="relative">
                    <input
                      dir="ltr"
                      data-focusable="true"
                      data-testid="input-password"
                      type={showPassword ? 'text' : 'password'}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t.passwordPlaceholder}
                      className="w-full rounded-xl bg-slate-900/90 border border-white/10 px-4 py-3 pe-11 text-sm text-white placeholder:text-slate-500"
                    />
                    <button
                      type="button"
                      data-focusable="true"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute inset-y-0 end-2 flex items-center px-2 text-slate-400 hover:text-cyan-300"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                ref={xtreamSubmitRef}
                type="submit"
                data-focusable="true"
                data-testid="btn-xtream-submit"
                disabled={isSyncing}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-500 hover:from-cyan-400 hover:to-indigo-400 text-slate-950 font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/20 disabled:opacity-60"
              >
                {isSyncing && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>{isSyncing ? t.connecting : t.connectAndLoad}</span>
              </button>
            </form>
          )}

          {tab === 'm3u' && (
            <form onSubmit={handleM3uSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {t.profileName}
                </label>
                <input
                  data-focusable="true"
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder={t.profileNamePlaceholder}
                  className="w-full rounded-xl bg-slate-900/90 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-slate-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {t.m3uUrl}
                </label>
                <input
                  dir="ltr"
                  data-focusable="true"
                  data-testid="input-m3u-url"
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={m3uUrl}
                  onChange={(e) => setM3uUrl(e.target.value)}
                  placeholder={t.m3uUrlPlaceholder}
                  className="w-full rounded-xl bg-slate-900/90 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-slate-500"
                />
              </div>

              <button
                ref={m3uSubmitRef}
                type="submit"
                data-focusable="true"
                data-testid="btn-m3u-submit"
                disabled={isSyncing}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-500 hover:from-cyan-400 hover:to-indigo-400 text-slate-950 font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isSyncing && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>{isSyncing ? t.connecting : t.connectAndLoad}</span>
              </button>
            </form>
          )}

          {tab === 'profiles' && (
            <div className="space-y-3">
              {profiles.length === 0 ? (
                <div className="text-center py-10 text-slate-400 text-sm">
                  {t.noSavedProfiles}
                </div>
              ) : (
                profiles.map((p) => {
                  const expired = isSubscriptionExpired(p.userInfo);
                  return (
                    <div
                      key={p.id}
                      className="glass-card rounded-2xl p-4 flex items-center justify-between gap-4"
                    >
                      <button
                        type="button"
                        data-focusable="true"
                        onClick={() => void switchProfile(p.id)}
                        className="flex-1 text-start space-y-1 rounded-xl p-1"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white">{p.name}</span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                              p.type === 'm3u'
                                ? 'bg-indigo-500/20 text-indigo-300'
                                : expired
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {p.type === 'm3u'
                              ? 'M3U'
                              : expired
                                ? t.statusExpired
                                : t.statusActive}
                          </span>
                        </div>
                        <div dir="ltr" className="text-xs text-slate-400 truncate">
                          {p.type === 'xtream' ? `${p.username} @ ${p.serverUrl}` : p.m3uUrl}
                        </div>
                        {p.type === 'xtream' && p.userInfo?.exp_date && (
                          <div className="text-[11px] text-slate-400">
                            {t.expiresAt}: {formatExpiryDate(p.userInfo.exp_date, lang)}
                          </div>
                        )}
                      </button>

                      <button
                        type="button"
                        data-focusable="true"
                        onClick={() => void deleteProfile(p.id)}
                        className="p-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 border border-rose-500/20"
                        aria-label={t.delete}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>

        {/* QR Code Quick Login Panel */}
        <aside className="lg:col-span-4">
          <QrPairingPanel onCredentialsReceived={handleCredentialsReceived} />
        </aside>
      </main>

      <footer className="relative z-10 max-w-6xl w-full mx-auto text-center text-xs text-slate-500">
        NOVA STREAM • Pure Bring-Your-Own-Playlist (BYOP) IPTV Architecture
      </footer>
    </div>
  );
};
