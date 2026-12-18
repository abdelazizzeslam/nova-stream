import React, { useEffect, useRef } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import type { AspectRatioMode, StreamRoute } from '../../types/iptv';
import {
  resolveInitialStreamRoute,
  resolveStreamUrl,
  shouldFallbackToProxy,
} from '../../utils/xtream';
import { isDirectStandaloneApp, resolveEffectiveProxyBase } from '../../utils/platform';
import { useAppStore } from '../../store/useAppStore';

export interface TrackOption {
  id: number;
  label: string;
}

export interface StreamVideoProps {
  rawUrl: string;
  fallbackTsUrl?: string;
  mediaType: 'live' | 'vod' | 'episode';
  muted?: boolean;
  volume?: number;
  aspectRatio?: AspectRatioMode;
  resumePosition?: number;
  autoPlay?: boolean;
  className?: string;
  videoRefExternal?: React.MutableRefObject<HTMLVideoElement | null>;
  onRouteChange?: (route: StreamRoute) => void;
  onStateChange?: (info: {
    playing: boolean;
    buffering: boolean;
    currentTime: number;
    duration: number;
    width: number;
    height: number;
    audioTracks: TrackOption[];
    subtitleTracks: TrackOption[];
    currentAudioTrack: number;
    currentSubtitleTrack: number;
    route: StreamRoute;
  }) => void;
  onSelectTrackController?: (ctrl: {
    setAudioTrack: (id: number) => void;
    setSubtitleTrack: (id: number) => void;
  }) => void;
  onEnded?: () => void;
  onReconnectNotice?: (attempt: number) => void;
  onFatalError?: (message: string) => void;
}

export const StreamVideo: React.FC<StreamVideoProps> = ({
  rawUrl,
  fallbackTsUrl,
  mediaType,
  muted = false,
  volume = 1,
  aspectRatio = 'fit',
  resumePosition = 0,
  autoPlay = true,
  className = '',
  videoRefExternal,
  onRouteChange,
  onStateChange,
  onSelectTrackController,
  onEnded,
  onReconnectNotice,
  onFatalError,
}) => {
  const playbackMode = useAppStore((s) => s.playbackMode);
  const customProxyBase = useAppStore((s) => s.customProxyBase);
  const internalVideoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mpegtsRef = useRef<mpegts.Player | null>(null);
  const retriesRef = useRef(0);
  const fallbackUsedRef = useRef(false);
  const didSeekResumeRef = useRef(false);
  const activeRouteRef = useRef<StreamRoute>('direct');

  const setRefs = (el: HTMLVideoElement | null) => {
    internalVideoRef.current = el;
    if (videoRefExternal) {
      videoRefExternal.current = el;
    }
  };

  useEffect(() => {
    const video = internalVideoRef.current;
    if (!video) return;
    video.muted = muted;
  }, [muted]);

  useEffect(() => {
    const video = internalVideoRef.current;
    if (!video) return;
    video.volume = Math.max(0, Math.min(1, volume));
  }, [volume]);

  useEffect(() => {
    const video = internalVideoRef.current;
    if (!video || !rawUrl) return;

    const native = isDirectStandaloneApp();
    const pageProtocol = typeof window !== 'undefined' ? window.location.protocol : 'http:';
    activeRouteRef.current = resolveInitialStreamRoute(rawUrl, playbackMode, {
      isNative: native,
      pageProtocol,
    });
    retriesRef.current = 0;
    fallbackUsedRef.current = false;
    didSeekResumeRef.current = false;

    let destroyed = false;
    let reconnectTimer: number | null = null;

    const cleanupEngines = () => {
      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (hlsRef.current) {
        try {
          hlsRef.current.destroy();
        } catch {
          // ignore
        }
        hlsRef.current = null;
      }
      if (mpegtsRef.current) {
        try {
          mpegtsRef.current.pause();
          mpegtsRef.current.unload();
          mpegtsRef.current.detachMediaElement();
          mpegtsRef.current.destroy();
        } catch {
          // ignore
        }
        mpegtsRef.current = null;
      }
      video.removeAttribute('src');
      video.load();
    };

    const safePlay = () => {
      if (!autoPlay || destroyed) return;
      const p = video.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (destroyed) return;
          video.muted = true;
          video.play().catch(() => {});
        });
      }
    };

    const emitState = (bufferingOverride?: boolean) => {
      if (!onStateChange || destroyed) return;
      const hls = hlsRef.current;
      const audioTracks: TrackOption[] = hls?.audioTracks
        ? hls.audioTracks.map((t, idx) => ({ id: idx, label: t.name || t.lang || `Audio ${idx + 1}` }))
        : [];
      const subtitleTracks: TrackOption[] = hls?.subtitleTracks
        ? hls.subtitleTracks.map((t, idx) => ({ id: idx, label: t.name || t.lang || `Sub ${idx + 1}` }))
        : [];

      onStateChange({
        playing: !video.paused && !video.ended,
        buffering: bufferingOverride ?? video.readyState < 3,
        currentTime: video.currentTime || 0,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
        audioTracks,
        subtitleTracks,
        currentAudioTrack: hls ? hls.audioTrack : 0,
        currentSubtitleTrack: hls ? hls.subtitleTrack : -1,
        route: activeRouteRef.current,
      });
    };

    const trySmartProxyFallback = (targetRawUrl: string, forceTs: boolean): boolean => {
      if (shouldFallbackToProxy(activeRouteRef.current, playbackMode, { isNative: native })) {
        retriesRef.current = 0;
        attachSource(targetRawUrl, forceTs, 'proxy');
        return true;
      }
      return false;
    };

    const attachSource = (
      targetRawUrl: string,
      forceTs = false,
      routeOverride?: StreamRoute,
    ) => {
      cleanupEngines();
      if (destroyed) return;

      const route = routeOverride ?? activeRouteRef.current;
      activeRouteRef.current = route;
      onRouteChange?.(route);

      const effectiveProxyBase = resolveEffectiveProxyBase(customProxyBase);
      const resolvedUrl = resolveStreamUrl(targetRawUrl, route, effectiveProxyBase);
      const isTs = forceTs || /\.ts(\?|$)/i.test(targetRawUrl);
      const isHls = !isTs && (/\.m3u8(\?|$)/i.test(targetRawUrl) || mediaType === 'live');

      if (isTs && mpegts.getFeatureList().mseLivePlayback) {
        const player = mpegts.createPlayer(
          {
            type: 'mpegts',
            isLive: mediaType === 'live',
            url: resolvedUrl,
          },
          {
            enableWorker: false,
            liveBufferLatencyChasing: mediaType === 'live',
          },
        );
        mpegtsRef.current = player;
        player.attachMediaElement(video);
        player.load();
        player.on(mpegts.Events.ERROR, () => {
          if (destroyed) return;
          if (trySmartProxyFallback(targetRawUrl, true)) return;
          if (retriesRef.current < 3) {
            retriesRef.current += 1;
            onReconnectNotice?.(retriesRef.current);
            reconnectTimer = window.setTimeout(() => attachSource(targetRawUrl, true), 1500);
          } else {
            onFatalError?.('MPEG-TS stream error');
          }
        });
        safePlay();
        return;
      }

      if (isHls && Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: false,
          lowLatencyMode: mediaType === 'live',
          backBufferLength: 30,
        });
        hlsRef.current = hls;

        onSelectTrackController?.({
          setAudioTrack: (id: number) => {
            if (hlsRef.current) hlsRef.current.audioTrack = id;
          },
          setSubtitleTrack: (id: number) => {
            if (hlsRef.current) hlsRef.current.subtitleTrack = id;
          },
        });

        hls.loadSource(resolvedUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          safePlay();
          emitState(false);
        });
        hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => emitState());
        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => emitState());
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (!data.fatal || destroyed) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            if (trySmartProxyFallback(targetRawUrl, false)) return;
            if (retriesRef.current < 3) {
              retriesRef.current += 1;
              onReconnectNotice?.(retriesRef.current);
              reconnectTimer = window.setTimeout(() => {
                if (!destroyed && hlsRef.current) {
                  hlsRef.current.startLoad();
                }
              }, 1500);
              return;
            }
          }
          if (fallbackTsUrl && !fallbackUsedRef.current) {
            fallbackUsedRef.current = true;
            attachSource(fallbackTsUrl, true);
            return;
          }
          onFatalError?.(data.details || 'HLS fatal error');
        });
        return;
      }

      // Native playback (MP4, MKV, WebM, or Safari/Android native HLS)
      video.src = resolvedUrl;
      video.load();
      safePlay();
    };

    const handleLoadedMetadata = () => {
      if (resumePosition > 3 && !didSeekResumeRef.current && mediaType !== 'live') {
        didSeekResumeRef.current = true;
        try {
          video.currentTime = resumePosition;
        } catch {
          // ignore
        }
      }
      emitState(false);
    };
    const handleTimeUpdate = () => emitState(false);
    const handleWaiting = () => emitState(true);
    const handlePlaying = () => emitState(false);
    const handlePause = () => emitState(false);
    const handleEnded = () => {
      emitState(false);
      onEnded?.();
    };
    const handleVideoError = () => {
      if (destroyed) return;
      const curTarget = fallbackUsedRef.current && fallbackTsUrl ? fallbackTsUrl : rawUrl;
      if (trySmartProxyFallback(curTarget, fallbackUsedRef.current)) return;
      if (fallbackTsUrl && !fallbackUsedRef.current) {
        fallbackUsedRef.current = true;
        attachSource(fallbackTsUrl, true);
        return;
      }
      if (retriesRef.current < 3) {
        retriesRef.current += 1;
        onReconnectNotice?.(retriesRef.current);
        reconnectTimer = window.setTimeout(() => attachSource(rawUrl, fallbackUsedRef.current), 1500);
      } else {
        onFatalError?.('Video playback failed');
      }
    };

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('timeupdate', handleTimeUpdate);
    video.addEventListener('waiting', handleWaiting);
    video.addEventListener('playing', handlePlaying);
    video.addEventListener('pause', handlePause);
    video.addEventListener('ended', handleEnded);
    video.addEventListener('error', handleVideoError);

    attachSource(rawUrl);

    return () => {
      destroyed = true;
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('waiting', handleWaiting);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('ended', handleEnded);
      video.removeEventListener('error', handleVideoError);
      cleanupEngines();
    };
  }, [rawUrl, fallbackTsUrl, mediaType, playbackMode, customProxyBase]);

  const objectFitClass =
    aspectRatio === 'fill'
      ? 'object-cover w-full h-full'
      : aspectRatio === '16:9'
        ? 'object-fill w-full aspect-video max-h-full'
        : 'object-contain w-full h-full';

  return (
    <video
      ref={setRefs}
      playsInline
      muted={muted}
      className={`bg-black ${objectFitClass} ${className}`}
    />
  );
};
