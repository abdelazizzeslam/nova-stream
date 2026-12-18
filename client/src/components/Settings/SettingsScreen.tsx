import React, { useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileText,
  Globe,
  Lock,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sliders,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import type { AspectRatioMode, PlaybackMode } from '../../types/iptv';
import { isDirectStandaloneApp, isWebOsApp } from '../../utils/platform';
import { APP_VERSION, getDevicePlatformLabel } from '../../services/device';
import { PinModal } from '../Common/PinModal';

export const SettingsScreen: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const setLanguage = useAppStore((s) => s.setLanguage);
  const playbackMode = useAppStore((s) => s.playbackMode);
  const setPlaybackMode = useAppStore((s) => s.setPlaybackMode);
  const customProxyBase = useAppStore((s) => s.customProxyBase);
  const setCustomProxyBase = useAppStore((s) => s.setCustomProxyBase);
  const pairingServerUrl = useAppStore((s) => s.pairingServerUrl);
  const setPairingServerUrl = useAppStore((s) => s.setPairingServerUrl);
  const defaultAspectRatio = useAppStore((s) => s.defaultAspectRatio);
  const setDefaultAspectRatio = useAppStore((s) => s.setDefaultAspectRatio);
  const autoPlayNextEpisode = useAppStore((s) => s.autoPlayNextEpisode);
  const setAutoPlayNextEpisode = useAppStore((s) => s.setAutoPlayNextEpisode);
  const parentalPin = useAppStore((s) => s.parentalPin);
  const setParentalPin = useAppStore((s) => s.setParentalPin);
  const lockedCategoryIds = useAppStore((s) => s.lockedCategoryIds);
  const toggleLockedCategory = useAppStore((s) => s.toggleLockedCategory);
  const liveCategories = useAppStore((s) => s.liveCategories);
  const vodCategories = useAppStore((s) => s.vodCategories);
  const seriesCategories = useAppStore((s) => s.seriesCategories);
  const exportSettingsJson = useAppStore((s) => s.exportSettingsJson);
  const importSettingsJson = useAppStore((s) => s.importSettingsJson);
  const clearAllCache = useAppStore((s) => s.clearAllCache);
  const syncActiveProfile = useAppStore((s) => s.syncActiveProfile);
  const addToast = useAppStore((s) => s.addToast);
  const deviceId = useAppStore((s) => s.deviceId);
  const deviceAccess = useAppStore((s) => s.deviceAccess);
  const t = getTranslator(lang);
  const platformLabel = getDevicePlatformLabel();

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

  const deviceStatusText =
    deviceAccess.status === 'blocked'
      ? t.deviceStatusBlocked
      : deviceAccess.status === 'pending'
        ? t.deviceStatusPending
        : deviceAccess.expires_at
          ? t.deviceStatusTrial
          : t.deviceStatusActive;

  const [pinModalOpen, setPinModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allCategories = [
    ...liveCategories.map((c) => ({ id: c.category_id, name: `${t.liveTv}: ${c.category_name}` })),
    ...vodCategories.map((c) => ({ id: c.category_id, name: `${t.movies}: ${c.category_name}` })),
    ...seriesCategories.map((c) => ({ id: c.category_id, name: `${t.series}: ${c.category_name}` })),
  ];

  const handleExport = () => {
    const json = exportSettingsJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cineva-settings.json';
    a.click();
    URL.revokeObjectURL(url);
    addToast(t.settingsExported, 'success');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const ok = importSettingsJson(text);
    addToast(ok ? t.settingsImported : t.errors.INVALID_JSON, ok ? 'success' : 'error');
    e.target.value = '';
  };

  return (
    <div className="max-w-4xl mx-auto tv-full-width space-y-6 pb-10">
      {pinModalOpen && (
        <PinModal
          mode="set"
          onSuccess={(newPin) => {
            setParentalPin(newPin);
            setPinModalOpen(false);
          }}
          onCancel={() => setPinModalOpen(false)}
        />
      )}

      <h1 className="text-2xl font-extrabold text-white">{t.settings}</h1>

      {/* Device ID & Activation */}
      <section className="bg-[#111827] border border-[#2A3B5C] rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#22D3EE] font-bold text-sm">
            <Smartphone className="w-4 h-4" />
            <span>{t.deviceSectionTitle}</span>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#064E3B] border border-[#10B981] text-[#6EE7B7] text-xs font-bold">
            {deviceStatusText}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B1221] border border-[#2A3B5C] rounded-2xl p-4">
          <div className="space-y-1">
            <div className="text-xs text-[#94A3B8] font-semibold">{t.deviceIdLabel}</div>
            <div
              dir="ltr"
              data-testid="settings-device-id"
              className="text-xl sm:text-2xl font-mono font-extrabold tracking-widest text-[#67E8F9] select-all"
            >
              {deviceId}
            </div>
          </div>

          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-auto-focus="true"
            onClick={handleCopyDeviceId}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-xs font-bold text-white"
          >
            <Copy className="w-4 h-4 text-[#22D3EE]" />
            <span>{t.deviceIdLabel}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-[#CBD5E1]">
          <span>
            <strong className="text-[#94A3B8]">{t.devicePlatformLabel}: </strong>
            {platformLabel}
          </span>
          <span>
            <strong className="text-[#94A3B8]">{t.deviceVersionLabel}: </strong>
            v{APP_VERSION}
          </span>
          <span>
            <strong className="text-[#94A3B8]">{t.deviceStatusLabel}: </strong>
            {deviceStatusText}
          </span>
        </div>
      </section>

      {/* Language */}
      <section className="bg-[#111827] border border-[#2A3B5C] rounded-3xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-[#22D3EE] font-bold text-sm">
          <Globe className="w-4 h-4" />
          <span>{t.languageLabel}</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            data-focusable="true"
            data-testid="btn-lang-ar"
            onClick={() => setLanguage('ar')}
            className={`py-3 rounded-2xl text-sm font-bold border ${
              lang === 'ar'
                ? 'bg-[#06B6D4] text-[#030712] border-[#22D3EE]'
                : 'bg-[#162033] text-white border-[#2A3B5C] hover:bg-[#1E293B]'
            }`}
          >
            {t.arabicRtl}
          </button>
          <button
            type="button"
            data-focusable="true"
            data-testid="btn-lang-en"
            onClick={() => setLanguage('en')}
            className={`py-3 rounded-2xl text-sm font-bold border ${
              lang === 'en'
                ? 'bg-[#06B6D4] text-[#030712] border-[#22D3EE]'
                : 'bg-[#162033] text-white border-[#2A3B5C] hover:bg-[#1E293B]'
            }`}
          >
            {t.englishLtr}
          </button>
        </div>
      </section>

      {/* Proxy & Playback Mode */}
      <section className="bg-[#111827] border border-[#2A3B5C] rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#A5B4FC] font-bold text-sm">
            <Sliders className="w-4 h-4" />
            <span>{t.playbackSettings}</span>
          </div>
          {(isDirectStandaloneApp() || isWebOsApp()) && (
            <span className="px-3 py-1 rounded-full bg-[#064E3B] border border-[#10B981] text-[#6EE7B7] text-[11px] font-bold">
              {isWebOsApp() ? t.webOsStandaloneBadge : t.nativeStandaloneBadge}
            </span>
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#E2E8F0]">{t.playbackModeLabel}</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                { id: 'smart', title: t.modeSmartTitle, desc: t.modeSmartDesc },
                { id: 'proxy', title: t.modeProxyTitle, desc: t.modeProxyDesc },
                { id: 'direct', title: t.modeDirectTitle, desc: t.modeDirectDesc },
              ] as Array<{ id: PlaybackMode; title: string; desc: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-focusable="true"
                data-testid={`btn-mode-${opt.id}`}
                onClick={() => setPlaybackMode(opt.id)}
                className={`p-3.5 rounded-2xl border text-start space-y-1 transition ${
                  playbackMode === opt.id
                    ? 'bg-[#0E7490] border-[#22D3EE] text-white'
                    : 'bg-[#162033] border-[#2A3B5C] text-white hover:bg-[#1E293B]'
                }`}
              >
                <div className="text-xs font-extrabold text-white">{opt.title}</div>
                <div className="text-[11px] text-[#CBD5E1] leading-relaxed">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-[#E2E8F0] mb-1">{t.proxyUrlLabel}</label>
            <input
              dir="ltr"
              data-focusable="true"
              type="text"
              value={customProxyBase}
              onChange={(e) => setCustomProxyBase(e.target.value)}
              placeholder="http://192.168.1.10:7860"
              className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-4 py-2.5 text-sm text-white placeholder:text-[#94A3B8]"
            />
          </div>

          <div>
            <label className="block text-xs text-[#E2E8F0] mb-1">{t.pairingServerUrlLabel}</label>
            <input
              dir="ltr"
              data-focusable="true"
              type="text"
              value={pairingServerUrl}
              onChange={(e) => setPairingServerUrl(e.target.value)}
              placeholder={t.pairingServerUrlPlaceholder}
              className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-4 py-2.5 text-sm text-white placeholder:text-[#94A3B8]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div>
            <label className="block text-xs text-[#E2E8F0] mb-1.5">{t.aspectRatio}</label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'fit', label: t.aspectFit },
                  { id: 'fill', label: t.aspectFill },
                  { id: '16:9', label: t.aspect169 },
                ] as Array<{ id: AspectRatioMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  tabIndex={0}
                  data-focusable="true"
                  data-testid={`btn-aspect-${opt.id}`}
                  onClick={() => setDefaultAspectRatio(opt.id)}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border ${
                    defaultAspectRatio === opt.id
                      ? 'bg-[#06B6D4] text-[#030712] border-[#22D3EE]'
                      : 'bg-[#162033] text-white border-[#2A3B5C] hover:bg-[#1E293B]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4">
            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-testid="btn-toggle-autoplay-next"
              onClick={() => setAutoPlayNextEpisode(!autoPlayNextEpisode)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B]"
            >
              <span className="text-sm font-semibold text-white">{t.autoPlayNextLabel}</span>
              <span
                className={`px-3 py-1 rounded-lg text-xs font-extrabold ${
                  autoPlayNextEpisode
                    ? 'bg-[#064E3B] text-[#6EE7B7] border border-[#10B981]'
                    : 'bg-[#4C0519] text-[#FDA4AF] border border-[#F43F5E]'
                }`}
              >
                {autoPlayNextEpisode ? t.enabled : t.disabled}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Parental Control */}
      <section className="bg-[#111827] border border-[#2A3B5C] rounded-3xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-[#FBBF24] font-bold text-sm">
            <Shield className="w-4 h-4" />
            <span>{t.parentalControlTitle}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-focusable="true"
              onClick={() => setPinModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#451A03] border border-[#F59E0B] text-[#FDE68A] text-xs font-bold"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{t.enablePin}</span>
            </button>
            {parentalPin && (
              <button
                type="button"
                data-focusable="true"
                onClick={() => setParentalPin(null)}
                className="px-3.5 py-2 rounded-xl bg-[#4C0519] border border-[#F43F5E] text-[#FDA4AF] text-xs font-bold"
              >
                {t.disablePin}
              </button>
            )}
          </div>
        </div>

        {allCategories.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs text-[#CBD5E1]">{t.lockedCategories}</div>
            <div className="flex flex-wrap gap-2 max-h-44 overflow-y-auto p-1">
              {allCategories.map((cat) => {
                const locked = lockedCategoryIds.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    data-focusable="true"
                    onClick={() => toggleLockedCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                      locked
                        ? 'bg-[#451A03] border-[#F59E0B] text-[#FDE68A]'
                        : 'bg-[#162033] border-[#2A3B5C] text-white'
                    }`}
                  >
                    {locked ? '🔒 ' : ''}
                    {cat.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Data & Cache */}
      <section className="bg-[#111827] border border-[#2A3B5C] rounded-3xl p-5 space-y-4">
        <div className="text-sm font-bold text-white">{t.dataAndCache}</div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            data-focusable="true"
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-xs font-bold text-white"
          >
            <Download className="w-4 h-4 text-[#22D3EE]" />
            <span>{t.exportSettings}</span>
          </button>

          <button
            type="button"
            data-focusable="true"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-xs font-bold text-white"
          >
            <Upload className="w-4 h-4 text-[#A5B4FC]" />
            <span>{t.importSettings}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />

          <button
            type="button"
            data-focusable="true"
            onClick={async () => {
              await clearAllCache();
              addToast(t.cacheCleared, 'success');
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#4C0519] hover:bg-[#881337] border border-[#F43F5E] text-xs font-bold text-[#FFE4E6]"
          >
            <Trash2 className="w-4 h-4" />
            <span>{t.clearCache}</span>
          </button>

          <button
            type="button"
            data-focusable="true"
            onClick={() => void syncActiveProfile(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#083344] hover:bg-[#0E7490] border border-[#06B6D4] text-xs font-bold text-white"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{t.syncNow}</span>
          </button>
        </div>
      </section>

      {/* Legal & Privacy */}
      <section className="bg-[#111827] border border-[#2A3B5C] rounded-3xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-[#22D3EE] font-bold text-sm">
          <ShieldCheck className="w-4 h-4" />
          <span>{t.legalSectionTitle}</span>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-testid="settings-link-privacy"
            onClick={() => {
              window.location.hash = '#/privacy';
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-xs font-bold text-white"
          >
            <ShieldCheck className="w-4 h-4 text-[#22D3EE]" />
            <span>{t.privacyPolicy}</span>
          </button>

          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-testid="settings-link-terms"
            onClick={() => {
              window.location.hash = '#/terms';
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-xs font-bold text-white"
          >
            <FileText className="w-4 h-4 text-[#A5B4FC]" />
            <span>{t.termsOfService}</span>
          </button>
        </div>
      </section>
    </div>
  );
};
