import { Tabs } from 'expo-router';
import React from 'react';

import { TabBarIcon } from '@/components/TabBarIcon';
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
      <Tabs.Screen
        name="index"
        options={{
          title: 'Diet Detective',
          tabBarLabel: 'Overview',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon
              name={{ ios: 'house.fill', android: 'home', web: 'home' }}
              color={color}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="capture"
        options={{ href: null, title: 'Log meal (legacy)' }}
      />
      <Tabs.Screen name="meals" options={{ href: null, title: 'Meals' }} />
      <Tabs.Screen
        name="correlations"
        options={{
          title: 'Correlations',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon
              name={{
                ios: 'chart.xyaxis.line',
                android: 'insights',
                web: 'insights',
              }}
              color={color}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="experiments"
        options={{
          title: 'Active/Past Tests',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon
              name={{
                ios: 'flask.fill',
                android: 'science',
                web: 'science',
              }}
              color={color}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="health"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color, size }) => (
            <TabBarIcon
              name={{
                ios: 'gearshape.fill',
                android: 'settings',
                web: 'settings',
              }}
              color={color}
              size={size}
            />
          ),
        }}
      />
    </Tabs>
  );
}
