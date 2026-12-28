import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Ban,
  CalendarPlus,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Laptop,
  Layers,
  Loader2,
  Lock,
  LogOut,
  Play,
  Radar,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Smartphone,
  Trash2,
  Tv,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { normalizeArabic } from '../../utils/arabicSearch';
import {
  adminLogin,
  deleteAdminDevice,
  fetchAdminOverview,
  forceExclusiveAdminDevice,
  inspectAdminSubscription,
  kickAdminDevice,
  patchAdminDevice,
  patchAdminSettings,
  resolveDeviceApiBase,
  type AdminDeviceRecord,
  type AdminOverviewResponse,
  type DefaultActivationMode,
  type DeviceType,
  type ExclusiveScope,
  type SubscriptionInspectResponse,
} from '../../services/device';
import { CinevaMark } from '../Common/CinevaLogo';

const ADMIN_TOKEN_SESSION_KEY = 'cineva_admin_token';
const ONLINE_WINDOW_MS = 2 * 60 * 1000;

type DeviceFilterMode = 'all' | 'online' | 'tv' | 'mobile' | 'desktop';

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
  if (diffMin < 60) {
    return lang === 'ar' ? `منذ ${diffMin} ${t.adminMinutesAgo}` : `${diffMin}${t.adminMinutesAgo}`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return lang === 'ar' ? `منذ ${diffHr} ${t.adminHoursAgo}` : `${diffHr}${t.adminHoursAgo}`;
  }
  const diffDays = Math.floor(diffHr / 24);
  return lang === 'ar' ? `منذ ${diffDays} ${t.adminDaysAgo}` : `${diffDays}${t.adminDaysAgo}`;
}

function getDeviceTypeMeta(
  deviceType: DeviceType | undefined,
  t: ReturnType<typeof getTranslator>,
): { label: string; Icon: React.FC<{ className?: string }>; chipClass: string } {
  if (deviceType === 'lg_tv') {
    return {
      label: t.deviceTypeLgTv,
      Icon: Tv,
      chipClass: 'bg-[#083344] border-[#06B6D4] text-[#67E8F9]',
    };
  }
  if (deviceType === 'android_tv') {
    return {
      label: t.deviceTypeAndroidTv,
      Icon: Tv,
      chipClass: 'bg-[#1E1B4B] border-[#6366F1] text-[#C7D2FE]',
    };
  }
  if (deviceType === 'mobile') {
    return {
      label: t.deviceTypeMobile,
      Icon: Smartphone,
      chipClass: 'bg-[#064E3B] border-[#10B981] text-[#6EE7B7]',
    };
  }
  return {
    label: t.deviceTypeDesktop,
    Icon: Laptop,
    chipClass: 'bg-[#1E293B] border-[#475569] text-[#E2E8F0]',
  };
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

  // Section A — Subscription Inspector state
  const [inspectHost, setInspectHost] = useState('');
  const [inspectUser, setInspectUser] = useState('');
  const [inspectPass, setInspectPass] = useState('');
  const [showInspectPass, setShowInspectPass] = useState(false);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState('');
  const [inspectResult, setInspectResult] = useState<SubscriptionInspectResponse | null>(null);

  // Section B — Global settings + filtering state
  const [defaultMode, setDefaultMode] = useState<DefaultActivationMode>('open');
  const [trialDays, setTrialDays] = useState<number>(7);
  const [supportContact, setSupportContact] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<DeviceFilterMode>('all');
  const [groupBySub, setGroupBySub] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exclusiveTarget, setExclusiveTarget] = useState<AdminDeviceRecord | null>(null);
  const [exclusiveScope, setExclusiveScope] = useState<ExclusiveScope>('same_subscription');
  const [exclusiveSubmitting, setExclusiveSubmitting] = useState(false);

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

  const filteredDevices = useMemo(() => {
    const list = overview?.devices ?? [];
    const nowMs = Date.now();
    const q = normalizeArabic(searchQuery.trim()).toLowerCase();
    return list.filter((d) => {
      const lastSeenMs = new Date(d.last_seen).getTime();
      const isOnline = Number.isFinite(lastSeenMs) && nowMs - lastSeenMs <= ONLINE_WINDOW_MS;
      if (filterMode === 'online' && !isOnline) return false;
      if (filterMode === 'tv' && d.device_type !== 'lg_tv' && d.device_type !== 'android_tv') {
        return false;
      }
      if (filterMode === 'mobile' && d.device_type !== 'mobile') return false;
      if (filterMode === 'desktop' && d.device_type !== 'desktop') return false;
      if (!q) return true;
      const fields = [
        d.device_id,
        d.playlist_label || '',
        d.playlist_name || '',
        d.subscription_host || '',
        d.subscription_user || '',
        d.admin_note || '',
      ];
      return fields.some((f) => normalizeArabic(f).toLowerCase().includes(q));
    });
  }, [overview?.devices, searchQuery, filterMode]);

  const groupedDevices = useMemo(() => {
    const groups = new Map<string, AdminDeviceRecord[]>();
    for (const d of filteredDevices) {
      const key =
        d.subscription_host && d.subscription_user
          ? `${d.subscription_user} @ ${d.subscription_host}`
          : '__none__';
      const arr = groups.get(key) ?? [];
      arr.push(d);
      groups.set(key, arr);
    }
    return Array.from(groups.entries()).sort((a, b) => {
      if (a[0] === '__none__') return 1;
      if (b[0] === '__none__') return -1;
      return b[1].length - a[1].length;
    });
  }, [filteredDevices]);

  const derivedStats = useMemo(() => {
    const list = overview?.devices ?? [];
    const nowMs = Date.now();
    let onlineNow = 0;
    let tvCount = 0;
    let mobileCount = 0;
    let desktopCount = 0;
    for (const d of list) {
      const ms = new Date(d.last_seen).getTime();
      if (Number.isFinite(ms) && nowMs - ms <= ONLINE_WINDOW_MS) onlineNow++;
      if (d.device_type === 'lg_tv' || d.device_type === 'android_tv') tvCount++;
      else if (d.device_type === 'mobile') mobileCount++;
      else desktopCount++;
    }
    return {
      total: overview?.stats.total ?? list.length,
      online_now: overview?.stats.online_now ?? onlineNow,
      tv_count: overview?.stats.tv_count ?? tvCount,
      mobile_count: overview?.stats.mobile_count ?? mobileCount,
      desktop_count: overview?.stats.desktop_count ?? desktopCount,
    };
  }, [overview]);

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
    setInspectResult(null);
  };

  const handleInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setInspectLoading(true);
    setInspectError('');
    setInspectResult(null);
    try {
      const data = await inspectAdminSubscription(
        token,
        {
          serverUrl: inspectHost.trim(),
          username: inspectUser.trim(),
          password: inspectPass.trim(),
        },
        apiBase,
      );
      setInspectResult(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setInspectError(msg);
    } finally {
      setInspectLoading(false);
    }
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
    setBannerMsg('');
    try {
      const updated = await patchAdminDevice(token, deviceId, patch, apiBase);
      setInspectResult((prev) =>
        prev
          ? {
              ...prev,
              connected_devices: prev.connected_devices.map((x) =>
                x.device_id === deviceId ? updated : x,
              ),
            }
          : prev,
      );
      await loadOverview(token);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleKickDevice = async (deviceId: string) => {
    if (!token) return;
    setBusyDeviceId(deviceId);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const updated = await kickAdminDevice(token, deviceId, apiBase);
      setBannerMsg(t.adminKickedBanner);
      setInspectResult((prev) =>
        prev
          ? {
              ...prev,
              connected_devices: prev.connected_devices.map((x) =>
                x.device_id === deviceId ? updated : x,
              ),
            }
          : prev,
      );
      await loadOverview(token);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyDeviceId(null);
    }
  };

  const countSameSubTargets = (target: AdminDeviceRecord): number => {
    if (!target.subscription_host || !target.subscription_user) return 0;
    const tUser = target.subscription_user.toLowerCase();
    const tHost = target.subscription_host.toLowerCase();
    const all = overview?.devices ?? [];
    return all.filter(
      (d) =>
        d.device_id !== target.device_id &&
        d.subscription_user?.toLowerCase() === tUser &&
        d.subscription_host?.toLowerCase() === tHost,
    ).length;
  };

  const countAllOtherTargets = (target: AdminDeviceRecord): number => {
    const all = overview?.devices ?? [];
    return all.filter((d) => d.device_id !== target.device_id).length;
  };

  const openExclusiveModal = (device: AdminDeviceRecord) => {
    const hasSub = Boolean(device.subscription_host && device.subscription_user);
    setExclusiveTarget(device);
    setExclusiveScope(hasSub ? 'same_subscription' : 'all_other_devices');
  };

  const handleConfirmExclusive = async () => {
    if (!token || !exclusiveTarget) return;
    setExclusiveSubmitting(true);
    setErrorMsg('');
    setBannerMsg('');
    try {
      const res = await forceExclusiveAdminDevice(
        token,
        exclusiveTarget.device_id,
        exclusiveScope,
        apiBase,
      );
      setExclusiveTarget(null);
      setBannerMsg(
        `${t.adminExclusiveDonePrefix} ${res.kicked_count} ${t.adminExclusiveDevicesUnit}`,
      );
      await loadOverview(token);
      setInspectResult((prev) =>
        prev
          ? {
              ...prev,
              connected_devices: prev.connected_devices.map((x) => {
                if (x.device_id === res.target_device_id) return res.device;
                if (res.kicked_device_ids.includes(x.device_id)) {
                  return {
                    ...x,
                    kick_requested_at: new Date().toISOString(),
                    kick_reason: 'exclusive_transfer',
                    is_playing: false,
                    exclusive_owner: false,
                  };
                }
                return x;
              }),
            }
          : prev,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setExclusiveSubmitting(false);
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
    setBannerMsg('');
    try {
      await deleteAdminDevice(token, deviceId, apiBase);
      setConfirmDeleteId(null);
      setInspectResult((prev) =>
        prev
          ? {
              ...prev,
              connected_devices: prev.connected_devices.filter((x) => x.device_id !== deviceId),
              connected_summary: {
                ...prev.connected_summary,
                total: Math.max(0, prev.connected_summary.total - 1),
              },
            }
          : prev,
      );
      await loadOverview(token);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyDeviceId(null);
    }
  };

  const renderDeviceCard = (d: AdminDeviceRecord, compact = false) => {
    const nowMs = Date.now();
    const lastSeenMs = new Date(d.last_seen).getTime();
    const isOnline = Number.isFinite(lastSeenMs) && nowMs - lastSeenMs <= ONLINE_WINDOW_MS;
    const isExpired =
      d.status === 'active' &&
      Boolean(d.expires_at) &&
      new Date(d.expires_at!).getTime() <= nowMs;
    const isBusy = busyDeviceId === d.device_id;
    const draftNote = noteDrafts[d.device_id] ?? d.admin_note ?? '';
    const noteDirty = draftNote !== (d.admin_note || '');
    const typeMeta = getDeviceTypeMeta(d.device_type, t);
    const TypeIcon = typeMeta.Icon;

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
        key={`${compact ? 'ins-' : ''}${d.device_id}`}
        data-testid={compact ? `inspector-device-${d.device_id}` : `admin-device-${d.device_id}`}
        className="bg-[#0F172A] border border-[#2A3B5C] rounded-2xl sm:rounded-3xl p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full inline-block ${
                  isOnline ? 'bg-[#10B981]' : 'bg-[#475569]'
                }`}
                title={isOnline ? t.adminOnlineBadge : t.adminLastSeen}
              />
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${typeMeta.chipClass}`}
              >
                <TypeIcon className="w-3.5 h-3.5" />
                <span>{typeMeta.label}</span>
              </span>
              <span
                dir="ltr"
                className="text-base sm:text-lg font-mono font-extrabold tracking-wider text-white"
              >
                {d.device_id}
              </span>
              <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${badgeClass}`}>
                {badgeLabel}
              </span>
              {isOnline && d.is_playing && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#083344] border border-[#22D3EE] text-[#67E8F9]">
                  <Play className="w-3 h-3 fill-[#67E8F9]" />
                  <span>{t.adminPlayingNow}</span>
                </span>
              )}
              {d.exclusive_owner && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#083344] border border-[#22D3EE] text-[#67E8F9]">
                  <ShieldCheck className="w-3 h-3" />
                  <span>{t.adminExclusiveOwnerBadge}</span>
                </span>
              )}
              {d.kick_requested_at && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#451A03] border border-[#F59E0B] text-[#FDE68A]">
                  {t.adminKickPending}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#CBD5E1]">
              <span>
                <strong className="text-[#94A3B8]">{t.adminPlaylistLabel}: </strong>
                {d.playlist_name || d.playlist_label || (
                  <span className="text-[#64748B]">{t.adminNoLabel}</span>
                )}
              </span>
              <span>
                <strong className="text-[#94A3B8]">{t.adminSubscriptionLabel}: </strong>
                {d.subscription_host && d.subscription_user ? (
                  <span dir="ltr" className="font-mono text-[#67E8F9]">
                    {d.subscription_user} @ {d.subscription_host}
                  </span>
                ) : (
                  <span className="text-[#64748B]">{t.adminNoActiveSub}</span>
                )}
              </span>
              <span>
                <strong className="text-[#94A3B8]">{t.adminLastSeen}: </strong>
                {formatRelativeTime(d.last_seen, lang, t)}
              </span>
              {!compact && (
                <span>
                  <strong className="text-[#94A3B8]">{t.adminExpiresAt}: </strong>
                  {d.expires_at ? formatDateTime(d.expires_at, lang) : t.deviceUnlimited}
                </span>
              )}
              <span className="text-[#94A3B8]">
                {d.platform} • v{d.app_version}
              </span>
            </div>
          </div>

          {/* Primary Controls: Force Exclusive, Kick, Block/Unblock, Delete (+ duration buttons on full view) */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid={compact ? `inspector-exclusive-${d.device_id}` : `admin-exclusive-${d.device_id}`}
              disabled={isBusy || exclusiveSubmitting}
              onClick={() => openExclusiveModal(d)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#06B6D4] hover:bg-[#22D3EE] border border-[#67E8F9] text-xs font-extrabold text-[#030712] disabled:opacity-50"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{t.adminForceExclusive}</span>
            </button>

            <button
              type="button"
              data-testid={compact ? `inspector-kick-${d.device_id}` : `admin-kick-${d.device_id}`}
              disabled={isBusy}
              onClick={() => void handleKickDevice(d.device_id)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7C2D12] hover:bg-[#9A3412] border border-[#FB923C] text-xs font-bold text-[#FFEDD5] disabled:opacity-50"
            >
              <UserX className="w-3.5 h-3.5" />
              <span>{t.adminKick}</span>
            </button>

            <button
              type="button"
              data-testid={compact ? `inspector-toggle-block-${d.device_id}` : `admin-toggle-block-${d.device_id}`}
              disabled={isBusy}
              onClick={() =>
                void handleDeviceUpdate(d.device_id, {
                  status: d.status === 'blocked' ? 'active' : 'blocked',
                })
              }
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold disabled:opacity-50 ${
                d.status === 'blocked'
                  ? 'bg-[#064E3B] hover:bg-[#065F46] border-[#10B981] text-[#6EE7B7]'
                  : 'bg-[#451A03] hover:bg-[#78350F] border-[#F59E0B] text-[#FDE68A]'
              }`}
            >
              {d.status === 'blocked' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Ban className="w-3.5 h-3.5" />
              )}
              <span>{d.status === 'blocked' ? t.adminUnblock : t.adminBlock}</span>
            </button>

            {confirmDeleteId === d.device_id ? (
              <button
                type="button"
                data-testid={compact ? `inspector-confirm-delete-${d.device_id}` : `admin-confirm-delete-${d.device_id}`}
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
                data-testid={compact ? `inspector-delete-${d.device_id}` : `admin-delete-${d.device_id}`}
                disabled={isBusy}
                onClick={() => setConfirmDeleteId(d.device_id)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#4C0519] hover:bg-[#881337] border border-[#F43F5E] text-xs font-bold text-[#FDA4AF] disabled:opacity-50"
                aria-label={t.delete}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.delete}</span>
              </button>
            )}

            {!compact && (
              <>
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
              </>
            )}
          </div>
        </div>

        {/* Inline Admin Note (full table) */}
        {!compact && (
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
        )}
      </article>
    );
  };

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

        {/* 5 KPI Summary Cards */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
          <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#94A3B8]">
              <span>{t.adminTotalDevices}</span>
              <Users className="w-4 h-4 text-[#22D3EE]" />
            </div>
            <div data-testid="kpi-total" className="text-2xl sm:text-3xl font-extrabold text-white">
              {derivedStats.total}
            </div>
          </div>

          <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#94A3B8]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#10B981] inline-block" />
                {t.adminOnlineNow}
              </span>
              <Activity className="w-4 h-4 text-[#10B981]" />
            </div>
            <div data-testid="kpi-online" className="text-2xl sm:text-3xl font-extrabold text-[#6EE7B7]">
              {derivedStats.online_now}
            </div>
          </div>

          <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#94A3B8]">
              <span>{t.adminSmartTvs}</span>
              <Tv className="w-4 h-4 text-[#38BDF8]" />
            </div>
            <div data-testid="kpi-tvs" className="text-2xl sm:text-3xl font-extrabold text-[#67E8F9]">
              {derivedStats.tv_count}
            </div>
          </div>

          <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#94A3B8]">
              <span>{t.adminPhones}</span>
              <Smartphone className="w-4 h-4 text-[#34D399]" />
            </div>
            <div data-testid="kpi-mobile" className="text-2xl sm:text-3xl font-extrabold text-[#6EE7B7]">
              {derivedStats.mobile_count}
            </div>
          </div>

          <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#94A3B8]">
              <span>{t.adminLaptops}</span>
              <Laptop className="w-4 h-4 text-[#A5B4FC]" />
            </div>
            <div data-testid="kpi-desktop" className="text-2xl sm:text-3xl font-extrabold text-[#C7D2FE]">
              {derivedStats.desktop_count}
            </div>
          </div>
        </section>

        {/* Section A — Xtream Subscription Inspector */}
        <section
          data-testid="admin-subscription-inspector"
          className="bg-[#0F172A] border border-[#06B6D4]/50 rounded-3xl p-5 sm:p-6 space-y-4 shadow-xl"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[#22D3EE] font-extrabold text-base">
              <Radar className="w-5 h-5" />
              <h2>{t.adminInspectorTitle}</h2>
            </div>
            <p className="text-xs text-[#94A3B8]">{t.adminInspectorSubtitle}</p>
          </div>

          <form onSubmit={handleInspect} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
                {t.adminInspectHostLabel}
              </label>
              <input
                dir="ltr"
                data-testid="admin-inspect-host"
                type="text"
                required
                value={inspectHost}
                onChange={(e) => setInspectHost(e.target.value)}
                placeholder="https://provider.tv:443"
                className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-3.5 py-2.5 text-sm text-white placeholder:text-[#64748B]"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
                {t.username}
              </label>
              <input
                dir="ltr"
                data-testid="admin-inspect-user"
                type="text"
                required
                value={inspectUser}
                onChange={(e) => setInspectUser(e.target.value)}
                placeholder={t.usernamePlaceholder}
                className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-3.5 py-2.5 text-sm text-white placeholder:text-[#64748B]"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-[#E2E8F0] mb-1.5">
                {t.password}
              </label>
              <div className="relative">
                <input
                  dir="ltr"
                  data-testid="admin-inspect-pass"
                  type={showInspectPass ? 'text' : 'password'}
                  required
                  value={inspectPass}
                  onChange={(e) => setInspectPass(e.target.value)}
                  placeholder={t.passwordPlaceholder}
                  className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-3.5 py-2.5 pe-10 text-sm text-white placeholder:text-[#64748B]"
                />
                <button
                  type="button"
                  onClick={() => setShowInspectPass((v) => !v)}
                  className="absolute inset-y-0 end-2 flex items-center text-[#94A3B8] hover:text-white"
                  aria-label="Toggle password"
                >
                  {showInspectPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                data-testid="admin-inspect-submit"
                disabled={inspectLoading}
                className="w-full py-2.5 px-4 rounded-xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] font-extrabold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {inspectLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Radar className="w-4 h-4" />
                )}
                <span>{inspectLoading ? t.adminInspecting : t.adminInspectBtn}</span>
              </button>
            </div>
          </form>

          {inspectError && (
            <div
              role="alert"
              data-testid="admin-inspect-error"
              className="rounded-xl bg-[#4C0519] border border-[#F43F5E] px-4 py-3 text-xs font-semibold text-[#FFE4E6] flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-[#FB7185]" />
              <span>{inspectError}</span>
            </div>
          )}

          {inspectResult && (
            <div data-testid="admin-inspect-result" className="space-y-4 pt-2 border-t border-[#2A3B5C]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`px-3 py-1 rounded-full border text-xs font-extrabold ${
                      !inspectResult.subscription.authenticated || inspectResult.subscription.expired
                        ? 'bg-[#4C0519] border-[#F43F5E] text-[#FDA4AF]'
                        : 'bg-[#064E3B] border-[#10B981] text-[#6EE7B7]'
                    }`}
                  >
                    {!inspectResult.subscription.authenticated
                      ? t.adminInspectInvalidCreds
                      : inspectResult.subscription.expired
                        ? t.statusExpired
                        : inspectResult.subscription.status || t.statusActive}
                  </span>

                  <span
                    dir="ltr"
                    data-testid="admin-inspect-connections"
                    className="px-3.5 py-1 rounded-full bg-[#083344] border border-[#22D3EE] text-xs font-extrabold text-[#67E8F9]"
                  >
                    {t.adminConnectionsLabel}: {inspectResult.subscription.active_cons} /{' '}
                    {inspectResult.subscription.max_connections ?? '∞'}
                  </span>

                  <span className="text-xs text-[#CBD5E1]">
                    <strong className="text-[#94A3B8]">{t.expiresAt}: </strong>
                    {inspectResult.subscription.exp_date
                      ? formatDateTime(inspectResult.subscription.exp_date, lang)
                      : t.deviceUnlimited}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-[#162033] text-[#67E8F9] font-bold inline-flex items-center gap-1">
                    <Tv className="w-3.5 h-3.5" />
                    {inspectResult.connected_summary.tv_count}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#162033] text-[#6EE7B7] font-bold inline-flex items-center gap-1">
                    <Smartphone className="w-3.5 h-3.5" />
                    {inspectResult.connected_summary.mobile_count}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#162033] text-[#C7D2FE] font-bold inline-flex items-center gap-1">
                    <Laptop className="w-3.5 h-3.5" />
                    {inspectResult.connected_summary.desktop_count}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-bold text-[#CBD5E1]">
                  {t.adminConnectedDevicesTitle} ({inspectResult.connected_devices.length})
                </h3>
                {inspectResult.connected_devices.length === 0 ? (
                  <div className="rounded-2xl bg-[#0B1221] border border-[#2A3B5C] p-5 text-center text-xs text-[#94A3B8]">
                    {t.adminNoConnectedDevices}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {inspectResult.connected_devices.map((d) => renderDeviceCard(d, true))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Section B — Live Devices & Subscriptions Control Table */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-extrabold text-white">{t.adminControlTableTitle}</h2>

            <button
              type="button"
              data-testid="admin-toggle-group"
              onClick={() => setGroupBySub((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold ${
                groupBySub
                  ? 'bg-[#06B6D4] text-[#030712] border-[#22D3EE]'
                  : 'bg-[#162033] text-white border-[#2A3B5C] hover:bg-[#1E293B]'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>{groupBySub ? t.adminGroupBySub : t.adminUngrouped}</span>
            </button>
          </div>

          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#67E8F9] absolute start-4 top-3.5" />
              <input
                data-testid="admin-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.adminSearchPlaceholder}
                className="w-full rounded-2xl bg-[#0F172A] border border-[#2A3B5C] py-3 ps-11 pe-4 text-sm text-white placeholder:text-[#94A3B8]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: t.adminFilterAll },
                  { id: 'online', label: t.adminFilterOnline },
                  { id: 'tv', label: t.adminFilterTv },
                  { id: 'mobile', label: t.adminFilterMobile },
                  { id: 'desktop', label: t.adminFilterDesktop },
                ] as Array<{ id: DeviceFilterMode; label: string }>
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  data-testid={`admin-filter-${chip.id}`}
                  onClick={() => setFilterMode(chip.id)}
                  className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold ${
                    filterMode === chip.id
                      ? 'bg-[#06B6D4] text-[#030712] border-[#22D3EE]'
                      : 'bg-[#0F172A] text-[#CBD5E1] border-[#2A3B5C] hover:bg-[#162033]'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {filteredDevices.length === 0 ? (
            <div className="bg-[#0F172A] border border-[#2A3B5C] rounded-3xl p-10 text-center text-sm text-[#94A3B8]">
              {t.adminNoDevices}
            </div>
          ) : groupBySub ? (
            <div className="space-y-5">
              {groupedDevices.map(([groupKey, items]) => (
                <div key={groupKey} className="space-y-2.5">
                  <div className="flex items-center justify-between px-2">
                    <span
                      dir={groupKey === '__none__' ? undefined : 'ltr'}
                      className="text-sm font-extrabold text-[#67E8F9] font-mono"
                    >
                      {groupKey === '__none__' ? t.adminNoActiveSub : groupKey}
                    </span>
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#162033] text-white">
                      {items.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {items.map((d) => renderDeviceCard(d, false))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredDevices.map((d) => renderDeviceCard(d, false))}
            </div>
          )}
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
      </div>

      {/* Force Exclusive Confirmation Modal */}
      {exclusiveTarget && (() => {
        const hasSub = Boolean(exclusiveTarget.subscription_host && exclusiveTarget.subscription_user);
        const sameSubCount = countSameSubTargets(exclusiveTarget);
        const allOtherCount = countAllOtherTargets(exclusiveTarget);
        const willKickCount = exclusiveScope === 'same_subscription' ? sameSubCount : allOtherCount;
        const tMeta = getDeviceTypeMeta(exclusiveTarget.device_type, t);
        const TIcon = tMeta.Icon;

        return (
          <div
            data-testid="admin-exclusive-modal"
            className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => {
              if (!exclusiveSubmitting) setExclusiveTarget(null);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg bg-[#0F172A] border border-[#06B6D4] rounded-3xl p-6 space-y-5 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 text-[#22D3EE]">
                  <ShieldCheck className="w-6 h-6 shrink-0" />
                  <h3 className="text-lg font-extrabold text-white">
                    {t.adminExclusiveModalTitle}
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={exclusiveSubmitting}
                  onClick={() => setExclusiveTarget(null)}
                  className="p-1.5 rounded-xl bg-[#162033] text-[#CBD5E1] hover:text-white"
                  aria-label={t.close}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed">
                {t.adminExclusiveModalDesc}
              </p>

              {/* Target Device Summary */}
              <div className="rounded-2xl bg-[#0B1221] border border-[#2A3B5C] p-4 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="text-sm font-extrabold text-white">
                    {exclusiveTarget.playlist_name ||
                      exclusiveTarget.playlist_label ||
                      exclusiveTarget.device_id}
                  </div>
                  <div dir="ltr" className="text-xs font-mono font-bold text-[#67E8F9]">
                    {exclusiveTarget.device_id}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full border ${tMeta.chipClass}`}
                >
                  <TIcon className="w-3.5 h-3.5" />
                  <span>{tMeta.label}</span>
                </span>
              </div>

              {/* Scope Selector */}
              <div className="space-y-2.5">
                {hasSub && (
                  <button
                    type="button"
                    data-testid="admin-exclusive-scope-same"
                    onClick={() => setExclusiveScope('same_subscription')}
                    className={`w-full text-start rounded-2xl p-3.5 border transition flex items-center justify-between gap-3 ${
                      exclusiveScope === 'same_subscription'
                        ? 'bg-[#083344] border-[#22D3EE] text-white'
                        : 'bg-[#0B1221] border-[#2A3B5C] text-[#CBD5E1] hover:bg-[#162033]'
                    }`}
                  >
                    <span className="text-xs sm:text-sm font-bold">
                      {t.adminExclusiveScopeSameSub}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#162033] text-[#67E8F9] text-xs font-extrabold shrink-0">
                      {sameSubCount}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="admin-exclusive-scope-all"
                  onClick={() => setExclusiveScope('all_other_devices')}
                  className={`w-full text-start rounded-2xl p-3.5 border transition flex items-center justify-between gap-3 ${
                    exclusiveScope === 'all_other_devices'
                      ? 'bg-[#083344] border-[#22D3EE] text-white'
                      : 'bg-[#0B1221] border-[#2A3B5C] text-[#CBD5E1] hover:bg-[#162033]'
                  }`}
                >
                  <span className="text-xs sm:text-sm font-bold">
                    {t.adminExclusiveScopeAll}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-[#162033] text-[#FDA4AF] text-xs font-extrabold shrink-0">
                    {allOtherCount}
                  </span>
                </button>
              </div>

              <div className="text-xs font-bold text-[#FDE68A] bg-[#451A03]/60 border border-[#F59E0B]/40 rounded-xl px-3.5 py-2.5">
                {t.adminExclusiveWillKick}:{' '}
                <span className="font-extrabold text-white">{willKickCount}</span>{' '}
                {t.adminExclusiveDevicesUnit}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={exclusiveSubmitting}
                  onClick={() => setExclusiveTarget(null)}
                  className="px-4 py-2.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-xs font-bold text-white"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  data-testid="admin-exclusive-confirm"
                  disabled={exclusiveSubmitting}
                  onClick={() => void handleConfirmExclusive()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] text-xs font-extrabold disabled:opacity-60"
                >
                  {exclusiveSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>{t.adminExclusiveConfirmBtn}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
