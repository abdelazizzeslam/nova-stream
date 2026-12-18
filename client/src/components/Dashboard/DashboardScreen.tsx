import React, { useMemo } from 'react';
import {
  Clapperboard,
  Heart,
  LayoutGrid,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { isLowMemoryTvMode } from '../../utils/platform';
import {
  buildVodStreamUrl,
  formatDurationSeconds,
  formatExpiryDate,
  isSubscriptionExpired,
  sortRecentlyAdded,
} from '../../utils/xtream';
import { ImageWithFallback } from '../Common/ImageWithFallback';

export const DashboardScreen: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const liveCategories = useAppStore((s) => s.liveCategories);
  const vodCategories = useAppStore((s) => s.vodCategories);
  const seriesCategories = useAppStore((s) => s.seriesCategories);
  const liveStreams = useAppStore((s) => s.liveStreams);
  const vodStreams = useAppStore((s) => s.vodStreams);
  const series = useAppStore((s) => s.series);
  const favoritesByProfile = useAppStore((s) => s.favoritesByProfile);
  const watchProgressByProfile = useAppStore((s) => s.watchProgressByProfile);
  const lastSyncedAt = useAppStore((s) => s.lastSyncedAt);
  const isSyncing = useAppStore((s) => s.isSyncing);
  const syncActiveProfile = useAppStore((s) => s.syncActiveProfile);
  const navigate = useAppStore((s) => s.navigate);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const removeWatchProgress = useAppStore((s) => s.removeWatchProgress);
  const deviceId = useAppStore((s) => s.deviceId);
  const t = getTranslator(lang);

  const profile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || null,
    [profiles, activeProfileId],
  );

  const recentCutoff = Date.now() / 1000 - 7 * 86400;
  const recentMoviesCount = useMemo(
    () =>
      sortRecentlyAdded(vodStreams).filter((m) => Number(m.added || 0) >= recentCutoff).length ||
      Math.min(vodStreams.length, 5),
    [vodStreams, recentCutoff],
  );
  const recentSeriesCount = useMemo(
    () =>
      sortRecentlyAdded(series).filter(
        (s) => Number(s.last_modified || s.added || 0) >= recentCutoff,
      ).length || Math.min(series.length, 3),
    [series, recentCutoff],
  );

  const continueWatching = useMemo(() => {
    if (!activeProfileId) return [];
    const map = watchProgressByProfile[activeProfileId] ?? {};
    return Object.values(map)
      .filter((entry) => entry.position > 5 && (!entry.duration || entry.position < entry.duration * 0.95))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 8);
  }, [activeProfileId, watchProgressByProfile]);

  const favTotal = useMemo(() => {
    if (!activeProfileId) return 0;
    const fav = favoritesByProfile[activeProfileId];
    if (!fav) return 0;
    return (fav.live?.length || 0) + (fav.vod?.length || 0) + (fav.series?.length || 0);
  }, [activeProfileId, favoritesByProfile]);

  const lowMemCatsOnly = isLowMemoryTvMode() && profile?.type === 'xtream';
  const liveBadgeText =
    lowMemCatsOnly && liveStreams.length === 0 && liveCategories.length > 0
      ? `${liveCategories.length.toLocaleString()} ${t.categoriesCount}`
      : `${liveStreams.length.toLocaleString()} ${t.channelsCount}`;
  const vodBadgeText =
    lowMemCatsOnly && vodStreams.length === 0 && vodCategories.length > 0
      ? `${vodCategories.length.toLocaleString()} ${t.categoriesCount}`
      : `${vodStreams.length.toLocaleString()} ${t.moviesCount}`;
  const seriesBadgeText =
    lowMemCatsOnly && series.length === 0 && seriesCategories.length > 0
      ? `${seriesCategories.length.toLocaleString()} ${t.categoriesCount}`
      : `${series.length.toLocaleString()} ${t.seriesCount}`;

  const expired = isSubscriptionExpired(profile?.userInfo);
  const locale = lang === 'ar' ? 'ar-EG' : 'en-US';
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

  return (
    <div className="flex-1 flex flex-col justify-between space-y-2.5 pb-2">
      {/* Main Center Hero Grid (~56% viewport height, edge-to-edge) */}
      <section className="flex-1 tv-md-row p-2 min-h-[240px] md:min-h-[340px] lg:min-h-[50vh]">
        {/* 1. Live TV Hero Card (Auto-Focused on Open) */}
        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-auto-focus="true"
          data-testid="card-live-tv"
          onClick={() => navigate('live')}
          className="relative flex-1 min-w-0 rounded-3xl p-6 sm:p-7 xl:p-8 overflow-hidden border-2 border-[#22D3EE]/60 bg-[#0284C7] bg-gradient-to-br from-[#14B8A6] via-[#0284C7] to-[#1E3A8A] flex flex-col justify-between text-start text-white shadow-2xl"
        >
          <div className="w-full flex flex-row items-center justify-between tv-row-gap-xs">
            <span className="px-3.5 py-1 rounded-full bg-[#030712]/35 border border-white/25 text-xs font-extrabold tracking-wider uppercase">
              LIVE TV
            </span>
            <span className="px-3.5 py-1 rounded-full bg-[#030712]/35 border border-white/25 text-xs xl:text-sm font-extrabold">
              {liveBadgeText}
            </span>
          </div>

          <div className="my-auto py-4 flex flex-col items-center text-center space-y-3">
            <div className="w-20 h-20 xl:w-24 xl:h-24 rounded-3xl bg-[#030712]/30 border-2 border-white/30 flex items-center justify-center text-white shadow-xl">
              <Tv className="w-11 h-11 xl:w-12 xl:h-12" />
            </div>
            <h2 className="text-3xl xl:text-4xl font-extrabold text-white tracking-tight">
              {t.liveTv}
            </h2>
            <p className="text-xs sm:text-sm font-semibold text-[#E0F2FE] max-w-xs">
              {t.liveTvDesc}
            </p>
          </div>

          <div className="w-full pt-3 border-t border-white/25 flex flex-row items-center justify-between tv-row-gap-xs text-xs xl:text-sm font-bold text-[#E0F2FE]">
            <span className="inline-flex flex-row items-center tv-row-gap-xs truncate">
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="truncate">{lastSyncStr}</span>
            </span>
            <span className="px-3 py-1 rounded-xl bg-white text-[#030712] text-xs font-extrabold shrink-0">
              {t.play}
            </span>
          </div>
        </button>

        {/* 2. Movies Hero Card */}
        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-testid="card-movies"
          onClick={() => navigate('movies')}
          className="relative flex-1 min-w-0 rounded-3xl p-6 sm:p-7 xl:p-8 overflow-hidden border-2 border-[#FB923C]/60 bg-[#EA580C] bg-gradient-to-br from-[#FB7185] via-[#F97316] to-[#C2410C] flex flex-col justify-between text-start text-white shadow-2xl"
        >
          <div className="w-full flex flex-row items-center justify-between tv-row-gap-xs">
            {recentMoviesCount > 0 ? (
              <span className="px-3.5 py-1 rounded-full bg-white text-[#9A3412] text-xs font-extrabold">
                +{recentMoviesCount} {t.newBadge}
              </span>
            ) : (
              <span className="px-3.5 py-1 rounded-full bg-[#030712]/35 border border-white/25 text-xs font-extrabold uppercase">
                VOD
              </span>
            )}
            <span className="px-3.5 py-1 rounded-full bg-[#030712]/35 border border-white/25 text-xs xl:text-sm font-extrabold">
              {vodBadgeText}
            </span>
          </div>

          <div className="my-auto py-4 flex flex-col items-center text-center space-y-3">
            <div className="w-20 h-20 xl:w-24 xl:h-24 rounded-3xl bg-[#030712]/30 border-2 border-white/30 flex items-center justify-center text-white shadow-xl">
              <PlayCircle className="w-11 h-11 xl:w-12 xl:h-12" />
            </div>
            <h2 className="text-3xl xl:text-4xl font-extrabold text-white tracking-tight">
              {t.movies}
            </h2>
            <p className="text-xs sm:text-sm font-semibold text-[#FFEDD5] max-w-xs">
              {t.moviesDesc}
            </p>
          </div>

          <div className="w-full pt-3 border-t border-white/25 flex flex-row items-center justify-between tv-row-gap-xs text-xs xl:text-sm font-bold text-[#FFEDD5]">
            <span className="inline-flex flex-row items-center tv-row-gap-xs truncate">
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="truncate">{lastSyncStr}</span>
            </span>
            <span className="px-3 py-1 rounded-xl bg-white text-[#9A3412] text-xs font-extrabold shrink-0">
              {t.play}
            </span>
          </div>
        </button>

        {/* 3. Series Hero Card */}
        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-testid="card-series"
          onClick={() => navigate('series')}
          className="relative flex-1 min-w-0 rounded-3xl p-6 sm:p-7 xl:p-8 overflow-hidden border-2 border-[#A78BFA]/60 bg-[#7C3AED] bg-gradient-to-br from-[#A855F7] via-[#7C3AED] to-[#2563EB] flex flex-col justify-between text-start text-white shadow-2xl"
        >
          <div className="w-full flex flex-row items-center justify-between tv-row-gap-xs">
            {recentSeriesCount > 0 ? (
              <span className="px-3.5 py-1 rounded-full bg-white text-[#312E81] text-xs font-extrabold">
                +{recentSeriesCount} {t.newBadge}
              </span>
            ) : (
              <span className="px-3.5 py-1 rounded-full bg-[#030712]/35 border border-white/25 text-xs font-extrabold uppercase">
                SERIES
              </span>
            )}
            <span className="px-3.5 py-1 rounded-full bg-[#030712]/35 border border-white/25 text-xs xl:text-sm font-extrabold">
              {seriesBadgeText}
            </span>
          </div>

          <div className="my-auto py-4 flex flex-col items-center text-center space-y-3">
            <div className="w-20 h-20 xl:w-24 xl:h-24 rounded-3xl bg-[#030712]/30 border-2 border-white/30 flex items-center justify-center text-white shadow-xl">
              <Clapperboard className="w-11 h-11 xl:w-12 xl:h-12" />
            </div>
            <h2 className="text-3xl xl:text-4xl font-extrabold text-white tracking-tight">
              {t.series}
            </h2>
            <p className="text-xs sm:text-sm font-semibold text-[#EDE9FE] max-w-xs">
              {t.seriesDesc}
            </p>
          </div>

          <div className="w-full pt-3 border-t border-white/25 flex flex-row items-center justify-between tv-row-gap-xs text-xs xl:text-sm font-bold text-[#EDE9FE]">
            <span className="inline-flex flex-row items-center tv-row-gap-xs truncate">
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="truncate">{lastSyncStr}</span>
            </span>
            <span className="px-3 py-1 rounded-xl bg-white text-[#312E81] text-xs font-extrabold shrink-0">
              {t.play}
            </span>
          </div>
        </button>
      </section>

      {/* Bottom Quick-Action Row (directly below the 3 Hero cards) */}
      <section className="tv-sm-row p-2">
        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-testid="quick-continue"
          onClick={() => {
            const first = continueWatching[0];
            if (first) {
              openPlayer({
                mediaType: first.mediaType,
                id: first.itemId,
                title: first.title,
                subtitle: first.subtitle,
                poster: first.poster,
                rawUrl: first.streamUrl,
                resumePosition: first.position,
                seriesId: first.seriesId,
                seasonNum: first.seasonNum,
                episodeNum: first.episodeNum,
              });
            } else {
              navigate('movies');
            }
          }}
          className="flex-1 min-w-0 bg-[#111827] border-2 border-[#2A3B5C] hover:border-[#22D3EE] rounded-2xl px-4 py-3.5 flex flex-row items-center justify-between tv-row-gap-sm text-start text-white"
        >
          <div className="flex flex-row items-center tv-row-gap-sm min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#1E1B4B] border border-[#6366F1] flex items-center justify-center text-[#A5B4FC] shrink-0">
              <PlayCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-sm xl:text-base text-white truncate">
                {t.continueWatching}
              </div>
            </div>
          </div>
          <span className="px-2.5 py-0.5 rounded-lg bg-[#0B1221] border border-[#2A3B5C] text-xs font-extrabold text-[#67E8F9] shrink-0">
            {continueWatching.length}
          </span>
        </button>

        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-testid="quick-favorites"
          onClick={() => navigate('favorites')}
          className="flex-1 min-w-0 bg-[#111827] border-2 border-[#2A3B5C] hover:border-[#FB7185] rounded-2xl px-4 py-3.5 flex flex-row items-center justify-between tv-row-gap-sm text-start text-white"
        >
          <div className="flex flex-row items-center tv-row-gap-sm min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#4C0519] border border-[#F43F5E] flex items-center justify-center text-[#FDA4AF] shrink-0">
              <Heart className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-sm xl:text-base text-white truncate">
                {t.favorites}
              </div>
            </div>
          </div>
          <span className="px-2.5 py-0.5 rounded-lg bg-[#0B1221] border border-[#2A3B5C] text-xs font-extrabold text-[#FDA4AF] shrink-0">
            {favTotal}
          </span>
        </button>

        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-testid="quick-multiscreen"
          onClick={() => navigate('multiscreen')}
          className="flex-1 min-w-0 bg-[#111827] border-2 border-[#2A3B5C] hover:border-[#10B981] rounded-2xl px-4 py-3.5 flex flex-row items-center justify-between tv-row-gap-sm text-start text-white"
        >
          <div className="flex flex-row items-center tv-row-gap-sm min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#064E3B] border border-[#10B981] flex items-center justify-center text-[#6EE7B7] shrink-0">
              <LayoutGrid className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-sm xl:text-base text-white truncate">
                {t.multiScreen}
              </div>
            </div>
          </div>
          <span className="text-xs font-extrabold text-[#6EE7B7] shrink-0">2x / 4x</span>
        </button>

        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-testid="quick-recent"
          onClick={() => navigate('recent')}
          className="flex-1 min-w-0 bg-[#111827] border-2 border-[#2A3B5C] hover:border-[#F59E0B] rounded-2xl px-4 py-3.5 flex flex-row items-center justify-between tv-row-gap-sm text-start text-white"
        >
          <div className="flex flex-row items-center tv-row-gap-sm min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#451A03] border border-[#F59E0B] flex items-center justify-center text-[#FCD34D] shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-sm xl:text-base text-white truncate">
                {t.recentlyAdded}
              </div>
            </div>
          </div>
          <span className="text-xs font-extrabold text-[#FCD34D] shrink-0">
            {(vodStreams.length + series.length).toLocaleString()}
          </span>
        </button>

        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-testid="quick-account-reload"
          disabled={isSyncing}
          onClick={() => void syncActiveProfile(true)}
          className="flex-1 min-w-0 bg-[#111827] border-2 border-[#2A3B5C] hover:border-[#22D3EE] rounded-2xl px-4 py-3.5 flex flex-row items-center justify-between tv-row-gap-sm text-start text-white disabled:opacity-60"
        >
          <div className="flex flex-row items-center tv-row-gap-sm min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#083344] border border-[#06B6D4] flex items-center justify-center text-[#22D3EE] shrink-0">
              <RefreshCw className={`w-5 h-5 ${isSyncing ? 'animate-spin' : ''}`} />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-sm xl:text-base text-white truncate">
                {t.reloadPlaylists}
              </div>
            </div>
          </div>
          <span className="text-xs font-bold text-[#67E8F9] shrink-0">{lastSyncStr}</span>
        </button>
      </section>

      {/* Continue Watching Poster Strip (when items exist) */}
      {continueWatching.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-base font-bold text-white flex flex-row items-center tv-row-gap-xs">
            <PlayCircle className="w-5 h-5 text-[#22D3EE]" />
            <span>{t.continueWatching}</span>
          </h3>
          <div className="tv-flex-wrap-grid">
            {continueWatching.map((item) => {
              const pct = item.duration
                ? Math.min(100, Math.round((item.position / item.duration) * 100))
                : 35;
              const rawUrl =
                item.streamUrl ||
                (profile && item.mediaType === 'vod'
                  ? buildVodStreamUrl(profile, Number(item.itemId), item.containerExtension)
                  : '');
              return (
                <div
                  key={item.key}
                  data-testid={`continue-card-${item.key}`}
                  className="tv-continue-card relative bg-[#131C31] border border-[#2A3B5C] hover:border-[#06B6D4] rounded-2xl overflow-hidden group text-white"
                >
                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    data-testid={`continue-play-${item.key}`}
                    onClick={() =>
                      openPlayer({
                        mediaType: item.mediaType,
                        id: item.itemId,
                        title: item.title,
                        subtitle: item.subtitle,
                        poster: item.poster,
                        rawUrl,
                        resumePosition: item.position,
                        seriesId: item.seriesId,
                        seasonNum: item.seasonNum,
                        episodeNum: item.episodeNum,
                      })
                    }
                    className="w-full text-start block"
                  >
                    <div className="tv-continue-img relative bg-[#0B1221]">
                      <ImageWithFallback
                        src={item.poster}
                        alt={item.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition"
                      />
                      <div className="absolute bottom-0 left-0 right-0 h-1.5 bg-[#1E293B]">
                        <div className="h-full bg-[#22D3EE]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="p-3 space-y-0.5">
                      <div className="text-sm font-bold text-white truncate">{item.title}</div>
                      <div className="text-xs text-[#67E8F9]">
                        {t.resumeFrom} {formatDurationSeconds(item.position)}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    data-testid={`btn-remove-continue-${item.key}`}
                    aria-label={t.removeFromContinueWatching}
                    title={t.removeFromContinueWatching}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeWatchProgress(item.key);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.stopPropagation();
                      }
                    }}
                    style={{
                      position: 'absolute',
                      top: '8px',
                      ...(lang === 'ar' ? { left: '8px' } : { right: '8px' }),
                    }}
                    className="z-10 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#070B14] hover:bg-[#E11D48] border border-[#2A3B5C] hover:border-[#FB7185] text-white flex items-center justify-center shadow-lg"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Clean Bottom Status Footer */}
      {profile && (
        <section
          data-testid="subscription-footer"
          className="bg-[#0B1221] rounded-2xl px-5 py-3 flex flex-row flex-wrap items-center justify-between tv-row-gap-md border border-[#2A3B5C]"
        >
          <div className="flex flex-row flex-wrap items-center tv-row-gap-md">
            <div className="flex flex-row items-center tv-row-gap-sm">
              <ShieldCheck className="w-5 h-5 text-[#22D3EE]" />
              <span className="text-xs xl:text-sm text-[#CBD5E1]">{t.activeProfile}:</span>
              <span className="text-sm xl:text-base font-extrabold text-white">{profile.name}</span>
            </div>

            {profile.type === 'xtream' ? (
              <span
                data-testid="subscription-status-badge"
                className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                  expired
                    ? 'bg-[#4C0519] text-[#FDA4AF] border border-[#F43F5E]'
                    : 'bg-[#064E3B] text-[#6EE7B7] border border-[#10B981]'
                }`}
              >
                {expired ? t.statusExpired : t.statusActive}
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-[#312E81] text-white border border-[#6366F1]">
                {t.m3uModeLabel}
              </span>
            )}
          </div>

          <div className="flex flex-row flex-wrap items-center tv-row-gap-md text-xs xl:text-sm text-[#E2E8F0]">
            {profile.type === 'xtream' && (
              <>
                <div>
                  <span className="text-[#94A3B8]">{t.expiresAt}: </span>
                  <span data-testid="subscription-expiry" className="font-bold text-white">
                    {formatExpiryDate(profile.userInfo?.exp_date, lang)}
                  </span>
                </div>
                {profile.userInfo?.max_connections && (
                  <div>
                    <span className="text-[#94A3B8]">{t.maxConnections}: </span>
                    <span className="font-bold text-[#67E8F9]">
                      {profile.userInfo.max_connections}
                    </span>
                  </div>
                )}
              </>
            )}
            <div className="inline-flex flex-row items-center tv-row-gap-xs px-3 py-1 rounded-full bg-[#111827] border border-[#2A3B5C]">
              <Smartphone className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
              <span className="text-[#94A3B8]">{t.deviceIdLabel}:</span>
              <span
                dir="ltr"
                data-testid="dashboard-device-id"
                className="font-mono font-bold tracking-wider text-[#67E8F9] select-all"
              >
                {deviceId}
              </span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
