import React, { useMemo } from 'react';
import {
  CalendarClock,
  Clapperboard,
  Film,
  LayoutGrid,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tv,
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
        <div className="relative group glass-card-elevated rounded-3xl p-6 overflow-hidden border border-cyan-500/20 flex flex-col justify-between min-h-[190px]">
          <div className="absolute -end-10 -top-10 w-40 h-40 rounded-full bg-cyan-500/15 blur-2xl group-hover:bg-cyan-500/25 transition" />
          <div className="relative z-10 flex items-start justify-between">
            <button
              type="button"
              data-focusable="true"
              data-testid="card-live-tv"
              onClick={() => navigate('live')}
              className="flex-1 text-start space-y-2 rounded-2xl p-1"
            >
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
                <Tv className="w-6 h-6" />
              </div>
              <h2 className="text-2xl font-extrabold text-white pt-1">{t.liveTv}</h2>
              <p className="text-xs text-slate-400">{t.liveTvDesc}</p>
            </button>

            <button
              type="button"
              data-focusable="true"
              data-testid="btn-live-hero-sync"
              onClick={() => void syncActiveProfile(true)}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-cyan-300 border border-white/10"
              aria-label={t.syncNow}
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="relative z-10 mt-4 flex items-center justify-between">
            <span className="text-sm font-bold text-cyan-300">
              {liveStreams.length.toLocaleString()} {t.channelsCount}
            </span>
            <button
              type="button"
              data-focusable="true"
              data-testid="btn-live-hero-play"
              onClick={() => navigate('live')}
              className="px-4 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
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
          className="relative group glass-card-elevated rounded-3xl p-6 overflow-hidden border border-indigo-500/20 flex flex-col justify-between min-h-[190px] text-start"
        >
          <div className="absolute -end-10 -top-10 w-40 h-40 rounded-full bg-indigo-500/15 blur-2xl group-hover:bg-indigo-500/25 transition" />
          <div className="relative z-10 w-full flex items-start justify-between">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <Film className="w-6 h-6" />
            </div>
            {recentMoviesCount > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-indigo-500/25 border border-indigo-400/30 text-[11px] font-bold text-indigo-200">
                +{recentMoviesCount} {t.newBadge}
              </span>
            )}
          </div>
          <div className="relative z-10 space-y-1 my-3">
            <h2 className="text-2xl font-extrabold text-white">{t.movies}</h2>
            <p className="text-xs text-slate-400">{t.moviesDesc}</p>
          </div>
          <div className="relative z-10 text-sm font-bold text-indigo-300">
            {vodStreams.length.toLocaleString()} {t.moviesCount}
          </div>
        </button>

        {/* Series Hero */}
        <button
          type="button"
          data-focusable="true"
          data-testid="card-series"
          onClick={() => navigate('series')}
          className="relative group glass-card-elevated rounded-3xl p-6 overflow-hidden border border-purple-500/20 flex flex-col justify-between min-h-[190px] text-start"
        >
          <div className="absolute -end-10 -top-10 w-40 h-40 rounded-full bg-purple-500/15 blur-2xl group-hover:bg-purple-500/25 transition" />
          <div className="relative z-10 w-full flex items-start justify-between">
            <div className="w-12 h-12 rounded-2xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-300">
              <Clapperboard className="w-6 h-6" />
            </div>
            {recentSeriesCount > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-purple-500/25 border border-purple-400/30 text-[11px] font-bold text-purple-200">
                +{recentSeriesCount} {t.newBadge}
              </span>
            )}
          </div>
          <div className="relative z-10 space-y-1 my-3">
            <h2 className="text-2xl font-extrabold text-white">{t.series}</h2>
            <p className="text-xs text-slate-400">{t.seriesDesc}</p>
          </div>
          <div className="relative z-10 text-sm font-bold text-purple-300">
            {series.length.toLocaleString()} {t.seriesCount}
          </div>
        </button>
      </section>

      {/* Quick-Access Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          data-focusable="true"
          data-testid="quick-recent"
          onClick={() => navigate('recent')}
          className="glass-card rounded-2xl p-4 flex items-center gap-3.5 text-start hover:border-cyan-400/40"
        >
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm text-white truncate">{t.recentlyAdded}</div>
            <div className="text-xs text-slate-400 truncate">
              {vodStreams.length + series.length}
            </div>
          </div>
        </button>

        <button
          type="button"
          data-focusable="true"
          data-testid="quick-multiscreen"
          onClick={() => navigate('multiscreen')}
          className="glass-card rounded-2xl p-4 flex items-center gap-3.5 text-start hover:border-cyan-400/40"
        >
          <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0">
            <LayoutGrid className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm text-white truncate">{t.multiScreen}</div>
            <div className="text-xs text-slate-400 truncate">2x / 4x</div>
          </div>
        </button>

        <button
          type="button"
          data-focusable="true"
          data-testid="quick-epg"
          onClick={() => navigate('live')}
          className="glass-card rounded-2xl p-4 flex items-center gap-3.5 text-start hover:border-cyan-400/40"
        >
          <div className="w-11 h-11 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0">
            <CalendarClock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm text-white truncate">{t.epgGuide}</div>
            <div className="text-xs text-slate-400 truncate">{t.liveTv}</div>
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
          className="glass-card rounded-2xl p-4 flex items-center gap-3.5 text-start hover:border-cyan-400/40"
        >
          <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0">
            <PlayCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm text-white truncate">{t.continueWatching}</div>
            <div className="text-xs text-slate-400 truncate">{continueWatching.length}</div>
          </div>
        </button>
      </section>

      {/* Continue Watching Row (when items exist) */}
      {continueWatching.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <PlayCircle className="w-5 h-5 text-cyan-400" />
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
                <button
                  key={item.key}
                  type="button"
                  data-focusable="true"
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
                  className="glass-card rounded-2xl overflow-hidden text-start group"
                >
                  <div className="relative aspect-[16/10] bg-slate-900">
                    <ImageWithFallback
                      src={item.poster}
                      alt={item.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition"
                    />
                    <div className="absolute bottom-0 inset-x-0 h-1.5 bg-slate-800">
                      <div className="h-full bg-cyan-400" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="p-3 space-y-0.5">
                    <div className="text-xs font-bold text-white truncate">{item.title}</div>
                    <div className="text-[11px] text-cyan-300">
                      {t.resumeFrom} {formatDurationSeconds(item.position)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Subscription Footer Bar */}
      {profile && (
        <section
          data-testid="subscription-footer"
          className="glass-card rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4 border border-white/[0.08]"
        >
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-cyan-400" />
              <span className="text-xs text-slate-400">{t.activeProfile}:</span>
              <span className="text-sm font-bold text-white">{profile.name}</span>
            </div>

            {profile.type === 'xtream' ? (
              <span
                data-testid="subscription-status-badge"
                className={`px-3 py-1 rounded-full text-xs font-bold ${
                  expired
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                }`}
              >
                {expired ? t.statusExpired : t.statusActive}
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                {t.m3uModeLabel}
              </span>
            )}
          </div>

          {profile.type === 'xtream' && (
            <div className="flex flex-wrap items-center gap-5 text-xs text-slate-300">
              <div>
                <span className="text-slate-400">{t.expiresAt}: </span>
                <span data-testid="subscription-expiry" className="font-bold text-white">
                  {formatExpiryDate(profile.userInfo?.exp_date, lang)}
                </span>
              </div>
              {profile.userInfo?.max_connections && (
                <div>
                  <span className="text-slate-400">{t.maxConnections}: </span>
                  <span className="font-bold text-cyan-300">
                    {profile.userInfo.max_connections}
                  </span>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
