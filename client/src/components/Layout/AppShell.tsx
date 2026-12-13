import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Play,
  RefreshCw,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const lang = useAppStore((s) => s.language);
  const activeScreen = useAppStore((s) => s.activeScreen);
  const lastSyncedAt = useAppStore((s) => s.lastSyncedAt);
  const isSyncing = useAppStore((s) => s.isSyncing);
  const syncStage = useAppStore((s) => s.syncStage);
  const syncActiveProfile = useAppStore((s) => s.syncActiveProfile);
  const navigate = useAppStore((s) => s.navigate);
  const goBack = useAppStore((s) => s.goBack);
  const setSearchOpen = useAppStore((s) => s.setSearchOpen);
  const t = getTranslator(lang);

  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const locale = lang === 'ar' ? 'ar-EG' : 'en-US';
  let formattedClock = '';
  let formattedDate = '';
  try {
    formattedClock = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(now);
    formattedDate = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(now);
  } catch {
    formattedClock = now.toLocaleTimeString();
    formattedDate = now.toLocaleDateString();
  }

  let lastSyncStr: string = t.neverSynced;
  if (lastSyncedAt) {
    try {
      lastSyncStr = new Intl.DateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(lastSyncedAt));
    } catch {
      lastSyncStr = new Date(lastSyncedAt).toLocaleTimeString();
    }
  }

  const syncStageText =
    syncStage === 'live'
      ? t.syncStageLive
      : syncStage === 'vod'
        ? t.syncStageVod
        : syncStage === 'series'
          ? t.syncStageSeries
          : syncStage === 'm3u'
            ? t.syncStageM3u
            : t.syncing;

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 glass-card border-b border-white/[0.08] px-4 sm:px-8 py-3">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {activeScreen !== 'dashboard' && (
              <button
                type="button"
                data-focusable="true"
                data-testid="btn-nav-back"
                onClick={() => goBack()}
                className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
                aria-label={t.back}
              >
                <BackIcon className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              data-focusable="true"
              onClick={() => navigate('dashboard')}
              className="flex items-center gap-2.5 rounded-xl px-1.5 py-1"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 to-indigo-500 flex items-center justify-center shadow-md shadow-cyan-500/20">
                <Play className="w-4 h-4 text-slate-950 fill-slate-950" />
              </div>
              <span className="text-lg sm:text-xl font-extrabold tracking-wide bg-gradient-to-r from-white via-cyan-200 to-indigo-300 bg-clip-text text-transparent">
                {t.appName}
              </span>
            </button>

            <div className="hidden md:flex items-center gap-2 text-xs text-slate-400 border-s border-white/10 ps-3">
              <span className="font-bold text-slate-200">{formattedClock}</span>
              <span>•</span>
              <span>{formattedDate}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            {/* Global Search Trigger */}
            <button
              type="button"
              data-focusable="true"
              data-testid="btn-global-search"
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 px-3 sm:px-4 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-white/10 text-xs sm:text-sm text-slate-300"
            >
              <Search className="w-4 h-4 text-cyan-400" />
              <span className="hidden sm:inline">{t.globalSearch}</span>
            </button>

            {/* Sync Button + Timestamp */}
            <button
              type="button"
              data-focusable="true"
              data-testid="btn-sync"
              disabled={isSyncing}
              onClick={() => void syncActiveProfile(true)}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 disabled:opacity-60"
              title={`${t.lastUpdated}: ${lastSyncStr}`}
            >
              <RefreshCw className={`w-4 h-4 text-cyan-400 ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="hidden lg:inline">
                {isSyncing ? t.syncing : `${t.lastUpdated}: ${lastSyncStr}`}
              </span>
            </button>

            {/* Profile Switcher */}
            <button
              type="button"
              data-focusable="true"
              data-testid="btn-switch-profile"
              onClick={() => navigate('onboarding')}
              className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
              title={t.switchProfile}
              aria-label={t.switchProfile}
            >
              <Users className="w-4 h-4" />
            </button>

            {/* Settings */}
            <button
              type="button"
              data-focusable="true"
              data-testid="btn-settings"
              onClick={() => navigate('settings')}
              className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
              title={t.settings}
              aria-label={t.settings}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Non-blocking Sequential Background Sync Progress Bar */}
      {isSyncing && (
        <div
          data-testid="sync-progress-banner"
          className="bg-cyan-500/10 border-b border-cyan-500/20 px-4 sm:px-8 py-2"
        >
          <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-3 text-xs text-cyan-200 font-semibold">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-cyan-400" />
              <span>{syncStageText}</span>
            </div>
            <div className="w-28 h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-indigo-400 transition-all duration-300"
                style={{
                  width:
                    syncStage === 'live'
                      ? '33%'
                      : syncStage === 'vod'
                        ? '66%'
                        : syncStage === 'series'
                          ? '92%'
                          : '50%',
                }}
              />
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-8 py-6">
        {children}
      </main>
    </div>
  );
};
