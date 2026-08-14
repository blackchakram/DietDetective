import { Stack } from 'expo-router';

import { Palette } from '@/constants/Colors';

export default function LogFoodLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: Palette.canvas },
        headerShadowVisible: false,
        headerTintColor: Palette.ink,
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Log food', headerShown: false }} />
      <Stack.Screen name="camera" options={{ title: 'Take photo', headerShown: false }} />
      <Stack.Screen name="previous" options={{ title: 'Previously logged' }} />
    </Stack>
  );
}
