import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Clapperboard, Heart, Lock, Search, Star } from 'lucide-react';
import type { SeriesItem } from '../../types/iptv';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { fuzzyMatch } from '../../utils/arabicSearch';
import { sortRecentlyAdded } from '../../utils/xtream';
import { ImageWithFallback } from '../Common/ImageWithFallback';
import { PinModal } from '../Common/PinModal';
import { SeriesDetailModal } from './SeriesDetailModal';

function useGridColumns() {
  const [cols, setCols] = useState(4);
  useEffect(() => {
    const update = () => {
      const w = window.innerWidth;
      if (w < 640) setCols(2);
      else if (w < 1024) setCols(3);
      else if (w < 1400) setCols(4);
      else setCols(5);
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return cols;
}

export const SeriesScreen: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const seriesCategories = useAppStore((s) => s.seriesCategories);
  const series = useAppStore((s) => s.series);
  const favoritesByProfile = useAppStore((s) => s.favoritesByProfile);
  const lockedCategoryIds = useAppStore((s) => s.lockedCategoryIds);
  const parentalPin = useAppStore((s) => s.parentalPin);
  const parentalUnlocked = useAppStore((s) => s.parentalUnlocked);
  const setParentalUnlocked = useAppStore((s) => s.setParentalUnlocked);
  const t = getTranslator(lang);

  const [selectedCat, setSelectedCat] = useState('__all__');
  const [query, setQuery] = useState('');
  const [activeSeries, setActiveSeries] = useState<SeriesItem | null>(null);
  const [pendingUnlockCat, setPendingUnlockCat] = useState<string | null>(null);

  const cols = useGridColumns();
  const favIds = useMemo(() => {
    const list = activeProfileId ? favoritesByProfile[activeProfileId]?.series ?? [] : [];
    return new Set(list);
  }, [activeProfileId, favoritesByProfile]);

  const filteredSeries = useMemo(() => {
    let base = series;
    if (selectedCat === '__fav__') {
      base = base.filter((s) => favIds.has(s.series_id));
    } else if (selectedCat !== '__all__') {
      base = base.filter((s) => s.category_id === selectedCat);
    } else if (parentalPin && !parentalUnlocked && lockedCategoryIds.length > 0) {
      const lockedSet = new Set(lockedCategoryIds);
      base = base.filter((s) => !lockedSet.has(s.category_id));
    }
    if (query.trim()) {
      base = base.filter((s) => fuzzyMatch(query, s.name));
    }
    return sortRecentlyAdded(base);
  }, [
    series,
    selectedCat,
    favIds,
    query,
    parentalPin,
    parentalUnlocked,
    lockedCategoryIds,
  ]);

  const rowCount = Math.ceil(filteredSeries.length / cols);
  const parentRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 310,
    overscan: 3,
  });

  const handleSelectCat = (catId: string) => {
    if (
      catId !== '__all__' &&
      catId !== '__fav__' &&
      parentalPin &&
      !parentalUnlocked &&
      lockedCategoryIds.includes(catId)
    ) {
      setPendingUnlockCat(catId);
      return;
    }
    setSelectedCat(catId);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-[calc(100vh-120px)] min-h-[520px]">
      {pendingUnlockCat && (
        <PinModal
          mode="verify"
          onSuccess={() => {
            setParentalUnlocked(true);
            setSelectedCat(pendingUnlockCat);
            setPendingUnlockCat(null);
          }}
          onCancel={() => setPendingUnlockCat(null)}
        />
      )}

      {activeSeries && (
        <SeriesDetailModal item={activeSeries} onClose={() => setActiveSeries(null)} />
      )}

      {/* Categories */}
      <aside className="lg:col-span-3 glass-card rounded-3xl p-4 overflow-y-auto space-y-1.5">
        <button
          type="button"
          data-focusable="true"
          onClick={() => handleSelectCat('__all__')}
          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold ${
            selectedCat === '__all__'
              ? 'bg-purple-500 text-white'
              : 'text-slate-200 hover:bg-white/5'
          }`}
        >
          <span className="flex items-center gap-2">
            <Clapperboard className="w-4 h-4" />
            <span>{t.allCategories}</span>
          </span>
          <span>{series.length}</span>
        </button>

        <button
          type="button"
          data-focusable="true"
          onClick={() => handleSelectCat('__fav__')}
          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold ${
            selectedCat === '__fav__'
              ? 'bg-purple-500 text-white'
              : 'text-slate-200 hover:bg-white/5'
          }`}
        >
          <span className="flex items-center gap-2">
            <Heart className="w-4 h-4 text-rose-400" />
            <span>{t.favorites}</span>
          </span>
          <span>{favIds.size}</span>
        </button>

        <div className="border-t border-white/10 my-2" />

        {seriesCategories.map((cat) => {
          const isLocked = parentalPin && !parentalUnlocked && lockedCategoryIds.includes(cat.category_id);
          return (
            <button
              key={cat.category_id}
              type="button"
              data-focusable="true"
              onClick={() => handleSelectCat(cat.category_id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold ${
                selectedCat === cat.category_id
                  ? 'bg-purple-500 text-white font-bold'
                  : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <span className="flex items-center gap-1.5 truncate">
                {isLocked && <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                <span className="truncate">{cat.category_name}</span>
              </span>
            </button>
          );
        })}
      </aside>

      {/* Series Grid */}
      <section className="lg:col-span-9 glass-card rounded-3xl p-4 sm:p-5 flex flex-col gap-4 overflow-hidden">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            data-focusable="true"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchItems}
            className="w-full rounded-xl bg-slate-900/90 border border-white/10 ps-9 pe-3 py-2.5 text-sm text-white placeholder:text-slate-500"
          />
        </div>

        <div ref={parentRef} className="flex-1 overflow-y-auto pe-1">
          {filteredSeries.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-400 text-sm">
              {t.noResults}
            </div>
          ) : (
            <div
              style={{
                height: `${virtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {virtualizer.getVirtualItems().map((vRow) => {
                const start = vRow.index * cols;
                const rowItems = filteredSeries.slice(start, start + cols);
                return (
                  <div
                    key={vRow.index}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${vRow.start}px)`,
                    }}
                    className="pb-4"
                  >
                    <div
                      className="grid gap-4"
                      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
                    >
                      {rowItems.map((item) => (
                        <button
                          key={item.series_id}
                          type="button"
                          data-focusable="true"
                          data-testid={`series-card-${item.series_id}`}
                          onClick={() => setActiveSeries(item)}
                          className="glass-card rounded-2xl overflow-hidden text-start group flex flex-col"
                        >
                          <div className="relative aspect-[2/3] w-full bg-slate-900 overflow-hidden">
                            <ImageWithFallback
                              src={item.cover}
                              alt={item.name}
                              kind="series"
                              className="w-full h-full object-cover group-hover:scale-105 transition"
                            />
                            {item.rating && (
                              <span className="absolute top-2 end-2 px-2 py-0.5 rounded-lg bg-black/75 text-amber-300 text-[11px] font-bold inline-flex items-center gap-1">
                                <Star className="w-3 h-3 fill-amber-400" />
                                {item.rating}
                              </span>
                            )}
                          </div>
                          <div className="p-3">
                            <div className="text-xs sm:text-sm font-bold text-white truncate">
                              {item.name}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
