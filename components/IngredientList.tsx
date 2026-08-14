import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Palette } from '@/constants/Colors';
import type { ParsedIngredient } from '@/src/lib/types';

export function IngredientList({
  items,
  onRemove,
}: {
  items: ParsedIngredient[];
  onRemove?: (index: number) => void;
}) {
  if (!items.length) {
    return <Text style={styles.empty}>No ingredients parsed yet.</Text>;
  }
  return (
    <View style={styles.list}>
      {items.map((ing, idx) => (
        <View key={`${ing.canonicalName}-${idx}`} style={styles.row}>
          <Text style={styles.name} numberOfLines={1}>
            {ing.displayName}
          </Text>
          {onRemove ? (
            <Pressable
              onPress={() => onRemove(idx)}
              hitSlop={8}
              style={styles.removeBtn}
              accessibilityLabel={`Remove ${ing.displayName}`}
            >
              <Text style={styles.removeIcon}>×</Text>
            </Pressable>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.canvas,
    borderRadius: 8,
    paddingVertical: 6,
    paddingLeft: 10,
    paddingRight: 4,
    minHeight: 32,
  },
  name: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    color: Palette.ink,
  },
  removeBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeIcon: {
    fontSize: 20,
    lineHeight: 22,
    color: Palette.neutral,
    fontWeight: '400',
  },
  empty: { color: Palette.neutral, fontStyle: 'italic', fontSize: 14 },
});
