import React, { useEffect, useRef } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import type { AspectRatioMode, StreamRoute } from '../../types/iptv';
import {
  resolveInitialStreamRoute,
  resolveStreamUrl,
  shouldFallbackToProxy,
} from '../../utils/xtream';
import { isDirectStandaloneApp, isWebOsApp, resolveEffectiveProxyBase } from '../../utils/platform';
import { useAppStore } from '../../store/useAppStore';

export interface TrackOption {
  id: number;
  label: string;
}

export interface StreamErrorDetails {
  message: string;
  mediaErrorCode?: number;
  isUnsupportedCodec?: boolean;
  isConnectionLimit?: boolean;
  resolvedUrl?: string;
}

const RETRY_COOLDOWN_MS = 1500;
const CONNECTION_LIMIT_RE =
  /connection\s+limit\s+reached|connection_limit|max(?:imum)?\s+connections?\s+reached|too\s+many\s+connections/i;
const UNSUPPORTED_CONTAINER_RE = /\.(mkv|avi|wmv|flv|m2ts|ts|divx|vob|mov)(\?|$)/i;
const UNSUPPORTED_CODEC_MSG_RE = /codec|decode|format|not supported|demux|ac-?3|hevc|h\.?265|mkv/i;

export function shouldUseWebOsNativePlayback(options: {
  isWebOs: boolean;
  isHls: boolean;
  isTs: boolean;
  nativeHlsFailed: boolean;
  canPlayNativeHls: boolean;
}): boolean {
  return (
    options.isWebOs &&
    options.isHls &&
    !options.isTs &&
    !options.nativeHlsFailed &&
    (options.canPlayNativeHls || options.isWebOs)
  );
}

export function isLikelyUnsupportedCodecError(options: {
  mediaType: 'live' | 'vod' | 'episode';
  rawUrl: string;
  mediaErrorCode?: number;
  errorMessage?: string;
}): boolean {
  if (options.mediaType === 'live') return false;
  if (options.mediaErrorCode === 3 || options.mediaErrorCode === 4) return true;
  if (UNSUPPORTED_CONTAINER_RE.test(options.rawUrl || '')) return true;
  if (options.errorMessage && UNSUPPORTED_CODEC_MSG_RE.test(options.errorMessage)) return true;
  return false;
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
  onFatalError?: (message: string, details?: StreamErrorDetails) => void;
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
    const webOs = isWebOsApp();
    const pageProtocol = typeof window !== 'undefined' ? window.location.protocol : 'http:';
    const initialRoute = resolveInitialStreamRoute(rawUrl, playbackMode, {
      isNative: native,
      pageProtocol,
    });
    activeRouteRef.current = initialRoute;
    retriesRef.current = 0;
    fallbackUsedRef.current = false;
    didSeekResumeRef.current = false;

    let destroyed = false;
    let isCleaningUp = false;
    let nativeWebOsHlsFailed = false;
    let usingNativeWebOsHls = false;
    let hlsMediaErrorRecovered = false;
    let lastResolvedUrl = rawUrl;
    let reconnectTimer: number | null = null;

    const cleanupEngines = () => {
      isCleaningUp = true;
      try {
        usingNativeWebOsHls = false;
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
        try {
          video.pause();
        } catch {
          // ignore
        }
        video.removeAttribute('src');
        video.load();
      } finally {
        isCleaningUp = false;
      }
    };

    const emitConnectionLimit = (resolvedUrl: string) => {
      cleanupEngines();
      onFatalError?.('CONNECTION_LIMIT', {
        message: 'CONNECTION_LIMIT',
        isConnectionLimit: true,
        isUnsupportedCodec: false,
        resolvedUrl,
      });
    };

    const checkProxyConnectionLimit = async (targetRawUrl: string): Promise<boolean> => {
      if (activeRouteRef.current !== 'proxy') return false;
      const effectiveProxyBase = resolveEffectiveProxyBase(customProxyBase);
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? window.setTimeout(() => ctrl.abort(), 1500) : null;
      try {
        const res = await fetch(
          `${effectiveProxyBase}/api/stream/last-error?url=${encodeURIComponent(targetRawUrl)}`,
          { cache: 'no-store', signal: ctrl?.signal },
        );
        if (!res.ok) return false;
        const json = (await res.json()) as { code?: string | null };
        return json?.code === 'CONNECTION_LIMIT';
      } catch {
        return false;
      } finally {
        if (timer !== null) window.clearTimeout(timer);
      }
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
      lastResolvedUrl = resolvedUrl;
      const isTs = forceTs || /\.ts(\?|$)/i.test(targetRawUrl);
      const isHls = !isTs && (/\.m3u8(\?|$)/i.test(targetRawUrl) || mediaType === 'live');
      const canPlayNativeHls =
        typeof video.canPlayType === 'function' &&
        Boolean(
          video.canPlayType('application/vnd.apple.mpegurl') ||
            video.canPlayType('application/x-mpegURL'),
        );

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
        player.on(
          mpegts.Events.ERROR,
          (_errorType: string, _errorDetail: string, errorInfo?: { code?: number; msg?: string }) => {
            if (destroyed) return;
            if (
              errorInfo?.code === 429 ||
              CONNECTION_LIMIT_RE.test(String(errorInfo?.msg || ''))
            ) {
              emitConnectionLimit(resolvedUrl);
              return;
            }
            const handleMpegtsFailure = () => {
              if (destroyed) return;
              if (trySmartProxyFallback(targetRawUrl, true)) return;
              if (retriesRef.current < 3) {
                retriesRef.current += 1;
                cleanupEngines();
                onReconnectNotice?.(retriesRef.current);
                reconnectTimer = window.setTimeout(
                  () => attachSource(targetRawUrl, true),
                  RETRY_COOLDOWN_MS,
                );
              } else {
                const message = 'MPEG-TS stream error';
                onFatalError?.(message, {
                  message,
                  isUnsupportedCodec: isLikelyUnsupportedCodecError({
                    mediaType,
                    rawUrl: targetRawUrl,
                    errorMessage: message,
                  }),
                  resolvedUrl,
                });
              }
            };
            if (activeRouteRef.current === 'proxy') {
              void checkProxyConnectionLimit(targetRawUrl).then((isLimit) => {
                if (destroyed) return;
                if (isLimit) {
                  emitConnectionLimit(resolvedUrl);
                  return;
                }
                handleMpegtsFailure();
              });
              return;
            }
            handleMpegtsFailure();
          },
        );
        safePlay();
        return;
      }

      if (isHls) {
        // LG webOS TV: prefer native <video> hardware decoder first for smooth 4K HEVC playback
        if (
          shouldUseWebOsNativePlayback({
            isWebOs: webOs,
            isHls,
            isTs,
            nativeHlsFailed: nativeWebOsHlsFailed,
            canPlayNativeHls,
          })
        ) {
          usingNativeWebOsHls = true;
          video.src = resolvedUrl;
          video.load();
          safePlay();
          return;
        }

        if (Hls.isSupported()) {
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
            const xhr = data.networkDetails as { getResponseHeader?: (k: string) => string | null } | undefined;
            const xStreamErr = xhr?.getResponseHeader?.('X-Stream-Error') || '';
            const respText = String(data.response?.text || '');
            if (
              data.response?.code === 429 ||
              xStreamErr === 'CONNECTION_LIMIT' ||
              CONNECTION_LIMIT_RE.test(respText)
            ) {
              emitConnectionLimit(resolvedUrl);
              return;
            }
            if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !hlsMediaErrorRecovered) {
              hlsMediaErrorRecovered = true;
              hls.recoverMediaError();
              return;
            }
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              if (trySmartProxyFallback(targetRawUrl, false)) return;
              if (retriesRef.current < 3) {
                retriesRef.current += 1;
                onReconnectNotice?.(retriesRef.current);
                reconnectTimer = window.setTimeout(() => {
                  if (!destroyed && hlsRef.current) {
                    hlsRef.current.startLoad();
                  }
                }, RETRY_COOLDOWN_MS);
                return;
              }
            }
            if (fallbackTsUrl && !fallbackUsedRef.current) {
              fallbackUsedRef.current = true;
              attachSource(fallbackTsUrl, true);
              return;
            }
            const message = data.details || 'HLS fatal error';
            onFatalError?.(message, {
              message,
              isUnsupportedCodec: isLikelyUnsupportedCodecError({
                mediaType,
                rawUrl: targetRawUrl,
                errorMessage: message,
              }),
              resolvedUrl,
            });
          });
          return;
        }
      }

      // Native playback (MP4, MKV, WebM, or Safari/Android/webOS native HLS)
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
    const handlePlaying = () => {
      retriesRef.current = 0;
      emitState(false);
    };
    const handlePause = () => emitState(false);
    const handleEnded = () => {
      emitState(false);
      onEnded?.();
    };
    const handleVideoError = () => {
      if (destroyed || isCleaningUp || hlsRef.current || mpegtsRef.current) return;
      if (!video.getAttribute('src')) return;

      const curTarget = fallbackUsedRef.current && fallbackTsUrl ? fallbackTsUrl : rawUrl;
      const continueNativeError = () => {
        if (destroyed || isCleaningUp) return;
        if (usingNativeWebOsHls) {
          usingNativeWebOsHls = false;
          // Keep hardware decoder via proxy fallback first on direct UA/CORS/redirect errors
          if (trySmartProxyFallback(curTarget, false)) return;
          nativeWebOsHlsFailed = true;
          if (Hls.isSupported()) {
            retriesRef.current = 0;
            hlsMediaErrorRecovered = false;
            attachSource(curTarget, false, initialRoute);
            return;
          }
        }

        if (trySmartProxyFallback(curTarget, fallbackUsedRef.current)) return;
        if (fallbackTsUrl && !fallbackUsedRef.current) {
          fallbackUsedRef.current = true;
          attachSource(fallbackTsUrl, true);
          return;
        }

        const mediaErrorCode = video.error?.code;
        const errorMessage = video.error?.message || 'Video playback failed';
        const isUnsupportedCodec = isLikelyUnsupportedCodecError({
          mediaType,
          rawUrl: curTarget,
          mediaErrorCode,
          errorMessage,
        });

        const isHardFormatError =
          mediaErrorCode === 3 ||
          (mediaErrorCode === 4 && /\.(mkv|avi|wmv|flv|m2ts|ts)(\?|$)/i.test(curTarget));

        if (mediaType !== 'live' && !webOs && isHardFormatError) {
          onFatalError?.(errorMessage, {
            message: errorMessage,
            mediaErrorCode,
            isUnsupportedCodec: true,
            resolvedUrl: lastResolvedUrl,
          });
          return;
        }

        if (retriesRef.current < 3) {
          retriesRef.current += 1;
          cleanupEngines();
          onReconnectNotice?.(retriesRef.current);
          reconnectTimer = window.setTimeout(
            () => attachSource(rawUrl, fallbackUsedRef.current),
            RETRY_COOLDOWN_MS,
          );
        } else {
          onFatalError?.(errorMessage, {
            message: errorMessage,
            mediaErrorCode,
            isUnsupportedCodec,
            resolvedUrl: lastResolvedUrl,
          });
        }
      };

      if (activeRouteRef.current === 'proxy') {
        void checkProxyConnectionLimit(curTarget).then((isLimit) => {
          if (destroyed || isCleaningUp) return;
          if (isLimit) {
            emitConnectionLimit(lastResolvedUrl);
            return;
          }
          continueNativeError();
        });
        return;
      }

      continueNativeError();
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
