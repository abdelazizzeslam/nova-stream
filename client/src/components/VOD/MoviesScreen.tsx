import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Film, Heart, Lock, Search, Star } from 'lucide-react';
import type { VodStream } from '../../types/iptv';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { fuzzyMatch } from '../../utils/arabicSearch';
import { sortRecentlyAdded } from '../../utils/xtream';
import { ImageWithFallback } from '../Common/ImageWithFallback';
import { ListScrollControls } from '../Common/ListScrollControls';
import { MobileCategoryBar, type MobileCategoryOption } from '../Common/MobileCategoryBar';
import { PinModal } from '../Common/PinModal';
import { MovieDetailModal } from './MovieDetailModal';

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

export const MoviesScreen: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const vodCategories = useAppStore((s) => s.vodCategories);
  const vodStreams = useAppStore((s) => s.vodStreams);
  const favoritesByProfile = useAppStore((s) => s.favoritesByProfile);
  const lockedCategoryIds = useAppStore((s) => s.lockedCategoryIds);
  const parentalPin = useAppStore((s) => s.parentalPin);
  const parentalUnlocked = useAppStore((s) => s.parentalUnlocked);
  const setParentalUnlocked = useAppStore((s) => s.setParentalUnlocked);
  const t = getTranslator(lang);

  const [selectedCat, setSelectedCat] = useState('__all__');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'rating' | 'name'>('newest');
  const [activeMovie, setActiveMovie] = useState<VodStream | null>(null);
  const [pendingUnlockCat, setPendingUnlockCat] = useState<string | null>(null);

  const cols = useGridColumns();
  const favIds = useMemo(() => {
    const list = activeProfileId ? favoritesByProfile[activeProfileId]?.vod ?? [] : [];
    return new Set(list);
  }, [activeProfileId, favoritesByProfile]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of vodStreams) {
      map.set(item.category_id, (map.get(item.category_id) || 0) + 1);
    }
    return map;
  }, [vodStreams]);

  const filteredMovies = useMemo(() => {
    let base = vodStreams;
    if (selectedCat === '__fav__') {
      base = base.filter((m) => favIds.has(m.stream_id));
    } else if (selectedCat !== '__all__') {
      base = base.filter((m) => m.category_id === selectedCat);
    } else if (parentalPin && !parentalUnlocked && lockedCategoryIds.length > 0) {
      const lockedSet = new Set(lockedCategoryIds);
      base = base.filter((m) => !lockedSet.has(m.category_id));
    }

    if (query.trim()) {
      base = base.filter((m) => fuzzyMatch(query, m.name));
    }

    if (sortBy === 'newest') return sortRecentlyAdded(base);
    if (sortBy === 'rating') {
      return [...base].sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    }
    return [...base].sort((a, b) => a.name.localeCompare(b.name));
  }, [
    vodStreams,
    selectedCat,
    favIds,
    query,
    sortBy,
    parentalPin,
    parentalUnlocked,
    lockedCategoryIds,
  ]);

  const rowCount = Math.ceil(filteredMovies.length / cols);
  const catScrollRef = useRef<HTMLDivElement | null>(null);
  const parentRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 315,
    overscan: 4,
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

  const mobileCategoryOptions: MobileCategoryOption[] = useMemo(
    () => [
      { id: '__all__', label: t.allCategories, count: vodStreams.length },
      { id: '__fav__', label: t.favorites, count: favIds.size },
      ...vodCategories.map((cat) => ({
        id: cat.category_id,
        label: cat.category_name,
        count: categoryCounts.get(cat.category_id) || 0,
        locked: Boolean(
          parentalPin && !parentalUnlocked && lockedCategoryIds.includes(cat.category_id),
        ),
      })),
    ],
    [
      t,
      vodStreams.length,
      favIds.size,
      vodCategories,
      categoryCounts,
      parentalPin,
      parentalUnlocked,
      lockedCategoryIds,
    ],
  );

  return (
    <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 h-[calc(100vh-145px)] lg:h-[calc(100vh-120px)] min-h-[500px]">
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

      {activeMovie && (
        <MovieDetailModal movie={activeMovie} onClose={() => setActiveMovie(null)} />
      )}

      {/* Mobile Categories Pills + Slide-Over Drawer (< lg) */}
      <MobileCategoryBar
        options={mobileCategoryOptions}
        selectedId={selectedCat}
        onSelect={handleSelectCat}
        allCategoriesLabel={t.allCategoriesBtn}
        searchPlaceholder={t.searchCategories}
        accentHex="#4F46E5"
      />

      {/* Wide 10-Foot TV Categories Sidebar (Desktop & Smart TV >= lg) */}
      <aside className="hidden lg:flex w-full lg:w-80 xl:w-96 shrink-0 bg-[#111827] border border-[#2A3B5C] rounded-3xl p-4 flex-col overflow-hidden">
        <div className="relative flex-1 min-h-0 flex flex-col">
          <div ref={catScrollRef} className="flex-1 overflow-y-auto px-1 space-y-2">
        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-nav-group="categories"
          data-nav-index={0}
          data-nav-active={selectedCat === '__all__' ? 'true' : undefined}
          data-testid="movies-cat-0"
          onClick={() => handleSelectCat('__all__')}
          className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl border text-lg xl:text-xl font-bold transition ${
            selectedCat === '__all__'
              ? 'bg-[#4F46E5] border-[#818CF8] text-white'
              : 'bg-[#162033] border-[#2A3B5C] text-white hover:bg-[#1E293B]'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <Film className="w-5 h-5 shrink-0" />
            <span className="truncate">{t.allCategories}</span>
          </span>
          <span
            className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ${
              selectedCat === '__all__' ? 'bg-[#312E81] text-white' : 'bg-[#0B1221] text-[#A5B4FC]'
            }`}
          >
            {vodStreams.length}
          </span>
        </button>

        <button
          type="button"
          tabIndex={0}
          data-focusable="true"
          data-nav-group="categories"
          data-nav-index={1}
          data-nav-active={selectedCat === '__fav__' ? 'true' : undefined}
          data-testid="movies-cat-1"
          onClick={() => handleSelectCat('__fav__')}
          className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl border text-lg xl:text-xl font-bold transition ${
            selectedCat === '__fav__'
              ? 'bg-[#4F46E5] border-[#818CF8] text-white'
              : 'bg-[#162033] border-[#2A3B5C] text-white hover:bg-[#1E293B]'
          }`}
        >
          <span className="flex items-center gap-2.5 truncate">
            <Heart className="w-5 h-5 text-[#FB7185] shrink-0" />
            <span className="truncate">{t.favorites}</span>
          </span>
          <span
            className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ${
              selectedCat === '__fav__' ? 'bg-[#312E81] text-white' : 'bg-[#0B1221] text-[#FDA4AF]'
            }`}
          >
            {favIds.size}
          </span>
        </button>

        <div className="border-t border-[#2A3B5C] my-2" />

        {vodCategories.map((cat, idx) => {
          const isLocked =
            parentalPin && !parentalUnlocked && lockedCategoryIds.includes(cat.category_id);
          const active = selectedCat === cat.category_id;
          const navIdx = idx + 2;
          return (
            <button
              key={cat.category_id}
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-nav-group="categories"
              data-nav-index={navIdx}
              data-nav-active={active ? 'true' : undefined}
              data-testid={`movies-cat-${navIdx}`}
              onClick={() => handleSelectCat(cat.category_id)}
              className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl border text-lg xl:text-xl font-bold transition ${
                active
                  ? 'bg-[#4F46E5] border-[#818CF8] text-white'
                  : 'bg-[#162033] border-[#2A3B5C] text-white hover:bg-[#1E293B]'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                {isLocked && <Lock className="w-4 h-4 text-[#FBBF24] shrink-0" />}
                <span className="truncate">{cat.category_name}</span>
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ms-2 ${
                  active ? 'bg-[#312E81] text-white' : 'bg-[#0B1221] text-[#94A3B8]'
                }`}
              >
                {categoryCounts.get(cat.category_id) || 0}
              </span>
            </button>
          );
        })}
          </div>
          <ListScrollControls
            scrollRef={catScrollRef}
            contentKey={vodCategories.length}
            testIdPrefix="movies-cats"
          />
        </div>
      </aside>

      {/* Grid */}
      <section className="flex-1 min-w-0 bg-[#111827] border border-[#2A3B5C] rounded-3xl p-4 sm:p-5 flex flex-col gap-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#94A3B8] absolute top-1/2 -translate-y-1/2 start-3.5" />
            <input
              data-focusable="true"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchItems}
              className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] ps-10 pe-3 py-3 text-base text-white placeholder:text-[#94A3B8]"
            />
          </div>

          <select
            data-focusable="true"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'newest' | 'rating' | 'name')}
            className="rounded-xl bg-[#0B1221] border border-[#2A3B5C] px-4 py-3 text-sm font-bold text-white"
          >
            <option value="newest">{t.sortNewest}</option>
            <option value="rating">{t.sortRating}</option>
            <option value="name">{t.sortName}</option>
          </select>
        </div>

        <div className="relative flex-1 min-h-0 flex flex-col">
          <div ref={parentRef} className="flex-1 overflow-y-auto px-1.5 py-1">
            {filteredMovies.length === 0 ? (
              <div className="h-full flex items-center justify-center text-[#94A3B8] text-base font-semibold">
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
                  const rowItems = filteredMovies.slice(start, start + cols);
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
                      className="grid gap-4 pb-4"
                    >
                      <div
                        className="grid gap-4"
                        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
                      >
                        {rowItems.map((movie, colIdx) => (
                          <button
                            key={movie.stream_id}
                            type="button"
                            tabIndex={0}
                            data-focusable="true"
                            data-nav-group="content"
                            data-nav-index={start + colIdx}
                            data-nav-col={colIdx}
                            data-nav-cols={cols}
                            data-testid={`movie-card-${movie.stream_id}`}
                            onClick={() => setActiveMovie(movie)}
                            className="bg-[#131C31] border border-[#2A3B5C] hover:border-[#6366F1] rounded-2xl overflow-hidden text-start group flex flex-col text-white"
                          >
                            <div className="relative aspect-[2/3] w-full bg-[#0B1221] overflow-hidden">
                              <ImageWithFallback
                                src={movie.stream_icon}
                                alt={movie.name}
                                kind="vod"
                                className="w-full h-full object-cover group-hover:scale-105 transition"
                              />
                              {movie.rating && (
                                <span className="absolute top-2 end-2 px-2 py-0.5 rounded-lg bg-[#030712] border border-[#2A3B5C] text-[#FCD34D] text-xs font-bold inline-flex items-center gap-1">
                                  <Star className="w-3 h-3 fill-[#FBBF24]" />
                                  {movie.rating}
                                </span>
                              )}
                            </div>
                            <div className="p-3">
                              <div className="text-sm sm:text-base font-bold text-white truncate">
                                {movie.name}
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
          <ListScrollControls
            scrollRef={parentRef}
            contentKey={filteredMovies.length}
            testIdPrefix="movies-grid"
          />
        </div>
      </section>
    </div>
  );
};
