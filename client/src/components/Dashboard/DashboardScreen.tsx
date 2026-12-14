import React, { useMemo } from 'react';
import {
  Clapperboard,
  Film,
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
  const liveStreams = useAppStore((s) => s.liveStreams);
  const vodStreams = useAppStore((s) => s.vodStreams);
  const series = useAppStore((s) => s.series);
  const watchProgressByProfile = useAppStore((s) => s.watchProgressByProfile);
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

  const expired = isSubscriptionExpired(profile?.userInfo);

  return (
    <div className="space-y-6 pb-8">
      {/* 3 Main Bento Hero Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
        {/* Live TV Hero */}
        <div className="relative group bg-[#111827] rounded-3xl p-6 overflow-hidden border border-[#2A3B5C] flex flex-col justify-between min-h-[195px]">
          <div className="relative z-10 flex items-start justify-between gap-2">
            <button
              type="button"
              data-focusable="true"
              data-testid="card-live-tv"
              onClick={() => navigate('live')}
              className="flex-1 text-start space-y-2 rounded-2xl p-1 bg-[#111827] text-white"
            >
              <div className="w-12 h-12 rounded-2xl bg-[#083344] border border-[#06B6D4] flex items-center justify-center text-[#22D3EE]">
                <Tv className="w-6 h-6" />
              </div>
              <h2 className="text-2xl font-extrabold text-white pt-1">{t.liveTv}</h2>
              <p className="text-sm text-[#CBD5E1]">{t.liveTvDesc}</p>
            </button>

            <button
              type="button"
              data-focusable="true"
              data-testid="btn-live-hero-sync"
              onClick={() => void syncActiveProfile(true)}
              className="p-2.5 rounded-xl bg-[#162033] hover:bg-[#1E293B] text-[#22D3EE] border border-[#2A3B5C]"
              aria-label={t.syncNow}
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="relative z-10 mt-4 flex items-center justify-between">
            <span className="text-base font-bold text-[#67E8F9]">
              {liveStreams.length.toLocaleString()} {t.channelsCount}
            </span>
            <button
              type="button"
              data-focusable="true"
              data-testid="btn-live-hero-play"
              onClick={() => navigate('live')}
              className="px-5 py-2 rounded-xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] font-extrabold text-sm"
            >
              {t.play}
            </button>
          </div>
        </div>

        {/* Movies / VOD Hero */}
        <button
          type="button"
          data-focusable="true"
          data-testid="card-movies"
          onClick={() => navigate('movies')}
          className="relative group bg-[#111827] rounded-3xl p-6 overflow-hidden border border-[#2A3B5C] hover:border-[#6366F1] flex flex-col justify-between min-h-[195px] text-start text-white"
        >
          <div className="relative z-10 w-full flex items-start justify-between">
            <div className="w-12 h-12 rounded-2xl bg-[#1E1B4B] border border-[#6366F1] flex items-center justify-center text-[#A5B4FC]">
              <Film className="w-6 h-6" />
            </div>
            {recentMoviesCount > 0 && (
              <span className="px-3 py-1 rounded-full bg-[#312E81] border border-[#6366F1] text-xs font-bold text-white">
                +{recentMoviesCount} {t.newBadge}
              </span>
            )}
          </div>
          <div className="relative z-10 space-y-1 my-3">
            <h2 className="text-2xl font-extrabold text-white">{t.movies}</h2>
            <p className="text-sm text-[#CBD5E1]">{t.moviesDesc}</p>
          </div>
          <div className="relative z-10 text-base font-bold text-[#A5B4FC]">
            {vodStreams.length.toLocaleString()} {t.moviesCount}
          </div>
        </button>

        {/* Series Hero */}
        <button
          type="button"
          data-focusable="true"
          data-testid="card-series"
          onClick={() => navigate('series')}
          className="relative group bg-[#111827] rounded-3xl p-6 overflow-hidden border border-[#2A3B5C] hover:border-[#8B5CF6] flex flex-col justify-between min-h-[195px] text-start text-white"
        >
          <div className="relative z-10 w-full flex items-start justify-between">
            <div className="w-12 h-12 rounded-2xl bg-[#2E1065] border border-[#8B5CF6] flex items-center justify-center text-[#C4B5FD]">
              <Clapperboard className="w-6 h-6" />
            </div>
            {recentSeriesCount > 0 && (
              <span className="px-3 py-1 rounded-full bg-[#4C1D95] border border-[#8B5CF6] text-xs font-bold text-white">
                +{recentSeriesCount} {t.newBadge}
              </span>
            )}
          </div>
          <div className="relative z-10 space-y-1 my-3">
            <h2 className="text-2xl font-extrabold text-white">{t.series}</h2>
            <p className="text-sm text-[#CBD5E1]">{t.seriesDesc}</p>
          </div>
          <div className="relative z-10 text-base font-bold text-[#C4B5FD]">
            {series.length.toLocaleString()} {t.seriesCount}
          </div>
        </button>
      </section>

      {/* Quick-Access Row */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          data-focusable="true"
          data-testid="quick-recent"
          onClick={() => navigate('recent')}
          className="bg-[#131C31] border border-[#2A3B5C] hover:border-[#06B6D4] rounded-2xl p-4 flex items-center gap-3.5 text-start text-white"
        >
          <div className="w-11 h-11 rounded-xl bg-[#451A03] border border-[#F59E0B] flex items-center justify-center text-[#FCD34D] shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-base text-white truncate">{t.recentlyAdded}</div>
            <div className="text-xs text-[#CBD5E1] truncate">
              {vodStreams.length + series.length}
            </div>
          </div>
        </button>

        <button
          type="button"
          data-focusable="true"
          data-testid="quick-multiscreen"
          onClick={() => navigate('multiscreen')}
          className="bg-[#131C31] border border-[#2A3B5C] hover:border-[#06B6D4] rounded-2xl p-4 flex items-center gap-3.5 text-start text-white"
        >
          <div className="w-11 h-11 rounded-xl bg-[#064E3B] border border-[#10B981] flex items-center justify-center text-[#6EE7B7] shrink-0">
            <LayoutGrid className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-base text-white truncate">{t.multiScreen}</div>
            <div className="text-xs text-[#CBD5E1] truncate">2x / 4x</div>
          </div>
        </button>

        <button
          type="button"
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
          className="bg-[#131C31] border border-[#2A3B5C] hover:border-[#06B6D4] rounded-2xl p-4 flex items-center gap-3.5 text-start text-white"
        >
          <div className="w-11 h-11 rounded-xl bg-[#1E1B4B] border border-[#6366F1] flex items-center justify-center text-[#A5B4FC] shrink-0">
            <PlayCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-base text-white truncate">{t.continueWatching}</div>
            <div className="text-xs text-[#CBD5E1] truncate">{continueWatching.length}</div>
          </div>
        </button>
      </section>

      {/* Continue Watching Row (when items exist) */}
      {continueWatching.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <PlayCircle className="w-5 h-5 text-[#22D3EE]" />
            <span>{t.continueWatching}</span>
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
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
                  className="relative bg-[#131C31] border border-[#2A3B5C] hover:border-[#06B6D4] rounded-2xl overflow-hidden group text-white"
                >
                  <button
                    type="button"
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
                    <div className="relative aspect-[16/10] bg-[#0B1221]">
                      <ImageWithFallback
                        src={item.poster}
                        alt={item.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition"
                      />
                      <div className="absolute bottom-0 inset-x-0 h-1.5 bg-[#1E293B]">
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
                    className="absolute top-2 end-2 z-10 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#070B14] hover:bg-[#E11D48] border border-[#2A3B5C] hover:border-[#FB7185] text-white flex items-center justify-center shadow-lg"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Subscription Footer Bar */}
      {profile && (
        <section
          data-testid="subscription-footer"
          className="bg-[#111827] rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4 border border-[#2A3B5C]"
        >
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#22D3EE]" />
              <span className="text-xs text-[#CBD5E1]">{t.activeProfile}:</span>
              <span className="text-sm font-bold text-white">{profile.name}</span>
            </div>

            {profile.type === 'xtream' ? (
              <span
                data-testid="subscription-status-badge"
                className={`px-3 py-1 rounded-full text-xs font-bold ${
                  expired
                    ? 'bg-[#4C0519] text-[#FDA4AF] border border-[#F43F5E]'
                    : 'bg-[#064E3B] text-[#6EE7B7] border border-[#10B981]'
                }`}
              >
                {expired ? t.statusExpired : t.statusActive}
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#312E81] text-white border border-[#6366F1]">
                {t.m3uModeLabel}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-5 text-xs text-[#E2E8F0]">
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
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0B1221] border border-[#2A3B5C]">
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
