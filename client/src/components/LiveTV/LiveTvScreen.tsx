import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Heart,
  History,
  Loader2,
  Lock,
  Play,
  Search,
  Tv,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { fuzzyMatch } from '../../utils/arabicSearch';
import { isLowMemoryTvMode, isTvMode } from '../../utils/platform';
import { buildLiveStreamUrl } from '../../utils/xtream';
import { ImageWithFallback } from '../Common/ImageWithFallback';
import { ListScrollControls } from '../Common/ListScrollControls';
import { MobileCategoryBar, type MobileCategoryOption } from '../Common/MobileCategoryBar';
import { PinModal } from '../Common/PinModal';

type SpecialCat = '__all__' | '__fav__' | '__history__';

export const LiveTvScreen: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const liveCategories = useAppStore((s) => s.liveCategories);
  const liveStreams = useAppStore((s) => s.liveStreams);
  const favoritesByProfile = useAppStore((s) => s.favoritesByProfile);
  const liveHistoryByProfile = useAppStore((s) => s.liveHistoryByProfile);
  const lockedCategoryIds = useAppStore((s) => s.lockedCategoryIds);
  const parentalPin = useAppStore((s) => s.parentalPin);
  const parentalUnlocked = useAppStore((s) => s.parentalUnlocked);
  const setParentalUnlocked = useAppStore((s) => s.setParentalUnlocked);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const categoryLoading = useAppStore((s) => s.categoryLoading);
  const loadCategoryItems = useAppStore((s) => s.loadCategoryItems);
  const t = getTranslator(lang);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || null,
    [profiles, activeProfileId],
  );
  const lowMemXtream = isLowMemoryTvMode() && activeProfile?.type === 'xtream';

  const [selectedCat, setSelectedCat] = useState<string>(() =>
    isLowMemoryTvMode() ? liveCategories[0]?.category_id || '' : '__all__',
  );
  const [catQuery, setCatQuery] = useState('');
  const [channelQuery, setChannelQuery] = useState('');
  const [pendingUnlockCat, setPendingUnlockCat] = useState<string | null>(null);

  useEffect(() => {
    if (!lowMemXtream) return;
    if ((!selectedCat || selectedCat === '__all__') && liveCategories.length > 0) {
      setSelectedCat(liveCategories[0].category_id);
    }
  }, [lowMemXtream, selectedCat, liveCategories]);

  useEffect(() => {
    if (!lowMemXtream || !selectedCat) return;
    if (selectedCat === '__all__' || selectedCat === '__fav__' || selectedCat === '__history__') {
      return;
    }
    if (parentalPin && !parentalUnlocked && lockedCategoryIds.includes(selectedCat)) {
      return;
    }
    void loadCategoryItems('live', selectedCat);
  }, [
    lowMemXtream,
    selectedCat,
    parentalPin,
    parentalUnlocked,
    lockedCategoryIds,
    loadCategoryItems,
  ]);

  const favIds = useMemo(() => {
    const list = activeProfileId ? favoritesByProfile[activeProfileId]?.live ?? [] : [];
    return new Set(list);
  }, [activeProfileId, favoritesByProfile]);

  const historyIds = useMemo(
    () => (activeProfileId ? liveHistoryByProfile[activeProfileId] ?? [] : []),
    [activeProfileId, liveHistoryByProfile],
  );

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const ch of liveStreams) {
      map.set(ch.category_id, (map.get(ch.category_id) || 0) + 1);
    }
    return map;
  }, [liveStreams]);

  const visibleCategories = useMemo(
    () => liveCategories.filter((c) => fuzzyMatch(catQuery, c.category_name)),
    [liveCategories, catQuery],
  );

  const filteredChannels = useMemo(() => {
    let base = liveStreams;
    if (selectedCat === '__fav__') {
      base = base.filter((c) => favIds.has(c.stream_id));
    } else if (selectedCat === '__history__') {
      const byId = new Map(base.map((c) => [c.stream_id, c]));
      base = historyIds.map((id) => byId.get(id)).filter((x): x is typeof base[number] => Boolean(x));
    } else if (selectedCat !== '__all__') {
      base = base.filter((c) => c.category_id === selectedCat);
    } else if (parentalPin && !parentalUnlocked && lockedCategoryIds.length > 0) {
      const lockedSet = new Set(lockedCategoryIds);
      base = base.filter((c) => !lockedSet.has(c.category_id));
    }
    if (channelQuery.trim()) {
      base = base.filter((c) => fuzzyMatch(channelQuery, c.name));
    }
    return base;
  }, [
    liveStreams,
    selectedCat,
    favIds,
    historyIds,
    channelQuery,
    parentalPin,
    parentalUnlocked,
    lockedCategoryIds,
  ]);

  const catScrollRef = useRef<HTMLDivElement | null>(null);
  const parentRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: filteredChannels.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (isTvMode() ? 104 : 92),
    overscan: isLowMemoryTvMode() ? 2 : 10,
  });

  useEffect(() => {
    if (parentRef.current) {
      parentRef.current.scrollTop = 0;
    }
  }, [selectedCat]);

  const activeCategoryLabel = useMemo(() => {
    if (selectedCat === '__all__') return t.allCategories;
    if (selectedCat === '__fav__') return t.favorites;
    if (selectedCat === '__history__') return t.history;
    return liveCategories.find((c) => c.category_id === selectedCat)?.category_name || t.liveTv;
  }, [selectedCat, liveCategories, t]);

  const selectCategory = (catId: string) => {
    const isSpecial: boolean = (['__all__', '__fav__', '__history__'] as SpecialCat[]).includes(
      catId as SpecialCat,
    );
    if (!isSpecial && parentalPin && !parentalUnlocked && lockedCategoryIds.includes(catId)) {
      setPendingUnlockCat(catId);
      return;
    }
    setSelectedCat(catId);
  };

  const playChannel = (ch: (typeof liveStreams)[number]) => {
    if (!activeProfile) return;
    openPlayer({
      mediaType: 'live',
      id: String(ch.stream_id),
      liveStreamId: ch.stream_id,
      title: ch.name,
      poster: ch.stream_icon,
      rawUrl: buildLiveStreamUrl(activeProfile, ch.stream_id, 'm3u8', ch.direct_source),
      fallbackTsUrl: buildLiveStreamUrl(activeProfile, ch.stream_id, 'ts', ch.direct_source),
    });
  };

  const mobileCategoryOptions: MobileCategoryOption[] = useMemo(
    () => [
      ...(lowMemXtream ? [] : [{ id: '__all__', label: t.allCategories, count: liveStreams.length }]),
      { id: '__fav__', label: t.favorites, count: favIds.size },
      { id: '__history__', label: t.history, count: historyIds.length },
      ...liveCategories.map((cat) => ({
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
      liveStreams.length,
      favIds.size,
      historyIds.length,
      liveCategories,
      categoryCounts,
      parentalPin,
      parentalUnlocked,
      lockedCategoryIds,
    ],
  );

  const favNavIdx = lowMemXtream ? 0 : 1;
  const histNavIdx = lowMemXtream ? 1 : 2;
  const catBaseOffset = lowMemXtream ? 2 : 3;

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

      {/* Mobile Categories Pills + Slide-Over Drawer (< lg) */}
      <MobileCategoryBar
        options={mobileCategoryOptions}
        selectedId={selectedCat}
        onSelect={selectCategory}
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
              data-testid="live-cat-search"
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
              data-testid="live-cat-0"
              onClick={() => selectCategory('__all__')}
              className={`w-full min-h-[56px] flex flex-row items-center justify-between px-4 py-3 border-b border-white/10 text-base lg:text-lg font-extrabold transition ${
                selectedCat === '__all__'
                  ? 'bg-[#0E7490] text-white'
                  : 'bg-transparent text-white hover:bg-[#162033]'
              }`}
            >
              <span className="flex flex-row items-center tv-row-gap-xs truncate">
                <Tv className="w-5 h-5 shrink-0" />
                <span className="truncate">{t.allCategories}</span>
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ${
                  selectedCat === '__all__'
                    ? 'bg-[#083344] text-white'
                    : 'bg-[#162033] text-[#22D3EE]'
                }`}
              >
                {liveStreams.length}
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
            data-testid={`live-cat-${favNavIdx}`}
            onClick={() => selectCategory('__fav__')}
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

          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-nav-group="categories"
            data-nav-index={histNavIdx}
            data-nav-active={selectedCat === '__history__' ? 'true' : undefined}
            data-testid={`live-cat-${histNavIdx}`}
            onClick={() => selectCategory('__history__')}
            className={`w-full min-h-[56px] flex flex-row items-center justify-between px-4 py-3 border-b border-white/10 text-base lg:text-lg font-extrabold transition ${
              selectedCat === '__history__'
                ? 'bg-[#0E7490] text-white'
                : 'bg-transparent text-white hover:bg-[#162033]'
            }`}
          >
            <span className="flex flex-row items-center tv-row-gap-xs truncate">
              <History
                className={`w-5 h-5 shrink-0 ${
                  selectedCat === '__history__' ? 'text-white' : 'text-[#818CF8]'
                }`}
              />
              <span className="truncate">{t.history}</span>
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ${
                selectedCat === '__history__'
                  ? 'bg-[#083344] text-white'
                  : 'bg-[#162033] text-[#A5B4FC]'
              }`}
            >
              {historyIds.length}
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
                data-testid={`live-cat-${navIdx}`}
                onClick={() => selectCategory(cat.category_id)}
                className={`w-full min-h-[56px] flex flex-row items-center justify-between px-4 py-3 border-b border-white/10 text-base lg:text-lg font-extrabold transition ${
                  active
                    ? 'bg-[#0E7490] text-white'
                    : 'bg-transparent text-white hover:bg-[#162033]'
                }`}
              >
                <span className="truncate flex flex-row items-center tv-row-gap-xs">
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
            testIdPrefix="live-cats"
          />
        </div>
      </aside>

      {/* Main Channels Panel */}
      <section className="flex-1 min-w-0 bg-[#070B14] flex flex-col overflow-hidden">
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#0B1221] flex flex-row flex-wrap items-center justify-between tv-row-gap-sm">
          <div className="flex flex-row items-center tv-row-gap-xs min-w-0">
            <Tv className="w-5 h-5 text-[#22D3EE] shrink-0" />
            <h2 className="text-lg xl:text-xl font-extrabold text-white truncate">
              {activeCategoryLabel}
            </h2>
            <span className="px-2.5 py-0.5 rounded-lg bg-[#083344] border border-[#0E7490] text-xs font-extrabold text-[#22D3EE] shrink-0">
              {filteredChannels.length.toLocaleString()}
            </span>
          </div>

          <div style={{ position: 'relative', minWidth: '200px', maxWidth: '360px', flex: '1 1 200px' }}>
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
              data-testid="live-channel-search"
              type="text"
              value={channelQuery}
              onChange={(e) => setChannelQuery(e.target.value)}
              placeholder={t.searchItems}
              style={
                lang === 'ar'
                  ? { paddingRight: '38px', paddingLeft: '12px' }
                  : { paddingLeft: '38px', paddingRight: '12px' }
              }
              className="w-full rounded-xl bg-[#131C31] border border-[#2A3B5C] py-2 text-sm lg:text-base text-white placeholder:text-[#94A3B8]"
            />
          </div>
        </div>

        {/* Virtualized Channel List */}
        <div className="relative flex-1 min-h-0 flex flex-col">
          <div ref={parentRef} className="flex-1 overflow-y-auto px-4 py-3">
            {categoryLoading && filteredChannels.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-[#22D3EE] text-base font-bold">
                <Loader2 className="w-8 h-8 animate-spin mb-3" />
                <span>{t.loadingCategory}</span>
              </div>
            ) : filteredChannels.length === 0 ? (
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
                  const ch = filteredChannels[vRow.index];
                  const isFav = favIds.has(ch.stream_id);

                  return (
                    <div
                      key={ch.stream_id}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${vRow.start}px)`,
                        paddingBottom: '10px',
                      }}
                    >
                      <div className="min-h-[76px] bg-[#131C31] border border-[#2A3B5C] hover:border-[#22D3EE] rounded-xl px-4 py-2.5 flex flex-row items-center justify-between tv-row-gap-sm">
                        <button
                          type="button"
                          tabIndex={0}
                          data-focusable="true"
                          data-nav-group="content"
                          data-nav-index={vRow.index}
                          data-nav-total={filteredChannels.length}
                          data-nav-col={0}
                          data-nav-cols={1}
                          data-testid={`channel-item-${ch.stream_id}`}
                          onClick={() => playChannel(ch)}
                          style={{ textAlign: lang === 'ar' ? 'right' : 'left' }}
                          className="flex-1 flex flex-row items-center tv-row-gap-sm min-w-0 rounded-xl p-1 bg-[#131C31] text-white"
                        >
                          <span className="w-10 text-center text-sm font-extrabold text-[#67E8F9] shrink-0">
                            #{vRow.index + 1}
                          </span>
                          <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#0B1221] shrink-0 border border-[#2A3B5C]">
                            <ImageWithFallback
                              src={ch.stream_icon}
                              alt={ch.name}
                              kind="live"
                              className="w-full h-full object-cover"
                            />
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="text-lg xl:text-xl font-bold text-white truncate">{ch.name}</div>
                          </div>
                        </button>

                        <div className="flex flex-row items-center tv-row-gap-xs shrink-0">
                          <button
                            type="button"
                            data-focusable="true"
                            onClick={() => toggleFavorite('live', ch.stream_id)}
                            className={`p-3 rounded-xl border ${
                              isFav
                                ? 'bg-[#4C0519] border-[#F43F5E] text-[#FDA4AF]'
                                : 'bg-[#162033] border-[#2A3B5C] text-white hover:bg-[#1E293B]'
                            }`}
                            aria-label={t.favorites}
                          >
                            <Heart className={`w-5 h-5 ${isFav ? 'fill-[#FB7185]' : ''}`} />
                          </button>
                          <button
                            type="button"
                            data-focusable="true"
                            onClick={() => playChannel(ch)}
                            className="p-3 rounded-xl bg-[#0E7490] hover:bg-[#06B6D4] text-white border border-[#22D3EE]"
                            aria-label={t.play}
                          >
                            <Play className="w-5 h-5 fill-white" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <ListScrollControls
            scrollRef={parentRef}
            contentKey={filteredChannels.length}
            testIdPrefix="live-channels"
          />
        </div>
      </section>
    </div>
  );
};
