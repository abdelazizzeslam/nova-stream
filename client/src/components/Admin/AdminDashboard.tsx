import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Ban,
  CalendarPlus,
  Check,
  CheckCircle2,
  Globe,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { normalizeArabic } from '../../utils/arabicSearch';
import {
  adminLogin,
  deleteAdminDevice,
  fetchAdminOverview,
  patchAdminDevice,
  patchAdminSettings,
  resolveDeviceApiBase,
  type AdminDeviceRecord,
  type AdminOverviewResponse,
  type DefaultActivationMode,
} from '../../services/device';
import { CinevaMark } from '../Common/CinevaLogo';

const ADMIN_TOKEN_SESSION_KEY = 'cineva_admin_token';
const ONLINE_WINDOW_MS = 5 * 60 * 1000;

function readSessionToken(): string {
  try {
    return sessionStorage.getItem(ADMIN_TOKEN_SESSION_KEY) || '';
  } catch {
    return '';
  }
}

function writeSessionToken(token: string): void {
  try {
    if (token) {
      sessionStorage.setItem(ADMIN_TOKEN_SESSION_KEY, token);
    } else {
      sessionStorage.removeItem(ADMIN_TOKEN_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

function formatDateTime(iso: string | null, lang: 'ar' | 'en'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

function formatRelativeTime(
  iso: string,
  lang: 'ar' | 'en',
  t: ReturnType<typeof getTranslator>,
): string {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return t.adminJustNow;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'ar' ? `منذ ${diffMin} ${t.adminMinutesAgo}` : `${diffMin}${t.adminMinutesAgo}`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return lang === 'ar' ? `منذ ${diffHr} ${t.adminHoursAgo}` : `${diffHr}${t.adminHoursAgo}`;
  const diffDays = Math.floor(diffHr / 24);
  return lang === 'ar' ? `منذ ${diffDays} ${t.adminDaysAgo}` : `${diffDays}${t.adminDaysAgo}`;
}

export const AdminDashboard: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const pairingServerUrl = useAppStore((s) => s.pairingServerUrl);
  const customProxyBase = useAppStore((s) => s.customProxyBase);
  const t = getTranslator(lang);

  const apiBase = useMemo(
    () => resolveDeviceApiBase(pairingServerUrl, customProxyBase) ?? '',
    [pairingServerUrl, customProxyBase],
  );

  const [token, setToken] = useState<string>(() => readSessionToken());
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  const [defaultMode, setDefaultMode] = useState<DefaultActivationMode>('open');
  const [trialDays, setTrialDays] = useState<number>(7);
  const [supportContact, setSupportContact] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadOverview = useCallback(
    async (activeToken: string) => {
      if (!activeToken) return;
      setLoading(true);
      setErrorMsg('');
      try {
        const data = await fetchAdminOverview(activeToken, apiBase);
        setOverview(data);
        setDefaultMode(data.settings.default_mode);
        setTrialDays(data.settings.trial_days);
        setSupportContact(data.settings.support_contact || '');
        const drafts: Record<string, string> = {};
        for (const d of data.devices) {
          drafts[d.device_id] = d.admin_note || '';
        }
        setNoteDrafts(drafts);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === 'UNAUTHORIZED') {
          writeSessionToken('');
          setToken('');
          setOverview(null);
        } else if (msg === 'DB_UNCONFIGURED' || msg === 'ADMIN_UNCONFIGURED') {
          setErrorMsg(t.adminUnconfigured);
        } else {
          setErrorMsg(msg);
        }
      } finally {
        setLoading(false);
      }
    },
    [apiBase, t.adminUnconfigured],
  );

  useEffect(() => {
    if (token) {
      void loadOverview(token);
    }
  }, [token, loadOverview]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoginLoading(true);
    try {
      const res = await adminLogin(password, apiBase);
      writeSessionToken(res.token);
      setToken(res.token);
      setPassword('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'UNAUTHORIZED') {
        setLoginError(t.adminInvalidPassword);
      } else if (msg === 'ADMIN_UNCONFIGURED') {
        setLoginError(t.adminUnconfigured);
      } else {
        setLoginError(msg);
      }
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    writeSessionToken('');
    setToken('');
    setOverview(null);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSavingSettings(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const updated = await patchAdminSettings(
        token,
        {
          default_mode: defaultMode,
          trial_days: Math.max(1, Math.min(3650, Number(trialDays) || 7)),
          support_contact: supportContact.trim(),
        },
        apiBase,
      );
      setOverview((prev) => (prev ? { ...prev, settings: updated } : prev));
      setBannerMsg(t.adminSettingsSaved);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeviceUpdate = async (
    deviceId: string,
    patch: { status?: AdminDeviceRecord['status']; admin_note?: string | null; expires_at?: string | null },
  ) => {
    if (!token) return;
    setBusyDeviceId(deviceId);
    setErrorMsg('');
    try {
      await patchAdminDevice(token, deviceId, patch, apiBase);
      await loadOverview(token);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleAddDuration = async (device: AdminDeviceRecord, days: number) => {
    const nowMs = Date.now();
    const currentExpMs = device.expires_at ? new Date(device.expires_at).getTime() : 0;
    const baseMs = Number.isFinite(currentExpMs) && currentExpMs > nowMs ? currentExpMs : nowMs;
    const nextIso = new Date(baseMs + days * 86_400_000).toISOString();
    await handleDeviceUpdate(device.device_id, {
      status: 'active',
      expires_at: nextIso,
    });
  };

  const handleDeleteDevice = async (deviceId: string) => {
    if (!token) return;
    setBusyDeviceId(deviceId);
    setErrorMsg('');
    try {
      await deleteAdminDevice(token, deviceId, apiBase);
      setConfirmDeleteId(null);
      await loadOverview(token);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyDeviceId(null);
    }
  };

  const filteredDevices = useMemo(() => {
    const list = overview?.devices ?? [];
    const q = normalizeArabic(searchQuery.trim()).toLowerCase();
    if (!q) return list;
    return list.filter((d) => {
      const idMatch = d.device_id.toLowerCase().includes(q);
      const labelMatch = normalizeArabic(d.playlist_label || '').toLowerCase().includes(q);
      const noteMatch = normalizeArabic(d.admin_note || '').toLowerCase().includes(q);
      return idMatch || labelMatch || noteMatch;
    });
  }, [overview?.devices, searchQuery]);

  if (!token) {
    return (
      <div
        data-testid="admin-login-screen"
        className="min-h-screen bg-[#070B14] text-white flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md bg-[#0F172A] border border-[#2A3B5C] rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CinevaMark className="w-11 h-11 shrink-0" />
              <div>
                <h1 className="text-lg font-extrabold text-white">{t.adminTitle}</h1>
                <p className="text-xs text-[#94A3B8]">{t.adminSubtitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLanguage(lang === 'ar' ? 'en' : 'ar')}
              className="px-3 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] text-xs font-bold text-[#67E8F9]"
            >
              <Globe className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
                {t.adminPasswordLabel}
              </label>
              <div className="relative">
                <input
                  dir="ltr"
                  data-testid="admin-password-input"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.adminPasswordPlaceholder}
                  className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-4 py-3 ps-10 text-sm text-white placeholder:text-[#94A3B8]"
                />
                <Lock className="w-4 h-4 text-[#67E8F9] absolute start-3.5 top-3.5" />
              </div>
            </div>

            {loginError && (
              <div
                role="alert"
                data-testid="admin-login-error"
                className="rounded-xl bg-[#4C0519] border border-[#F43F5E] px-4 py-3 text-xs font-semibold text-[#FFE4E6] flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-[#FB7185]" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              data-testid="admin-login-submit"
              disabled={loginLoading}
              className="w-full py-3.5 rounded-2xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loginLoading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{t.adminLoginBtn}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  const nowMs = Date.now();

  return (
    <div
      data-testid="admin-dashboard"
      className="min-h-screen bg-[#070B14] text-white p-4 sm:p-8"
    >
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#2A3B5C]">
          <div className="flex items-center gap-3">
            <CinevaMark className="w-11 h-11 shrink-0" />
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white">{t.adminTitle}</h1>
              <p className="text-xs text-[#94A3B8]">{t.adminSubtitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="admin-btn-refresh"
              onClick={() => void loadOverview(token)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-xs font-bold text-white"
            >
              <RefreshCw className={`w-4 h-4 text-[#22D3EE] ${loading ? 'animate-spin' : ''}`} />
              <span>{t.adminRefresh}</span>
            </button>

            <button
              type="button"
              onClick={() => setLanguage(lang === 'ar' ? 'en' : 'ar')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-xs font-bold text-[#67E8F9]"
            >
              <Globe className="w-4 h-4" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>

            <button
              type="button"
              data-testid="admin-btn-logout"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#4C0519] hover:bg-[#881337] border border-[#F43F5E] text-xs font-bold text-[#FFE4E6]"
            >
              <LogOut className="w-4 h-4" />
              <span>{t.adminLogout}</span>
            </button>
          </div>
        </header>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-2xl bg-[#4C0519] border border-[#F43F5E] px-4 py-3 text-sm font-semibold text-[#FFE4E6] flex items-center gap-2"
          >
            <AlertCircle className="w-5 h-5 shrink-0 text-[#FB7185]" />
            <span>{errorMsg}</span>
          </div>
        )}

        {bannerMsg && (
          <div className="rounded-2xl bg-[#064E3B] border border-[#10B981] px-4 py-3 text-sm font-semibold text-[#6EE7B7] flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{bannerMsg}</span>
          </div>
        )}

        {/* 4 KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-2xl p-4 sm:p-5 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#94A3B8]">
              <span>{t.adminTotalDevices}</span>
              <Users className="w-4 h-4 text-[#22D3EE]" />
            </div>
            <div data-testid="kpi-total" className="text-2xl sm:text-3xl font-extrabold text-white">
              {overview?.stats.total ?? 0}
            </div>
          </div>

          <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-2xl p-4 sm:p-5 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#94A3B8]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#10B981] inline-block" />
                {t.adminOnlineNow}
              </span>
              <Activity className="w-4 h-4 text-[#10B981]" />
            </div>
            <div data-testid="kpi-online" className="text-2xl sm:text-3xl font-extrabold text-[#6EE7B7]">
              {overview?.stats.online_now ?? 0}
            </div>
          </div>

          <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-2xl p-4 sm:p-5 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#94A3B8]">
              <span>{t.adminActiveDevices}</span>
              <Shield className="w-4 h-4 text-[#38BDF8]" />
            </div>
            <div data-testid="kpi-active" className="text-2xl sm:text-3xl font-extrabold text-[#67E8F9]">
              {overview?.stats.active ?? 0}
            </div>
          </div>

          <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-2xl p-4 sm:p-5 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#94A3B8]">
              <span>{t.adminBlockedOrExpired}</span>
              <Ban className="w-4 h-4 text-[#FB7185]" />
            </div>
            <div data-testid="kpi-blocked" className="text-2xl sm:text-3xl font-extrabold text-[#FDA4AF]">
              {overview?.stats.blocked_or_expired ?? 0}
            </div>
          </div>
        </section>

        {/* Global Settings Panel */}
        <section className="bg-[#0F172A] border border-[#2A3B5C] rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 text-[#22D3EE] font-bold text-sm">
            <Settings2 className="w-4 h-4" />
            <span>{t.adminSettingsTitle}</span>
          </div>

          <form onSubmit={handleSaveSettings} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-5 space-y-1.5">
              <div className="text-xs font-semibold text-[#E2E8F0]">{t.adminDefaultModeLabel}</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'open', label: t.adminModeOpen },
                    { id: 'trial', label: t.adminModeTrial },
                    { id: 'locked', label: t.adminModeLocked },
                  ] as Array<{ id: DefaultActivationMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`admin-mode-${m.id}`}
                    onClick={() => setDefaultMode(m.id)}
                    className={`py-2.5 px-2 rounded-xl text-xs font-bold border text-center ${
                      defaultMode === m.id
                        ? 'bg-[#06B6D4] text-[#030712] border-[#22D3EE]'
                        : 'bg-[#162033] text-white border-[#2A3B5C] hover:bg-[#1E293B]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
                {t.adminTrialDaysLabel}
              </label>
              <input
                dir="ltr"
                data-testid="admin-trial-days"
                type="number"
                min={1}
                max={3650}
                value={trialDays}
                onChange={(e) => setTrialDays(Number(e.target.value) || 7)}
                className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-3 py-2.5 text-sm text-white"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
                {t.adminSupportContactLabel}
              </label>
              <input
                data-testid="admin-support-contact"
                type="text"
                value={supportContact}
                onChange={(e) => setSupportContact(e.target.value)}
                placeholder={t.adminSupportContactPlaceholder}
                className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-3 py-2.5 text-sm text-white placeholder:text-[#94A3B8]"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                data-testid="admin-save-settings"
                disabled={savingSettings}
                className="w-full py-2.5 px-4 rounded-xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] font-extrabold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {savingSettings ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>{t.save}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Search Bar */}
        <section className="relative">
          <Search className="w-4 h-4 text-[#67E8F9] absolute start-4 top-3.5" />
          <input
            data-testid="admin-search-input"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.adminSearchPlaceholder}
            className="w-full rounded-2xl bg-[#0F172A] border border-[#2A3B5C] py-3 ps-11 pe-4 text-sm text-white placeholder:text-[#94A3B8]"
          />
        </section>

        {/* Devices List */}
        <section className="space-y-3">
          {filteredDevices.length === 0 ? (
            <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-3xl p-10 text-center text-sm text-[#94A3B8]">
              {t.adminNoDevices}
            </div>
          ) : (
            filteredDevices.map((d) => {
              const lastSeenMs = new Date(d.last_seen).getTime();
              const isOnline = Number.isFinite(lastSeenMs) && nowMs - lastSeenMs <= ONLINE_WINDOW_MS;
              const isExpired =
                d.status === 'active' &&
                Boolean(d.expires_at) &&
                new Date(d.expires_at!).getTime() <= nowMs;
              const isBusy = busyDeviceId === d.device_id;
              const draftNote = noteDrafts[d.device_id] ?? d.admin_note ?? '';
              const noteDirty = draftNote !== (d.admin_note || '');

              const badgeClass =
                d.status === 'blocked' || isExpired
                  ? 'bg-[#4C0519] border-[#F43F5E] text-[#FDA4AF]'
                  : d.status === 'pending'
                    ? 'bg-[#451A03] border-[#F59E0B] text-[#FDE68A]'
                    : 'bg-[#064E3B] border-[#10B981] text-[#6EE7B7]';

              const badgeLabel =
                d.status === 'blocked'
                  ? t.deviceStatusBlocked
                  : d.status === 'pending'
                    ? t.deviceStatusPending
                    : isExpired
                      ? t.adminExpiredBadge
                      : t.deviceStatusActive;

              return (
                <article
                  key={d.device_id}
                  data-testid={`admin-device-${d.device_id}`}
                  className="bg-[#0F172A] border border-[#2A3B5C] rounded-3xl p-4 sm:p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          className={`w-2.5 h-2.5 rounded-full inline-block ${
                            isOnline ? 'bg-[#10B981]' : 'bg-[#475569]'
                          }`}
                          title={isOnline ? t.adminOnlineBadge : t.adminLastSeen}
                        />
                        <span
                          dir="ltr"
                          className="text-base sm:text-lg font-mono font-extrabold tracking-wider text-white"
                        >
                          {d.device_id}
                        </span>
                        <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${badgeClass}`}>
                          {badgeLabel}
                        </span>
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#162033] border border-[#2A3B5C] text-[#67E8F9]">
                          {d.platform} • v{d.app_version}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#CBD5E1]">
                        <span>
                          <strong className="text-[#94A3B8]">{t.adminPlaylistLabel}: </strong>
                          {d.playlist_label || <span className="text-[#64748B]">{t.adminNoLabel}</span>}
                        </span>
                        <span>
                          <strong className="text-[#94A3B8]">{t.adminLastSeen}: </strong>
                          {formatRelativeTime(d.last_seen, lang, t)}
                        </span>
                        <span>
                          <strong className="text-[#94A3B8]">{t.adminExpiresAt}: </strong>
                          {d.expires_at ? formatDateTime(d.expires_at, lang) : t.deviceUnlimited}
                        </span>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleDeviceUpdate(d.device_id, {
                            status: 'active',
                            expires_at: null,
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#064E3B] hover:bg-[#065F46] border border-[#10B981] text-xs font-bold text-[#6EE7B7] disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t.adminActivateUnlimited}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAddDuration(d, 30)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#083344] hover:bg-[#0E7490] border border-[#06B6D4] text-xs font-bold text-[#67E8F9] disabled:opacity-50"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>{t.adminPlus30Days}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAddDuration(d, 365)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1E1B4B] hover:bg-[#312E81] border border-[#6366F1] text-xs font-bold text-[#C7D2FE] disabled:opacity-50"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>{t.adminPlus1Year}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleDeviceUpdate(d.device_id, { status: 'blocked' })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#451A03] hover:bg-[#78350F] border border-[#F59E0B] text-xs font-bold text-[#FDE68A] disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>{t.adminBlock}</span>
                      </button>

                      {confirmDeleteId === d.device_id ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteDevice(d.device_id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#E11D48] hover:bg-[#F43F5E] border border-[#FB7185] text-xs font-bold text-white disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t.adminConfirmDelete}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(d.device_id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#4C0519] hover:bg-[#881337] border border-[#F43F5E] text-xs font-bold text-[#FDA4AF] disabled:opacity-50"
                          aria-label={t.delete}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t.delete}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline Admin Note */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={draftNote}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({ ...prev, [d.device_id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && noteDirty) {
                          e.preventDefault();
                          void handleDeviceUpdate(d.device_id, {
                            admin_note: draftNote.trim() || null,
                          });
                        }
                      }}
                      placeholder={t.adminNotePlaceholder}
                      className="flex-1 rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-3.5 py-2 text-xs sm:text-sm text-white placeholder:text-[#64748B]"
                    />
                    {noteDirty && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleDeviceUpdate(d.device_id, {
                            admin_note: draftNote.trim() || null,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] text-xs font-extrabold shrink-0"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{t.adminSaveNote}</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </section>
      </div>
    </div>
  );
};
