import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Film, Heart, Loader2, Lock, Search, Star } from 'lucide-react';
import type { VodStream } from '../../types/iptv';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { fuzzyMatch } from '../../utils/arabicSearch';
import { isLowMemoryTvMode, isTvMode } from '../../utils/platform';
import { sortRecentlyAdded } from '../../utils/xtream';
import { ImageWithFallback } from '../Common/ImageWithFallback';
import { ListScrollControls } from '../Common/ListScrollControls';
import { MobileCategoryBar, type MobileCategoryOption } from '../Common/MobileCategoryBar';
import { PinModal } from '../Common/PinModal';
import { MovieDetailModal } from './MovieDetailModal';

function useGridColumns() {
  const [cols, setCols] = useState(5);
  useEffect(() => {
    const update = () => {
      const w = window.innerWidth;
      if (w < 640) setCols(2);
      else if (w < 1024) setCols(3);
      else if (w < 1280) setCols(4);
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
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const vodCategories = useAppStore((s) => s.vodCategories);
  const vodStreams = useAppStore((s) => s.vodStreams);
  const favoritesByProfile = useAppStore((s) => s.favoritesByProfile);
  const lockedCategoryIds = useAppStore((s) => s.lockedCategoryIds);
  const parentalPin = useAppStore((s) => s.parentalPin);
  const parentalUnlocked = useAppStore((s) => s.parentalUnlocked);
  const setParentalUnlocked = useAppStore((s) => s.setParentalUnlocked);
  const categoryLoading = useAppStore((s) => s.categoryLoading);
  const loadCategoryItems = useAppStore((s) => s.loadCategoryItems);
  const t = getTranslator(lang);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || null,
    [profiles, activeProfileId],
  );
  const lowMemXtream = isLowMemoryTvMode() && activeProfile?.type === 'xtream';

  const [selectedCat, setSelectedCat] = useState(() =>
    isLowMemoryTvMode() ? vodCategories[0]?.category_id || '' : '__all__',
  );
  const [catQuery, setCatQuery] = useState('');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'rating' | 'name'>('newest');
  const isTv = isTvMode();
  const [activeMovie, setActiveMovie] = useState<VodStream | null>(null);
  const [pendingUnlockCat, setPendingUnlockCat] = useState<string | null>(null);

  useEffect(() => {
    if (!lowMemXtream) return;
    if ((!selectedCat || selectedCat === '__all__') && vodCategories.length > 0) {
      setSelectedCat(vodCategories[0].category_id);
    }
  }, [lowMemXtream, selectedCat, vodCategories]);

  useEffect(() => {
    if (!lowMemXtream || !selectedCat) return;
    if (selectedCat === '__all__' || selectedCat === '__fav__') return;
    if (parentalPin && !parentalUnlocked && lockedCategoryIds.includes(selectedCat)) return;
    void loadCategoryItems('vod', selectedCat);
  }, [
    lowMemXtream,
    selectedCat,
    parentalPin,
    parentalUnlocked,
    lockedCategoryIds,
    loadCategoryItems,
  ]);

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
    estimateSize: () => (isTv ? 334 : 282),
    overscan: isLowMemoryTvMode() ? 2 : 5,
  });

  const visibleCategories = useMemo(() => {
    if (!catQuery.trim()) return vodCategories;
    return vodCategories.filter((cat) => fuzzyMatch(catQuery, cat.category_name));
  }, [vodCategories, catQuery]);

  useEffect(() => {
    if (parentRef.current) {
      parentRef.current.scrollTop = 0;
    }
  }, [selectedCat]);

  const activeCategoryLabel = useMemo(() => {
    if (selectedCat === '__all__') return t.allCategories;
    if (selectedCat === '__fav__') return t.favorites;
    return vodCategories.find((c) => c.category_id === selectedCat)?.category_name || t.movies;
  }, [selectedCat, vodCategories, t]);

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
      ...(lowMemXtream ? [] : [{ id: '__all__', label: t.allCategories, count: vodStreams.length }]),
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
      lowMemXtream,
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

  const favNavIdx = lowMemXtream ? 0 : 1;
  const catBaseOffset = lowMemXtream ? 1 : 2;

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-140px)] lg:h-[calc(100vh-92px)] min-h-[500px] bg-[#070B14] lg:border lg:border-white/10 overflow-hidden">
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
        accentHex="#0E7490"
      />

      {/* IPTV Smarters Pro 28% Category Sidebar (Desktop & Smart TV >= lg) */}
      <aside className="hidden lg:flex w-full lg:w-[28%] shrink-0 bg-[#0B1221] tv-sidebar-border flex-col overflow-hidden">
        <div className="p-3 border-b border-white/10 bg-[#0B1221]">
          <div style={{ position: 'relative', width: '100%' }}>
            <Search
              className="w-4 h-4 text-[#94A3B8]"
              style={{
                position: 'absolute',
                top: '50%',
                transform: 'translateY(-50%)',
                ...(lang === 'ar' ? { right: '12px' } : { left: '12px' }),
              }}
            />
            <input
              data-focusable="true"
              data-testid="movies-cat-search"
              type="text"
              value={catQuery}
              onChange={(e) => setCatQuery(e.target.value)}
              placeholder={t.searchCategories}
              style={
                lang === 'ar'
                  ? { paddingRight: '38px', paddingLeft: '12px' }
                  : { paddingLeft: '38px', paddingRight: '12px' }
              }
              className="w-full rounded-xl bg-[#131C31] border border-[#2A3B5C] py-2.5 text-sm lg:text-base text-white placeholder:text-[#94A3B8]"
            />
          </div>
        </div>

        <div className="relative flex-1 min-h-0 flex flex-col">
          <div ref={catScrollRef} className="flex-1 overflow-y-auto py-1">
            {!lowMemXtream && (
              <button
                type="button"
                tabIndex={0}
                data-focusable="true"
                data-nav-group="categories"
                data-nav-index={0}
                data-nav-active={selectedCat === '__all__' ? 'true' : undefined}
                data-testid="movies-cat-0"
                onClick={() => handleSelectCat('__all__')}
                className={`w-full min-h-[56px] flex flex-row items-center justify-between px-4 py-3 border-b border-white/10 text-base lg:text-lg font-extrabold transition ${
                  selectedCat === '__all__'
                    ? 'bg-[#0E7490] text-white'
                    : 'bg-transparent text-white hover:bg-[#162033]'
                }`}
              >
                <span className="flex flex-row items-center tv-row-gap-xs truncate">
                  <Film className="w-5 h-5 shrink-0" />
                  <span className="truncate">{t.allCategories}</span>
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ${
                    selectedCat === '__all__'
                      ? 'bg-[#083344] text-white'
                      : 'bg-[#162033] text-[#22D3EE]'
                  }`}
                >
                  {vodStreams.length}
                </span>
              </button>
            )}

            <button
              type="button"
              tabIndex={0}
              data-focusable="true"
              data-nav-group="categories"
              data-nav-index={favNavIdx}
              data-nav-active={selectedCat === '__fav__' ? 'true' : undefined}
              data-testid={`movies-cat-${favNavIdx}`}
              onClick={() => handleSelectCat('__fav__')}
              className={`w-full min-h-[56px] flex flex-row items-center justify-between px-4 py-3 border-b border-white/10 text-base lg:text-lg font-extrabold transition ${
                selectedCat === '__fav__'
                  ? 'bg-[#0E7490] text-white'
                  : 'bg-transparent text-white hover:bg-[#162033]'
              }`}
            >
              <span className="flex flex-row items-center tv-row-gap-xs truncate">
                <Heart className="w-5 h-5 text-[#FB7185] shrink-0" />
                <span className="truncate">{t.favorites}</span>
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ${
                  selectedCat === '__fav__'
                    ? 'bg-[#083344] text-white'
                    : 'bg-[#162033] text-[#FDA4AF]'
                }`}
              >
                {favIds.size}
              </span>
            </button>

            {visibleCategories.map((cat, idx) => {
              const isLocked =
                parentalPin && !parentalUnlocked && lockedCategoryIds.includes(cat.category_id);
              const active = selectedCat === cat.category_id;
              const navIdx = idx + catBaseOffset;
              const count = categoryCounts.get(cat.category_id) || 0;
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
                  className={`w-full min-h-[56px] flex flex-row items-center justify-between px-4 py-3 border-b border-white/10 text-base lg:text-lg font-extrabold transition ${
                    active
                      ? 'bg-[#0E7490] text-white'
                      : 'bg-transparent text-white hover:bg-[#162033]'
                  }`}
                >
                  <span className="flex flex-row items-center tv-row-gap-xs truncate">
                    {isLocked && <Lock className="w-4 h-4 text-[#FBBF24] shrink-0" />}
                    <span className="truncate">{cat.category_name}</span>
                  </span>
                  {(!lowMemXtream || count > 0) && (
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ${
                        active ? 'bg-[#083344] text-white' : 'bg-[#162033] text-[#94A3B8]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <ListScrollControls
            scrollRef={catScrollRef}
            contentKey={visibleCategories.length}
            testIdPrefix="movies-cats"
          />
        </div>
      </aside>

      {/* IPTV Smarters Pro 72% Poster Grid Panel */}
      <section className="flex-1 min-w-0 bg-[#070B14] flex flex-col overflow-hidden">
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#0B1221] flex flex-row flex-wrap items-center justify-between tv-row-gap-sm">
          <div className="flex flex-row items-center tv-row-gap-xs min-w-0">
            <Film className="w-5 h-5 text-[#22D3EE] shrink-0" />
            <h2 className="text-lg xl:text-xl font-extrabold text-white truncate">
              {activeCategoryLabel}
            </h2>
            <span className="px-2.5 py-0.5 rounded-lg bg-[#083344] border border-[#0E7490] text-xs font-extrabold text-[#22D3EE] shrink-0">
              {filteredMovies.length.toLocaleString()}
            </span>
          </div>

          <div className="flex flex-row flex-wrap items-center tv-row-gap-xs flex-1 justify-end min-w-[240px]">
            <div style={{ position: 'relative', minWidth: '180px', maxWidth: '300px', flex: '1 1 180px' }}>
              <Search
                className="w-4 h-4 text-[#94A3B8]"
                style={{
                  position: 'absolute',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  ...(lang === 'ar' ? { right: '12px' } : { left: '12px' }),
                }}
              />
              <input
                data-focusable="true"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.searchItems}
                style={
                  lang === 'ar'
                    ? { paddingRight: '38px', paddingLeft: '12px' }
                    : { paddingLeft: '38px', paddingRight: '12px' }
                }
                className="w-full rounded-xl bg-[#131C31] border border-[#2A3B5C] py-2 text-sm lg:text-base text-white placeholder:text-[#94A3B8]"
              />
            </div>

            <div className="flex flex-row items-center tv-row-gap-xs p-1 rounded-xl bg-[#131C31] border border-[#2A3B5C]">
              {(
                [
                  { id: 'newest', label: t.sortNewest },
                  { id: 'rating', label: t.sortRating },
                  { id: 'name', label: t.sortName },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  tabIndex={0}
                  data-focusable="true"
                  data-testid={`movies-sort-${opt.id}`}
                  onClick={() => setSortBy(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs xl:text-sm font-bold ${
                    sortBy === opt.id
                      ? 'bg-[#0E7490] text-white'
                      : 'bg-transparent text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="relative flex-1 min-h-0 flex flex-col">
          <div ref={parentRef} className="flex-1 overflow-y-auto px-4 py-3">
            {categoryLoading && filteredMovies.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-[#22D3EE] text-base font-bold">
                <Loader2 className="w-8 h-8 animate-spin mb-3" />
                <span>{t.loadingCategory}</span>
              </div>
            ) : filteredMovies.length === 0 ? (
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
                  const cardWidthPct = `${100 / cols - 1.2}%`;
                  const cardHeightPx = isTv ? 320 : 268;
                  return (
                    <div
                      key={vRow.index}
                      ref={virtualizer.measureElement}
                      data-index={vRow.index}
                      data-testid={`movies-row-${vRow.index}`}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${vRow.start}px)`,
                        paddingBottom: '14px',
                        display: 'flex',
                        flexDirection: 'row',
                        flexWrap: 'nowrap',
                        alignItems: 'stretch',
                      }}
                    >
                      {rowItems.map((movie, colIdx) => (
                        <button
                          key={movie.stream_id}
                          type="button"
                          tabIndex={0}
                          data-focusable="true"
                          data-nav-group="content"
                          data-nav-index={start + colIdx}
                          data-nav-total={filteredMovies.length}
                          data-nav-col={colIdx}
                          data-nav-cols={cols}
                          data-testid={`movie-card-${movie.stream_id}`}
                          onClick={() => setActiveMovie(movie)}
                          style={{
                            width: cardWidthPct,
                            marginLeft: '0.6%',
                            marginRight: '0.6%',
                            height: `${cardHeightPx}px`,
                            position: 'relative',
                            flexShrink: 0,
                          }}
                          className="bg-[#131C31] border border-[#2A3B5C] hover:border-[#22D3EE] rounded-xl overflow-hidden text-white block"
                        >
                          <ImageWithFallback
                            src={movie.stream_icon}
                            alt={movie.name}
                            kind="vod"
                            className="w-full h-full object-cover"
                          />
                          {movie.rating && (
                            <span
                              style={{
                                position: 'absolute',
                                top: '8px',
                                ...(lang === 'ar' ? { left: '8px' } : { right: '8px' }),
                              }}
                              className="px-2 py-0.5 rounded-lg bg-[#030712] border border-[#2A3B5C] text-[#FCD34D] text-xs font-bold inline-flex flex-row items-center tv-row-gap-xs"
                            >
                              <Star className="w-3 h-3 fill-[#FBBF24]" />
                              <span>{movie.rating}</span>
                            </span>
                          )}
                          <div
                            style={{
                              position: 'absolute',
                              left: 0,
                              right: 0,
                              bottom: 0,
                              background:
                                'linear-gradient(to top, rgba(3,7,18,0.96) 0%, rgba(3,7,18,0.72) 55%, rgba(3,7,18,0) 100%)',
                              padding: '28px 10px 10px 10px',
                              textAlign: lang === 'ar' ? 'right' : 'left',
                            }}
                          >
                            <div className="text-sm sm:text-base font-extrabold text-white truncate">
                              {movie.name}
                            </div>
                          </div>
                        </button>
                      ))}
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
