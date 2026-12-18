import React, { useMemo, useState } from 'react';
import { Clapperboard, Film, Heart, Play, Star, Tv } from 'lucide-react';
import type { SeriesItem, VodStream } from '../../types/iptv';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { buildLiveStreamUrl } from '../../utils/xtream';
import { ImageWithFallback } from '../Common/ImageWithFallback';
import { MovieDetailModal } from '../VOD/MovieDetailModal';
import { SeriesDetailModal } from '../Series/SeriesDetailModal';

export const FavoritesScreen: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const liveStreams = useAppStore((s) => s.liveStreams);
  const vodStreams = useAppStore((s) => s.vodStreams);
  const series = useAppStore((s) => s.series);
  const favoritesByProfile = useAppStore((s) => s.favoritesByProfile);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const t = getTranslator(lang);

  const [tab, setTab] = useState<'live' | 'vod' | 'series'>('live');
  const [selectedMovie, setSelectedMovie] = useState<VodStream | null>(null);
  const [selectedSeries, setSelectedSeries] = useState<SeriesItem | null>(null);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || null,
    [profiles, activeProfileId],
  );

  const favs = activeProfileId ? favoritesByProfile[activeProfileId] : undefined;

  const favLive = useMemo(() => {
    const ids = new Set(favs?.live || []);
    return liveStreams.filter((ch) => ids.has(ch.stream_id));
  }, [favs, liveStreams]);

  const favVod = useMemo(() => {
    const ids = new Set(favs?.vod || []);
    return vodStreams.filter((m) => ids.has(m.stream_id));
  }, [favs, vodStreams]);

  const favSeries = useMemo(() => {
    const ids = new Set(favs?.series || []);
    return series.filter((s) => ids.has(s.series_id));
  }, [favs, series]);

  return (
    <div data-testid="favorites-screen" className="space-y-5 pb-8">
      {selectedMovie && (
        <MovieDetailModal movie={selectedMovie} onClose={() => setSelectedMovie(null)} />
      )}
      {selectedSeries && (
        <SeriesDetailModal item={selectedSeries} onClose={() => setSelectedSeries(null)} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#4C0519] border border-[#F43F5E] flex items-center justify-center text-[#FDA4AF]">
            <Heart className="w-6 h-6 fill-[#FB7185]" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-white">{t.favorites}</h1>
            <p className="text-xs sm:text-sm text-[#CBD5E1]">{t.favoritesDesc}</p>
          </div>
        </div>

        <div className="flex flex-row flex-wrap items-center tv-row-gap-sm p-1.5 rounded-2xl bg-[#111827] border border-[#2A3B5C]">
          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-auto-focus={tab === 'live' ? 'true' : undefined}
            data-testid="fav-tab-live"
            onClick={() => setTab('live')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold ${
              tab === 'live'
                ? 'bg-[#06B6D4] text-[#030712]'
                : 'bg-[#162033] text-white hover:bg-[#1E293B]'
            }`}
          >
            <Tv className="w-4 h-4" />
            <span>
              {t.liveTv} ({favLive.length})
            </span>
          </button>

          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-auto-focus={tab === 'vod' ? 'true' : undefined}
            data-testid="fav-tab-vod"
            onClick={() => setTab('vod')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold ${
              tab === 'vod'
                ? 'bg-[#4F46E5] text-white'
                : 'bg-[#162033] text-white hover:bg-[#1E293B]'
            }`}
          >
            <Film className="w-4 h-4" />
            <span>
              {t.movies} ({favVod.length})
            </span>
          </button>

          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-auto-focus={tab === 'series' ? 'true' : undefined}
            data-testid="fav-tab-series"
            onClick={() => setTab('series')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold ${
              tab === 'series'
                ? 'bg-[#7C3AED] text-white'
                : 'bg-[#162033] text-white hover:bg-[#1E293B]'
            }`}
          >
            <Clapperboard className="w-4 h-4" />
            <span>
              {t.series} ({favSeries.length})
            </span>
          </button>
        </div>
      </div>

      {tab === 'live' && (
        <>
          {favLive.length === 0 ? (
            <div className="bg-[#111827] border border-[#2A3B5C] rounded-3xl p-12 text-center text-[#94A3B8] text-base font-semibold">
              {t.favoritesEmpty}
            </div>
          ) : (
            <div className="tv-flex-wrap-grid">
              {favLive.map((ch) => (
                <div
                  key={ch.stream_id}
                  className="tv-fav-live-card bg-[#131C31] border border-[#2A3B5C] rounded-2xl p-3.5 flex flex-row items-center justify-between tv-row-gap-sm"
                >
                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={() => {
                      if (!activeProfile) return;
                      openPlayer({
                        mediaType: 'live',
                        id: String(ch.stream_id),
                        liveStreamId: ch.stream_id,
                        title: ch.name,
                        poster: ch.stream_icon,
                        rawUrl: buildLiveStreamUrl(
                          activeProfile,
                          ch.stream_id,
                          'm3u8',
                          ch.direct_source,
                        ),
                        fallbackTsUrl: buildLiveStreamUrl(
                          activeProfile,
                          ch.stream_id,
                          'ts',
                          ch.direct_source,
                        ),
                      });
                    }}
                    className="flex-1 flex flex-row items-center tv-row-gap-sm text-start min-w-0 rounded-xl p-1"
                  >
                    <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#0B1221] border border-[#2A3B5C] shrink-0">
                      <ImageWithFallback
                        src={ch.stream_icon}
                        alt={ch.name}
                        kind="live"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-base font-bold text-white truncate">{ch.name}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#06B6D4] text-[#030712] shrink-0">
                      <Play className="w-4 h-4 fill-[#030712]" />
                    </div>
                  </button>
                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={() => toggleFavorite('live', ch.stream_id)}
                    className="p-3 rounded-xl bg-[#4C0519] border border-[#F43F5E] text-[#FDA4AF] shrink-0"
                    aria-label={t.removeFromFav}
                  >
                    <Heart className="w-4 h-4 fill-[#FB7185]" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'vod' && (
        <>
          {favVod.length === 0 ? (
            <div className="bg-[#111827] border border-[#2A3B5C] rounded-3xl p-12 text-center text-[#94A3B8] text-base font-semibold">
              {t.favoritesEmpty}
            </div>
          ) : (
            <div className="tv-flex-wrap-grid">
              {favVod.map((m) => (
                <div
                  key={m.stream_id}
                  className="tv-fav-poster-card relative bg-[#131C31] border border-[#2A3B5C] rounded-2xl overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={() => setSelectedMovie(m)}
                    className="text-start flex-1 flex flex-col"
                  >
                    <div className="tv-poster-img-box relative w-full bg-[#0B1221] overflow-hidden">
                      <ImageWithFallback
                        src={m.stream_icon}
                        alt={m.name}
                        kind="vod"
                        className="w-full h-full object-cover"
                      />
                      {m.rating && (
                        <span className="absolute top-2 start-2 px-2 py-0.5 rounded-lg bg-[#030712] border border-[#2A3B5C] text-[#FCD34D] text-xs font-bold inline-flex items-center gap-1">
                          <Star className="w-3 h-3 fill-[#FBBF24]" />
                          {m.rating}
                        </span>
                      )}
                    </div>
                    <div className="p-3">
                      <div className="text-sm font-bold text-white truncate">{m.name}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={() => toggleFavorite('vod', m.stream_id)}
                    className="absolute top-2 end-2 p-2 rounded-full bg-[#4C0519] border border-[#F43F5E] text-[#FDA4AF]"
                    aria-label={t.removeFromFav}
                  >
                    <Heart className="w-3.5 h-3.5 fill-[#FB7185]" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'series' && (
        <>
          {favSeries.length === 0 ? (
            <div className="bg-[#111827] border border-[#2A3B5C] rounded-3xl p-12 text-center text-[#94A3B8] text-base font-semibold">
              {t.favoritesEmpty}
            </div>
          ) : (
            <div className="tv-flex-wrap-grid">
              {favSeries.map((s) => (
                <div
                  key={s.series_id}
                  className="tv-fav-poster-card relative bg-[#131C31] border border-[#2A3B5C] rounded-2xl overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={() => setSelectedSeries(s)}
                    className="text-start flex-1 flex flex-col"
                  >
                    <div className="tv-poster-img-box relative w-full bg-[#0B1221] overflow-hidden">
                      <ImageWithFallback
                        src={s.cover}
                        alt={s.name}
                        kind="series"
                        className="w-full h-full object-cover"
                      />
                      {s.rating && (
                        <span className="absolute top-2 start-2 px-2 py-0.5 rounded-lg bg-[#030712] border border-[#2A3B5C] text-[#FCD34D] text-xs font-bold inline-flex items-center gap-1">
                          <Star className="w-3 h-3 fill-[#FBBF24]" />
                          {s.rating}
                        </span>
                      )}
                    </div>
                    <div className="p-3">
                      <div className="text-sm font-bold text-white truncate">{s.name}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    tabIndex={0}
                    data-focusable="true"
                    onClick={() => toggleFavorite('series', s.series_id)}
                    className="absolute top-2 end-2 p-2 rounded-full bg-[#4C0519] border border-[#F43F5E] text-[#FDA4AF]"
                    aria-label={t.removeFromFav}
                  >
                    <Heart className="w-3.5 h-3.5 fill-[#FB7185]" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
