import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Clapperboard,
  Film,
  Home,
  RefreshCw,
  Search,
  Settings,
  Tv,
  Users,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { CinevaMark } from '../Common/CinevaLogo';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const lang = useAppStore((s) => s.language);
  const activeScreen = useAppStore((s) => s.activeScreen);
  const lastSyncedAt = useAppStore((s) => s.lastSyncedAt);
  const isSyncing = useAppStore((s) => s.isSyncing);
  const syncStage = useAppStore((s) => s.syncStage);
  const syncActiveProfile = useAppStore((s) => s.syncActiveProfile);
  const navigate = useAppStore((s) => s.navigate);
  const goBack = useAppStore((s) => s.goBack);
  const searchOpen = useAppStore((s) => s.searchOpen);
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

  const isCatalogScreen =
    activeScreen === 'live' || activeScreen === 'movies' || activeScreen === 'series';

  return (
    <div className="min-h-screen bg-[#070B14] text-white flex flex-col">
      {/* Top Bar (Clean on Mobile, Full Toolbar on Desktop/TV) */}
      <header className="sticky top-0 z-40 bg-[#0B1221] border-b border-[#2A3B5C] px-3 sm:px-8 xl:px-10 py-2.5 sm:py-3 tv-header-safe">
        <div className="tv-container max-w-[1840px] mx-auto flex flex-row items-center justify-between tv-row-gap-sm">
          <div className="flex flex-row items-center tv-row-gap-sm min-w-0">
            {activeScreen !== 'dashboard' && (
              <button
                type="button"
                tabIndex={0}
                data-focusable="true"
                data-testid="btn-nav-back"
                onClick={() => goBack()}
                className="min-h-[44px] min-w-[44px] p-2.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-white flex items-center justify-center shrink-0"
                aria-label={t.back}
              >
                <BackIcon className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              onClick={() => navigate('dashboard')}
              className="min-h-[44px] flex flex-row items-center tv-row-gap-sm rounded-xl px-2 py-1 bg-[#0B1221] text-white min-w-0"
            >
              <CinevaMark className="w-9 h-9 sm:w-11 sm:h-11 shrink-0" />
              <span className="text-base sm:text-xl xl:text-2xl font-extrabold tracking-wider text-white truncate">
                {t.appName}
              </span>
            </button>

            <div className="hidden md:flex flex-row items-center tv-row-gap-sm text-sm xl:text-base text-[#CBD5E1] shrink-0">
              <span className="text-[#2A3B5C] font-bold">|</span>
              <span className="font-extrabold text-white">{formattedClock}</span>
              <span className="text-[#64748B]">•</span>
              <span className="font-semibold">{formattedDate}</span>
            </div>
          </div>

          <div className="flex flex-row items-center tv-row-gap-sm shrink-0">
            {/* Global Search Trigger (hidden on mobile since bottom nav has Search) */}
            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-testid="btn-global-search"
              onClick={() => setSearchOpen(true)}
              className="hidden md:flex min-h-[44px] items-center tv-row-gap-xs px-4 py-2.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-sm xl:text-base font-bold text-white"
            >
              <Search className="w-4 h-4 xl:w-5 xl:h-5 text-[#22D3EE]" />
              <span>{t.globalSearch}</span>
            </button>

            {/* Sync Button + Timestamp (hidden on mobile to keep top header ultra-clean) */}
            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-testid="btn-sync"
              disabled={isSyncing}
              onClick={() => void syncActiveProfile(true)}
              className="hidden md:flex min-h-[44px] items-center tv-row-gap-xs px-4 py-2.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-xs xl:text-sm font-bold text-white disabled:opacity-60"
              title={`${t.lastUpdated}: ${lastSyncStr}`}
            >
              <RefreshCw className={`w-4 h-4 xl:w-5 xl:h-5 text-[#22D3EE] ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="hidden lg:inline">
                {isSyncing ? t.syncing : `${t.lastUpdated}: ${lastSyncStr}`}
              </span>
            </button>

            {/* Profile Switcher */}
            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-testid="btn-switch-profile"
              onClick={() => navigate('onboarding')}
              className="min-h-[44px] min-w-[44px] p-2.5 sm:px-3.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-white flex items-center justify-center"
              title={t.switchProfile}
              aria-label={t.switchProfile}
            >
              <Users className="w-4 h-4 xl:w-5 xl:h-5" />
            </button>

            {/* Settings */}
            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-testid="btn-settings"
              onClick={() => navigate('settings')}
              className="min-h-[44px] min-w-[44px] p-2.5 sm:px-3.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] border border-[#2A3B5C] text-white flex items-center justify-center"
              title={t.settings}
              aria-label={t.settings}
            >
              <Settings className="w-4 h-4 xl:w-5 xl:h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Non-blocking Sequential Background Sync Progress Bar */}
      {isSyncing && (
        <div
          data-testid="sync-progress-banner"
          className="bg-[#083344] border-b border-[#06B6D4] px-4 sm:px-8 xl:px-10 py-2"
        >
          <div className="max-w-[1840px] mx-auto flex flex-row items-center justify-between tv-row-gap-sm text-xs sm:text-sm text-white font-semibold">
            <div className="flex flex-row items-center tv-row-gap-xs">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#22D3EE]" />
              <span>{syncStageText}</span>
            </div>
            <div className="w-28 h-1.5 rounded-full bg-[#0B1221] overflow-hidden">
              <div
                className="h-full bg-[#22D3EE] transition-all duration-300"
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

      <main
        className={`flex-1 w-full tv-container max-w-[1840px] mx-auto px-3 sm:px-8 xl:px-10 pt-3 sm:py-4 pb-24 md:pb-4 flex flex-col ${
          isCatalogScreen ? 'tv-main-catalog' : ''
        }`}
      >
        {children}
      </main>

      {/* Mobile-First Bottom Navigation Bar (< 768px) */}
      <nav
        data-testid="mobile-bottom-nav"
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-[#0B1221] border-t border-[#2A3B5C] px-2 py-1.5"
      >
        <div className="flex flex-row items-stretch">
          <button
            type="button"
            data-testid="mobile-nav-home"
            onClick={() => {
              setSearchOpen(false);
              navigate('dashboard');
            }}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-bold ${
              activeScreen === 'dashboard' && !searchOpen
                ? 'bg-[#083344] text-[#22D3EE]'
                : 'text-[#CBD5E1]'
            }`}
          >
            <Home className="w-5 h-5 mb-0.5" />
            <span className="truncate">{t.navHome}</span>
          </button>

          <button
            type="button"
            data-testid="mobile-nav-live"
            onClick={() => {
              setSearchOpen(false);
              navigate('live');
            }}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-bold ${
              activeScreen === 'live' && !searchOpen
                ? 'bg-[#083344] text-[#22D3EE]'
                : 'text-[#CBD5E1]'
            }`}
          >
            <Tv className="w-5 h-5 mb-0.5" />
            <span className="truncate">{t.navLive}</span>
          </button>

          <button
            type="button"
            data-testid="mobile-nav-movies"
            onClick={() => {
              setSearchOpen(false);
              navigate('movies');
            }}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-bold ${
              activeScreen === 'movies' && !searchOpen
                ? 'bg-[#1E1B4B] text-[#A5B4FC]'
                : 'text-[#CBD5E1]'
            }`}
          >
            <Film className="w-5 h-5 mb-0.5" />
            <span className="truncate">{t.navMovies}</span>
          </button>

          <button
            type="button"
            data-testid="mobile-nav-series"
            onClick={() => {
              setSearchOpen(false);
              navigate('series');
            }}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-bold ${
              activeScreen === 'series' && !searchOpen
                ? 'bg-[#2E1065] text-[#C4B5FD]'
                : 'text-[#CBD5E1]'
            }`}
          >
            <Clapperboard className="w-5 h-5 mb-0.5" />
            <span className="truncate">{t.navSeries}</span>
          </button>

          <button
            type="button"
            data-testid="mobile-nav-search"
            onClick={() => setSearchOpen(true)}
            className={`flex-1 flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-bold ${
              searchOpen ? 'bg-[#083344] text-[#22D3EE]' : 'text-[#CBD5E1]'
            }`}
          >
            <Search className="w-5 h-5 mb-0.5" />
            <span className="truncate">{t.navSearch}</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
