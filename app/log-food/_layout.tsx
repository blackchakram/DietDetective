import { Stack } from 'expo-router';

export default function LogFoodLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: '#F7F5F2' },
        headerShadowVisible: false,
        headerTintColor: '#111827',
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Log food', headerShown: false }} />
      <Stack.Screen name="camera" options={{ title: 'Take photo', headerShown: false }} />
      <Stack.Screen name="previous" options={{ title: 'Previously logged' }} />
    </Stack>
  );
}
