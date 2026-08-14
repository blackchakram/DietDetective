import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Palette } from '@/constants/Colors';
import { listMeals } from '@/src/lib/db/queries';
import type { MealLog } from '@/src/lib/types';

export default function MealsScreen() {
  const router = useRouter();
  const [meals, setMeals] = useState<MealLog[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        const rows = await listMeals();
        if (alive) {
          setMeals(rows);
          setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [])
  );

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <FlatList
      contentContainerStyle={styles.list}
      data={meals}
      keyExtractor={(item) => item.id}
      ListEmptyComponent={
        <Text style={styles.empty}>No meals yet. Capture one from the Log meal tab.</Text>
      }
      renderItem={({ item }) => (
        <Pressable
          style={styles.card}
          onPress={() => router.push(`/meal/${item.id}`)}
        >
          <Text style={styles.title}>
            {item.product_name || item.brand || item.photo_kind}
          </Text>
          <Text style={styles.meta}>
            {new Date(item.captured_at).toLocaleString()} · conf{' '}
            {(item.parse_confidence * 100).toFixed(0)}%
            {item.late_meal_flag ? ' · late meal' : ''}
          </Text>
          {item.hours_before_sleep != null ? (
            <Text style={styles.meta}>
              {item.hours_before_sleep.toFixed(1)}h before sleep
            </Text>
          ) : null}
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: 16, flexGrow: 1, backgroundColor: Palette.canvas },
  empty: { color: Palette.neutral, textAlign: 'center', marginTop: 40 },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  title: { fontWeight: '700', fontSize: 16, color: Palette.ink },
  meta: { color: Palette.neutral, marginTop: 4, fontSize: 13 },
});
