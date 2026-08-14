import 'react-native-gesture-handler';
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
  Stack,
  useRouter,
  useSegments,
} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import 'react-native-reanimated';

import { useColorScheme } from '@/components/useColorScheme';
import { AppReadyProvider, useAppReady } from '@/src/lib/AppReadyContext';

export { ErrorBoundary } from 'expo-router';

SplashScreen.preventAutoHideAsync();

function NavigationGate({ children }: { children: React.ReactNode }) {
  const { ready, needsOnboarding } = useAppReady();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (!ready) return;
    SplashScreen.hideAsync();
    const onOnboarding = segments[0] === 'onboarding';
    if (needsOnboarding && !onOnboarding) {
      router.replace('/onboarding');
    } else if (!needsOnboarding && onOnboarding) {
      router.replace('/(tabs)');
    }
  }, [ready, needsOnboarding, segments, router]);

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return <>{children}</>;
}

export default function RootLayout() {
  const colorScheme = useColorScheme();

  return (
    <AppReadyProvider>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <NavigationGate>
          <Stack>
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen name="onboarding" options={{ headerShown: false }} />
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="log-food" options={{ headerShown: false }} />
            <Stack.Screen name="meal/[id]" options={{ title: 'Meal detail' }} />
            <Stack.Screen name="experiment/[id]" options={{ title: 'Experiment' }} />
          </Stack>
        </NavigationGate>
      </ThemeProvider>
    </AppReadyProvider>
  );
}
