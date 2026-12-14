import React, { useMemo, useRef, useState } from 'react';
import { Clapperboard, Film, Sparkles, Star } from 'lucide-react';
import type { SeriesItem, VodStream } from '../../types/iptv';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { sortRecentlyAdded } from '../../utils/xtream';
import { ImageWithFallback } from '../Common/ImageWithFallback';
import { ListScrollControls } from '../Common/ListScrollControls';
import { MovieDetailModal } from '../VOD/MovieDetailModal';
import { SeriesDetailModal } from '../Series/SeriesDetailModal';

type CombinedRecentItem =
  | { kind: 'vod'; ts: number; data: VodStream }
  | { kind: 'series'; ts: number; data: SeriesItem };

export const RecentlyAddedScreen: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const vodStreams = useAppStore((s) => s.vodStreams);
  const series = useAppStore((s) => s.series);
  const t = getTranslator(lang);

  const [filter, setFilter] = useState<'all' | 'vod' | 'series'>('all');
  const [selectedMovie, setSelectedMovie] = useState<VodStream | null>(null);
  const [selectedSeries, setSelectedSeries] = useState<SeriesItem | null>(null);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo(() => {
    const sortedVods = sortRecentlyAdded(vodStreams).map((m): CombinedRecentItem => ({
      kind: 'vod',
      ts: Number(m.added ?? 0) || 0,
      data: m,
    }));
    const sortedSeries = sortRecentlyAdded(series).map((s): CombinedRecentItem => ({
      kind: 'series',
      ts: Number(s.last_modified ?? s.added ?? 0) || 0,
      data: s,
    }));

    const combined =
      filter === 'vod'
        ? sortedVods
        : filter === 'series'
          ? sortedSeries
          : [...sortedVods, ...sortedSeries].sort((a, b) => b.ts - a.ts);

    return combined.slice(0, 120);
  }, [vodStreams, series, filter]);

  return (
    <div className="space-y-5">
      {selectedMovie && (
        <MovieDetailModal movie={selectedMovie} onClose={() => setSelectedMovie(null)} />
      )}
      {selectedSeries && (
        <SeriesDetailModal item={selectedSeries} onClose={() => setSelectedSeries(null)} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Sparkles className="w-6 h-6 text-[#FBBF24]" />
          <h1 className="text-2xl font-extrabold text-white">{t.recentlyAdded}</h1>
        </div>

        <div className="flex items-center gap-2 p-1.5 rounded-xl bg-[#111827] border border-[#2A3B5C]">
          {(['all', 'vod', 'series'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              data-focusable="true"
              onClick={() => setFilter(tab)}
              className={`px-4 py-2 rounded-lg text-sm font-bold ${
                filter === tab
                  ? 'bg-[#06B6D4] text-[#030712]'
                  : 'bg-[#162033] text-white hover:bg-[#1E293B]'
              }`}
            >
              {tab === 'all' ? t.filterAll : tab === 'vod' ? t.filterMovies : t.filterSeries}
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="bg-[#111827] border border-[#2A3B5C] rounded-3xl p-12 text-center text-[#94A3B8] text-base font-semibold">
          {t.noResults}
        </div>
      ) : (
        <div className="relative h-[calc(100vh-200px)] min-h-[420px] flex flex-col">
          <div ref={gridScrollRef} className="flex-1 overflow-y-auto px-1 py-1">
            <div
              data-testid="recently-added-grid"
              className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4"
            >
              {items.map((entry) => {
                const isVod = entry.kind === 'vod';
                const title = entry.data.name;
                const poster = isVod ? entry.data.stream_icon : entry.data.cover;
                const rating = entry.data.rating;

                return (
                  <button
                    key={`${entry.kind}-${isVod ? entry.data.stream_id : entry.data.series_id}`}
                    type="button"
                    data-focusable="true"
                    data-testid="recent-item-card"
                    onClick={() => {
                      if (isVod) setSelectedMovie(entry.data);
                      else setSelectedSeries(entry.data);
                    }}
                    className="bg-[#131C31] border border-[#2A3B5C] hover:border-[#06B6D4] rounded-2xl overflow-hidden text-start group flex flex-col text-white"
                  >
                    <div className="relative aspect-[2/3] w-full bg-[#0B1221] overflow-hidden">
                      <ImageWithFallback
                        src={poster}
                        alt={title}
                        kind={isVod ? 'vod' : 'series'}
                        className="w-full h-full object-cover group-hover:scale-105 transition"
                      />
                      <span
                        className={`absolute top-2 start-2 px-2 py-0.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 ${
                          isVod ? 'bg-[#4F46E5] text-white' : 'bg-[#7C3AED] text-white'
                        }`}
                      >
                        {isVod ? <Film className="w-3 h-3" /> : <Clapperboard className="w-3 h-3" />}
                        <span>{isVod ? t.filterMovies : t.filterSeries}</span>
                      </span>
                      {rating && (
                        <span className="absolute top-2 end-2 px-2 py-0.5 rounded-lg bg-[#030712] border border-[#2A3B5C] text-[#FCD34D] text-xs font-bold inline-flex items-center gap-1">
                          <Star className="w-3 h-3 fill-[#FBBF24]" />
                          {rating}
                        </span>
                      )}
                    </div>
                    <div className="p-3">
                      <div className="text-sm sm:text-base font-bold text-white truncate">{title}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          <ListScrollControls
            scrollRef={gridScrollRef}
            contentKey={`${filter}-${items.length}`}
            testIdPrefix="recent-grid"
          />
        </div>
      )}
    </div>
  );
};
