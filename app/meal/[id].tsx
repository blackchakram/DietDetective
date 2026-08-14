import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View } from 'react-native';

import { IngredientList } from '@/components/IngredientList';
import { Palette } from '@/constants/Colors';
import { getMeal, getMealIngredients } from '@/src/lib/db/queries';
import type { MealIngredientRow, MealLog } from '@/src/lib/types';

export default function MealDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [meal, setMeal] = useState<MealLog | null>(null);
  const [ings, setIngs] = useState<MealIngredientRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (!id) return;
      setMeal(await getMeal(id));
      setIngs(await getMealIngredients(id));
      setLoading(false);
    })();
  }, [id]);

  if (loading || !meal) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {meal.photo_uri ? (
        <Image source={{ uri: meal.photo_uri }} style={styles.photo} />
      ) : null}
      <Text style={styles.h1}>{meal.product_name || meal.brand || 'Meal'}</Text>
      <Text style={styles.meta}>
        {meal.photo_kind} · {new Date(meal.captured_at).toLocaleString()}
      </Text>
      <Text style={styles.meta}>
        Confidence {(meal.parse_confidence * 100).toFixed(0)}%
        {meal.late_meal_flag ? ' · flagged late meal' : ''}
      </Text>
      {meal.hours_before_sleep != null ? (
        <Text style={styles.meta}>
          {meal.hours_before_sleep.toFixed(1)} hours before sleep
        </Text>
      ) : (
        <Text style={styles.meta}>Sleep join pending — sync Health Connect.</Text>
      )}
      <Text style={styles.section}>Ingredients</Text>
      <IngredientList
        items={ings.map((i) => ({
          displayName: i.display_name,
          canonicalName: i.canonical_name ?? '',
          confidence: i.confidence,
          source: i.source,
        }))}
      />
      {meal.raw_gemini_json ? (
        <>
          <Text style={styles.section}>Raw Gemini JSON</Text>
          <Text style={styles.raw} selectable>
            {meal.raw_gemini_json}
          </Text>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 40 },
  photo: { width: '100%', height: 220, borderRadius: 12, marginBottom: 12 },
  h1: { fontSize: 22, fontWeight: '800' },
  meta: { color: Palette.neutral, marginTop: 4 },
  section: { marginTop: 16, marginBottom: 8, fontWeight: '700', fontSize: 16 },
  raw: { fontFamily: 'monospace', fontSize: 11, color: Palette.ink },
});
