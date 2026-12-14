import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Link2,
  Loader2,
  Smartphone,
  Trash2,
  Tv,
  Users,
  QrCode,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { formatExpiryDate, isSubscriptionExpired, sanitizeServerUrl } from '../../utils/xtream';
import { CinevaMark } from '../Common/CinevaLogo';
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
  const deviceId = useAppStore((s) => s.deviceId);
  const addToast = useAppStore((s) => s.addToast);
  const t = getTranslator(lang);

  const handleCopyDeviceId = () => {
    try {
      if (navigator?.clipboard?.writeText) {
        void navigator.clipboard.writeText(deviceId);
      }
      addToast(t.deviceIdCopied, 'success');
    } catch {
      // ignore clipboard errors on Smart TVs
    }
  };

  const [tab, setTab] = useState<'xtream' | 'm3u' | 'profiles'>('xtream');
  const [profileName, setProfileName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [errorText, setErrorText] = useState('');
  const [showMobileQr, setShowMobileQr] = useState(false);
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
    <div className="min-h-screen bg-[#070B14] text-white relative overflow-x-hidden flex flex-col justify-between p-4 sm:p-8">
      {/* Top Header */}
      <header className="relative z-10 max-w-6xl w-full mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CinevaMark className="w-12 h-12 shrink-0" />
          <div>
            <div className="text-2xl font-extrabold tracking-wider text-white">{t.appName}</div>
            <div className="text-xs text-[#CBD5E1]">{t.tagline}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-focusable="true"
            data-testid="onboarding-device-id"
            onClick={handleCopyDeviceId}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#0F172A] border-2 border-[#06B6D4] text-xs font-bold text-white hover:bg-[#162033]"
            title={t.deviceIdLabel}
          >
            <Smartphone className="w-4 h-4 text-[#22D3EE] shrink-0" />
            <span className="text-[#CBD5E1]">{t.deviceIdLabel}:</span>
            <span dir="ltr" className="font-mono font-extrabold tracking-wider text-[#67E8F9]">
              {deviceId}
            </span>
            <Copy className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
          </button>

          {activeProfileId && (
            <button
              type="button"
              data-focusable="true"
              onClick={() => navigate('dashboard')}
              className="px-4 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] text-xs font-bold text-white hover:border-[#06B6D4]"
            >
              {t.back}
            </button>
          )}
          <button
            type="button"
            data-focusable="true"
            onClick={() => setLanguage(lang === 'ar' ? 'en' : 'ar')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] text-xs font-bold text-[#67E8F9] hover:border-[#06B6D4]"
          >
            <Globe className="w-4 h-4" />
            <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 max-w-6xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Login Card */}
        <section className="lg:col-span-8 bg-[#0F172A] border border-[#2A3B5C] rounded-3xl p-6 sm:p-8 shadow-glass space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white">{t.welcomeTitle}</h1>
            <p className="text-sm text-[#CBD5E1]">{t.welcomeSubtitle}</p>
          </div>

          {/* Playlist Type Selector */}
          <div className="grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-[#0B1221] border border-[#2A3B5C]">
            <button
              type="button"
              data-focusable="true"
              onClick={() => {
                setTab('xtream');
                setErrorText('');
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition ${
                tab === 'xtream'
                  ? 'bg-[#06B6D4] text-[#030712]'
                  : 'bg-[#162033] text-white hover:bg-[#1E293B]'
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
                  ? 'bg-[#06B6D4] text-[#030712]'
                  : 'bg-[#162033] text-white hover:bg-[#1E293B]'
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
                  ? 'bg-[#06B6D4] text-[#030712]'
                  : 'bg-[#162033] text-white hover:bg-[#1E293B]'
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
              className="rounded-2xl bg-[#4C0519] border border-[#F43F5E] px-4 py-3 flex items-start gap-3 text-[#FFE4E6] text-sm font-semibold"
            >
              <AlertCircle className="w-5 h-5 shrink-0 text-[#FB7185] mt-0.5" />
              <span>{errorText}</span>
            </div>
          )}

          {tab === 'xtream' && (
            <form onSubmit={handleXtreamSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
                    {t.profileName}
                  </label>
                  <input
                    data-focusable="true"
                    data-testid="input-profile-name"
                    type="text"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    placeholder={t.profileNamePlaceholder}
                    className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-4 py-3 text-sm text-white placeholder:text-[#94A3B8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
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
                    className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-4 py-3 text-sm text-white placeholder:text-[#94A3B8]"
                  />
                  {sanitizedPreview && sanitizedPreview !== serverUrl && (
                    <div dir="ltr" className="text-[11px] text-[#22D3EE] mt-1">
                      {t.sanitizedPreview} {sanitizedPreview}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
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
                    className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-4 py-3 text-sm text-white placeholder:text-[#94A3B8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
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
                      className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-4 py-3 pe-11 text-sm text-white placeholder:text-[#94A3B8]"
                    />
                    <button
                      type="button"
                      data-focusable="true"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute inset-y-0 end-2 flex items-center px-2 bg-transparent text-[#CBD5E1] hover:text-[#22D3EE]"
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
                className="w-full py-3.5 rounded-2xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isSyncing && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>{isSyncing ? t.connecting : t.connectAndLoad}</span>
              </button>
            </form>
          )}

          {tab === 'm3u' && (
            <form onSubmit={handleM3uSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
                  {t.profileName}
                </label>
                <input
                  data-focusable="true"
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder={t.profileNamePlaceholder}
                  className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-4 py-3 text-sm text-white placeholder:text-[#94A3B8]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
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
                  className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-4 py-3 text-sm text-white placeholder:text-[#94A3B8]"
                />
              </div>

              <button
                ref={m3uSubmitRef}
                type="submit"
                data-focusable="true"
                data-testid="btn-m3u-submit"
                disabled={isSyncing}
                className="w-full py-3.5 rounded-2xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isSyncing && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>{isSyncing ? t.connecting : t.connectAndLoad}</span>
              </button>
            </form>
          )}

          {tab === 'profiles' && (
            <div className="space-y-3">
              {profiles.length === 0 ? (
                <div className="text-center py-10 text-[#94A3B8] text-sm">
                  {t.noSavedProfiles}
                </div>
              ) : (
                profiles.map((p) => {
                  const expired = isSubscriptionExpired(p.userInfo);
                  return (
                    <div
                      key={p.id}
                      className="bg-[#111827] border border-[#2A3B5C] rounded-2xl p-4 flex items-center justify-between gap-4"
                    >
                      <button
                        type="button"
                        data-focusable="true"
                        onClick={() => void switchProfile(p.id)}
                        className="flex-1 text-start space-y-1 rounded-xl p-1 bg-[#111827] text-white"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white">{p.name}</span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                              p.type === 'm3u'
                                ? 'bg-[#312E81] text-white'
                                : expired
                                  ? 'bg-[#4C0519] text-[#FDA4AF]'
                                  : 'bg-[#064E3B] text-[#6EE7B7]'
                            }`}
                          >
                            {p.type === 'm3u'
                              ? 'M3U'
                              : expired
                                ? t.statusExpired
                                : t.statusActive}
                          </span>
                        </div>
                        <div dir="ltr" className="text-xs text-[#CBD5E1] truncate">
                          {p.type === 'xtream' ? `${p.username} @ ${p.serverUrl}` : p.m3uUrl}
                        </div>
                        {p.type === 'xtream' && p.userInfo?.exp_date && (
                          <div className="text-[11px] text-[#CBD5E1]">
                            {t.expiresAt}: {formatExpiryDate(p.userInfo.exp_date, lang)}
                          </div>
                        )}
                      </button>

                      <button
                        type="button"
                        data-focusable="true"
                        onClick={() => void deleteProfile(p.id)}
                        className="p-2.5 rounded-xl bg-[#4C0519] hover:bg-[#881337] text-[#FDA4AF] border border-[#F43F5E]"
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

        {/* Mobile QR Toggle + QR Code Quick Login Panel (Always visible on Desktop/TV, collapsed by default on Mobile) */}
        <aside className="lg:col-span-4 space-y-3">
          <button
            type="button"
            data-testid="btn-toggle-mobile-qr"
            onClick={() => setShowMobileQr((v) => !v)}
            className="md:hidden w-full py-3 px-4 rounded-2xl bg-[#162033] border border-[#2A3B5C] text-sm font-bold text-[#67E8F9] flex items-center justify-center gap-2"
          >
            <QrCode className="w-4 h-4" />
            <span>{showMobileQr ? t.hideQrPairingMobile : t.showQrPairingMobile}</span>
          </button>
          <div className={showMobileQr ? 'block' : 'hidden md:block'}>
            <QrPairingPanel onCredentialsReceived={handleCredentialsReceived} />
          </div>
        </aside>
      </main>

      <footer className="relative z-10 max-w-6xl w-full mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#94A3B8]">
        <span>CINEVA IPTV • Pure Bring-Your-Own-Playlist (BYOP) IPTV Architecture</span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-testid="link-privacy"
            onClick={() => {
              window.location.hash = '#/privacy';
            }}
            className="px-3 py-1.5 rounded-lg bg-[#162033] border border-[#2A3B5C] text-[#67E8F9] hover:border-[#06B6D4] font-semibold"
          >
            {t.privacyPolicy}
          </button>
          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-testid="link-terms"
            onClick={() => {
              window.location.hash = '#/terms';
            }}
            className="px-3 py-1.5 rounded-lg bg-[#162033] border border-[#2A3B5C] text-[#67E8F9] hover:border-[#06B6D4] font-semibold"
          >
            {t.termsOfService}
          </button>
        </div>
      </footer>
    </div>
  );
};
