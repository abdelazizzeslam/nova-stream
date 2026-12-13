import React, { useEffect, useState } from 'react';
import { useAppStore } from './store/useAppStore';
import { useSpatialNavigation } from './hooks/useSpatialNavigation';
import { ErrorBoundary } from './components/Common/ErrorBoundary';
import { ToastContainer } from './components/Common/ToastContainer';
import { AppShell } from './components/Layout/AppShell';
import { OnboardingScreen } from './components/Onboarding/OnboardingScreen';
import { PairSubmitPage } from './components/Onboarding/PairSubmitPage';
import { DashboardScreen } from './components/Dashboard/DashboardScreen';
import { LiveTvScreen } from './components/LiveTV/LiveTvScreen';
import { MoviesScreen } from './components/VOD/MoviesScreen';
import { SeriesScreen } from './components/Series/SeriesScreen';
import { RecentlyAddedScreen } from './components/RecentlyAdded/RecentlyAddedScreen';
import { MultiScreenView } from './components/MultiScreen/MultiScreenView';
import { SettingsScreen } from './components/Settings/SettingsScreen';
import { GlobalSearchModal } from './components/Search/GlobalSearchModal';
import { VideoPlayerOverlay } from './components/Player/VideoPlayerOverlay';

function extractPairCode(): string | null {
  const hashMatch = /^#\/pair\/(\d{4,8})/.exec(window.location.hash);
  if (hashMatch) return hashMatch[1];
  const pathMatch = /^\/pair\/(\d{4,8})/.exec(window.location.pathname);
  if (pathMatch) return pathMatch[1];
  return null;
}

export const App: React.FC = () => {
  const activeScreen = useAppStore((s) => s.activeScreen);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const language = useAppStore((s) => s.language);
  const hydrateActiveProfile = useAppStore((s) => s.hydrateActiveProfile);
  const syncActiveProfile = useAppStore((s) => s.syncActiveProfile);
  const goBack = useAppStore((s) => s.goBack);

  const [pairCode, setPairCode] = useState<string | null>(() => extractPairCode());

  useEffect(() => {
    const onHashChange = () => setPairCode(extractPairCode());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  }, [language]);

  useEffect(() => {
    void hydrateActiveProfile().then(() => {
      if (useAppStore.getState().activeProfileId) {
        void syncActiveProfile(false);
      }
    });
  }, [hydrateActiveProfile, syncActiveProfile]);

  useSpatialNavigation({ enabled: !pairCode, onBack: goBack, screenKey: activeScreen });

  if (pairCode) {
    return (
      <ErrorBoundary>
        <PairSubmitPage code={pairCode} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      {activeScreen === 'onboarding' || !activeProfileId ? (
        <OnboardingScreen />
      ) : (
        <AppShell>
          {activeScreen === 'dashboard' && <DashboardScreen />}
          {activeScreen === 'live' && <LiveTvScreen />}
          {activeScreen === 'movies' && <MoviesScreen />}
          {activeScreen === 'series' && <SeriesScreen />}
          {activeScreen === 'recent' && <RecentlyAddedScreen />}
          {activeScreen === 'multiscreen' && <MultiScreenView />}
          {activeScreen === 'settings' && <SettingsScreen />}
        </AppShell>
      )}
      <GlobalSearchModal />
      <VideoPlayerOverlay />
      <ToastContainer />
    </ErrorBoundary>
  );
};

export default App;
