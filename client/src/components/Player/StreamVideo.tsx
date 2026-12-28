import React, { useEffect, useRef } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import type { AspectRatioMode, StreamRoute } from '../../types/iptv';
import {
  resolveInitialStreamRoute,
  resolveStreamUrl,
  shouldFallbackToProxy,
} from '../../utils/xtream';
import { isDirectStandaloneApp, isLgTvDevice, resolveEffectiveProxyBase } from '../../utils/platform';
import { useAppStore } from '../../store/useAppStore';

export interface TrackOption {
  id: number;
  label: string;
}

export type StreamErrorReasonCode =
  | 'CONNECTION_LIMIT'
  | 'PROVIDER_BLOCKED'
  | 'CODEC_OR_MIXED_CONTENT'
  | 'NETWORK_ERROR';

export interface StreamErrorDetails {
  message: string;
  reasonCode?: StreamErrorReasonCode;
  mediaErrorCode?: number;
  isUnsupportedCodec?: boolean;
  isConnectionLimit?: boolean;
  isProviderBlocked?: boolean;
  videoWidthZero?: boolean;
  container?: string;
  resolvedUrl?: string;
}

export const VOD_WATCHDOG_MS = 8000;
const RETRY_COOLDOWN_MS = 1500;
const CONNECTION_LIMIT_RE =
  /connection\s+limit\s+reached|connection_limit|max(?:imum)?\s+connections?\s+reached|too\s+many\s+connections/i;
const UNSUPPORTED_CONTAINER_RE = /\.(mkv|avi|wmv|flv|m2ts|ts|divx|vob|mov)(\?|$)/i;
const UNSUPPORTED_CODEC_MSG_RE = /codec|decode|format|not supported|demux|ac-?3|hevc|h\.?265|mkv/i;

export function deriveMp4FallbackUrl(rawUrl: string): string | null {
  if (!rawUrl || !/\.mkv(\?.*|#.*)?$/i.test(rawUrl)) return null;
  return rawUrl.replace(/\.mkv(\?.*|#.*)?$/i, '.mp4$1');
}

export function buildAndroidIntentUrl(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return null;
    }
    const scheme = parsed.protocol.slice(0, -1);
    const rest = parsed.href.slice(parsed.protocol.length + 2);
    return `intent://${rest}#Intent;scheme=${scheme};type=video/*;end`;
  } catch {
    return null;
  }
}

export function extractStreamContainer(rawUrl: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const pathname = new URL(rawUrl).pathname;
    const match = /\.([a-z0-9]{2,5})$/i.exec(pathname);
    return match ? match[1].toUpperCase() : undefined;
  } catch {
    const match = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(rawUrl);
    return match ? match[1].toUpperCase() : undefined;
  }
}

export function isVodVideoStalledOrBlackScreen(state: {
  readyState: number;
  paused: boolean;
  ended: boolean;
  videoWidth: number;
}): boolean {
  return state.readyState < 2 || (!state.paused && !state.ended && state.videoWidth === 0);
}

export type VodRecoveryStep =
  | { action: 'mp4_variant'; nextUrl: string; nextRoute: StreamRoute }
  | { action: 'proxy_fallback'; nextUrl: string; nextRoute: 'proxy' }
  | { action: 'fail' };

export function getNextVodRecoveryStep(ctx: {
  originalUrl: string;
  currentUrl: string;
  currentRoute: StreamRoute;
  triedMp4Variant: boolean;
  triedProxyFallback: boolean;
  isNativeStandalone: boolean;
  proxyBlockedOrLimited: boolean;
}): VodRecoveryStep {
  if (!ctx.triedMp4Variant) {
    const mp4Url = deriveMp4FallbackUrl(ctx.currentUrl);
    if (mp4Url) {
      return { action: 'mp4_variant', nextUrl: mp4Url, nextRoute: ctx.currentRoute };
    }
  }
  if (
    !ctx.triedProxyFallback &&
    !ctx.isNativeStandalone &&
    !ctx.proxyBlockedOrLimited &&
    ctx.currentRoute !== 'proxy'
  ) {
    return { action: 'proxy_fallback', nextUrl: ctx.originalUrl, nextRoute: 'proxy' };
  }
  return { action: 'fail' };
}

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
  forcedRoute?: StreamRoute | null;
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
  forcedRoute = null,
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
    const lgTv = isLgTvDevice();
    const isVod = mediaType === 'vod' || mediaType === 'episode';
    const pageProtocol = typeof window !== 'undefined' ? window.location.protocol : 'http:';
    const initialRoute = forcedRoute
      ? forcedRoute
      : resolveInitialStreamRoute(rawUrl, playbackMode, {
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
    let currentVodUrl = rawUrl;
    let triedMp4Variant = false;
    let triedProxyFallback = initialRoute === 'proxy';
    let proxyBlockedOrLimited = false;
    let lastResolvedUrl = rawUrl;
    let reconnectTimer: number | null = null;
    let vodWatchdogTimer: number | null = null;

    const clearVodWatchdog = () => {
      if (vodWatchdogTimer !== null) {
        window.clearTimeout(vodWatchdogTimer);
        vodWatchdogTimer = null;
      }
    };

    const cleanupEngines = () => {
      isCleaningUp = true;
      try {
        usingNativeWebOsHls = false;
        clearVodWatchdog();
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
      proxyBlockedOrLimited = true;
      cleanupEngines();
      onFatalError?.('CONNECTION_LIMIT', {
        message: 'CONNECTION_LIMIT',
        reasonCode: 'CONNECTION_LIMIT',
        isConnectionLimit: true,
        isProviderBlocked: false,
        isUnsupportedCodec: false,
        container: extractStreamContainer(currentVodUrl),
        resolvedUrl,
      });
    };

    const emitProviderBlocked = (resolvedUrl: string) => {
      proxyBlockedOrLimited = true;
      cleanupEngines();
      onFatalError?.('PROVIDER_BLOCKED', {
        message: 'PROVIDER_BLOCKED',
        reasonCode: 'PROVIDER_BLOCKED',
        isProviderBlocked: true,
        isConnectionLimit: false,
        isUnsupportedCodec: false,
        container: extractStreamContainer(currentVodUrl),
        resolvedUrl,
      });
    };

    const checkProxyLastError = async (
      targetRawUrl: string,
    ): Promise<'CONNECTION_LIMIT' | 'PROVIDER_BLOCKED' | null> => {
      if (activeRouteRef.current !== 'proxy') return null;
      const effectiveProxyBase = resolveEffectiveProxyBase(customProxyBase);
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? window.setTimeout(() => ctrl.abort(), 1500) : null;
      try {
        const res = await fetch(
          `${effectiveProxyBase}/api/stream/last-error?url=${encodeURIComponent(targetRawUrl)}`,
          { cache: 'no-store', signal: ctrl?.signal },
        );
        if (!res.ok) return null;
        const json = (await res.json()) as { code?: string | null };
        if (json?.code === 'CONNECTION_LIMIT') return 'CONNECTION_LIMIT';
        if (json?.code === 'PROVIDER_BLOCKED') return 'PROVIDER_BLOCKED';
        return null;
      } catch {
        return null;
      } finally {
        if (timer !== null) window.clearTimeout(timer);
      }
    };

    const runVodRecovery = (
      _triggerReason: 'watchdog' | 'error',
      mediaErrorCode?: number,
      errorMessage?: string,
    ) => {
      if (destroyed || isCleaningUp) return;
      clearVodWatchdog();

      const proceed = () => {
        if (destroyed || isCleaningUp) return;
        const step = getNextVodRecoveryStep({
          originalUrl: rawUrl,
          currentUrl: currentVodUrl,
          currentRoute: activeRouteRef.current,
          triedMp4Variant,
          triedProxyFallback,
          isNativeStandalone: native,
          proxyBlockedOrLimited,
        });
        if (step.action === 'mp4_variant') {
          triedMp4Variant = true;
          currentVodUrl = step.nextUrl;
          retriesRef.current = 0;
          attachSource(step.nextUrl, false, step.nextRoute);
          return;
        }
        if (step.action === 'proxy_fallback') {
          triedProxyFallback = true;
          currentVodUrl = step.nextUrl;
          retriesRef.current = 0;
          attachSource(step.nextUrl, false, 'proxy');
          return;
        }
        const videoWidthZero = video.videoWidth === 0;
        const finalMsg =
          errorMessage ||
          (videoWidthZero
            ? 'VOD video track stalled (videoWidth=0)'
            : 'VOD playback failed');
        cleanupEngines();
        onFatalError?.(finalMsg, {
          message: finalMsg,
          reasonCode: 'CODEC_OR_MIXED_CONTENT',
          mediaErrorCode,
          isUnsupportedCodec: true,
          isConnectionLimit: false,
          isProviderBlocked: false,
          videoWidthZero,
          container: extractStreamContainer(currentVodUrl),
          resolvedUrl: lastResolvedUrl,
        });
      };

      if (activeRouteRef.current === 'proxy') {
        void checkProxyLastError(currentVodUrl).then((code) => {
          if (destroyed || isCleaningUp) return;
          if (code === 'CONNECTION_LIMIT') {
            emitConnectionLimit(lastResolvedUrl);
            return;
          }
          if (code === 'PROVIDER_BLOCKED') {
            emitProviderBlocked(lastResolvedUrl);
            return;
          }
          proceed();
        });
        return;
      }
      proceed();
    };

    const armVodWatchdog = () => {
      if (!isVod || destroyed || isCleaningUp) return;
      clearVodWatchdog();
      vodWatchdogTimer = window.setTimeout(() => {
        vodWatchdogTimer = null;
        if (destroyed || isCleaningUp) return;
        if (
          isVodVideoStalledOrBlackScreen({
            readyState: video.readyState,
            paused: video.paused,
            ended: video.ended,
            videoWidth: video.videoWidth,
          })
        ) {
          runVodRecovery(
            'watchdog',
            video.error?.code,
            video.videoWidth === 0
              ? 'Black screen / audio-only stall (videoWidth=0)'
              : 'VOD stream stalled before readyState 2',
          );
        }
      }, VOD_WATCHDOG_MS);
    };

    const checkVodHealth = () => {
      if (!isVod || destroyed || isCleaningUp) return;
      if (video.readyState >= 2 && video.videoWidth > 0) {
        clearVodWatchdog();
      } else if (!video.paused && !video.ended && video.videoWidth === 0 && vodWatchdogTimer === null) {
        armVodWatchdog();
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

      // Direct VOD / Series: ALWAYS bypass hls.js and mpegts.js and NEVER set crossOrigin
      if (isVod) {
        video.removeAttribute('crossorigin');
        video.preload = 'auto';
        video.src = resolvedUrl;
        video.load();
        safePlay();
        armVodWatchdog();
        return;
      }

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
              void checkProxyLastError(targetRawUrl).then((code) => {
                if (destroyed) return;
                if (code === 'CONNECTION_LIMIT') {
                  emitConnectionLimit(resolvedUrl);
                  return;
                }
                if (code === 'PROVIDER_BLOCKED') {
                  emitProviderBlocked(resolvedUrl);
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
        // LG webOS TV (packaged .ipk + built-in LG TV Browser): prefer native <video> hardware decoder first
        if (
          shouldUseWebOsNativePlayback({
            isWebOs: lgTv,
            isHls,
            isTs,
            nativeHlsFailed: nativeWebOsHlsFailed,
            canPlayNativeHls,
          })
        ) {
          usingNativeWebOsHls = true;
          video.removeAttribute('crossorigin');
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
            if (xStreamErr === 'PROVIDER_BLOCKED') {
              emitProviderBlocked(resolvedUrl);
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
    const handleTimeUpdate = () => {
      checkVodHealth();
      emitState(false);
    };
    const handleLoadedData = () => {
      checkVodHealth();
      emitState(false);
    };
    const handleCanPlay = () => {
      checkVodHealth();
      emitState(false);
    };
    const handleResize = () => {
      checkVodHealth();
      emitState(false);
    };
    const handleWaiting = () => emitState(true);
    const handlePlaying = () => {
      retriesRef.current = 0;
      checkVodHealth();
      emitState(false);
    };
    const handlePause = () => emitState(false);
    const handleEnded = () => {
      clearVodWatchdog();
      emitState(false);
      onEnded?.();
    };
    const handleVideoError = () => {
      if (destroyed || isCleaningUp || hlsRef.current || mpegtsRef.current) return;
      if (!video.getAttribute('src')) return;

      if (isVod) {
        runVodRecovery('error', video.error?.code, video.error?.message || 'Video playback failed');
        return;
      }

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
            reasonCode: 'NETWORK_ERROR',
            mediaErrorCode,
            isUnsupportedCodec,
            container: extractStreamContainer(curTarget),
            resolvedUrl: lastResolvedUrl,
          });
        }
      };

      if (activeRouteRef.current === 'proxy') {
        void checkProxyLastError(curTarget).then((code) => {
          if (destroyed || isCleaningUp) return;
          if (code === 'CONNECTION_LIMIT') {
            emitConnectionLimit(lastResolvedUrl);
            return;
          }
          if (code === 'PROVIDER_BLOCKED') {
            emitProviderBlocked(lastResolvedUrl);
            return;
          }
          continueNativeError();
        });
        return;
      }

      continueNativeError();
    };

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('loadeddata', handleLoadedData);
    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('resize', handleResize);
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
      video.removeEventListener('loadeddata', handleLoadedData);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('resize', handleResize);
      video.removeEventListener('timeupdate', handleTimeUpdate);
      video.removeEventListener('waiting', handleWaiting);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('ended', handleEnded);
      video.removeEventListener('error', handleVideoError);
      cleanupEngines();
    };
  }, [rawUrl, fallbackTsUrl, mediaType, playbackMode, customProxyBase, forcedRoute]);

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
      preload="auto"
      muted={muted}
      className={`bg-black ${objectFitClass} ${className}`}
    />
  );
};
