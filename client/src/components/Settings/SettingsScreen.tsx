import React, { useRef, useState } from 'react';
import {
  Download,
  Globe,
  Lock,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import type { AspectRatioMode, PlaybackMode } from '../../types/iptv';
import { isNativePlatform } from '../../utils/platform';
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
  const t = getTranslator(lang);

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
    a.download = 'nova-stream-settings.json';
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
    <div className="max-w-4xl mx-auto space-y-6 pb-10">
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

      {/* Language */}
      <section className="glass-card rounded-3xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-cyan-400 font-bold text-sm">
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
                ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                : 'bg-white/5 text-slate-200 border-white/10'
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
                ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                : 'bg-white/5 text-slate-200 border-white/10'
            }`}
          >
            {t.englishLtr}
          </button>
        </div>
      </section>

      {/* Proxy & Playback Mode */}
      <section className="glass-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-indigo-400 font-bold text-sm">
            <Sliders className="w-4 h-4" />
            <span>{t.playbackSettings}</span>
          </div>
          {isNativePlatform() && (
            <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[11px] font-bold">
              {t.nativeStandaloneBadge}
            </span>
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-300">{t.playbackModeLabel}</div>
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
                    ? 'bg-cyan-500/20 border-cyan-400 text-white shadow-md'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                <div className="text-xs font-extrabold">{opt.title}</div>
                <div className="text-[11px] text-slate-400 leading-relaxed">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-slate-300 mb-1">{t.proxyUrlLabel}</label>
            <input
              dir="ltr"
              data-focusable="true"
              type="text"
              value={customProxyBase}
              onChange={(e) => setCustomProxyBase(e.target.value)}
              placeholder="http://192.168.1.10:7860"
              className="w-full rounded-xl bg-slate-900/90 border border-white/10 px-4 py-2.5 text-sm text-white"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">{t.pairingServerUrlLabel}</label>
            <input
              dir="ltr"
              data-focusable="true"
              type="text"
              value={pairingServerUrl}
              onChange={(e) => setPairingServerUrl(e.target.value)}
              placeholder={t.pairingServerUrlPlaceholder}
              className="w-full rounded-xl bg-slate-900/90 border border-white/10 px-4 py-2.5 text-sm text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          <div>
            <label className="block text-xs text-slate-300 mb-1">{t.aspectRatio}</label>
            <select
              data-focusable="true"
              value={defaultAspectRatio}
              onChange={(e) => setDefaultAspectRatio(e.target.value as AspectRatioMode)}
              className="w-full rounded-xl bg-slate-900/90 border border-white/10 px-3.5 py-2.5 text-sm text-white"
            >
              <option value="fit">{t.aspectFit}</option>
              <option value="fill">{t.aspectFill}</option>
              <option value="16:9">{t.aspect169}</option>
            </select>
          </div>

          <label className="flex items-center justify-between gap-3 pt-4 cursor-pointer">
            <span className="text-sm font-semibold text-slate-200">{t.autoPlayNextLabel}</span>
            <input
              type="checkbox"
              checked={autoPlayNextEpisode}
              onChange={(e) => setAutoPlayNextEpisode(e.target.checked)}
              className="w-5 h-5 accent-cyan-400"
            />
          </label>
        </div>
      </section>

      {/* Parental Control */}
      <section className="glass-card rounded-3xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
            <Shield className="w-4 h-4" />
            <span>{t.parentalControlTitle}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-focusable="true"
              onClick={() => setPinModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-200 text-xs font-bold"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{t.enablePin}</span>
            </button>
            {parentalPin && (
              <button
                type="button"
                data-focusable="true"
                onClick={() => setParentalPin(null)}
                className="px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs font-bold"
              >
                {t.disablePin}
              </button>
            )}
          </div>
        </div>

        {allCategories.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs text-slate-400">{t.lockedCategories}</div>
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
                        ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                        : 'bg-white/5 border-white/10 text-slate-300'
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
      <section className="glass-card rounded-3xl p-5 space-y-4">
        <div className="text-sm font-bold text-slate-200">{t.dataAndCache}</div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            data-focusable="true"
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200"
          >
            <Download className="w-4 h-4 text-cyan-400" />
            <span>{t.exportSettings}</span>
          </button>

          <button
            type="button"
            data-focusable="true"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200"
          >
            <Upload className="w-4 h-4 text-indigo-400" />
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
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-bold text-rose-200"
          >
            <Trash2 className="w-4 h-4" />
            <span>{t.clearCache}</span>
          </button>

          <button
            type="button"
            data-focusable="true"
            onClick={() => void syncActiveProfile(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-xs font-bold text-cyan-200"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{t.syncNow}</span>
          </button>
        </div>
      </section>
    </div>
  );
};
