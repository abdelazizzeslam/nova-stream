import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Captions,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  List,
  Maximize,
  Maximize2,
  Minimize,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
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
import { isAndroidDevice, isDirectStandaloneApp, isWebOsApp } from '../../utils/platform';
import { useKeyInterceptor } from '../../hooks/useSpatialNavigation';
import { ListScrollControls } from '../Common/ListScrollControls';
import {
  buildAndroidIntentUrl,
  StreamVideo,
  type StreamErrorDetails,
  type TrackOption,
} from './StreamVideo';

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
  const playPauseBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const drawerScrollRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const seekTimerRef = useRef<number | null>(null);
  const trackCtrlRef = useRef<{
    setAudioTrack: (id: number) => void;
    setSubtitleTrack: (id: number) => void;
  } | null>(null);

  const [playing, setPlaying] = useState(true);
  const [buffering, setBuffering] = useState(true);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [seekBadge, setSeekBadge] = useState<string | null>(null);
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
  const [playbackError, setPlaybackError] = useState<StreamErrorDetails | null>(null);
  const [copiedVlcUrl, setCopiedVlcUrl] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [manualRoute, setManualRoute] = useState<StreamRoute | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);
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
    setPlaybackError(null);
    setCopiedVlcUrl(false);
    if (playerRequest) {
      setRouteOverride(null);
    }
  }, [playerRequest?.id, playerRequest?.rawUrl, defaultAspectRatio, playbackMode, retryNonce]);

  useEffect(() => {
    setManualRoute(null);
  }, [playerRequest?.id, playerRequest?.rawUrl, defaultAspectRatio, playbackMode]);

  useEffect(() => {
    if (!playbackError) return;
    const timer = window.setTimeout(() => {
      const firstAction = errorBannerRef.current?.querySelector<HTMLElement>('[data-focusable="true"]');
      firstAction?.focus({ preventScroll: true });
    }, 30);
    return () => window.clearTimeout(timer);
  }, [playbackError]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  const bumpControlsTimer = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (playing && !drawerOpen && nextEpCountdown === null) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 4500);
    }
  }, [playing, drawerOpen, nextEpCountdown]);

  useEffect(() => {
    if (!playerRequest) return;
    overlayRef.current?.focus({ preventScroll: true });
    bumpControlsTimer();
    return () => {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (seekTimerRef.current) {
        window.clearTimeout(seekTimerRef.current);
        seekTimerRef.current = null;
      }
    };
  }, [playerRequest, bumpControlsTimer]);

  useEffect(() => {
    if (!playerRequest || controlsVisible || drawerOpen || nextEpCountdown !== null) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && active.closest('[data-player-controls="true"]')) {
      overlayRef.current?.focus({ preventScroll: true });
    }
  }, [playerRequest, controlsVisible, drawerOpen, nextEpCountdown]);

  useEffect(() => {
    if (!drawerOpen) return;
    const timer = window.setTimeout(() => {
      const target =
        drawerScrollRef.current?.querySelector<HTMLElement>('[data-active-channel="true"]') ||
        drawerScrollRef.current?.querySelector<HTMLElement>('[data-focusable="true"]');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }, 30);
    return () => window.clearTimeout(timer);
  }, [drawerOpen]);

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

  const seekBy = useCallback(
    (deltaSec: number) => {
      const vid = videoRef.current;
      if (!vid || !playerRequest || playerRequest.mediaType === 'live') return;
      const nextTime = Math.max(0, (vid.currentTime || 0) + deltaSec);
      vid.currentTime = Number.isFinite(vid.duration) && vid.duration > 0 ? Math.min(vid.duration, nextTime) : nextTime;
      setCurrentTime(vid.currentTime);
      setSeekBadge(deltaSec > 0 ? `+${deltaSec}s` : `${deltaSec}s`);
      if (seekTimerRef.current) window.clearTimeout(seekTimerRef.current);
      seekTimerRef.current = window.setTimeout(() => setSeekBadge(null), 900);
    },
    [playerRequest],
  );

  const copyStreamUrlForVlc = useCallback(async () => {
    if (!playerRequest?.rawUrl) return;
    const url = playerRequest.rawUrl;
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      // fall through to legacy textarea copy
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedVlcUrl(true);
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => setCopiedVlcUrl(false), 2500);
      addToast(t.streamUrlCopied, 'success');
    }
  }, [playerRequest?.rawUrl, addToast, t.streamUrlCopied]);

  // Full-Screen LG TV Remote & Keyboard Interceptor
  useKeyInterceptor(Boolean(playerRequest), (e: KeyboardEvent) => {
    if (!playerRequest) return false;
    const code = e.keyCode || e.which || 0;
    const active = document.activeElement as HTMLElement | null;
    const isOnControlButton = Boolean(active && active.closest('[data-player-controls="true"]'));

    // Back (LG 461 / Escape / GoBack / BrowserBack / Tizen 10009 / MediaStop 413)
    if (
      e.key === 'Escape' ||
      e.key === 'Esc' ||
      e.key === 'GoBack' ||
      e.key === 'BrowserBack' ||
      e.key === 'MediaStop' ||
      code === 27 ||
      code === 461 ||
      code === 10009 ||
      code === 413
    ) {
      e.preventDefault();
      e.stopPropagation();
      if (drawerOpen) {
        setDrawerOpen(false);
        overlayRef.current?.focus({ preventScroll: true });
        return true;
      }
      if (nextEpCountdown !== null) {
        setNextEpCountdown(null);
        overlayRef.current?.focus({ preventScroll: true });
        return true;
      }
      videoRef.current?.pause();
      closePlayer();
      return true;
    }

    // Play / Pause / Rewind / FastForward media keys
    if (
      e.key === ' ' ||
      e.key === 'MediaPlayPause' ||
      e.key === 'MediaPlay' ||
      e.key === 'MediaPause' ||
      code === 415 ||
      code === 19
    ) {
      e.preventDefault();
      e.stopPropagation();
      const vid = videoRef.current;
      if (vid) {
        if (vid.paused) vid.play().catch(() => {});
        else vid.pause();
      }
      bumpControlsTimer();
      return true;
    }

    if (e.key === 'MediaRewind' || code === 412) {
      if (playerRequest.mediaType !== 'live') {
        e.preventDefault();
        e.stopPropagation();
        seekBy(-10);
        bumpControlsTimer();
        return true;
      }
    }

    if (e.key === 'MediaFastForward' || code === 417) {
      if (playerRequest.mediaType !== 'live') {
        e.preventDefault();
        e.stopPropagation();
        seekBy(10);
        bumpControlsTimer();
        return true;
      }
    }

    // Channel Up / Down hardware keys
    if (
      playerRequest.mediaType === 'live' &&
      !drawerOpen &&
      (e.key === 'ChannelUp' || e.key === 'PageUp' || code === 427 || code === 33)
    ) {
      e.preventDefault();
      e.stopPropagation();
      zapChannel(-1);
      bumpControlsTimer();
      return true;
    }
    if (
      playerRequest.mediaType === 'live' &&
      !drawerOpen &&
      (e.key === 'ChannelDown' || e.key === 'PageDown' || code === 428 || code === 34)
    ) {
      e.preventDefault();
      e.stopPropagation();
      zapChannel(1);
      bumpControlsTimer();
      return true;
    }

    // Let spatial navigation handle drawer & next-episode card
    if (drawerOpen || nextEpCountdown !== null) {
      return false;
    }

    const osdVisibleNow = controlsVisible || !playing;

    // OK / Enter toggles OSD when not focused on an OSD button
    if (e.key === 'Enter' || code === 13) {
      if (isOnControlButton && osdVisibleNow) {
        bumpControlsTimer();
        if (code === 13 && e.key !== 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          active?.click();
          return true;
        }
        return false;
      }
      e.preventDefault();
      e.stopPropagation();
      if (controlsVisible) {
        if (hideTimerRef.current) {
          window.clearTimeout(hideTimerRef.current);
          hideTimerRef.current = null;
        }
        setControlsVisible(false);
        overlayRef.current?.focus({ preventScroll: true });
      } else {
        bumpControlsTimer();
      }
      return true;
    }

    // ArrowUp / ArrowDown
    if (e.key === 'ArrowUp' || e.key === 'Up' || code === 38) {
      if (isOnControlButton && osdVisibleNow) {
        bumpControlsTimer();
        return false;
      }
      e.preventDefault();
      e.stopPropagation();
      if (playerRequest.mediaType === 'live') {
        zapChannel(-1);
        bumpControlsTimer();
      } else {
        bumpControlsTimer();
        window.requestAnimationFrame(() => closeBtnRef.current?.focus({ preventScroll: true }));
      }
      return true;
    }

    if (e.key === 'ArrowDown' || e.key === 'Down' || code === 40) {
      if (isOnControlButton && osdVisibleNow) {
        bumpControlsTimer();
        return false;
      }
      e.preventDefault();
      e.stopPropagation();
      if (playerRequest.mediaType === 'live') {
        zapChannel(1);
        bumpControlsTimer();
      } else {
        bumpControlsTimer();
        window.requestAnimationFrame(() => playPauseBtnRef.current?.focus({ preventScroll: true }));
      }
      return true;
    }

    // ArrowLeft / ArrowRight
    if (e.key === 'ArrowLeft' || e.key === 'Left' || code === 37) {
      if (isOnControlButton && osdVisibleNow) {
        bumpControlsTimer();
        return false;
      }
      e.preventDefault();
      e.stopPropagation();
      if (playerRequest.mediaType !== 'live') {
        seekBy(-10);
        bumpControlsTimer();
      } else {
        bumpControlsTimer();
        window.requestAnimationFrame(() => playPauseBtnRef.current?.focus({ preventScroll: true }));
      }
      return true;
    }

    if (e.key === 'ArrowRight' || e.key === 'Right' || code === 39) {
      if (isOnControlButton && osdVisibleNow) {
        bumpControlsTimer();
        return false;
      }
      e.preventDefault();
      e.stopPropagation();
      if (playerRequest.mediaType !== 'live') {
        seekBy(10);
        bumpControlsTimer();
      } else {
        bumpControlsTimer();
        window.requestAnimationFrame(() => playPauseBtnRef.current?.focus({ preventScroll: true }));
      }
      return true;
    }

    return false;
  });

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

  const osdVisible = controlsVisible || !playing || drawerOpen || Boolean(playbackError);

  return (
    <div
      ref={overlayRef}
      tabIndex={-1}
      data-focus-scope="modal"
      data-player-root="true"
      data-testid="video-player-overlay"
      onMouseMove={bumpControlsTimer}
      className="fixed inset-0 z-[90] bg-black flex flex-col justify-between select-none outline-none"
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
          key={`${playerRequest.id}:${playerRequest.rawUrl}:${manualRoute ?? 'auto'}:${retryNonce}`}
          rawUrl={playerRequest.rawUrl}
          fallbackTsUrl={playerRequest.fallbackTsUrl}
          mediaType={playerRequest.mediaType}
          muted={muted}
          volume={volume}
          aspectRatio={aspectRatio}
          resumePosition={playerRequest.resumePosition}
          forcedRoute={manualRoute}
          videoRefExternal={videoRef}
          onRouteChange={(route) => setRouteOverride({ key: routeKey, route })}
          onSelectTrackController={(ctrl) => {
            trackCtrlRef.current = ctrl;
          }}
          onStateChange={(st) => {
            setPlaying(st.playing);
            setBuffering(st.buffering);
            if (st.playing) setPlaybackError(null);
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
          onFatalError={(message, details) => {
            setBuffering(false);
            setPlaying(false);
            const info: StreamErrorDetails = details ?? { message };
            setPlaybackError(info);
            addToast(
              info.isConnectionLimit
                ? t.connectionLimitTitle
                : info.isProviderBlocked
                  ? t.providerBlockedTitle
                  : info.isUnsupportedCodec
                    ? t.codecUnsupportedTitle
                    : t.reconnectFailed,
              'error',
            );
          }}
        />
      </div>

      {/* Seek Feedback Pill */}
      {seekBadge && (
        <div
          data-testid="player-seek-badge"
          className="pointer-events-none fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 px-6 py-3 rounded-2xl bg-[#070B14]/90 border-2 border-[#22D3EE] text-2xl font-extrabold text-[#67E8F9] shadow-2xl"
          dir="ltr"
        >
          {seekBadge}
        </div>
      )}

      {/* Top Gradient Header */}
      <div
        data-player-controls="true"
        onClick={(e) => {
          e.stopPropagation();
          bumpControlsTimer();
        }}
        className={`relative z-10 bg-gradient-to-b from-black/85 via-black/40 to-transparent p-3 sm:p-6 flex items-center justify-between gap-3 transition-opacity duration-200 ${
          osdVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            ref={closeBtnRef}
            type="button"
            tabIndex={0}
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

          <span
            className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${
              playbackError
                ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                : 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
            }`}
          >
            {playbackError ? 'ERROR' : buffering ? 'BUFFERING' : healthLabel}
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
                tabIndex={0}
                data-focusable="true"
                data-active-channel={ch.stream_id === playerRequest.liveStreamId ? 'true' : undefined}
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

      {/* Playback / Unsupported-Codec / Blocked Error Banner */}
      {playbackError && (() => {
        const androidIntentUrl = isAndroidDevice()
          ? buildAndroidIntentUrl(playerRequest.rawUrl)
          : null;
        const reasonBadge = playbackError.isConnectionLimit
          ? 'CONNECTION_LIMIT'
          : playbackError.isProviderBlocked
            ? 'PROVIDER_BLOCKED'
            : playbackError.reasonCode === 'CODEC_OR_MIXED_CONTENT' || playbackError.isUnsupportedCodec
              ? 'CODEC/MIXED_CONTENT'
              : 'NETWORK_ERROR';
        const diagParts = [
          reasonBadge,
          playbackError.container,
          playbackError.videoWidthZero ? 'videoWidth=0' : undefined,
          playbackError.mediaErrorCode !== undefined ? `MediaError #${playbackError.mediaErrorCode}` : undefined,
        ].filter(Boolean);

        return (
          <div
            ref={errorBannerRef}
            data-testid="player-error-banner"
            onClick={(e) => e.stopPropagation()}
            className="relative z-20 self-center glass-card-elevated rounded-2xl p-5 max-w-xl w-[calc(100%-2rem)] mx-4 border border-rose-500/40 bg-[#0B1220]/95 shadow-2xl space-y-3"
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-300 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <h3 className="text-sm sm:text-base font-extrabold text-white">
                  {playbackError.isConnectionLimit
                    ? t.connectionLimitTitle
                    : playbackError.isProviderBlocked
                      ? t.providerBlockedTitle
                      : playbackError.isUnsupportedCodec
                        ? t.codecUnsupportedTitle
                        : t.reconnectFailed}
                </h3>
                {playbackError.isConnectionLimit ? (
                  <p className="text-xs leading-relaxed text-amber-200">
                    {t.connectionLimitHint}
                  </p>
                ) : playbackError.isProviderBlocked ? (
                  <p className="text-xs leading-relaxed text-amber-200">
                    {t.providerBlockedHint}
                  </p>
                ) : (
                  playerRequest.mediaType !== 'live' && (
                    <p className="text-xs leading-relaxed text-slate-300">
                      {playbackError.isUnsupportedCodec
                        ? t.vodBlackScreenHint
                        : t.vodPlaybackFailedHint}
                    </p>
                  )
                )}
                <div
                  dir="ltr"
                  data-testid="player-error-diagnostic"
                  className="inline-flex flex-wrap items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-[10px] font-mono text-rose-200"
                >
                  {diagParts.join(' • ')}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-focusable="true"
                data-testid="btn-retry-proxy"
                onClick={() => {
                  setPlaybackError(null);
                  setBuffering(true);
                  setManualRoute('proxy');
                  setRouteOverride({ key: routeKey, route: 'proxy' });
                  setRetryNonce((n) => n + 1);
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{t.retryViaProxy}</span>
              </button>
              <button
                type="button"
                data-focusable="true"
                data-testid="btn-retry-direct"
                onClick={() => {
                  setPlaybackError(null);
                  setBuffering(true);
                  setManualRoute('direct');
                  setRouteOverride({ key: routeKey, route: 'direct' });
                  setRetryNonce((n) => n + 1);
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold"
              >
                <Play className="w-4 h-4" />
                <span>{t.retryDirect}</span>
              </button>
              {playerRequest.mediaType !== 'live' && androidIntentUrl && !playbackError.isConnectionLimit && (
                <a
                  href={androidIntentUrl}
                  data-focusable="true"
                  data-testid="btn-open-external-player"
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>{t.openExternalPlayer}</span>
                </a>
              )}
              {playerRequest.mediaType !== 'live' && !isWebOsApp() && !playbackError.isConnectionLimit && (
                <button
                  type="button"
                  data-focusable="true"
                  data-testid="btn-copy-vlc-url"
                  onClick={() => void copyStreamUrlForVlc()}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold"
                >
                  {copiedVlcUrl ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedVlcUrl ? t.copiedShort : t.copyStreamUrlVlc}</span>
                </button>
              )}
              <button
                type="button"
                data-focusable="true"
                onClick={() => closePlayer()}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/15 text-slate-300 text-xs font-bold"
              >
                <X className="w-4 h-4" />
                <span>{t.close}</span>
              </button>
            </div>
          </div>
        );
      })()}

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
        data-player-controls="true"
        data-testid="player-osd"
        data-osd-visible={String(osdVisible)}
        onClick={(e) => {
          e.stopPropagation();
          bumpControlsTimer();
        }}
        className={`relative z-10 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-3 sm:p-6 space-y-3 transition-opacity duration-200 ${
          osdVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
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
              ref={playPauseBtnRef}
              type="button"
              tabIndex={0}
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
              className="tv-hide hidden sm:block w-24 accent-cyan-400"
            />
          </div>

          <div className="hidden xl:block text-xs font-semibold text-[#CBD5E1] px-2">
            {playerRequest.mediaType === 'live' ? t.osdHintLive : t.osdHintVod}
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
                className="tv-hide min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B] text-xs font-bold text-white"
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
              className="tv-hide min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#162033] border border-[#2A3B5C] hover:bg-[#1E293B] text-xs font-bold text-white"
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
