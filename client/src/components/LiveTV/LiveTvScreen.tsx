import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  CalendarClock,
  Heart,
  History,
  LayoutGrid,
  Lock,
  Play,
  Search,
  Tv,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { fuzzyMatch } from '../../utils/arabicSearch';
import { buildLiveStreamUrl, decodeBase64Utf8 } from '../../utils/xtream';
import { ImageWithFallback } from '../Common/ImageWithFallback';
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
  const epgByStreamId = useAppStore((s) => s.epgByStreamId);
  const loadChannelEpg = useAppStore((s) => s.loadChannelEpg);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const t = getTranslator(lang);

  const [selectedCat, setSelectedCat] = useState<string>('__all__');
  const [catQuery, setCatQuery] = useState('');
  const [channelQuery, setChannelQuery] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'epg'>('list');
  const [pendingUnlockCat, setPendingUnlockCat] = useState<string | null>(null);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || null,
    [profiles, activeProfileId],
  );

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

  useEffect(() => {
    const sample = filteredChannels.slice(0, viewMode === 'epg' ? 16 : 6);
    for (const ch of sample) {
      if (!epgByStreamId[ch.stream_id]) {
        void loadChannelEpg(ch.stream_id);
      }
    }
  }, [filteredChannels, viewMode, epgByStreamId, loadChannelEpg]);

  const parentRef = useRef<HTMLDivElement | null>(null);
  const virtualizer = useVirtualizer({
    count: filteredChannels.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (viewMode === 'epg' ? 128 : 96),
    overscan: 8,
  });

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

  const nowSec = Math.floor(Date.now() / 1000);

  const mobileCategoryOptions: MobileCategoryOption[] = useMemo(
    () => [
      { id: '__all__', label: t.allCategories, count: liveStreams.length },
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

      {/* Mobile Categories Pills + Slide-Over Drawer (< lg) */}
      <MobileCategoryBar
        options={mobileCategoryOptions}
        selectedId={selectedCat}
        onSelect={selectCategory}
        allCategoriesLabel={t.allCategoriesBtn}
        searchPlaceholder={t.searchCategories}
        accentHex="#06B6D4"
      />

      {/* Wide 10-Foot TV Categories Sidebar (Desktop & Smart TV >= lg) */}
      <aside className="hidden lg:flex w-full lg:w-80 xl:w-96 shrink-0 bg-[#111827] border border-[#2A3B5C] rounded-3xl p-4 flex-col gap-3 overflow-hidden">
        <div className="relative">
          <Search className="w-4 h-4 text-[#94A3B8] absolute top-1/2 -translate-y-1/2 start-3.5" />
          <input
            data-focusable="true"
            type="text"
            value={catQuery}
            onChange={(e) => setCatQuery(e.target.value)}
            placeholder={t.searchCategories}
            className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] ps-10 pe-3 py-3 text-base text-white placeholder:text-[#94A3B8]"
          />
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 px-1.5 py-1">
          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-nav-group="categories"
            data-nav-index={0}
            data-nav-active={selectedCat === '__all__' ? 'true' : undefined}
            data-testid="live-cat-0"
            onClick={() => selectCategory('__all__')}
            className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl border text-lg xl:text-xl font-bold transition ${
              selectedCat === '__all__'
                ? 'bg-[#06B6D4] border-[#22D3EE] text-[#030712]'
                : 'bg-[#162033] border-[#2A3B5C] text-white hover:bg-[#1E293B]'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Tv className="w-5 h-5 shrink-0" />
              <span className="truncate">{t.allCategories}</span>
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ${
                selectedCat === '__all__'
                  ? 'bg-[#083344] text-white'
                  : 'bg-[#0B1221] text-[#67E8F9]'
              }`}
            >
              {liveStreams.length}
            </span>
          </button>

          <button
            type="button"
            tabIndex={0}
            data-focusable="true"
            data-nav-group="categories"
            data-nav-index={1}
            data-nav-active={selectedCat === '__fav__' ? 'true' : undefined}
            data-testid="live-cat-1"
            onClick={() => selectCategory('__fav__')}
            className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl border text-lg xl:text-xl font-bold transition ${
              selectedCat === '__fav__'
                ? 'bg-[#06B6D4] border-[#22D3EE] text-[#030712]'
                : 'bg-[#162033] border-[#2A3B5C] text-white hover:bg-[#1E293B]'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Heart
                className={`w-5 h-5 shrink-0 ${
                  selectedCat === '__fav__' ? 'text-[#881337]' : 'text-[#FB7185]'
                }`}
              />
              <span className="truncate">{t.favorites}</span>
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ${
                selectedCat === '__fav__'
                  ? 'bg-[#083344] text-white'
                  : 'bg-[#0B1221] text-[#FDA4AF]'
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
            data-nav-index={2}
            data-nav-active={selectedCat === '__history__' ? 'true' : undefined}
            data-testid="live-cat-2"
            onClick={() => selectCategory('__history__')}
            className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl border text-lg xl:text-xl font-bold transition ${
              selectedCat === '__history__'
                ? 'bg-[#06B6D4] border-[#22D3EE] text-[#030712]'
                : 'bg-[#162033] border-[#2A3B5C] text-white hover:bg-[#1E293B]'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <History
                className={`w-5 h-5 shrink-0 ${
                  selectedCat === '__history__' ? 'text-[#030712]' : 'text-[#818CF8]'
                }`}
              />
              <span className="truncate">{t.history}</span>
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ${
                selectedCat === '__history__'
                  ? 'bg-[#083344] text-white'
                  : 'bg-[#0B1221] text-[#A5B4FC]'
              }`}
            >
              {historyIds.length}
            </span>
          </button>

          <div className="border-t border-[#2A3B5C] my-2" />

          {visibleCategories.map((cat, idx) => {
            const isLocked =
              parentalPin && !parentalUnlocked && lockedCategoryIds.includes(cat.category_id);
            const active = selectedCat === cat.category_id;
            const navIdx = idx + 3;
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
                className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl border text-lg xl:text-xl font-bold transition ${
                  active
                    ? 'bg-[#06B6D4] border-[#22D3EE] text-[#030712]'
                    : 'bg-[#162033] border-[#2A3B5C] text-white hover:bg-[#1E293B]'
                }`}
              >
                <span className="truncate flex items-center gap-2">
                  {isLocked && <Lock className="w-4 h-4 text-[#FBBF24] shrink-0" />}
                  <span className="truncate">{cat.category_name}</span>
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-sm font-bold shrink-0 ms-2 ${
                    active ? 'bg-[#083344] text-white' : 'bg-[#0B1221] text-[#94A3B8]'
                  }`}
                >
                  {categoryCounts.get(cat.category_id) || 0}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Channels + EPG Panel */}
      <section className="flex-1 min-w-0 bg-[#111827] border border-[#2A3B5C] rounded-3xl p-4 sm:p-5 flex flex-col gap-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#94A3B8] absolute top-1/2 -translate-y-1/2 start-3.5" />
            <input
              data-focusable="true"
              data-testid="live-channel-search"
              type="text"
              value={channelQuery}
              onChange={(e) => setChannelQuery(e.target.value)}
              placeholder={t.searchItems}
              className="w-full rounded-xl bg-[#0B1221] border border-[#2A3B5C] ps-10 pe-3 py-3 text-base text-white placeholder:text-[#94A3B8]"
            />
          </div>

          <div className="flex items-center gap-2 p-1.5 rounded-xl bg-[#0B1221] border border-[#2A3B5C]">
            <button
              type="button"
              data-focusable="true"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold ${
                viewMode === 'list'
                  ? 'bg-[#06B6D4] text-[#030712]'
                  : 'bg-[#162033] text-white hover:bg-[#1E293B]'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              <span>{t.listView}</span>
            </button>
            <button
              type="button"
              data-focusable="true"
              onClick={() => setViewMode('epg')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold ${
                viewMode === 'epg'
                  ? 'bg-[#06B6D4] text-[#030712]'
                  : 'bg-[#162033] text-white hover:bg-[#1E293B]'
              }`}
            >
              <CalendarClock className="w-4 h-4" />
              <span>{t.epgView}</span>
            </button>
          </div>
        </div>

        {/* Virtualized Channel List */}
        <div ref={parentRef} className="flex-1 overflow-y-auto px-1.5 py-1">
          {filteredChannels.length === 0 ? (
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
                const epgList = epgByStreamId[ch.stream_id] || [];
                const currentProg = epgList[0];
                const nextProg = epgList[1];
                const currentTitle = currentProg ? decodeBase64Utf8(currentProg.title) : '';
                const nextTitle = nextProg ? decodeBase64Utf8(nextProg.title) : '';

                let epgPct = 0;
                if (currentProg) {
                  const s = Number(currentProg.start_timestamp);
                  const e = Number(currentProg.stop_timestamp);
                  if (e > s) {
                    epgPct = Math.max(0, Math.min(100, Math.round(((nowSec - s) / (e - s)) * 100)));
                  }
                }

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
                    <div className="bg-[#131C31] border border-[#2A3B5C] hover:border-[#06B6D4] rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        tabIndex={0}
                        data-focusable="true"
                        data-nav-group="content"
                        data-nav-index={vRow.index}
                        data-nav-col={0}
                        data-nav-cols={1}
                        data-testid={`channel-item-${ch.stream_id}`}
                        onClick={() => playChannel(ch)}
                        className="flex-1 flex items-center gap-4 text-start min-w-0 rounded-xl p-1 bg-[#131C31] text-white"
                      >
                        <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#0B1221] shrink-0 border border-[#2A3B5C]">
                          <ImageWithFallback
                            src={ch.stream_icon}
                            alt={ch.name}
                            kind="live"
                            className="w-full h-full object-cover"
                          />
                        </div>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-lg font-bold text-white truncate">{ch.name}</span>
                          </div>
                          {currentTitle ? (
                            <div className="space-y-1">
                              <div className="text-sm text-[#67E8F9] truncate font-semibold">
                                {t.nowPlaying}: {currentTitle}
                              </div>
                              <div className="w-full max-w-sm h-1.5 rounded-full bg-[#0B1221] overflow-hidden">
                                <div
                                  className="h-full bg-[#06B6D4]"
                                  style={{ width: `${epgPct}%` }}
                                />
                              </div>
                              {viewMode === 'epg' && nextTitle && (
                                <div className="text-xs text-[#CBD5E1] truncate">
                                  {t.upNext}: {nextTitle}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-xs text-[#94A3B8]">{t.noProgramInfo}</div>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-2.5 shrink-0">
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
                          className="p-3 rounded-xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] border border-[#22D3EE]"
                          aria-label={t.play}
                        >
                          <Play className="w-5 h-5 fill-[#030712]" />
                        </button>
                      </div>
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
