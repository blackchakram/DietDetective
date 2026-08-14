import { useRouter, type Href } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  getMealIngredients,
  listLoggedIngredients,
  listMeals,
} from '@/src/lib/db/queries';
import {
  draftFromManualIngredients,
  draftFromParse,
  setFoodLogDraft,
} from '@/src/lib/foodLogDraft';
import type { MealLog, ParsedIngredient } from '@/src/lib/types';

type Tab = 'photo' | 'ingredients';

export default function PreviousFoodScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('photo');
  const [query, setQuery] = useState('');
  const [meals, setMeals] = useState<MealLog[]>([]);
  const [ingredients, setIngredients] = useState<
    { id: string; canonical_name: string; display_name: string; use_count: number }[]
  >([]);

  useEffect(() => {
    (async () => {
      setMeals(await listMeals());
      setIngredients(await listLoggedIngredients());
    })();
  }, []);

  const filteredMeals = useMemo(() => {
    const q = query.trim().toLowerCase();
    return meals.filter((m) => {
      if (!q) return true;
      const hay = `${m.product_name ?? ''} ${m.brand ?? ''} ${m.photo_kind}`.toLowerCase();
      return hay.includes(q);
    });
  }, [meals, query]);

  const filteredIngredients = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ingredients.filter((i) => {
      if (!q) return true;
      return (
        i.canonical_name.includes(q) || i.display_name.toLowerCase().includes(q)
      );
    });
  }, [ingredients, query]);

  const pickMeal = async (meal: MealLog) => {
    const ings = await getMealIngredients(meal.id);
    const parsed: ParsedIngredient[] = ings.map((i) => ({
      displayName: i.display_name,
      canonicalName: i.canonical_name ?? i.display_name,
      confidence: i.confidence,
      source: i.source,
    }));
    const parse = {
      productName: meal.product_name,
      brand: meal.brand,
      parseConfidence: meal.parse_confidence,
      ingredients: parsed,
      notes: 'Re-logged from previous meal',
    };
    setFoodLogDraft(
      draftFromParse({
        source: 'previous_meal',
        photoKind: meal.photo_kind,
        photoUri: null,
        parse,
        rawJson: JSON.stringify(parse),
        awaitingConfirm: true,
      })
    );
    router.replace('/log-food' as Href);
  };

  const pickIngredient = (ing: {
    display_name: string;
    canonical_name: string;
  }) => {
    const draft = draftFromManualIngredients([
      {
        displayName: ing.display_name,
        canonicalName: ing.canonical_name,
        confidence: 1,
        source: 'estimated',
      },
    ]);
    draft.source = 'previous_ingredient';
    setFoodLogDraft(draft);
    router.replace('/log-food' as Href);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.tabs}>
        <Pressable
          style={[styles.tab, tab === 'photo' && styles.tabActive]}
          onPress={() => setTab('photo')}
        >
          <Text style={[styles.tabText, tab === 'photo' && styles.tabTextActive]}>
            Photo’d & scanned
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tab, tab === 'ingredients' && styles.tabActive]}
          onPress={() => setTab('ingredients')}
        >
          <Text
            style={[styles.tabText, tab === 'ingredients' && styles.tabTextActive]}
          >
            Individual ingredients
          </Text>
        </Pressable>
      </View>

      <TextInput
        style={styles.input}
        placeholder={
          tab === 'photo' ? 'Search previous meals…' : 'Search ingredients…'
        }
        placeholderTextColor="#9CA3AF"
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
      />

      {tab === 'photo' ? (
        <FlatList
          data={filteredMeals}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={styles.empty}>No previously logged packaged/scanned foods yet.</Text>
          }
          renderItem={({ item }) => (
            <Pressable style={styles.row} onPress={() => pickMeal(item)}>
              <Text style={styles.rowTitle}>
                {item.product_name || item.brand || item.photo_kind}
              </Text>
              <Text style={styles.rowMeta}>
                {new Date(item.captured_at).toLocaleString()} · {item.photo_kind}
              </Text>
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          data={filteredIngredients}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={styles.empty}>No individual ingredients logged yet.</Text>
          }
          renderItem={({ item }) => (
            <Pressable style={styles.row} onPress={() => pickIngredient(item)}>
              <Text style={styles.rowTitle}>{item.display_name}</Text>
              <Text style={styles.rowMeta}>
                {item.canonical_name} · used {item.use_count}×
              </Text>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#F7F5F2', padding: 16 },
  tabs: {
    flexDirection: 'row',
    backgroundColor: '#E5E7EB',
    borderRadius: 12,
    padding: 4,
    marginBottom: 12,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  tabActive: { backgroundColor: '#fff' },
  tabText: { fontSize: 13, fontWeight: '600', color: '#6B7280', textAlign: 'center' },
  tabTextActive: { color: '#111827' },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: '#111827',
    marginBottom: 12,
  },
  row: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  rowTitle: { fontWeight: '700', fontSize: 16, color: '#111827' },
  rowMeta: { color: '#6B7280', marginTop: 4, fontSize: 13 },
  empty: { color: '#9CA3AF', textAlign: 'center', marginTop: 32, lineHeight: 20 },
});
