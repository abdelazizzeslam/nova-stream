import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Heart, Play, Star, X } from 'lucide-react';
import type { SeriesEpisode, SeriesInfoResponse, SeriesItem } from '../../types/iptv';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { fetchSeriesInfo } from '../../services/api';
import { buildSeriesEpisodeUrl } from '../../utils/xtream';
import { useBackHandler } from '../../hooks/useSpatialNavigation';
import { ImageWithFallback } from '../Common/ImageWithFallback';
import { ListScrollControls } from '../Common/ListScrollControls';

interface SeriesDetailModalProps {
  item: SeriesItem;
  onClose: () => void;
}

export const SeriesDetailModal: React.FC<SeriesDetailModalProps> = ({ item, onClose }) => {
  const lang = useAppStore((s) => s.language);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const customProxyBase = useAppStore((s) => s.customProxyBase);
  const favoritesByProfile = useAppStore((s) => s.favoritesByProfile);
  const watchProgressByProfile = useAppStore((s) => s.watchProgressByProfile);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const t = getTranslator(lang);

  useBackHandler(true, onClose);

  const [details, setDetails] = useState<SeriesInfoResponse | null>(null);
  const [activeSeason, setActiveSeason] = useState<string>('1');
  const episodesScrollRef = useRef<HTMLDivElement | null>(null);

  const profile = profiles.find((p) => p.id === activeProfileId) || null;
  const isFav = Boolean(
    activeProfileId && favoritesByProfile[activeProfileId]?.series.includes(item.series_id),
  );
  const progressMap = activeProfileId ? watchProgressByProfile[activeProfileId] ?? {} : {};

  useEffect(() => {
    let mounted = true;
    if (profile?.serverUrl && profile.username && profile.password) {
      fetchSeriesInfo(
        profile.serverUrl,
        profile.username,
        profile.password,
        item.series_id,
        customProxyBase,
      )
        .then((res) => {
          if (!mounted) return;
          setDetails(res);
          const seasonKeys = Object.keys(res?.episodes || {});
          if (seasonKeys.length > 0) {
            setActiveSeason(seasonKeys[0]);
          }
        })
        .catch(() => {});
    }
    return () => {
      mounted = false;
    };
  }, [profile, item.series_id, customProxyBase]);

  const seasonKeys = useMemo(() => {
    const keys = Object.keys(details?.episodes || {});
    return keys.sort((a, b) => Number(a) - Number(b));
  }, [details]);

  const episodes: SeriesEpisode[] = details?.episodes?.[activeSeason] || [];
  const info = details?.info || item;
  const backdrop = info.backdrop_path?.[0] || info.cover || item.cover;

  const playEpisode = (ep: SeriesEpisode, idx: number) => {
    if (!profile) return;
    const rawUrl = buildSeriesEpisodeUrl(profile, ep.id, ep.container_extension);
    const nextEp = episodes[idx + 1];
    const progressKey = `series:${item.series_id}:s${activeSeason}:e${ep.episode_num}`;
    const saved = progressMap[progressKey];

    openPlayer({
      mediaType: 'episode',
      id: ep.id,
      title: `${item.name} — ${t.season} ${activeSeason} • ${t.episode} ${ep.episode_num}`,
      subtitle: ep.title,
      poster: ep.info?.movie_image || item.cover,
      rawUrl,
      resumePosition: saved ? saved.position : 0,
      seriesId: item.series_id,
      seasonNum: activeSeason,
      episodeNum: ep.episode_num,
      nextEpisode: nextEp
        ? {
            id: nextEp.id,
            title: `${item.name} — ${t.season} ${activeSeason} • ${t.episode} ${nextEp.episode_num}`,
            rawUrl: buildSeriesEpisodeUrl(profile, nextEp.id, nextEp.container_extension),
            episodeNum: nextEp.episode_num,
            seasonNum: activeSeason,
            poster: nextEp.info?.movie_image || item.cover,
            containerExtension: nextEp.container_extension,
          }
        : undefined,
    });
  };

  return (
    <div
      data-focus-scope="modal"
      data-testid="series-detail-modal"
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="glass-card-elevated rounded-3xl max-w-4xl w-full overflow-hidden shadow-glass max-h-[90vh] flex flex-col">
        {/* Backdrop */}
        <div className="relative h-52 sm:h-64 bg-slate-900 shrink-0">
          <ImageWithFallback
            src={backdrop}
            alt={item.name}
            kind="series"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B1120] via-[#0B1120]/45 to-transparent" />
          <button
            type="button"
            data-focusable="true"
            data-testid="btn-modal-close"
            onClick={onClose}
            className="absolute top-4 end-4 p-2.5 rounded-xl bg-black/60 hover:bg-black/80 text-white border border-white/15"
            aria-label={t.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="relative flex-1 min-h-0 flex flex-col">
          <div ref={episodesScrollRef} className="flex-1 p-6 space-y-4 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-extrabold text-white">{item.name}</h2>
            <div className="flex items-center gap-2">
              {info.rating && (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/30 text-amber-300 text-xs font-bold">
                  <Star className="w-3.5 h-3.5 fill-amber-400" />
                  <span>{info.rating}</span>
                </span>
              )}
              <button
                type="button"
                data-focusable="true"
                onClick={() => toggleFavorite('series', item.series_id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold ${
                  isFav
                    ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                    : 'bg-white/5 border-white/10 text-slate-200'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-rose-400' : ''}`} />
                <span>{isFav ? t.removeFromFav : t.addToFav}</span>
              </button>
            </div>
          </div>

          {info.plot && <p className="text-sm text-slate-300 leading-relaxed">{info.plot}</p>}

          {/* Season Tabs */}
          {seasonKeys.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {seasonKeys.map((sKey) => (
                <button
                  key={sKey}
                  type="button"
                  tabIndex={0}
                  data-focusable="true"
                  data-auto-focus={episodes.length === 0 && activeSeason === sKey ? 'true' : undefined}
                  data-testid={`season-tab-${sKey}`}
                  onClick={() => setActiveSeason(sKey)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold ${
                    activeSeason === sKey
                      ? 'bg-purple-500 text-white'
                      : 'bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10'
                  }`}
                >
                  {t.season} {sKey}
                </button>
              ))}
            </div>
          )}

          {/* Episodes List */}
          <div className="space-y-2.5">
            {episodes.map((ep, idx) => {
              const pKey = `series:${item.series_id}:s${activeSeason}:e${ep.episode_num}`;
              const prog = progressMap[pKey];
              const pct =
                prog && prog.duration > 0
                  ? Math.min(100, Math.round((prog.position / prog.duration) * 100))
                  : 0;
              const isWatched = pct >= 90;

              return (
                <button
                  key={ep.id}
                  type="button"
                  tabIndex={0}
                  data-focusable="true"
                  data-auto-focus={idx === 0 ? 'true' : undefined}
                  data-testid={`episode-btn-${ep.episode_num}`}
                  onClick={() => playEpisode(ep, idx)}
                  className="w-full glass-card rounded-2xl p-3.5 flex items-center justify-between gap-4 text-start hover:border-purple-400/50"
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-200 font-bold text-sm shrink-0">
                      {ep.episode_num}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white truncate">{ep.title}</span>
                        {isWatched && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        )}
                      </div>
                      {pct > 0 && (
                        <div className="w-full max-w-xs h-1 rounded-full bg-slate-800 overflow-hidden">
                          <div className="h-full bg-purple-400" style={{ width: `${pct}%` }} />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-purple-500 text-white shrink-0">
                    <Play className="w-4 h-4 fill-white" />
                  </div>
                </button>
              );
            })}
          </div>
          </div>
          <ListScrollControls
            scrollRef={episodesScrollRef}
            contentKey={`${activeSeason}-${episodes.length}`}
            testIdPrefix="episodes-list"
          />
        </div>
      </div>
    </div>
  );
};
