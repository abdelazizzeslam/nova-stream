import React, { useEffect, useState } from 'react';
import { Heart, Play, Star, X } from 'lucide-react';
import type { VodInfoResponse, VodStream } from '../../types/iptv';
import { useAppStore } from '../../store/useAppStore';
import { getTranslator } from '../../i18n/translations';
import { fetchVodInfo } from '../../services/api';
import { buildVodStreamUrl, formatDurationSeconds } from '../../utils/xtream';
import { useBackHandler } from '../../hooks/useSpatialNavigation';
import { ImageWithFallback } from '../Common/ImageWithFallback';

interface MovieDetailModalProps {
  movie: VodStream;
  onClose: () => void;
}

export const MovieDetailModal: React.FC<MovieDetailModalProps> = ({ movie, onClose }) => {
  const lang = useAppStore((s) => s.language);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const customProxyBase = useAppStore((s) => s.customProxyBase);
  const favoritesByProfile = useAppStore((s) => s.favoritesByProfile);
  const watchProgressByProfile = useAppStore((s) => s.watchProgressByProfile);
  const toggleFavorite = useAppStore((s) => s.toggleFavorite);
  const openPlayer = useAppStore((s) => s.openPlayer);
  const t = getTranslator(lang);

  useBackHandler(true, onClose);

  const [details, setDetails] = useState<VodInfoResponse | null>(null);

  const profile = profiles.find((p) => p.id === activeProfileId) || null;
  const isFav = Boolean(
    activeProfileId && favoritesByProfile[activeProfileId]?.vod.includes(movie.stream_id),
  );
  const savedProgress = activeProfileId
    ? watchProgressByProfile[activeProfileId]?.[`vod:${movie.stream_id}`]
    : undefined;

  useEffect(() => {
    let active = true;
    if (profile?.serverUrl && profile.username && profile.password) {
      fetchVodInfo(
        profile.serverUrl,
        profile.username,
        profile.password,
        movie.stream_id,
        customProxyBase,
      )
        .then((res) => {
          if (active) setDetails(res);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [profile, movie.stream_id, customProxyBase]);

  const info = details?.info;
  const backdrop = info?.backdrop_path?.[0] || info?.movie_image || movie.stream_icon;
  const ext = details?.movie_data?.container_extension || movie.container_extension || 'mp4';

  const handlePlay = (resume = false) => {
    if (!profile) return;
    const rawUrl = buildVodStreamUrl(profile, movie.stream_id, ext, movie.direct_source);
    openPlayer({
      mediaType: 'vod',
      id: String(movie.stream_id),
      title: movie.name,
      subtitle: info?.genre,
      poster: movie.stream_icon,
      rawUrl,
      resumePosition: resume && savedProgress ? savedProgress.position : 0,
    });
  };

  return (
    <div
      data-focus-scope="modal"
      data-testid="movie-detail-modal"
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="glass-card-elevated rounded-3xl max-w-3xl w-full overflow-hidden shadow-glass max-h-[90vh] flex flex-col">
        {/* Backdrop */}
        <div className="relative h-56 sm:h-72 bg-slate-900 shrink-0">
          <ImageWithFallback
            src={backdrop}
            alt={movie.name}
            kind="vod"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B1120] via-[#0B1120]/40 to-transparent" />
          <button
            type="button"
            data-focusable="true"
            data-testid="btn-modal-close"
            onClick={onClose}
            className="absolute top-4 end-4 p-2.5 rounded-xl bg-black/60 hover:bg-black/80 text-white border border-white/15"
            aria-label={t.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-extrabold text-white">{movie.name}</h2>
            {(info?.rating || movie.rating) && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/30 text-amber-300 text-xs font-bold">
                <Star className="w-3.5 h-3.5 fill-amber-400" />
                <span>{info?.rating || movie.rating}</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-3 text-xs text-slate-300">
            {info?.releasedate && <span>{info.releasedate}</span>}
            {info?.genre && <span>• {info.genre}</span>}
            {info?.duration && (
              <span>
                • {t.duration}: {info.duration}
              </span>
            )}
          </div>

          {info?.plot && <p className="text-sm text-slate-300 leading-relaxed">{info.plot}</p>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-400">
            {info?.director && (
              <div>
                <span className="text-slate-200 font-semibold">{t.director}: </span>
                {info.director}
              </div>
            )}
            {info?.cast && (
              <div>
                <span className="text-slate-200 font-semibold">{t.cast}: </span>
                {info.cast}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {savedProgress && savedProgress.position > 5 ? (
              <>
                <button
                  type="button"
                  tabIndex={0}
                  data-focusable="true"
                  data-auto-focus="true"
                  data-testid="btn-movie-resume"
                  onClick={() => handlePlay(true)}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-500 text-slate-950 font-extrabold text-sm"
                >
                  <Play className="w-4 h-4 fill-slate-950" />
                  <span>
                    {t.resumeFrom} {formatDurationSeconds(savedProgress.position)}
                  </span>
                </button>
                <button
                  type="button"
                  tabIndex={0}
                  data-focusable="true"
                  data-testid="btn-movie-play"
                  onClick={() => handlePlay(false)}
                  className="px-5 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-white font-bold text-sm"
                >
                  {t.play}
                </button>
              </>
            ) : (
              <button
                type="button"
                tabIndex={0}
                data-focusable="true"
                data-auto-focus="true"
                data-testid="btn-movie-play"
                onClick={() => handlePlay(false)}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-500 text-slate-950 font-extrabold text-sm"
              >
                <Play className="w-4 h-4 fill-slate-950" />
                <span>{t.play}</span>
              </button>
            )}

            <button
              type="button"
              data-focusable="true"
              onClick={() => toggleFavorite('vod', movie.stream_id)}
              className={`inline-flex items-center gap-2 px-4 py-3 rounded-2xl border text-sm font-bold ${
                isFav
                  ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                  : 'bg-white/5 border-white/10 text-slate-200'
              }`}
            >
              <Heart className={`w-4 h-4 ${isFav ? 'fill-rose-400' : ''}`} />
              <span>{isFav ? t.removeFromFav : t.addToFav}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
