import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Link2,
  Loader2,
  QrCode,
  Smartphone,
  Trash2,
  Tv,
  Users,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { isDirectStandaloneApp, resolveEffectiveProxyBase } from '../../utils/platform';
import { formatExpiryDate, isSubscriptionExpired, sanitizeServerUrl } from '../../utils/xtream';
import { CinevaMark } from '../Common/CinevaLogo';
import { QrPairingPanel, type PairingReceivedPayload } from './QrPairingPanel';

export const OnboardingScreen: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const isSyncing = useAppStore((s) => s.isSyncing);
  const customProxyBase = useAppStore((s) => s.customProxyBase);
  const pairingServerUrl = useAppStore((s) => s.pairingServerUrl);
  const loginXtreamProfile = useAppStore((s) => s.loginXtreamProfile);
  const loginM3uProfile = useAppStore((s) => s.loginM3uProfile);
  const switchProfile = useAppStore((s) => s.switchProfile);
  const deleteProfile = useAppStore((s) => s.deleteProfile);
  const navigate = useAppStore((s) => s.navigate);
  const deviceId = useAppStore((s) => s.deviceId);
  const addToast = useAppStore((s) => s.addToast);
  const t = getTranslator(lang);

  const showQrSection =
    !isDirectStandaloneApp() || Boolean(resolveEffectiveProxyBase(pairingServerUrl || customProxyBase));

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

  const formatLoginError = (err: { code: keyof typeof t.errors; message: string; upstreamStatus?: number }) => {
    const base = t.errors[err.code] || err.message;
    if (err.code === 'PROVIDER_BLOCKED') {
      if (err.upstreamStatus) {
        return `${base} (HTTP ${err.upstreamStatus})`;
      }
      const match = err.message.match(/HTTP \d{3}|ECONNREFUSED|ECONNRESET|Cloudflare/i);
      if (match) {
        return `${base} (${match[0]})`;
      }
    }
    return base;
  };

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
      setErrorText(formatLoginError(res.error));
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
      setErrorText(formatLoginError(res.error));
    }
  };

  return (
    <div className="min-h-screen w-full tv-onboarding-bg text-white flex flex-col lg:flex-row lg:h-screen lg:overflow-hidden">
      {/* Brand & Actions Side (~44% width on TV/Desktop) */}
      <aside className="w-full lg:w-[44%] flex flex-col justify-between p-5 sm:p-7 lg:p-8 xl:p-10 border-b border-[#2A3B5C]/70 tv-onboarding-aside-border bg-[#070B14]/45">
        <div className="flex-1 flex flex-col justify-center space-y-5">
          {/* Logo & Title */}
          <div className="flex flex-row items-center tv-row-gap-md">
            <CinevaMark className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 drop-shadow-2xl" />
            <div className="min-w-0">
              <div className="text-2xl sm:text-3xl xl:text-4xl font-extrabold tracking-wider text-white">
                {t.appName}
              </div>
              <div className="text-xs sm:text-sm text-[#CBD5E1] mt-0.5">{t.tagline}</div>
            </div>
          </div>

          {/* Horizontal Mode Switcher Tabs (guaranteed single horizontal row in RTL & LTR) */}
          <div className="flex flex-row items-stretch tv-row-gap-sm p-2 rounded-2xl bg-[#0B1221] border border-[#2A3B5C]">
            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-auto-focus={tab === 'xtream' ? 'true' : undefined}
              data-testid="tab-xtream"
              onClick={() => {
                setTab('xtream');
                setErrorText('');
              }}
              className={`flex-1 min-w-0 min-h-[50px] flex flex-row items-center justify-center tv-row-gap-sm py-2.5 px-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition ${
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
              tabIndex={0}
              data-focusable="true"
              data-auto-focus={tab === 'm3u' ? 'true' : undefined}
              data-testid="tab-m3u"
              onClick={() => {
                setTab('m3u');
                setErrorText('');
              }}
              className={`flex-1 min-w-0 min-h-[50px] flex flex-row items-center justify-center tv-row-gap-sm py-2.5 px-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition ${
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
              tabIndex={0}
              data-focusable="true"
              data-auto-focus={tab === 'profiles' ? 'true' : undefined}
              data-testid="tab-profiles"
              onClick={() => {
                setTab('profiles');
                setErrorText('');
              }}
              className={`flex-1 min-w-0 min-h-[50px] flex flex-row items-center justify-center tv-row-gap-sm py-2.5 px-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition ${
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

          {/* Language, Device ID & Back Row */}
          <div className="flex flex-row flex-wrap items-center tv-row-gap-sm">
            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              onClick={() => setLanguage(lang === 'ar' ? 'en' : 'ar')}
              className="min-h-[44px] inline-flex flex-row items-center tv-row-gap-xs px-4 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] text-xs sm:text-sm font-bold text-[#67E8F9] hover:border-[#06B6D4] mb-2"
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>

            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-testid="onboarding-device-id"
              onClick={handleCopyDeviceId}
              className="min-h-[44px] inline-flex flex-row items-center tv-row-gap-xs px-3.5 py-2 rounded-xl bg-[#0B1221] border border-[#06B6D4] text-xs font-bold text-white hover:bg-[#162033] mb-2"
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
                tabIndex={0}
                data-focusable="true"
                onClick={() => navigate('dashboard')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] text-xs sm:text-sm font-bold text-white hover:border-[#06B6D4] mb-2"
              >
                {t.back}
              </button>
            )}
          </div>

          {/* Compact QR Pairing (shown on LG webOS & Render web; collapsed toggle on mobile) */}
          {showQrSection && (
            <div className="space-y-2.5">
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
            </div>
          )}
        </div>

        {/* Bottom Corner Privacy / Terms Links */}
        <div className="pt-4 flex flex-row flex-wrap items-center justify-between tv-row-gap-xs text-xs text-[#94A3B8]">
          <div className="flex flex-row items-center tv-row-gap-sm">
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
          <span className="hidden xl:inline text-[11px] text-[#94A3B8]">
            BYOP • Zero Preloaded Content
          </span>
        </div>
      </aside>

      {/* Login Form Side (~56% width on TV/Desktop, vertically centered) */}
      <main className="w-full lg:w-[56%] flex-1 flex flex-col justify-center p-5 sm:p-8 lg:p-10 xl:px-14 overflow-y-auto">
        <div className="w-full max-w-2xl lg:max-w-none mx-auto space-y-5">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
              {t.enterSubscriptionDetails}
            </h1>
            <p className="text-xs sm:text-sm text-[#CBD5E1]">{t.welcomeSubtitle}</p>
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
            <form onSubmit={handleXtreamSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs sm:text-sm font-bold text-[#E2E8F0] mb-1">
                  {t.profileName}
                </label>
                <input
                  data-focusable="true"
                  data-testid="input-profile-name"
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder={t.anyNamePlaceholder}
                  className="tv-input w-full min-h-[56px] lg:min-h-[60px] rounded-2xl bg-[#0B1221] border-2 border-[#2A3B5C] px-4 py-3 text-base sm:text-lg font-semibold text-white placeholder:text-[#94A3B8]"
                />
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-bold text-[#E2E8F0] mb-1">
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
                  className="tv-input w-full min-h-[56px] lg:min-h-[60px] rounded-2xl bg-[#0B1221] border-2 border-[#2A3B5C] px-4 py-3 text-base sm:text-lg font-semibold text-white placeholder:text-[#94A3B8]"
                />
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-bold text-[#E2E8F0] mb-1">
                  {t.password}
                </label>
                <div className="flex flex-row items-stretch tv-row-gap-sm">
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
                    className="tv-input flex-1 min-w-0 min-h-[56px] lg:min-h-[60px] rounded-2xl bg-[#0B1221] border-2 border-[#2A3B5C] px-4 py-3 text-base sm:text-lg font-semibold text-white placeholder:text-[#94A3B8]"
                  />
                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    data-testid="btn-toggle-password"
                    onClick={() => setShowPassword((v) => !v)}
                    className="min-w-[60px] min-h-[56px] lg:min-h-[60px] rounded-2xl bg-[#162033] hover:bg-[#1E293B] border-2 border-[#3B4F7A] text-[#E2E8F0] flex items-center justify-center shrink-0"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-bold text-[#E2E8F0] mb-1">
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
                  placeholder={t.serverUrlShortPlaceholder}
                  className="tv-input w-full min-h-[56px] lg:min-h-[60px] rounded-2xl bg-[#0B1221] border-2 border-[#2A3B5C] px-4 py-3 text-base sm:text-lg font-semibold text-white placeholder:text-[#94A3B8]"
                />
                {sanitizedPreview && sanitizedPreview !== serverUrl && (
                  <div dir="ltr" className="text-xs text-[#22D3EE] mt-1 font-semibold">
                    {t.sanitizedPreview} {sanitizedPreview}
                  </div>
                )}
              </div>

              <button
                ref={xtreamSubmitRef}
                type="submit"
                tabIndex={0}
                data-focusable="true"
                data-testid="btn-xtream-submit"
                disabled={isSyncing}
                className="w-full min-h-[64px] lg:min-h-[66px] mt-1 rounded-2xl bg-[#22D3EE] hover:bg-[#67E8F9] text-[#030712] font-extrabold text-base sm:text-lg flex items-center justify-center gap-2.5 shadow-xl disabled:opacity-60"
              >
                {isSyncing && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>{isSyncing ? t.connecting : t.addUserConnect}</span>
              </button>
            </form>
          )}

          {tab === 'm3u' && (
            <form onSubmit={handleM3uSubmit} className="space-y-4">
              <div>
                <label className="block text-xs sm:text-sm font-bold text-[#E2E8F0] mb-1.5">
                  {t.profileName}
                </label>
                <input
                  data-focusable="true"
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder={t.anyNamePlaceholder}
                  className="tv-input w-full min-h-[60px] rounded-2xl bg-[#0B1221] border-2 border-[#2A3B5C] px-4 py-3 text-base sm:text-lg font-semibold text-white placeholder:text-[#94A3B8]"
                />
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-bold text-[#E2E8F0] mb-1.5">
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
                  className="tv-input w-full min-h-[60px] rounded-2xl bg-[#0B1221] border-2 border-[#2A3B5C] px-4 py-3 text-base sm:text-lg font-semibold text-white placeholder:text-[#94A3B8]"
                />
              </div>

              <button
                ref={m3uSubmitRef}
                type="submit"
                tabIndex={0}
                data-focusable="true"
                data-testid="btn-m3u-submit"
                disabled={isSyncing}
                className="w-full min-h-[66px] rounded-2xl bg-[#22D3EE] hover:bg-[#67E8F9] text-[#030712] font-extrabold text-base sm:text-lg flex items-center justify-center gap-2.5 shadow-xl disabled:opacity-60"
              >
                {isSyncing && <Loader2 className="w-5 h-5 animate-spin" />}
                <span>{isSyncing ? t.connecting : t.addUserConnect}</span>
              </button>
            </form>
          )}

          {tab === 'profiles' && (
            <div className="space-y-3 max-h-[65vh] overflow-y-auto pe-1">
              {profiles.length === 0 ? (
                <div className="text-center py-12 text-[#94A3B8] text-base font-semibold bg-[#0B1221]/70 border border-[#2A3B5C] rounded-2xl">
                  {t.noSavedProfiles}
                </div>
              ) : (
                profiles.map((p) => {
                  const expired = isSubscriptionExpired(p.userInfo);
                  return (
                    <div
                      key={p.id}
                      className="bg-[#0B1221] border-2 border-[#2A3B5C] rounded-2xl p-4 flex flex-row items-center justify-between tv-row-gap-md"
                    >
                      <button
                        type="button"
                        tabIndex={0}
                        data-focusable="true"
                        onClick={() => void switchProfile(p.id)}
                        className="flex-1 text-start space-y-1 rounded-xl p-1 text-white min-w-0"
                      >
                        <div className="flex flex-row items-center tv-row-gap-sm">
                          <span className="text-lg font-extrabold text-white truncate">
                            {p.name}
                          </span>
                          <span
                            className={`text-xs px-2.5 py-0.5 rounded-full font-bold shrink-0 ${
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
                        <div dir="ltr" className="text-xs sm:text-sm text-[#CBD5E1] truncate">
                          {p.type === 'xtream' ? `${p.username} @ ${p.serverUrl}` : p.m3uUrl}
                        </div>
                        {p.type === 'xtream' && p.userInfo?.exp_date && (
                          <div className="text-xs text-[#94A3B8]">
                            {t.expiresAt}: {formatExpiryDate(p.userInfo.exp_date, lang)}
                          </div>
                        )}
                      </button>

                      <button
                        type="button"
                        tabIndex={0}
                        data-focusable="true"
                        onClick={() => void deleteProfile(p.id)}
                        className="min-w-[48px] min-h-[48px] p-3 rounded-xl bg-[#4C0519] hover:bg-[#881337] text-[#FDA4AF] border border-[#F43F5E] flex items-center justify-center shrink-0"
                        aria-label={t.delete}
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
