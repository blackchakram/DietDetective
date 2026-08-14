import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { seedDemoDataIfNeeded, isDemoMode } from '@/src/lib/demo';
import { ensureLocalUser, getUser } from '@/src/lib/db';

type AppReadyContextValue = {
  ready: boolean;
  needsOnboarding: boolean;
  demoMode: boolean;
  refreshProfile: () => Promise<void>;
};

const AppReadyContext = createContext<AppReadyContextValue>({
  ready: false,
  needsOnboarding: true,
  demoMode: false,
  refreshProfile: async () => undefined,
});

export function AppReadyProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(true);
  const demoMode = isDemoMode();

  const refreshProfile = useCallback(async () => {
    await ensureLocalUser();
    await seedDemoDataIfNeeded();
    const user = await getUser();
    setNeedsOnboarding(!user?.onboarding_completed_at);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await refreshProfile();
      } finally {
        setReady(true);
      }
    })();
  }, [refreshProfile]);

  const value = useMemo(
    () => ({ ready, needsOnboarding, demoMode, refreshProfile }),
    [ready, needsOnboarding, demoMode, refreshProfile]
  );

  return (
    <AppReadyContext.Provider value={value}>{children}</AppReadyContext.Provider>
  );
}

export function useAppReady() {
  return useContext(AppReadyContext);
}
