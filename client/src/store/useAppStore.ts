import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type {
  AppError,
  AspectRatioMode,
  DeviceAccessState,
  Language,
  LiveCategory,
  LiveStream,
  MultiScreenSlot,
  PlaybackMode,
  PlayerMediaRequest,
  ProfileFavorites,
  ScreenId,
  SeriesCategory,
  SeriesItem,
  ShortEpgItem,
  ToastMessage,
  UserProfile,
  VodCategory,
  VodStream,
  WatchProgressEntry,
} from '../types/iptv';
import {
  extractSubscriptionHost,
  getOrCreateDeviceId,
  resolveDeviceApiBase,
  sanitizePlaylistLabel,
  sendDeviceHeartbeat,
} from '../services/device';
import {
  authenticateXtream,
  fetchLiveCategories,
  fetchLiveStreams,
  fetchM3uPlaylist,
  fetchSeries,
  fetchSeriesCategories,
  fetchShortEpg,
  fetchVodCategories,
  fetchVodStreams,
} from '../services/api';
import {
  clearAllCatalogCache,
  clearProfileCache,
  loadCatalogCache,
  loadCategoriesCache,
  saveCatalogCache,
  saveCategoriesCache,
  shouldAutoSyncCatalog,
} from '../services/cache';
import { categoryItemLru } from '../services/categoryLru';
import {
  classifyXtreamError,
  cleanCredential,
  isSubscriptionExpired,
  isXtreamAuthFailed,
  isXtreamAuthSuccess,
  projectLiveStream,
  projectSeriesItem,
  projectVodStream,
  resolveSessionServerUrl,
  sanitizeM3uUrl,
  sanitizeServerUrl,
  sortRecentlyAdded,
} from '../utils/xtream';
import { isDirectStandaloneApp, isLowMemoryTvMode } from '../utils/platform';
import { parseM3uPlaylist } from '../utils/m3uParser';

interface PersistedState {
  profiles: UserProfile[];
  activeProfileId: string | null;
  language: Language;
  playbackMode: PlaybackMode;
  useStreamProxy: boolean;
  customProxyBase: string;
  pairingServerUrl: string;
  defaultAspectRatio: AspectRatioMode;
  autoPlayNextEpisode: boolean;
  parentalPin: string | null;
  lockedCategoryIds: string[];
  favoritesByProfile: Record<string, ProfileFavorites>;
  watchProgressByProfile: Record<string, Record<string, WatchProgressEntry>>;
  liveHistoryByProfile: Record<string, number[]>;
  multiScreenLayout: 2 | 4;
  multiScreenSlots: MultiScreenSlot[];
}

export type SyncStage = 'live' | 'vod' | 'series' | 'm3u' | null;

interface RuntimeState {
  activeScreen: ScreenId;
  screenHistory: ScreenId[];
  liveCategories: LiveCategory[];
  liveStreams: LiveStream[];
  vodCategories: VodCategory[];
  vodStreams: VodStream[];
  seriesCategories: SeriesCategory[];
  series: SeriesItem[];
  epgByStreamId: Record<number, ShortEpgItem[]>;
  lastSyncedAt: number | null;
  isSyncing: boolean;
  syncStage: SyncStage;
  syncError: AppError | null;
  categoryLoading: boolean;
  loadedCategoryKey: string | null;
  playerRequest: PlayerMediaRequest | null;
  searchOpen: boolean;
  parentalUnlocked: boolean;
  toasts: ToastMessage[];
  deviceId: string;
  deviceAccess: DeviceAccessState;
}

interface StoreActions {
  setLanguage: (lang: Language) => void;
  setPlaybackMode: (mode: PlaybackMode) => void;
  setUseStreamProxy: (val: boolean) => void;
  setCustomProxyBase: (url: string) => void;
  setPairingServerUrl: (url: string) => void;
  setDefaultAspectRatio: (mode: AspectRatioMode) => void;
  setAutoPlayNextEpisode: (val: boolean) => void;
  setParentalPin: (pin: string | null) => void;
  setParentalUnlocked: (val: boolean) => void;
  toggleLockedCategory: (categoryId: string) => void;

  navigate: (screen: ScreenId) => void;
  goBack: () => void;

  loginXtreamProfile: (input: {
    name?: string;
    serverUrl: string;
    username: string;
    password: string;
  }) => Promise<{ ok: true } | { ok: false; error: AppError }>;
  loginM3uProfile: (input: {
    name?: string;
    m3uUrl: string;
  }) => Promise<{ ok: true } | { ok: false; error: AppError }>;
  switchProfile: (profileId: string) => Promise<void>;
  deleteProfile: (profileId: string) => Promise<void>;
  syncActiveProfile: (forceNetwork?: boolean) => Promise<void>;
  hydrateActiveProfile: () => Promise<void>;
  loadCategoryItems: (kind: 'live' | 'vod' | 'series', categoryId: string) => Promise<void>;

  toggleFavorite: (kind: keyof ProfileFavorites, id: number) => void;
  saveWatchProgress: (entry: WatchProgressEntry) => void;
  removeWatchProgress: (key: string) => void;
  addLiveHistory: (streamId: number) => void;
  loadChannelEpg: (streamId: number) => Promise<ShortEpgItem[]>;

  openPlayer: (req: PlayerMediaRequest) => void;
  closePlayer: () => void;

  setSearchOpen: (open: boolean) => void;
  setMultiScreenLayout: (layout: 2 | 4) => void;
  setMultiScreenSlot: (slotIndex: number, streamId: number | null) => void;

  addToast: (text: string, tone?: ToastMessage['tone']) => void;
  removeToast: (id: string) => void;

  exportSettingsJson: () => string;
  importSettingsJson: (raw: string) => boolean;
  clearAllCache: () => Promise<void>;
  checkDeviceAccess: (playlistLabelOverride?: string) => Promise<boolean>;
}

export type AppStore = PersistedState & RuntimeState & StoreActions;

const emptyFavorites = (): ProfileFavorites => ({ live: [], vod: [], series: [] });

let activeSyncToken = 0;
let activeCategoryToken = 0;
const memoryStateStorage = new Map<string, string>();

function evictInactiveStreamsForScreen(
  screen: ScreenId,
  profile: UserProfile | undefined,
): Partial<RuntimeState> {
  if (!isLowMemoryTvMode() || !profile || profile.type !== 'xtream') {
    return {};
  }
  if (screen === 'live') return { vodStreams: [], series: [] };
  if (screen === 'movies') return { liveStreams: [], series: [] };
  if (screen === 'series') return { liveStreams: [], vodStreams: [] };
  return { liveStreams: [], vodStreams: [], series: [] };
}

const safeStateStorage = {
  getItem: (name: string): string | null => {
    try {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(name);
      }
    } catch {
      // Restricted browser storage fallback
    }
    return memoryStateStorage.get(name) ?? null;
  },
  setItem: (name: string, value: string): void => {
    memoryStateStorage.set(name, value);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(name, value);
      }
    } catch {
      // Ignore quota/security errors on Smart TVs
    }
  },
  removeItem: (name: string): void => {
    memoryStateStorage.delete(name);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(name);
      }
    } catch {
      // ignore
    }
  },
};

function applyDocumentDirection(lang: Language) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }
}

export const useAppStore = create<AppStore>()(
  persist(
    (set, get) => ({
      profiles: [],
      activeProfileId: null,
      language: 'ar',
      playbackMode: isDirectStandaloneApp() ? 'direct' : 'smart',
      useStreamProxy: false,
      customProxyBase: '',
      pairingServerUrl: '',
      defaultAspectRatio: 'fit',
      autoPlayNextEpisode: true,
      parentalPin: null,
      lockedCategoryIds: [],
      favoritesByProfile: {},
      watchProgressByProfile: {},
      liveHistoryByProfile: {},
      multiScreenLayout: 2,
      multiScreenSlots: [
        { slotIndex: 0, streamId: null },
        { slotIndex: 1, streamId: null },
        { slotIndex: 2, streamId: null },
        { slotIndex: 3, streamId: null },
      ],

      activeScreen: 'onboarding',
      screenHistory: [],
      liveCategories: [],
      liveStreams: [],
      vodCategories: [],
      vodStreams: [],
      seriesCategories: [],
      series: [],
      epgByStreamId: {},
      lastSyncedAt: null,
      isSyncing: false,
      syncStage: null,
      syncError: null,
      categoryLoading: false,
      loadedCategoryKey: null,
      playerRequest: null,
      searchOpen: false,
      parentalUnlocked: false,
      toasts: [],
      deviceId: getOrCreateDeviceId(),
      deviceAccess: {
        allowed: true,
        status: 'active',
        expires_at: null,
        support_contact: '',
        checking: false,
      },

      setLanguage: (lang) => {
        applyDocumentDirection(lang);
        set({ language: lang });
      },

      setPlaybackMode: (mode) =>
        set({ playbackMode: mode, useStreamProxy: mode === 'proxy' }),
      setUseStreamProxy: (val) =>
        set({ useStreamProxy: val, playbackMode: val ? 'proxy' : 'direct' }),
      setCustomProxyBase: (url) => set({ customProxyBase: url }),
      setPairingServerUrl: (url) => set({ pairingServerUrl: url }),
      setDefaultAspectRatio: (mode) => set({ defaultAspectRatio: mode }),
      setAutoPlayNextEpisode: (val) => set({ autoPlayNextEpisode: val }),
      setParentalPin: (pin) => set({ parentalPin: pin, parentalUnlocked: false }),
      setParentalUnlocked: (val) => set({ parentalUnlocked: val }),

      toggleLockedCategory: (categoryId) =>
        set((state) => {
          const exists = state.lockedCategoryIds.includes(categoryId);
          return {
            lockedCategoryIds: exists
              ? state.lockedCategoryIds.filter((c) => c !== categoryId)
              : [...state.lockedCategoryIds, categoryId],
          };
        }),

      navigate: (screen) =>
        set((state) => {
          if (state.activeScreen === screen) return state;
          const nextHistory =
            state.activeScreen === 'onboarding'
              ? state.screenHistory
              : [...state.screenHistory.slice(-8), state.activeScreen];
          const activeProfile = state.profiles.find((p) => p.id === state.activeProfileId);
          return {
            activeScreen: screen,
            screenHistory: nextHistory,
            ...evictInactiveStreamsForScreen(screen, activeProfile),
          };
        }),

      goBack: () =>
        set((state) => {
          if (state.playerRequest) return { playerRequest: null };
          if (state.searchOpen) return { searchOpen: false };
          const activeProfile = state.profiles.find((p) => p.id === state.activeProfileId);
          if (state.screenHistory.length > 0) {
            const copy = [...state.screenHistory];
            const prev = copy.pop()!;
            return {
              activeScreen: prev,
              screenHistory: copy,
              ...evictInactiveStreamsForScreen(prev, activeProfile),
            };
          }
          if (state.activeScreen !== 'dashboard' && state.activeProfileId) {
            return {
              activeScreen: 'dashboard',
              ...evictInactiveStreamsForScreen('dashboard', activeProfile),
            };
          }
          return state;
        }),

      loginXtreamProfile: async ({ name, serverUrl, username, password }) => {
        set({ isSyncing: true, syncError: null });
        const proxyBase = get().customProxyBase;
        try {
          const cleanUrl = sanitizeServerUrl(serverUrl);
          const cleanUser = cleanCredential(username);
          const cleanPass = cleanCredential(password);
          const cleanName = cleanCredential(name || '');
          if (!cleanUser || !cleanPass) {
            const err: AppError = { code: 'INVALID_CREDENTIALS', message: 'Missing username or password' };
            set({ isSyncing: false, syncError: err });
            return { ok: false, error: err };
          }

          const auth = await authenticateXtream(cleanUrl, cleanUser, cleanPass, proxyBase);
          if (!auth || typeof auth !== 'object' || !auth.user_info) {
            const err: AppError = { code: 'INVALID_JSON', message: 'Missing user_info in Xtream response' };
            set({ isSyncing: false, syncError: err });
            return { ok: false, error: err };
          }
          if (isXtreamAuthFailed(auth.user_info) || isSubscriptionExpired(auth.user_info)) {
            const authErr = classifyXtreamError(null, auth.user_info);
            set({ isSyncing: false, syncError: authErr });
            return { ok: false, error: authErr };
          }
          if (!isXtreamAuthSuccess(auth.user_info)) {
            const err: AppError = { code: 'INVALID_JSON', message: 'Invalid Xtream auth payload' };
            set({ isSyncing: false, syncError: err });
            return { ok: false, error: err };
          }

          const effectiveUrl = resolveSessionServerUrl(
            auth.resolvedServerUrl || cleanUrl,
            auth.server_info,
          );

          const existing = get().profiles.find(
            (p) =>
              p.type === 'xtream' &&
              p.username === cleanUser &&
              (p.serverUrl === effectiveUrl || p.serverUrl === cleanUrl),
          );
          const id = existing?.id || `xt-${Date.now().toString(36)}`;
          const customLabel = sanitizePlaylistLabel(cleanName);
          const profile: UserProfile = {
            id,
            name: cleanName || cleanUser,
            ...(customLabel ? { customLabel } : {}),
            type: 'xtream',
            serverUrl: effectiveUrl,
            username: cleanUser,
            password: cleanPass,
            userInfo: auth.user_info,
            serverInfo: auth.server_info,
            createdAt: existing?.createdAt || Date.now(),
          };

          set((state) => ({
            profiles: existing
              ? state.profiles.map((p) => (p.id === id ? profile : p))
              : [...state.profiles, profile],
            activeProfileId: id,
            activeScreen: 'dashboard',
            screenHistory: [],
            isSyncing: false,
            syncError: null,
            liveCategories: existing ? state.liveCategories : [],
            liveStreams: existing ? state.liveStreams : [],
            vodCategories: existing ? state.vodCategories : [],
            vodStreams: existing ? state.vodStreams : [],
            seriesCategories: existing ? state.seriesCategories : [],
            series: existing ? state.series : [],
          }));

          // Hydrate cached items immediately and only auto-sync if missing or >= 24h old
          if (existing) {
            await get().hydrateActiveProfile();
          }
          void get().syncActiveProfile(false);
          void get().checkDeviceAccess(customLabel);
          return { ok: true };
        } catch (err) {
          const classified = classifyXtreamError(err);
          set({ isSyncing: false, syncError: classified });
          return { ok: false, error: classified };
        }
      },

      loginM3uProfile: async ({ name, m3uUrl }) => {
        set({ isSyncing: true, syncError: null });
        const proxyBase = get().customProxyBase;
        try {
          const cleanUrl = sanitizeM3uUrl(m3uUrl);
          const rawM3u = await fetchM3uPlaylist(cleanUrl, proxyBase);
          const parsed = parseM3uPlaylist(rawM3u);

          const id = `m3u-${Date.now().toString(36)}`;
          const now = Date.now();
          const cleanName = cleanCredential(name || '');
          const customLabel = sanitizePlaylistLabel(cleanName);
          const profile: UserProfile = {
            id,
            name: cleanName || 'M3U Playlist',
            ...(customLabel ? { customLabel } : {}),
            type: 'm3u',
            m3uUrl: cleanUrl,
            createdAt: now,
            lastSyncedAt: now,
          };

          await saveCatalogCache({
            profileId: id,
            syncedAt: now,
            liveCategories: parsed.categories,
            liveStreams: parsed.streams,
            vodCategories: [],
            vodStreams: [],
            seriesCategories: [],
            series: [],
          });

          set((state) => ({
            profiles: [...state.profiles, profile],
            activeProfileId: id,
            activeScreen: 'dashboard',
            screenHistory: [],
            liveCategories: parsed.categories,
            liveStreams: parsed.streams,
            vodCategories: [],
            vodStreams: [],
            seriesCategories: [],
            series: [],
            lastSyncedAt: now,
            isSyncing: false,
            syncError: null,
          }));

          void get().checkDeviceAccess(customLabel);
          return { ok: true };
        } catch (err) {
          const classified = classifyXtreamError(err);
          set({ isSyncing: false, syncError: classified });
          return { ok: false, error: classified };
        }
      },

      switchProfile: async (profileId) => {
        const target = get().profiles.find((p) => p.id === profileId);
        if (!target) return;
        categoryItemLru.clear();
        set({
          activeProfileId: profileId,
          activeScreen: 'dashboard',
          screenHistory: [],
          liveStreams: [],
          vodStreams: [],
          series: [],
          epgByStreamId: {},
          loadedCategoryKey: null,
          categoryLoading: false,
          syncError: null,
        });
        await get().hydrateActiveProfile();
        void get().syncActiveProfile(false);
      },

      deleteProfile: async (profileId) => {
        categoryItemLru.clearPrefix(`${profileId}:`);
        await clearProfileCache(profileId);
        set((state) => {
          const nextProfiles = state.profiles.filter((p) => p.id !== profileId);
          const nextActive =
            state.activeProfileId === profileId ? nextProfiles[0]?.id ?? null : state.activeProfileId;
          return {
            profiles: nextProfiles,
            activeProfileId: nextActive,
            activeScreen: nextActive ? state.activeScreen : 'onboarding',
            liveCategories: nextActive ? state.liveCategories : [],
            liveStreams: nextActive ? state.liveStreams : [],
            vodCategories: nextActive ? state.vodCategories : [],
            vodStreams: nextActive ? state.vodStreams : [],
            seriesCategories: nextActive ? state.seriesCategories : [],
            series: nextActive ? state.series : [],
          };
        });
        if (get().activeProfileId) {
          await get().hydrateActiveProfile();
        }
      },

      hydrateActiveProfile: async () => {
        const { activeProfileId, profiles } = get();
        applyDocumentDirection(get().language);
        const resolvedId = activeProfileId || profiles[0]?.id || null;
        if (!resolvedId) {
          set({ activeScreen: 'onboarding' });
          return;
        }
        if (resolvedId !== activeProfileId) {
          set({ activeProfileId: resolvedId });
        }
        if (get().activeScreen === 'onboarding') {
          set({ activeScreen: 'dashboard' });
        }

        const profile = profiles.find((p) => p.id === resolvedId);
        if (isLowMemoryTvMode() && profile?.type === 'xtream') {
          const catsCached = loadCategoriesCache(resolvedId);
          if (catsCached) {
            set({
              liveCategories: catsCached.liveCategories,
              vodCategories: catsCached.vodCategories,
              seriesCategories: catsCached.seriesCategories,
              liveStreams: [],
              vodStreams: [],
              series: [],
              lastSyncedAt: catsCached.syncedAt,
              activeScreen: get().activeScreen === 'onboarding' ? 'dashboard' : get().activeScreen,
            });
          } else {
            set({
              liveStreams: [],
              vodStreams: [],
              series: [],
              activeScreen: get().activeScreen === 'onboarding' ? 'dashboard' : get().activeScreen,
            });
          }
          return;
        }

        const cached = await loadCatalogCache(resolvedId);
        if (cached) {
          set({
            liveCategories: cached.liveCategories,
            liveStreams: cached.liveStreams,
            vodCategories: cached.vodCategories,
            vodStreams: sortRecentlyAdded(cached.vodStreams),
            seriesCategories: cached.seriesCategories,
            series: sortRecentlyAdded(cached.series),
            lastSyncedAt: cached.syncedAt,
            activeScreen: get().activeScreen === 'onboarding' ? 'dashboard' : get().activeScreen,
          });
        } else {
          set({
            activeScreen: get().activeScreen === 'onboarding' ? 'dashboard' : get().activeScreen,
          });
        }
      },

      loadCategoryItems: async (kind, categoryId) => {
        const { activeProfileId, profiles, customProxyBase } = get();
        const profile = profiles.find((p) => p.id === activeProfileId);
        if (
          !profile ||
          profile.type !== 'xtream' ||
          !profile.serverUrl ||
          !profile.username ||
          !profile.password ||
          !categoryId
        ) {
          return;
        }

        const lruKey = `${profile.id}:${kind}:${categoryId}`;
        const cached = categoryItemLru.get(lruKey);
        if (cached) {
          if (kind === 'live') {
            set({
              liveStreams: cached as LiveStream[],
              loadedCategoryKey: lruKey,
              categoryLoading: false,
            });
          } else if (kind === 'vod') {
            set({
              vodStreams: cached as VodStream[],
              loadedCategoryKey: lruKey,
              categoryLoading: false,
            });
          } else {
            set({
              series: cached as SeriesItem[],
              loadedCategoryKey: lruKey,
              categoryLoading: false,
            });
          }
          return;
        }

        const token = ++activeCategoryToken;
        set({ categoryLoading: true });
        try {
          if (kind === 'live') {
            const raw = await fetchLiveStreams(
              profile.serverUrl,
              profile.username,
              profile.password,
              customProxyBase,
              categoryId,
            );
            if (token !== activeCategoryToken || get().activeProfileId !== profile.id) return;
            const projected = (Array.isArray(raw) ? raw : []).map(projectLiveStream);
            categoryItemLru.set(lruKey, projected);
            set({ liveStreams: projected, loadedCategoryKey: lruKey, categoryLoading: false });
            return;
          }

          if (kind === 'vod') {
            const raw = await fetchVodStreams(
              profile.serverUrl,
              profile.username,
              profile.password,
              customProxyBase,
              categoryId,
            );
            if (token !== activeCategoryToken || get().activeProfileId !== profile.id) return;
            const projected = sortRecentlyAdded((Array.isArray(raw) ? raw : []).map(projectVodStream));
            categoryItemLru.set(lruKey, projected);
            set({ vodStreams: projected, loadedCategoryKey: lruKey, categoryLoading: false });
            return;
          }

          const raw = await fetchSeries(
            profile.serverUrl,
            profile.username,
            profile.password,
            customProxyBase,
            categoryId,
          );
          if (token !== activeCategoryToken || get().activeProfileId !== profile.id) return;
          const projected = sortRecentlyAdded((Array.isArray(raw) ? raw : []).map(projectSeriesItem));
          categoryItemLru.set(lruKey, projected);
          set({ series: projected, loadedCategoryKey: lruKey, categoryLoading: false });
        } catch {
          if (token === activeCategoryToken) {
            set({ categoryLoading: false });
          }
        }
      },

      syncActiveProfile: async (forceNetwork = false) => {
        const { activeProfileId, profiles, customProxyBase } = get();
        const profile = profiles.find((p) => p.id === activeProfileId);
        if (!profile) return;

        // Memory-safe LG webOS mode for Xtream accounts: categories ONLY (never bulk-download 50k+ items)
        if (isLowMemoryTvMode() && profile.type === 'xtream') {
          if (!forceNetwork) {
            const catsCached = loadCategoriesCache(profile.id);
            const hasCats = Boolean(
              catsCached &&
                (catsCached.liveCategories.length > 0 ||
                  catsCached.vodCategories.length > 0 ||
                  catsCached.seriesCategories.length > 0),
            );
            if (catsCached) {
              set({
                liveCategories: catsCached.liveCategories,
                vodCategories: catsCached.vodCategories,
                seriesCategories: catsCached.seriesCategories,
                lastSyncedAt: catsCached.syncedAt,
              });
            }
            if (!shouldAutoSyncCatalog(catsCached?.syncedAt, hasCats)) {
              return;
            }
          }

          if (!profile.serverUrl || !profile.username || !profile.password) {
            return;
          }

          const syncToken = ++activeSyncToken;
          set({ isSyncing: true, syncStage: 'live', syncError: null });
          try {
            const [liveCats, vodCats, seriesCats, auth] = await Promise.all([
              fetchLiveCategories(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => []),
              fetchVodCategories(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => []),
              fetchSeriesCategories(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => []),
              authenticateXtream(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => null),
            ]);
            if (syncToken !== activeSyncToken) return;

            const now = Date.now();
            const safeLiveCats = Array.isArray(liveCats) ? liveCats : [];
            const safeVodCats = Array.isArray(vodCats) ? vodCats : [];
            const safeSeriesCats = Array.isArray(seriesCats) ? seriesCats : [];

            await clearProfileCache(profile.id);
            saveCategoriesCache({
              profileId: profile.id,
              syncedAt: now,
              liveCategories: safeLiveCats,
              vodCategories: safeVodCats,
              seriesCategories: safeSeriesCats,
            });
            categoryItemLru.clearPrefix(`${profile.id}:`);

            if (syncToken !== activeSyncToken) return;
            set((state) => ({
              liveCategories: safeLiveCats,
              vodCategories: safeVodCats,
              seriesCategories: safeSeriesCats,
              liveStreams: [],
              vodStreams: [],
              series: [],
              loadedCategoryKey: null,
              lastSyncedAt: now,
              isSyncing: false,
              syncStage: null,
              syncError: null,
              profiles: state.profiles.map((p) =>
                p.id === profile.id
                  ? {
                      ...p,
                      userInfo: auth?.user_info ?? p.userInfo,
                      serverInfo: auth?.server_info ?? p.serverInfo,
                      lastSyncedAt: now,
                    }
                  : p,
              ),
            }));
          } catch (err) {
            if (syncToken !== activeSyncToken) return;
            set({ isSyncing: false, syncStage: null, syncError: classifyXtreamError(err) });
          }
          return;
        }

        if (!forceNetwork) {
          const cached = await loadCatalogCache(profile.id);
          const hasData = Boolean(
            cached &&
              (cached.liveStreams.length > 0 ||
                cached.vodStreams.length > 0 ||
                cached.series.length > 0),
          );
          if (cached) {
            set({
              liveCategories: cached.liveCategories,
              liveStreams: cached.liveStreams,
              vodCategories: cached.vodCategories,
              vodStreams: sortRecentlyAdded(cached.vodStreams),
              seriesCategories: cached.seriesCategories,
              series: sortRecentlyAdded(cached.series),
              lastSyncedAt: cached.syncedAt,
            });
          }
          if (!shouldAutoSyncCatalog(cached?.syncedAt, hasData)) {
            return;
          }
        }

        const syncToken = ++activeSyncToken;
        set({ isSyncing: true, syncStage: profile.type === 'm3u' ? 'm3u' : 'live', syncError: null });
        try {
          if (profile.type === 'm3u' && profile.m3uUrl) {
            const rawM3u = await fetchM3uPlaylist(profile.m3uUrl, customProxyBase);
            if (syncToken !== activeSyncToken) return;
            const parsed = parseM3uPlaylist(rawM3u);
            const now = Date.now();
            await saveCatalogCache({
              profileId: profile.id,
              syncedAt: now,
              liveCategories: parsed.categories,
              liveStreams: parsed.streams,
              vodCategories: [],
              vodStreams: [],
              seriesCategories: [],
              series: [],
            });
            if (syncToken !== activeSyncToken) return;
            set((state) => ({
              liveCategories: parsed.categories,
              liveStreams: parsed.streams,
              lastSyncedAt: now,
              isSyncing: false,
              syncStage: null,
              profiles: state.profiles.map((p) =>
                p.id === profile.id ? { ...p, lastSyncedAt: now } : p,
              ),
            }));
            return;
          }

          if (!profile.serverUrl || !profile.username || !profile.password) {
            set({ isSyncing: false, syncStage: null });
            return;
          }

          // Stage 1: Live TV
          set({ syncStage: 'live' });
          const [liveCats, liveChans] = await Promise.all([
            fetchLiveCategories(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => []),
            fetchLiveStreams(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => []),
          ]);
          if (syncToken !== activeSyncToken) return;
          const safeLiveCats = Array.isArray(liveCats) ? liveCats : [];
          const safeLive = (Array.isArray(liveChans) ? liveChans : []).map(projectLiveStream);
          set({ liveCategories: safeLiveCats, liveStreams: safeLive });

          // Stage 2: VOD Movies
          set({ syncStage: 'vod' });
          const [vodCats, vodItems] = await Promise.all([
            fetchVodCategories(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => []),
            fetchVodStreams(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => []),
          ]);
          if (syncToken !== activeSyncToken) return;
          const safeVodCats = Array.isArray(vodCats) ? vodCats : [];
          const safeVod = sortRecentlyAdded(
            (Array.isArray(vodItems) ? vodItems : []).map(projectVodStream),
          );
          set({ vodCategories: safeVodCats, vodStreams: safeVod });

          // Stage 3: Series + silent auth refresh
          set({ syncStage: 'series' });
          const [seriesCats, seriesItems, auth] = await Promise.all([
            fetchSeriesCategories(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => []),
            fetchSeries(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => []),
            authenticateXtream(profile.serverUrl, profile.username, profile.password, customProxyBase).catch(() => null),
          ]);
          if (syncToken !== activeSyncToken) return;

          const now = Date.now();
          const safeSeriesCats = Array.isArray(seriesCats) ? seriesCats : [];
          const safeSeries = sortRecentlyAdded(
            (Array.isArray(seriesItems) ? seriesItems : []).map(projectSeriesItem),
          );

          await saveCatalogCache({
            profileId: profile.id,
            syncedAt: now,
            liveCategories: safeLiveCats,
            liveStreams: safeLive,
            vodCategories: safeVodCats,
            vodStreams: safeVod,
            seriesCategories: safeSeriesCats,
            series: safeSeries,
          });
          if (syncToken !== activeSyncToken) return;

          set((state) => ({
            seriesCategories: safeSeriesCats,
            series: safeSeries,
            lastSyncedAt: now,
            isSyncing: false,
            syncStage: null,
            syncError: null,
            profiles: state.profiles.map((p) =>
              p.id === profile.id
                ? {
                    ...p,
                    userInfo: auth?.user_info ?? p.userInfo,
                    serverInfo: auth?.server_info ?? p.serverInfo,
                    lastSyncedAt: now,
                  }
                : p,
            ),
          }));
        } catch (err) {
          if (syncToken !== activeSyncToken) return;
          set({ isSyncing: false, syncStage: null, syncError: classifyXtreamError(err) });
        }
      },

      toggleFavorite: (kind, id) =>
        set((state) => {
          const pid = state.activeProfileId;
          if (!pid) return state;
          const current = state.favoritesByProfile[pid] ?? emptyFavorites();
          const list = current[kind];
          const exists = list.includes(id);
          const nextList = exists ? list.filter((x) => x !== id) : [id, ...list];
          return {
            favoritesByProfile: {
              ...state.favoritesByProfile,
              [pid]: { ...current, [kind]: nextList },
            },
          };
        }),

      saveWatchProgress: (entry) =>
        set((state) => {
          const pid = state.activeProfileId;
          if (!pid) return state;
          const existingMap = state.watchProgressByProfile[pid] ?? {};
          return {
            watchProgressByProfile: {
              ...state.watchProgressByProfile,
              [pid]: {
                ...existingMap,
                [entry.key]: entry,
              },
            },
          };
        }),

      removeWatchProgress: (key) =>
        set((state) => {
          const pid = state.activeProfileId;
          if (!pid) return state;
          const existingMap = state.watchProgressByProfile[pid];
          if (!existingMap || !(key in existingMap)) return state;
          const nextMap = { ...existingMap };
          delete nextMap[key];
          return {
            watchProgressByProfile: {
              ...state.watchProgressByProfile,
              [pid]: nextMap,
            },
          };
        }),

      addLiveHistory: (streamId) =>
        set((state) => {
          const pid = state.activeProfileId;
          if (!pid) return state;
          const prev = state.liveHistoryByProfile[pid] ?? [];
          const next = [streamId, ...prev.filter((x) => x !== streamId)].slice(0, 40);
          return {
            liveHistoryByProfile: {
              ...state.liveHistoryByProfile,
              [pid]: next,
            },
          };
        }),

      loadChannelEpg: async (streamId) => {
        const { activeProfileId, profiles, epgByStreamId, customProxyBase } = get();
        if (epgByStreamId[streamId]) return epgByStreamId[streamId];
        const profile = profiles.find((p) => p.id === activeProfileId);
        if (!profile || profile.type !== 'xtream' || !profile.serverUrl || !profile.username || !profile.password) {
          return [];
        }
        try {
          const listings = await fetchShortEpg(
            profile.serverUrl,
            profile.username,
            profile.password,
            streamId,
            customProxyBase,
          );
          set((state) => ({
            epgByStreamId: {
              ...state.epgByStreamId,
              [streamId]: listings,
            },
          }));
          return listings;
        } catch {
          return [];
        }
      },

      openPlayer: (req) => {
        if (req.mediaType === 'live' && req.liveStreamId) {
          get().addLiveHistory(req.liveStreamId);
        }
        set({ playerRequest: req });
        void get().checkDeviceAccess();
      },

      closePlayer: () => {
        set({ playerRequest: null });
        void get().checkDeviceAccess();
      },

      setSearchOpen: (open) => set({ searchOpen: open }),

      setMultiScreenLayout: (layout) => set({ multiScreenLayout: layout }),

      setMultiScreenSlot: (slotIndex, streamId) =>
        set((state) => ({
          multiScreenSlots: state.multiScreenSlots.map((s) =>
            s.slotIndex === slotIndex ? { ...s, streamId } : s,
          ),
        })),

      addToast: (text, tone = 'info') => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        set((state) => ({ toasts: [...state.toasts.slice(-3), { id, text, tone }] }));
        setTimeout(() => {
          get().removeToast(id);
        }, 4200);
      },

      removeToast: (id) =>
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),

      exportSettingsJson: () => {
        const s = get();
        return JSON.stringify(
          {
            version: 1,
            language: s.language,
            playbackMode: s.playbackMode,
            useStreamProxy: s.useStreamProxy,
            customProxyBase: s.customProxyBase,
            pairingServerUrl: s.pairingServerUrl,
            defaultAspectRatio: s.defaultAspectRatio,
            autoPlayNextEpisode: s.autoPlayNextEpisode,
            lockedCategoryIds: s.lockedCategoryIds,
            favoritesByProfile: s.favoritesByProfile,
            watchProgressByProfile: s.watchProgressByProfile,
          },
          null,
          2,
        );
      },

      importSettingsJson: (raw) => {
        try {
          const data = JSON.parse(raw);
          if (!data || typeof data !== 'object') return false;
          if (data.language === 'ar' || data.language === 'en') {
            applyDocumentDirection(data.language);
          }
          set((state) => ({
            language: data.language === 'ar' || data.language === 'en' ? data.language : state.language,
            playbackMode:
              data.playbackMode === 'smart' ||
              data.playbackMode === 'proxy' ||
              data.playbackMode === 'direct'
                ? data.playbackMode
                : typeof data.useStreamProxy === 'boolean'
                  ? data.useStreamProxy
                    ? 'proxy'
                    : 'direct'
                  : state.playbackMode,
            useStreamProxy:
              typeof data.useStreamProxy === 'boolean' ? data.useStreamProxy : state.useStreamProxy,
            customProxyBase:
              typeof data.customProxyBase === 'string' ? data.customProxyBase : state.customProxyBase,
            pairingServerUrl:
              typeof data.pairingServerUrl === 'string'
                ? data.pairingServerUrl
                : state.pairingServerUrl,
            defaultAspectRatio:
              data.defaultAspectRatio === 'fit' ||
              data.defaultAspectRatio === 'fill' ||
              data.defaultAspectRatio === '16:9'
                ? data.defaultAspectRatio
                : state.defaultAspectRatio,
            autoPlayNextEpisode:
              typeof data.autoPlayNextEpisode === 'boolean'
                ? data.autoPlayNextEpisode
                : state.autoPlayNextEpisode,
            lockedCategoryIds: Array.isArray(data.lockedCategoryIds)
              ? data.lockedCategoryIds
              : state.lockedCategoryIds,
            favoritesByProfile:
              data.favoritesByProfile && typeof data.favoritesByProfile === 'object'
                ? data.favoritesByProfile
                : state.favoritesByProfile,
            watchProgressByProfile:
              data.watchProgressByProfile && typeof data.watchProgressByProfile === 'object'
                ? data.watchProgressByProfile
                : state.watchProgressByProfile,
          }));
          return true;
        } catch {
          return false;
        }
      },

      clearAllCache: async () => {
        categoryItemLru.clear();
        await clearAllCatalogCache();
        set({ epgByStreamId: {}, lastSyncedAt: null, loadedCategoryKey: null });
      },

      checkDeviceAccess: async (playlistLabelOverride) => {
        const state = get();
        const activeProfile = state.profiles.find((p) => p.id === state.activeProfileId);
        const label = sanitizePlaylistLabel(
          playlistLabelOverride !== undefined ? playlistLabelOverride : activeProfile?.customLabel,
        );
        const apiBase = resolveDeviceApiBase(state.pairingServerUrl, state.customProxyBase);
        const subscriptionHost =
          activeProfile?.type === 'xtream'
            ? extractSubscriptionHost(activeProfile.serverUrl)
            : null;
        const subscriptionUser =
          activeProfile?.type === 'xtream' ? activeProfile.username || null : null;
        const playlistName = activeProfile?.name || activeProfile?.customLabel || null;

        set((prev) => ({
          deviceAccess: { ...prev.deviceAccess, checking: true },
        }));

        const result = await sendDeviceHeartbeat({
          deviceId: state.deviceId,
          playlistLabel: label,
          subscriptionHost,
          subscriptionUser,
          playlistName,
          isPlaying: Boolean(state.playerRequest),
          clearSubscription: !activeProfile,
          apiBase,
        });

        if (result.kicked) {
          const isExclusiveTransfer = result.kick_reason === 'exclusive_transfer';
          const kickedText = isExclusiveTransfer
            ? state.language === 'ar'
              ? 'تم نقل التشغيل إجبارياً إلى جهاز آخر من لوحة التحكم'
              : 'Playback was forcibly transferred to another device from the Control Room.'
            : state.language === 'ar'
              ? 'تم تسجيل خروج هذا الجهاز من قِبل الإدارة. يرجى إعادة تسجيل الدخول.'
              : 'This device was signed out by the administrator. Please sign in again.';
          set((prev) => ({
            playerRequest: null,
            activeProfileId: null,
            activeScreen: 'onboarding',
            screenHistory: [],
            liveCategories: [],
            liveStreams: [],
            vodCategories: [],
            vodStreams: [],
            seriesCategories: [],
            series: [],
            loadedCategoryKey: null,
            deviceAccess: {
              allowed: result.allowed,
              status: result.status,
              expires_at: result.expires_at,
              support_contact: result.support_contact || prev.deviceAccess.support_contact,
              checking: false,
            },
          }));
          get().addToast(kickedText, 'warning');
          return false;
        }

        set((prev) => ({
          ...(result.allowed ? {} : { playerRequest: null }),
          deviceAccess: {
            allowed: result.allowed,
            status: result.status,
            expires_at: result.expires_at,
            support_contact: result.support_contact || prev.deviceAccess.support_contact,
            checking: false,
          },
        }));

        return result.allowed;
      },
    }),
    {
      name: 'nova-stream-store-v1',
      storage: createJSONStorage(() => safeStateStorage),
      partialize: (state): PersistedState => ({
        profiles: state.profiles,
        activeProfileId: state.activeProfileId,
        language: state.language,
        playbackMode: state.playbackMode,
        useStreamProxy: state.useStreamProxy,
        customProxyBase: state.customProxyBase,
        pairingServerUrl: state.pairingServerUrl,
        defaultAspectRatio: state.defaultAspectRatio,
        autoPlayNextEpisode: state.autoPlayNextEpisode,
        parentalPin: state.parentalPin,
        lockedCategoryIds: state.lockedCategoryIds,
        favoritesByProfile: state.favoritesByProfile,
        watchProgressByProfile: state.watchProgressByProfile,
        liveHistoryByProfile: state.liveHistoryByProfile,
        multiScreenLayout: state.multiScreenLayout,
        multiScreenSlots: state.multiScreenSlots,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        applyDocumentDirection(state.language);
        const resolvedId = state.activeProfileId || state.profiles[0]?.id || null;
        if (resolvedId) {
          state.activeProfileId = resolvedId;
          state.activeScreen = 'dashboard';
        } else {
          state.activeScreen = 'onboarding';
        }
      },
    },
  ),
);
