import React, { useCallback, useEffect, useState } from 'react';
import { useAppStore } from './store/useAppStore';
import { useSpatialNavigation } from './hooks/useSpatialNavigation';
import { ErrorBoundary } from './components/Common/ErrorBoundary';
import { ExitConfirmModal } from './components/Common/ExitConfirmModal';
import { ToastContainer } from './components/Common/ToastContainer';
import { AppShell } from './components/Layout/AppShell';
import { OnboardingScreen } from './components/Onboarding/OnboardingScreen';
import { PairSubmitPage } from './components/Onboarding/PairSubmitPage';
import { LegalDocumentPage } from './components/Legal/LegalDocumentPage';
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

function extractLegalRoute(): 'privacy' | 'terms' | null {
  const hashMatch = /^#\/(privacy|terms)\/?$/i.exec(window.location.hash);
  if (hashMatch) return hashMatch[1].toLowerCase() as 'privacy' | 'terms';
  const pathMatch = /^\/(privacy|terms)\/?$/i.exec(window.location.pathname);
  if (pathMatch) return pathMatch[1].toLowerCase() as 'privacy' | 'terms';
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
  const [legalRoute, setLegalRoute] = useState<'privacy' | 'terms' | null>(() =>
    extractLegalRoute(),
  );
  const [exitModalOpen, setExitModalOpen] = useState(false);

  useEffect(() => {
    const onHashChange = () => {
      setPairCode(extractPairCode());
      setLegalRoute(extractLegalRoute());
    };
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

  const closeLegalRoute = useCallback(() => {
    if (window.location.hash) {
      window.location.hash = '';
    } else if (/^\/(privacy|terms)\/?$/i.test(window.location.pathname)) {
      window.history.replaceState(null, '', '/');
    }
    setLegalRoute(null);
  }, []);

  const handleBack = useCallback(() => {
    if (legalRoute) {
      closeLegalRoute();
      return;
    }
    if (exitModalOpen) {
      setExitModalOpen(false);
      return;
    }
    const s = useAppStore.getState();
    if (
      s.playerRequest ||
      s.searchOpen ||
      s.screenHistory.length > 0 ||
      (s.activeScreen !== 'dashboard' && s.activeScreen !== 'onboarding' && s.activeProfileId)
    ) {
      goBack();
      return;
    }
    setExitModalOpen(true);
  }, [legalRoute, closeLegalRoute, exitModalOpen, goBack]);

  useSpatialNavigation({
    enabled: !pairCode,
    onBack: handleBack,
    screenKey: legalRoute ? `legal-${legalRoute}` : activeScreen,
  });

  if (pairCode) {
    return (
      <ErrorBoundary>
        <PairSubmitPage code={pairCode} />
      </ErrorBoundary>
    );
  }

  if (legalRoute) {
    return (
      <ErrorBoundary>
        <LegalDocumentPage kind={legalRoute} onBack={closeLegalRoute} />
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
      <ExitConfirmModal open={exitModalOpen} onCancel={() => setExitModalOpen(false)} />
      <ToastContainer />
    </ErrorBoundary>
  );
};

export default App;
