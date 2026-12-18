import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutGrid,
  Maximize2,
  Plus,
  Search,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { fuzzyMatch } from '../../utils/arabicSearch';
import { buildLiveStreamUrl } from '../../utils/xtream';
import { useBackHandler } from '../../hooks/useSpatialNavigation';
import { ListScrollControls } from '../Common/ListScrollControls';
import { StreamVideo } from '../Player/StreamVideo';

export const MultiScreenView: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const liveStreams = useAppStore((s) => s.liveStreams);
  const multiScreenLayout = useAppStore((s) => s.multiScreenLayout);
  const multiScreenSlots = useAppStore((s) => s.multiScreenSlots);
  const setMultiScreenLayout = useAppStore((s) => s.setMultiScreenLayout);
  const setMultiScreenSlot = useAppStore((s) => s.setMultiScreenSlot);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const t = getTranslator(lang);

  const [focusedAudioSlot, setFocusedAudioSlot] = useState(0);
  const [pickerSlot, setPickerSlot] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const pickerScrollRef = useRef<HTMLDivElement | null>(null);

  useBackHandler(pickerSlot !== null, () => setPickerSlot(null));

  const profile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || null,
    [profiles, activeProfileId],
  );

  // Auto-fill empty visible slots from user's own loaded live catalog on mount if empty
  useEffect(() => {
    if (liveStreams.length === 0) return;
    const anyFilled = multiScreenSlots.some((s) => s.streamId !== null);
    if (!anyFilled) {
      for (let i = 0; i < Math.min(4, liveStreams.length); i++) {
        setMultiScreenSlot(i, liveStreams[i].stream_id);
      }
    }
  }, [liveStreams, multiScreenSlots, setMultiScreenSlot]);

  const visibleSlots = multiScreenSlots.slice(0, multiScreenLayout);

  const filteredChannels = useMemo(
    () => liveStreams.filter((c) => fuzzyMatch(pickerQuery, c.name)).slice(0, 120),
    [liveStreams, pickerQuery],
  );

  return (
    <div className="space-y-4">
      {/* Header & Layout Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <LayoutGrid className="w-6 h-6 text-emerald-400" />
          <h1 className="text-2xl font-extrabold text-white">{t.multiScreen}</h1>
        </div>

        <div className="flex items-center gap-2 p-1 rounded-xl bg-slate-900/90 border border-white/10">
          <button
            type="button"
            data-focusable="true"
            data-testid="btn-layout-2"
            onClick={() => setMultiScreenLayout(2)}
            className={`px-4 py-1.5 rounded-lg text-xs font-bold ${
              multiScreenLayout === 2
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            {t.layout2}
          </button>
          <button
            type="button"
            data-focusable="true"
            data-testid="btn-layout-4"
            onClick={() => setMultiScreenLayout(4)}
            className={`px-4 py-1.5 rounded-lg text-xs font-bold ${
              multiScreenLayout === 4
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            {t.layout4}
          </button>
        </div>
      </div>

      {/* Multi-Screen Grid */}
      <div
        className={`grid gap-4 ${
          multiScreenLayout === 2
            ? 'grid-cols-1 lg:grid-cols-2'
            : 'grid-cols-1 md:grid-cols-2'
        }`}
      >
        {visibleSlots.map((slot) => {
          const ch = liveStreams.find((c) => c.stream_id === slot.streamId) || null;
          const hasAudio = focusedAudioSlot === slot.slotIndex;
          const rawUrl =
            ch && profile
              ? buildLiveStreamUrl(profile, ch.stream_id, 'm3u8', ch.direct_source)
              : '';
          const fallbackTs =
            ch && profile
              ? buildLiveStreamUrl(profile, ch.stream_id, 'ts', ch.direct_source)
              : '';

          return (
            <div
              key={slot.slotIndex}
              data-testid={`multiscreen-slot-${slot.slotIndex}`}
              className={`glass-card-elevated rounded-2xl overflow-hidden flex flex-col border ${
                hasAudio ? 'border-cyan-400/70 shadow-glow' : 'border-white/10'
              }`}
            >
              {/* Video Area */}
              <div className="relative aspect-video bg-black flex items-center justify-center">
                {ch && rawUrl ? (
                  <StreamVideo
                    rawUrl={rawUrl}
                    fallbackTsUrl={fallbackTs}
                    mediaType="live"
                    muted={!hasAudio}
                    aspectRatio="fit"
                  />
                ) : (
                  <button
                    type="button"
                    data-focusable="true"
                    onClick={() => {
                      setPickerSlot(slot.slotIndex);
                      setPickerQuery('');
                    }}
                    className="flex flex-col items-center gap-2 text-slate-400 hover:text-cyan-300 p-6 rounded-2xl"
                  >
                    <Plus className="w-8 h-8" />
                    <span className="text-xs font-bold">{t.emptySlot}</span>
                  </button>
                )}

                {ch && (
                  <div className="absolute top-2.5 start-2.5 px-2.5 py-1 rounded-lg bg-black/75 text-white text-xs font-bold max-w-[65%] truncate">
                    {ch.name}
                  </div>
                )}
              </div>

              {/* Controls Bar */}
              <div className="px-3.5 py-2.5 bg-slate-950/80 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  data-focusable="true"
                  data-testid={`multiscreen-audio-${slot.slotIndex}`}
                  onClick={() => setFocusedAudioSlot(slot.slotIndex)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold ${
                    hasAudio
                      ? 'bg-cyan-500 text-slate-950'
                      : 'bg-white/5 hover:bg-white/10 text-slate-300'
                  }`}
                >
                  {hasAudio ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span>{hasAudio ? t.audioActive : t.focusAudio}</span>
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-focusable="true"
                    onClick={() => {
                      setPickerSlot(slot.slotIndex);
                      setPickerQuery('');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200"
                  >
                    {t.selectChannel}
                  </button>

                  {ch && profile && (
                    <>
                      <button
                        type="button"
                        data-focusable="true"
                        onClick={() =>
                          openPlayer({
                            mediaType: 'live',
                            id: String(ch.stream_id),
                            liveStreamId: ch.stream_id,
                            title: ch.name,
                            poster: ch.stream_icon,
                            rawUrl,
                            fallbackTsUrl: fallbackTs,
                          })
                        }
                        className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200"
                        title={t.expand}
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-focusable="true"
                        onClick={() => setMultiScreenSlot(slot.slotIndex, null)}
                        className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300"
                        title={t.clearSlot}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Channel Picker Modal */}
      {pickerSlot !== null && (
        <div
          data-focus-scope="modal"
          className="fixed inset-0 z-[85] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="glass-card-elevated rounded-3xl max-w-lg w-full p-5 space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">{t.selectChannel}</h2>
              <button
                type="button"
                tabIndex={0}
                data-focusable="true"
                data-auto-focus="true"
                onClick={() => setPickerSlot(null)}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
              <input
                data-focusable="true"
                type="text"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder={t.searchItems}
                className="w-full rounded-xl bg-slate-900/90 border border-white/10 ps-9 pe-3 py-2.5 text-sm text-white"
              />
            </div>

            <div className="relative flex-1 min-h-0 flex flex-col">
              <div ref={pickerScrollRef} className="flex-1 overflow-y-auto space-y-1.5 pe-1">
                {filteredChannels.map((ch) => (
                  <button
                    key={ch.stream_id}
                    type="button"
                    data-focusable="true"
                    onClick={() => {
                      setMultiScreenSlot(pickerSlot, ch.stream_id);
                      setPickerSlot(null);
                    }}
                    className="w-full text-start px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-cyan-500/20 text-sm font-semibold text-white truncate"
                  >
                    {ch.name}
                  </button>
                ))}
              </div>
              <ListScrollControls
                scrollRef={pickerScrollRef}
                contentKey={filteredChannels.length}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
