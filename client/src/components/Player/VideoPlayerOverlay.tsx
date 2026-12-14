import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  ChevronDown,
  ChevronUp,
  List,
  Maximize,
  Maximize2,
  Minimize,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import type { AspectRatioMode, StreamRoute } from '../../types/iptv';
import {
  buildLiveStreamUrl,
  formatDurationSeconds,
  resolveInitialStreamRoute,
} from '../../utils/xtream';
import { isDirectStandaloneApp } from '../../utils/platform';
import { ListScrollControls } from '../Common/ListScrollControls';
import { StreamVideo, type TrackOption } from './StreamVideo';

export const VideoPlayerOverlay: React.FC = () => {
  const lang = useAppStore((s) => s.language);
  const playerRequest = useAppStore((s) => s.playerRequest);
  const closePlayer = useAppStore((s) => s.closePlayer);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const liveStreams = useAppStore((s) => s.liveStreams);
  const defaultAspectRatio = useAppStore((s) => s.defaultAspectRatio);
  const playbackMode = useAppStore((s) => s.playbackMode);
  const autoPlayNextEpisode = useAppStore((s) => s.autoPlayNextEpisode);
  const saveWatchProgress = useAppStore((s) => s.saveWatchProgress);
  const addToast = useAppStore((s) => s.addToast);
  const t = getTranslator(lang);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const drawerScrollRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const trackCtrlRef = useRef<{
    setAudioTrack: (id: number) => void;
    setSubtitleTrack: (id: number) => void;
  } | null>(null);

  const [playing, setPlaying] = useState(true);
  const [buffering, setBuffering] = useState(true);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [resolution, setResolution] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioMode>(defaultAspectRatio);
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  const [audioTracks, setAudioTracks] = useState<TrackOption[]>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<TrackOption[]>([]);
  const [currentAudio, setCurrentAudio] = useState(0);
  const [currentSubtitle, setCurrentSubtitle] = useState(-1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [nextEpCountdown, setNextEpCountdown] = useState<number | null>(null);
  const [routeOverride, setRouteOverride] = useState<{
    key: string;
    route: StreamRoute;
  } | null>(null);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || null,
    [profiles, activeProfileId],
  );

  const routeKey = playerRequest ? `${playerRequest.rawUrl}|${playbackMode}` : '';
  const initialRoute: StreamRoute = playerRequest
    ? resolveInitialStreamRoute(playerRequest.rawUrl, playbackMode, {
        isNative: isDirectStandaloneApp(),
        pageProtocol: typeof window !== 'undefined' ? window.location.protocol : 'http:',
      })
    : 'direct';
  const streamRoute: StreamRoute =
    routeOverride && routeOverride.key === routeKey ? routeOverride.route : initialRoute;

  useEffect(() => {
    setAspectRatio(defaultAspectRatio);
    setNextEpCountdown(null);
    setDrawerOpen(false);
    setControlsVisible(true);
    if (playerRequest) {
      setRouteOverride(null);
    }
  }, [playerRequest?.id, playerRequest?.rawUrl, defaultAspectRatio, playbackMode]);

  const bumpControlsTimer = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (playing && !drawerOpen && nextEpCountdown === null) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    }
  }, [playing, drawerOpen, nextEpCountdown]);

  useEffect(() => {
    if (!playerRequest) return;
    bumpControlsTimer();
    return () => {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
  }, [playerRequest, bumpControlsTimer]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Sleep Timer countdown
  useEffect(() => {
    if (!sleepMinutes) return;
    const timer = window.setTimeout(() => {
      closePlayer();
    }, sleepMinutes * 60_000);
    return () => window.clearTimeout(timer);
  }, [sleepMinutes, closePlayer]);

  // Save watch progress periodically for VOD & Series
  useEffect(() => {
    if (!playerRequest || playerRequest.mediaType === 'live') return;
    const mediaKind: 'vod' | 'episode' = playerRequest.mediaType;
    const timer = window.setInterval(() => {
      const vid = videoRef.current;
      if (!vid || !vid.currentTime || vid.currentTime < 3) return;
      const key =
        mediaKind === 'vod'
          ? `vod:${playerRequest.id}`
          : `series:${playerRequest.seriesId}:s${playerRequest.seasonNum}:e${playerRequest.episodeNum}`;
      saveWatchProgress({
        key,
        mediaType: mediaKind,
        itemId: playerRequest.id,
        title: playerRequest.title,
        subtitle: playerRequest.subtitle,
        poster: playerRequest.poster,
        streamUrl: playerRequest.rawUrl,
        position: Math.floor(vid.currentTime),
        duration: Number.isFinite(vid.duration) ? Math.floor(vid.duration) : 0,
        updatedAt: Date.now(),
        seriesId: playerRequest.seriesId,
        seasonNum: playerRequest.seasonNum,
        episodeNum: playerRequest.episodeNum,
      });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [playerRequest, saveWatchProgress]);

  // Next Episode 10-second auto-play countdown
  useEffect(() => {
    if (nextEpCountdown === null) return;
    if (nextEpCountdown <= 0 && playerRequest?.nextEpisode) {
      const next = playerRequest.nextEpisode;
      setNextEpCountdown(null);
      openPlayer({
        mediaType: 'episode',
        id: next.id,
        title: next.title,
        poster: next.poster,
        rawUrl: next.rawUrl,
        seriesId: playerRequest.seriesId,
        seasonNum: next.seasonNum,
        episodeNum: next.episodeNum,
      });
      return;
    }
    const id = window.setTimeout(() => {
      setNextEpCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [nextEpCountdown, playerRequest, openPlayer]);

  const zapChannel = useCallback(
    (delta: number) => {
      if (!playerRequest || playerRequest.mediaType !== 'live' || !activeProfile) return;
      if (liveStreams.length === 0) return;
      const idx = liveStreams.findIndex((c) => c.stream_id === playerRequest.liveStreamId);
      const nextIdx =
        idx < 0
          ? 0
          : (idx + delta + liveStreams.length) % liveStreams.length;
      const target = liveStreams[nextIdx];
      openPlayer({
        mediaType: 'live',
        id: String(target.stream_id),
        liveStreamId: target.stream_id,
        title: target.name,
        poster: target.stream_icon,
        rawUrl: buildLiveStreamUrl(activeProfile, target.stream_id, 'm3u8', target.direct_source),
        fallbackTsUrl: buildLiveStreamUrl(activeProfile, target.stream_id, 'ts', target.direct_source),
      });
    },
    [playerRequest, activeProfile, liveStreams, openPlayer],
  );

  // Keyboard shortcuts while player is open
  useEffect(() => {
    if (!playerRequest) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'MediaPlayPause') {
        e.preventDefault();
        const vid = videoRef.current;
        if (!vid) return;
        if (vid.paused) vid.play().catch(() => {});
        else vid.pause();
      } else if (playerRequest.mediaType === 'live' && !drawerOpen) {
        if (e.key === 'ChannelUp' || e.key === 'PageUp') {
          e.preventDefault();
          zapChannel(-1);
        } else if (e.key === 'ChannelDown' || e.key === 'PageDown') {
          e.preventDefault();
          zapChannel(1);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playerRequest, drawerOpen, zapChannel]);

  if (!playerRequest) return null;

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  };

  const seekBy = (deltaSec: number) => {
    const vid = videoRef.current;
    if (!vid || playerRequest.mediaType === 'live') return;
    vid.currentTime = Math.max(0, (vid.currentTime || 0) + deltaSec);
  };

  const cycleAspectRatio = () => {
    const order: AspectRatioMode[] = ['fit', 'fill', '16:9'];
    const next = order[(order.indexOf(aspectRatio) + 1) % order.length];
    setAspectRatio(next);
  };

  const cycleSleepTimer = () => {
    const opts: Array<number | null> = [null, 15, 30, 60];
    const idx = opts.indexOf(sleepMinutes);
    setSleepMinutes(opts[(idx + 1) % opts.length]);
  };

  const togglePiP = async () => {
    const vid = videoRef.current;
    if (!vid || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await vid.requestPictureInPicture();
      }
    } catch {
      // ignore PiP errors on unsupported browsers
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (overlayRef.current?.requestFullscreen) {
        await overlayRef.current.requestFullscreen();
        return;
      }
      const vid = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
      vid?.webkitEnterFullscreen?.();
    } catch {
      // ignore fullscreen errors
    }
  };

  const handleEnded = () => {
    if (playerRequest.mediaType === 'episode' && playerRequest.nextEpisode && autoPlayNextEpisode) {
      setNextEpCountdown(10);
    }
  };

  const healthLabel =
    resolution.h >= 2160
      ? '4K UHD'
      : resolution.h >= 1080
        ? '1080p FHD'
        : resolution.h >= 720
          ? '720p HD'
          : resolution.h > 0
            ? `${resolution.w}x${resolution.h}`
            : 'LIVE';

  return (
    <div
      ref={overlayRef}
      data-focus-scope="modal"
      data-testid="video-player-overlay"
      onMouseMove={bumpControlsTimer}
      onKeyDown={bumpControlsTimer}
      className="fixed inset-0 z-[90] bg-black flex flex-col justify-between select-none"
    >
      {/* Video Surface (Tap to toggle controls on touchscreens) */}
      <div
        className="absolute inset-0 flex items-center justify-center bg-black"
        onClick={() => {
          if (controlsVisible) {
            if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
            setControlsVisible(false);
          } else {
            bumpControlsTimer();
          }
        }}
      >
        <StreamVideo
          rawUrl={playerRequest.rawUrl}
          fallbackTsUrl={playerRequest.fallbackTsUrl}
          mediaType={playerRequest.mediaType}
          muted={muted}
          volume={volume}
          aspectRatio={aspectRatio}
          resumePosition={playerRequest.resumePosition}
          videoRefExternal={videoRef}
          onRouteChange={(route) => setRouteOverride({ key: routeKey, route })}
          onSelectTrackController={(ctrl) => {
            trackCtrlRef.current = ctrl;
          }}
          onStateChange={(st) => {
            setPlaying(st.playing);
            setBuffering(st.buffering);
            setCurrentTime(st.currentTime);
            setDuration(st.duration);
            if (st.width > 0) setResolution({ w: st.width, h: st.height });
            setAudioTracks(st.audioTracks);
            setSubtitleTracks(st.subtitleTracks);
            setCurrentAudio(st.currentAudioTrack);
            setCurrentSubtitle(st.currentSubtitleTrack);
            if (st.route !== streamRoute) {
              setRouteOverride({ key: routeKey, route: st.route });
            }
          }}
          onEnded={handleEnded}
          onReconnectNotice={() => addToast(t.reconnecting, 'warning')}
          onFatalError={() => addToast(t.reconnectFailed, 'error')}
        />
      </div>

      {/* Top Gradient Header */}
      <div
        onClick={(e) => {
          e.stopPropagation();
          bumpControlsTimer();
        }}
        className={`relative z-10 bg-gradient-to-b from-black/85 via-black/40 to-transparent p-3 sm:p-6 flex items-center justify-between gap-3 transition-opacity duration-200 ${
          controlsVisible || !playing || drawerOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            data-focusable="true"
            data-testid="btn-player-close"
            onClick={() => closePlayer()}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B] text-white"
            aria-label={t.close}
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-base sm:text-xl font-extrabold text-white truncate">
              {playerRequest.title}
            </h2>
            {playerRequest.subtitle && (
              <p className="text-xs text-slate-300 truncate">{playerRequest.subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            data-testid="player-route-badge"
            className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${
              streamRoute === 'direct'
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                : 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200'
            }`}
          >
            {streamRoute === 'direct' ? t.routeDirect : t.routeProxy}
          </span>

          <span className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs font-bold">
            {buffering ? 'BUFFERING' : healthLabel}
          </span>

          {playerRequest.mediaType === 'live' && (
            <>
              <button
                type="button"
                data-focusable="true"
                onClick={() => zapChannel(-1)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                title="Previous channel"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-focusable="true"
                onClick={() => zapChannel(1)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                title="Next channel"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-focusable="true"
                onClick={() => setDrawerOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white"
              >
                <List className="w-4 h-4" />
                <span className="hidden sm:inline">{t.channelList}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live Channel Zapping Drawer */}
      {drawerOpen && playerRequest.mediaType === 'live' && activeProfile && (
        <div className="relative z-20 self-end mx-4 sm:mx-6 my-auto w-72 h-[60vh] glass-card-elevated rounded-2xl flex flex-col overflow-hidden">
          <div ref={drawerScrollRef} className="flex-1 overflow-y-auto p-3 space-y-1.5">
            {liveStreams.slice(0, 60).map((ch) => (
              <button
                key={ch.stream_id}
                type="button"
                data-focusable="true"
                onClick={() => {
                  setDrawerOpen(false);
                  openPlayer({
                    mediaType: 'live',
                    id: String(ch.stream_id),
                    liveStreamId: ch.stream_id,
                    title: ch.name,
                    poster: ch.stream_icon,
                    rawUrl: buildLiveStreamUrl(activeProfile, ch.stream_id, 'm3u8', ch.direct_source),
                    fallbackTsUrl: buildLiveStreamUrl(activeProfile, ch.stream_id, 'ts', ch.direct_source),
                  });
                }}
                className={`w-full text-start px-3 py-2 rounded-xl text-xs font-semibold truncate ${
                  ch.stream_id === playerRequest.liveStreamId
                    ? 'bg-cyan-500 text-slate-950 font-bold'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                {ch.name}
              </button>
            ))}
          </div>
          <ListScrollControls
            scrollRef={drawerScrollRef}
            contentKey={Math.min(60, liveStreams.length)}
          />
        </div>
      )}

      {/* Next Episode 10-second Auto-Play Overlay */}
      {nextEpCountdown !== null && playerRequest.nextEpisode && (
        <div className="relative z-20 self-center glass-card-elevated rounded-2xl p-5 max-w-md w-full mx-4 border border-cyan-500/40 space-y-3">
          <div className="text-xs font-bold text-cyan-300">
            {t.nextEpisodeIn} {nextEpCountdown} {t.seconds}
          </div>
          <div className="text-base font-extrabold text-white">
            {playerRequest.nextEpisode.title}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              data-focusable="true"
              onClick={() => setNextEpCountdown(0)}
              className="flex-1 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
            >
              {t.playNow}
            </button>
            <button
              type="button"
              data-focusable="true"
              onClick={() => setNextEpCountdown(null)}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 font-bold text-xs"
            >
              {t.cancel}
            </button>
          </div>
        </div>
      )}

      {/* Bottom Controls Bar */}
      <div
        onClick={(e) => {
          e.stopPropagation();
          bumpControlsTimer();
        }}
        className={`relative z-10 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-3 sm:p-6 space-y-3 transition-opacity duration-200 ${
          controlsVisible || !playing || drawerOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Scrubber for VOD / Series */}
        {playerRequest.mediaType !== 'live' && duration > 0 && (
          <div className="flex items-center gap-3 text-xs text-slate-300" dir="ltr">
            <span className="w-12 text-end">{formatDurationSeconds(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration}
              value={Math.min(currentTime, duration)}
              onChange={(e) => {
                const vid = videoRef.current;
                if (vid) vid.currentTime = Number(e.target.value);
              }}
              className="flex-1 accent-cyan-400 cursor-pointer"
            />
            <span className="w-12">{formatDurationSeconds(duration)}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Transport */}
          <div className="flex items-center gap-2">
            {playerRequest.mediaType !== 'live' && (
              <button
                type="button"
                data-focusable="true"
                onClick={() => seekBy(-10)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B] text-white"
                title="-10s"
              >
                <RotateCcw className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              data-focusable="true"
              data-testid="btn-player-playpause"
              onClick={togglePlay}
              className="min-h-[46px] min-w-[46px] flex items-center justify-center rounded-2xl bg-[#06B6D4] hover:bg-[#22D3EE] text-[#030712] font-bold"
              aria-label="Play / Pause"
            >
              {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 fill-[#030712]" />}
            </button>

            {playerRequest.mediaType !== 'live' && (
              <button
                type="button"
                data-focusable="true"
                onClick={() => seekBy(10)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B] text-white"
                title="+10s"
              >
                <RotateCw className="w-5 h-5" />
              </button>
            )}

            {/* Volume */}
            <button
              type="button"
              data-focusable="true"
              onClick={() => setMuted((m) => !m)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B] text-white"
            >
              {muted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-rose-300" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              dir="ltr"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                setMuted(v === 0);
              }}
              className="hidden sm:block w-24 accent-cyan-400"
            />
          </div>

          {/* Pro Controls: Audio, Subtitles, Aspect, Sleep Timer, PiP */}
          <div className="flex flex-wrap items-center gap-2">
            {audioTracks.length > 1 && (
              <button
                type="button"
                data-focusable="true"
                onClick={() => {
                  const next = (currentAudio + 1) % audioTracks.length;
                  trackCtrlRef.current?.setAudioTrack(next);
                }}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white"
              >
                {t.audioTracks}: {audioTracks[currentAudio]?.label || currentAudio + 1}
              </button>
            )}

            {subtitleTracks.length > 0 && (
              <button
                type="button"
                data-focusable="true"
                onClick={() => {
                  const next = currentSubtitle + 1 >= subtitleTracks.length ? -1 : currentSubtitle + 1;
                  trackCtrlRef.current?.setSubtitleTrack(next);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white"
              >
                <Captions className="w-4 h-4" />
                <span>
                  {currentSubtitle >= 0 ? subtitleTracks[currentSubtitle]?.label : t.sleepOff}
                </span>
              </button>
            )}

            <button
              type="button"
              data-focusable="true"
              onClick={cycleAspectRatio}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B] text-xs font-bold text-white"
            >
              <Maximize2 className="w-4 h-4" />
              <span>
                {aspectRatio === 'fit'
                  ? t.aspectFit
                  : aspectRatio === 'fill'
                    ? t.aspectFill
                    : t.aspect169}
              </span>
            </button>

            <button
              type="button"
              data-focusable="true"
              onClick={cycleSleepTimer}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B] text-xs font-bold text-white"
            >
              <Moon className="w-4 h-4 text-[#A5B4FC]" />
              <span>
                {sleepMinutes ? `${sleepMinutes} ${t.minutes}` : t.sleepTimer}
              </span>
            </button>

            {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
              <button
                type="button"
                data-focusable="true"
                onClick={() => void togglePiP()}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B] text-xs font-bold text-white"
              >
                <PictureInPicture2 className="w-4 h-4" />
                <span className="hidden sm:inline">{t.pip}</span>
              </button>
            )}

            <button
              type="button"
              data-focusable="true"
              data-testid="btn-player-fullscreen"
              onClick={() => void toggleFullscreen()}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B] text-xs font-bold text-white"
              aria-label={t.fullscreen}
              title={t.fullscreen}
            >
              {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
