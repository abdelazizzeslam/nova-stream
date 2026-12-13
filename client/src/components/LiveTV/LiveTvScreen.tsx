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

  // Lazy-fetch EPG for first visible channels in EPG view or list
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
    estimateSize: () => (viewMode === 'epg' ? 112 : 84),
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

      {/* Categories Sidebar */}
      <aside className="lg:col-span-3 glass-card rounded-3xl p-4 flex flex-col gap-3 overflow-hidden">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            data-focusable="true"
            type="text"
            value={catQuery}
            onChange={(e) => setCatQuery(e.target.value)}
            placeholder={t.searchCategories}
            className="w-full rounded-xl bg-slate-900/90 border border-white/10 ps-9 pe-3 py-2 text-xs text-white placeholder:text-slate-500"
          />
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 pe-1">
          <button
            type="button"
            data-focusable="true"
            onClick={() => selectCategory('__all__')}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold ${
              selectedCat === '__all__'
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-200 hover:bg-white/5'
            }`}
          >
            <span className="flex items-center gap-2">
              <Tv className="w-4 h-4" />
              <span>{t.allCategories}</span>
            </span>
            <span className="opacity-75">{liveStreams.length}</span>
          </button>

          <button
            type="button"
            data-focusable="true"
            onClick={() => selectCategory('__fav__')}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold ${
              selectedCat === '__fav__'
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-200 hover:bg-white/5'
            }`}
          >
            <span className="flex items-center gap-2">
              <Heart className="w-4 h-4 text-rose-400" />
              <span>{t.favorites}</span>
            </span>
            <span className="opacity-75">{favIds.size}</span>
          </button>

          <button
            type="button"
            data-focusable="true"
            onClick={() => selectCategory('__history__')}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold ${
              selectedCat === '__history__'
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-200 hover:bg-white/5'
            }`}
          >
            <span className="flex items-center gap-2">
              <History className="w-4 h-4 text-indigo-400" />
              <span>{t.history}</span>
            </span>
            <span className="opacity-75">{historyIds.length}</span>
          </button>

          <div className="border-t border-white/10 my-2" />

          {visibleCategories.map((cat) => {
            const isLocked = parentalPin && !parentalUnlocked && lockedCategoryIds.includes(cat.category_id);
            return (
              <button
                key={cat.category_id}
                type="button"
                data-focusable="true"
                onClick={() => selectCategory(cat.category_id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold ${
                  selectedCat === cat.category_id
                    ? 'bg-cyan-500 text-slate-950 font-bold'
                    : 'text-slate-300 hover:bg-white/5'
                }`}
              >
                <span className="truncate flex items-center gap-1.5">
                  {isLocked && <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                  <span className="truncate">{cat.category_name}</span>
                </span>
                <span className="opacity-70 shrink-0 ms-2">
                  {categoryCounts.get(cat.category_id) || 0}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Channels + EPG Panel */}
      <section className="lg:col-span-9 glass-card rounded-3xl p-4 sm:p-5 flex flex-col gap-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              data-focusable="true"
              data-testid="live-channel-search"
              type="text"
              value={channelQuery}
              onChange={(e) => setChannelQuery(e.target.value)}
              placeholder={t.searchItems}
              className="w-full rounded-xl bg-slate-900/90 border border-white/10 ps-9 pe-3 py-2.5 text-sm text-white placeholder:text-slate-500"
            />
          </div>

          <div className="flex items-center gap-2 p-1 rounded-xl bg-slate-900/90 border border-white/10">
            <button
              type="button"
              data-focusable="true"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold ${
                viewMode === 'list' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{t.listView}</span>
            </button>
            <button
              type="button"
              data-focusable="true"
              onClick={() => setViewMode('epg')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold ${
                viewMode === 'epg' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              <span>{t.epgView}</span>
            </button>
          </div>
        </div>

        {/* Virtualized Channel List */}
        <div ref={parentRef} className="flex-1 overflow-y-auto pe-1">
          {filteredChannels.length === 0 ? (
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
                      paddingBottom: '8px',
                    }}
                  >
                    <div className="glass-card rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3 hover:border-cyan-500/40">
                      <button
                        type="button"
                        data-focusable="true"
                        data-testid={`channel-item-${ch.stream_id}`}
                        onClick={() => playChannel(ch)}
                        className="flex-1 flex items-center gap-3.5 text-start min-w-0 rounded-xl p-1"
                      >
                        <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-900 shrink-0 border border-white/10">
                          <ImageWithFallback
                            src={ch.stream_icon}
                            alt={ch.name}
                            kind="live"
                            className="w-full h-full object-cover"
                          />
                        </div>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-white truncate">{ch.name}</span>
                          </div>
                          {currentTitle ? (
                            <div className="space-y-1">
                              <div className="text-xs text-cyan-300 truncate">
                                {t.nowPlaying}: {currentTitle}
                              </div>
                              <div className="w-full max-w-xs h-1 rounded-full bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full bg-cyan-400"
                                  style={{ width: `${epgPct}%` }}
                                />
                              </div>
                              {viewMode === 'epg' && nextTitle && (
                                <div className="text-[11px] text-slate-400 truncate">
                                  {t.upNext}: {nextTitle}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-xs text-slate-500">{t.noProgramInfo}</div>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          data-focusable="true"
                          onClick={() => toggleFavorite('live', ch.stream_id)}
                          className={`p-2 rounded-xl border ${
                            isFav
                              ? 'bg-rose-500/20 border-rose-500/40 text-rose-400'
                              : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                          }`}
                          aria-label={t.favorites}
                        >
                          <Heart className={`w-4 h-4 ${isFav ? 'fill-rose-400' : ''}`} />
                        </button>
                        <button
                          type="button"
                          data-focusable="true"
                          onClick={() => playChannel(ch)}
                          className="p-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950"
                          aria-label={t.play}
                        >
                          <Play className="w-4 h-4 fill-slate-950" />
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
