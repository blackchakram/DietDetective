import { Tabs } from 'expo-router';
import React from 'react';

import { useClientOnlyValue } from '@/components/useClientOnlyValue';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';

export default function TabLayout() {
  const colorScheme = useColorScheme();

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors[colorScheme ?? 'light'].tint,
        headerShown: useClientOnlyValue(false, true),
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen
        name="capture"
        options={{ href: null, title: 'Log meal (legacy)' }}
      />
      <Tabs.Screen name="meals" options={{ href: null, title: 'Meals' }} />
      <Tabs.Screen name="insights" options={{ title: 'Insights' }} />
      <Tabs.Screen name="health" options={{ title: 'Settings' }} />
      <Tabs.Screen name="experiments" options={{ title: 'Active/Past Tests' }} />
    </Tabs>
  );
}
