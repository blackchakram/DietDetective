import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { StyleSheet } from 'react-native';

type SymbolName = ComponentProps<typeof SymbolView>['name'];

export function TabBarIcon({
  name,
  color,
  size = 24,
}: {
  name: SymbolName;
  color: string;
  size?: number;
}) {
  return (
    <SymbolView
      name={name}
      tintColor={color}
      size={size}
      style={styles.icon}
    />
  );
}

const styles = StyleSheet.create({
  icon: {
    marginBottom: -2,
  },
});
