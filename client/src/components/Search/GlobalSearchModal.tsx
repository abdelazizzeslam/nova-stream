import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, Film, Search, Tv, X } from 'lucide-react';
import type { SeriesItem, VodStream } from '../../types/iptv';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { fuzzyMatch } from '../../utils/arabicSearch';
import { buildLiveStreamUrl } from '../../utils/xtream';
import { useBackHandler } from '../../hooks/useSpatialNavigation';
import { ListScrollControls } from '../Common/ListScrollControls';
import { MovieDetailModal } from '../VOD/MovieDetailModal';
import { SeriesDetailModal } from '../Series/SeriesDetailModal';

export const GlobalSearchModal: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const searchOpen = useAppStore((s) => s.searchOpen);
  const setSearchOpen = useAppStore((s) => s.setSearchOpen);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const liveStreams = useAppStore((s) => s.liveStreams);
  const vodStreams = useAppStore((s) => s.vodStreams);
  const series = useAppStore((s) => s.series);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const t = getTranslator(lang);

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedMovie, setSelectedMovie] = useState<VodStream | null>(null);
  const [selectedSeries, setSelectedSeries] = useState<SeriesItem | null>(null);
  const resultsScrollRef = useRef<HTMLDivElement | null>(null);

  useBackHandler(searchOpen && !selectedMovie && !selectedSeries, () => setSearchOpen(false));

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 160);
    return () => window.clearTimeout(timer);
  }, [query]);

  const profile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || null,
    [profiles, activeProfileId],
  );

  const results = useMemo(() => {
    const q = debouncedQuery.trim();
    if (!q) return { live: [], vod: [], series: [] };
    return {
      live: liveStreams.filter((c) => fuzzyMatch(q, c.name)).slice(0, 15),
      vod: vodStreams.filter((m) => fuzzyMatch(q, m.name)).slice(0, 15),
      series: series.filter((s) => fuzzyMatch(q, s.name)).slice(0, 15),
    };
  }, [debouncedQuery, liveStreams, vodStreams, series]);

  if (!searchOpen) return null;

  return (
    <div
      data-focus-scope="modal"
      data-testid="global-search-modal"
      className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-md flex items-start justify-center p-4 pt-12"
    >
      {selectedMovie && (
        <MovieDetailModal movie={selectedMovie} onClose={() => setSelectedMovie(null)} />
      )}
      {selectedSeries && (
        <SeriesDetailModal item={selectedSeries} onClose={() => setSelectedSeries(null)} />
      )}

      <div className="glass-card-elevated rounded-3xl max-w-3xl w-full p-5 sm:p-6 space-y-5 max-h-[82vh] flex flex-col">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-5 h-5 text-cyan-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
            <input
              autoFocus
              data-focusable="true"
              data-auto-focus="true"
              data-testid="global-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full rounded-2xl bg-slate-900/90 border border-cyan-500/30 ps-11 pe-4 py-3 text-sm sm:text-base text-white placeholder:text-slate-500"
            />
          </div>
          <button
            type="button"
            data-focusable="true"
            data-testid="btn-search-close"
            onClick={() => setSearchOpen(false)}
            className="p-3 rounded-2xl bg-white/5 hover:bg-white/10 text-slate-300"
            aria-label={t.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative flex-1 min-h-0 flex flex-col">
          <div ref={resultsScrollRef} className="flex-1 overflow-y-auto space-y-5 pe-1">
          {!debouncedQuery.trim() ? (
            <div className="text-center py-10 text-slate-400 text-sm">{t.searchPlaceholder}</div>
          ) : results.live.length === 0 &&
            results.vod.length === 0 &&
            results.series.length === 0 ? (
            <div className="text-center py-10 text-slate-400 text-sm">{t.noResults}</div>
          ) : (
            <>
              {results.live.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-cyan-400 flex items-center gap-1.5">
                    <Tv className="w-4 h-4" />
                    <span>{t.liveTv}</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {results.live.map((ch) => (
                      <button
                        key={ch.stream_id}
                        type="button"
                        data-focusable="true"
                        onClick={() => {
                          if (!profile) return;
                          setSearchOpen(false);
                          openPlayer({
                            mediaType: 'live',
                            id: String(ch.stream_id),
                            liveStreamId: ch.stream_id,
                            title: ch.name,
                            poster: ch.stream_icon,
                            rawUrl: buildLiveStreamUrl(profile, ch.stream_id, 'm3u8', ch.direct_source),
                            fallbackTsUrl: buildLiveStreamUrl(
                              profile,
                              ch.stream_id,
                              'ts',
                              ch.direct_source,
                            ),
                          });
                        }}
                        className="glass-card rounded-xl px-3.5 py-2.5 text-start text-sm font-semibold text-white hover:border-cyan-400/50 truncate"
                      >
                        {ch.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.vod.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-indigo-400 flex items-center gap-1.5">
                    <Film className="w-4 h-4" />
                    <span>{t.movies}</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {results.vod.map((m) => (
                      <button
                        key={m.stream_id}
                        type="button"
                        data-focusable="true"
                        onClick={() => setSelectedMovie(m)}
                        className="glass-card rounded-xl px-3.5 py-2.5 text-start text-sm font-semibold text-white hover:border-indigo-400/50 truncate"
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.series.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-purple-400 flex items-center gap-1.5">
                    <Clapperboard className="w-4 h-4" />
                    <span>{t.series}</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {results.series.map((s) => (
                      <button
                        key={s.series_id}
                        type="button"
                        data-focusable="true"
                        onClick={() => setSelectedSeries(s)}
                        className="glass-card rounded-xl px-3.5 py-2.5 text-start text-sm font-semibold text-white hover:border-purple-400/50 truncate"
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          </div>
          <ListScrollControls
            scrollRef={resultsScrollRef}
            contentKey={results.live.length + results.vod.length + results.series.length}
            testIdPrefix="search-results"
          />
        </div>
      </div>
    </div>
  );
};
