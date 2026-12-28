export type Language = 'ar' | 'en';
export type PlaylistType = 'xtream' | 'm3u';
export type AspectRatioMode = 'fit' | 'fill' | '16:9';
export type PlaybackMode = 'smart' | 'proxy' | 'direct';
export type StreamRoute = 'direct' | 'proxy';
export type ScreenId =
  | 'onboarding'
  | 'dashboard'
  | 'live'
  | 'movies'
  | 'series'
  | 'favorites'
  | 'recent'
  | 'multiscreen'
  | 'settings';

export interface XtreamUserInfo {
  username: string;
  password?: string;
  message?: string;
  auth: number | string | boolean;
  status: string;
  exp_date: string | null;
  is_trial?: string;
  active_cons?: string;
  created_at?: string;
  max_connections?: string;
  allowed_output_formats?: string[];
}

export interface XtreamServerInfo {
  url: string;
  port?: string;
  https_port?: string;
  server_protocol?: string;
  timezone?: string;
  timestamp_now?: number;
  time_now?: string;
}

export interface XtreamAuthResponse {
  user_info: XtreamUserInfo;
  server_info?: XtreamServerInfo;
  resolvedServerUrl?: string;
}

export interface UserProfile {
  id: string;
  name: string;
  customLabel?: string;
  type: PlaylistType;
  serverUrl?: string;
  username?: string;
  password?: string;
  m3uUrl?: string;
  userInfo?: XtreamUserInfo;
  serverInfo?: XtreamServerInfo;
  createdAt: number;
  lastSyncedAt?: number;
}

export interface DeviceAccessState {
  allowed: boolean;
  status: 'active' | 'blocked' | 'pending';
  expires_at: string | null;
  support_contact: string;
  checking: boolean;
}

export interface LiveCategory {
  category_id: string;
  category_name: string;
  parent_id?: number;
}

export interface LiveStream {
  num?: number;
  name: string;
  stream_type?: string;
  stream_id: number;
  stream_icon?: string;
  epg_channel_id?: string;
  added?: string;
  category_id: string;
  direct_source?: string;
}

export interface VodCategory {
  category_id: string;
  category_name: string;
  parent_id?: number;
}

export interface VodStream {
  num?: number;
  name: string;
  stream_type?: string;
  stream_id: number;
  stream_icon?: string;
  rating?: string | number;
  rating_5based?: number;
  added?: string;
  category_id: string;
  container_extension?: string;
  direct_source?: string;
}

export interface VodInfoResponse {
  info?: {
    movie_image?: string;
    backdrop_path?: string[];
    name?: string;
    o_name?: string;
    plot?: string;
    cast?: string;
    director?: string;
    genre?: string;
    releasedate?: string;
    duration_secs?: number;
    duration?: string;
    rating?: string | number;
  };
  movie_data?: {
    stream_id: number;
    name: string;
    added?: string;
    category_id?: string;
    container_extension?: string;
  };
}

export interface SeriesCategory {
  category_id: string;
  category_name: string;
  parent_id?: number;
}

export interface SeriesItem {
  num?: number;
  name: string;
  series_id: number;
  cover?: string;
  plot?: string;
  cast?: string;
  director?: string;
  genre?: string;
  releaseDate?: string;
  last_modified?: string;
  added?: string;
  rating?: string | number;
  backdrop_path?: string[];
  category_id: string;
}

export interface SeriesEpisode {
  id: string;
  episode_num: number;
  title: string;
  container_extension: string;
  info?: {
    movie_image?: string;
    plot?: string;
    duration_secs?: number;
    duration?: string;
    rating?: string | number;
  };
  added?: string;
  season?: number;
}

export interface SeriesInfoResponse {
  seasons?: Array<{
    season_number: number;
    name?: string;
    episode_count?: number;
  }>;
  info?: SeriesItem;
  episodes?: Record<string, SeriesEpisode[]>;
}

export interface ShortEpgItem {
  id: string;
  epg_id?: string;
  title: string;
  lang?: string;
  start: string;
  end: string;
  description?: string;
  channel_id?: string;
  start_timestamp: string;
  stop_timestamp: string;
}

export interface ProfileFavorites {
  live: number[];
  vod: number[];
  series: number[];
}

export interface WatchProgressEntry {
  key: string; // e.g., `vod:2003` or `series:3002:s1:e2`
  mediaType: 'vod' | 'episode';
  itemId: string;
  title: string;
  subtitle?: string;
  poster?: string;
  streamUrl: string;
  position: number;
  duration: number;
  updatedAt: number;
  seriesId?: number;
  seasonNum?: string;
  episodeNum?: number;
  containerExtension?: string;
}

export interface PlayerMediaRequest {
  mediaType: 'live' | 'vod' | 'episode';
  id: string;
  title: string;
  subtitle?: string;
  poster?: string;
  rawUrl: string;
  fallbackTsUrl?: string;
  resumePosition?: number;
  liveStreamId?: number;
  seriesId?: number;
  seasonNum?: string;
  episodeNum?: number;
  nextEpisode?: {
    id: string;
    title: string;
    rawUrl: string;
    episodeNum: number;
    seasonNum: string;
    poster?: string;
    containerExtension?: string;
  };
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export type AppErrorCode =
  | 'INVALID_URL'
  | 'INVALID_CREDENTIALS'
  | 'PROVIDER_BLOCKED'
  | 'UNAUTHORIZED'
  | 'EXPIRED'
  | 'UNREACHABLE'
  | 'TIMEOUT'
  | 'INVALID_JSON'
  | 'UNKNOWN';

export interface AppError {
  code: AppErrorCode;
  message: string;
  upstreamStatus?: number;
}

export interface MultiScreenSlot {
  slotIndex: number;
  streamId: number | null;
}
