import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IngredientList } from '@/components/IngredientList';
import { saveMealLog } from '@/src/lib/db/queries';
import {
  clearFoodLogDraft,
  draftFromManualIngredients,
  getFoodLogDraft,
  setFoodLogDraft,
  type FoodLogDraft,
} from '@/src/lib/foodLogDraft';
import { canonicalizeIngredient } from '@/src/lib/id';
import { COMMON_INGREDIENTS } from '@/src/lib/ingredientSuggestions';
import type { ParsedIngredient } from '@/src/lib/types';

type TopMode = 'idle' | 'manual';

const ACTIONS = [
  { key: 'box', label: 'Box\nphoto', color: '#2563EB' },
  { key: 'label', label: 'Label\nphoto', color: '#1F2937' },
  { key: 'manual', label: 'Add\nmanual', color: '#0F766E' },
  { key: 'previous', label: 'Past\nfood', color: '#6B7280' },
] as const;

export default function LogFoodScreen() {
  const router = useRouter();
  const [draft, setDraft] = useState<FoodLogDraft | null>(null);
  const [topMode, setTopMode] = useState<TopMode>('idle');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const d = getFoodLogDraft();
      setDraft(d);
      if (d?.source === 'manual') setTopMode('manual');
      else if (d) setTopMode('idle');
    }, [])
  );

  const suggestions = useMemo(() => {
    if (topMode !== 'manual') return [];
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return COMMON_INGREDIENTS.filter(
      (i) =>
        i.canonicalName.includes(q) || i.displayName.toLowerCase().includes(q)
    ).slice(0, 8);
  }, [query, topMode]);

  const syncManualDraft = (ingredients: ParsedIngredient[]) => {
    if (!ingredients.length) {
      clearFoodLogDraft();
      setDraft(null);
      return;
    }
    const next = draftFromManualIngredients(ingredients);
    setFoodLogDraft(next);
    setDraft(next);
  };

  const startManual = () => {
    clearFoodLogDraft();
    setDraft(null);
    setQuery('');
    setTopMode('manual');
  };

  const cancelDraft = () => {
    clearFoodLogDraft();
    setDraft(null);
    setQuery('');
    setTopMode('idle');
  };

  const confirmLog = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await saveMealLog({
        photoUri:
          draft.photoUri && !draft.photoUri.startsWith('demo://')
            ? draft.photoUri
            : null,
        photoKind: draft.photoKind,
        capturedAt: new Date().toISOString(),
        parse: draft.parse,
        rawJson: draft.rawJson,
      });
      clearFoodLogDraft();
      setDraft(null);
      setTopMode('idle');
      setQuery('');
      Alert.alert('Logged', 'Food entry saved on this device.');
      router.replace('/(tabs)');
    } catch (e) {
      Alert.alert('Could not save', String(e));
    } finally {
      setSaving(false);
    }
  };

  const removeIngredient = (idx: number) => {
    if (!draft) return;
    const ingredients = draft.parse.ingredients.filter((_, i) => i !== idx);
    if (topMode === 'manual' || draft.source === 'manual') {
      syncManualDraft(ingredients);
      return;
    }
    const next = {
      ...draft,
      parse: { ...draft.parse, ingredients },
    };
    next.rawJson = JSON.stringify(next.parse);
    setFoodLogDraft(next);
    setDraft(next);
  };

  const addManualIngredient = () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const canonical = canonicalizeIngredient(trimmed);
    if (!canonical) return;
    const current = draft?.parse.ingredients ?? [];
    if (current.some((s) => s.canonicalName === canonical)) {
      setQuery('');
      return;
    }
    const known = COMMON_INGREDIENTS.find((i) => i.canonicalName === canonical);
    syncManualDraft([
      ...current,
      {
        displayName: known?.displayName ?? trimmed,
        canonicalName: canonical,
        confidence: 1,
        source: 'estimated',
      },
    ]);
    setQuery('');
  };

  const onAction = (key: (typeof ACTIONS)[number]['key']) => {
    if (key === 'manual') {
      startManual();
      return;
    }
    setTopMode('idle');
    if (key === 'box') {
      router.push({ pathname: '/log-food/camera', params: { mode: 'box' } });
    } else if (key === 'label') {
      router.push({ pathname: '/log-food/camera', params: { mode: 'label' } });
    } else {
      router.push('/log-food/previous');
    }
  };

  const hasSelection = !!draft && draft.parse.ingredients.length > 0;
  const showConfirm = hasSelection && (draft?.awaitingConfirm || topMode === 'manual');
  const title =
    draft?.parse.brand || draft?.parse.productName
      ? `${draft.parse.brand ?? ''} ${draft.parse.productName ?? ''}`.trim()
      : draft?.source === 'previous_meal'
        ? 'Previous meal'
        : draft?.source === 'label'
          ? 'Ingredient label'
          : draft?.source === 'box'
            ? 'Packaged product'
            : null;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.cancel}>Cancel</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Log food</Text>
        <View style={{ width: 56 }} />
      </View>

      {topMode === 'manual' ? (
        <View style={styles.warning}>
          <Text style={styles.warningText}>
            Use this ONLY for individual ingredients that don't have packages or
            labels. If it is prepackaged and has more than one ingredient listed,
            scan it instead.
          </Text>
        </View>
      ) : null}

      <View style={styles.topPane}>
        <Text style={styles.paneLabel}>Ingredients</Text>

        {topMode === 'manual' ? (
          <>
            <View style={styles.inputRow}>
              <TextInput
                style={styles.input}
                placeholder="Type an ingredient…"
                placeholderTextColor="#9CA3AF"
                value={query}
                onChangeText={setQuery}
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={addManualIngredient}
                returnKeyType="done"
              />
              <Pressable
                style={[styles.addBtn, !query.trim() && styles.addBtnDisabled]}
                onPress={addManualIngredient}
                disabled={!query.trim()}
                accessibilityLabel="Add ingredient"
              >
                <Text style={styles.addBtnText}>+</Text>
              </Pressable>
            </View>

            {suggestions.length > 0 ? (
              <View style={styles.suggestBox}>
                {suggestions.map((item) => (
                  <Pressable
                    key={item.canonicalName}
                    style={styles.suggestRow}
                    onPress={() => setQuery(item.displayName)}
                  >
                    <Text style={styles.suggestText}>{item.displayName}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {hasSelection ? (
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={styles.ingredientScroll}
                keyboardShouldPersistTaps="handled"
              >
                <IngredientList
                  items={draft!.parse.ingredients}
                  onRemove={removeIngredient}
                />
              </ScrollView>
            ) : (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>
                  Type an ingredient and tap + to add it
                </Text>
              </View>
            )}
          </>
        ) : !hasSelection ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>
              Make a selection below to see ingredients
            </Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.ingredientScroll}>
            {title ? <Text style={styles.productTitle}>{title}</Text> : null}
            <IngredientList
              items={draft!.parse.ingredients}
              onRemove={removeIngredient}
            />
          </ScrollView>
        )}
      </View>

      {showConfirm ? (
        <View style={styles.confirmRow}>
          <Pressable style={styles.clearBtn} onPress={cancelDraft} disabled={saving}>
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
          <Pressable style={styles.logBtn} onPress={confirmLog} disabled={saving}>
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.logText}>Log</Text>
            )}
          </Pressable>
        </View>
      ) : null}

      <View style={styles.bottomPane}>
        <View style={styles.actionRow}>
          {ACTIONS.map((action) => (
            <Pressable
              key={action.key}
              style={[
                styles.squareBtn,
                { backgroundColor: action.color },
                topMode === 'manual' && action.key === 'manual' && styles.squareActive,
              ]}
              onPress={() => onAction(action.key)}
            >
              <Text style={styles.squareLabel}>{action.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F5F2' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  cancel: { color: '#2563EB', fontWeight: '700', width: 56 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#111827' },
  warning: {
    marginHorizontal: 16,
    marginBottom: 8,
    backgroundColor: '#FFF7ED',
    borderColor: '#FDBA74',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  warningText: { color: '#9A3412', lineHeight: 20, fontSize: 14 },
  topPane: {
    flex: 1,
    marginHorizontal: 16,
    marginBottom: 8,
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 14,
    minHeight: 180,
  },
  bottomPane: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 4,
  },
  paneLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280',
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  input: {
    flex: 1,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111827',
  },
  addBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#0F766E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnDisabled: { opacity: 0.4 },
  addBtnText: { color: '#fff', fontSize: 26, fontWeight: '400', lineHeight: 28 },
  suggestBox: {
    backgroundColor: '#F9FAFB',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 8,
    overflow: 'hidden',
    maxHeight: 140,
  },
  suggestRow: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  suggestText: { fontSize: 14, color: '#374151' },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  emptyText: {
    color: '#9CA3AF',
    textAlign: 'center',
    fontSize: 16,
    lineHeight: 24,
  },
  ingredientScroll: { paddingBottom: 8 },
  productTitle: { fontSize: 16, fontWeight: '800', color: '#111827', marginBottom: 8 },
  confirmRow: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 10,
  },
  clearBtn: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  clearText: { fontWeight: '700', color: '#4B5563', fontSize: 16 },
  logBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#059669',
  },
  logText: { fontWeight: '700', color: '#fff', fontSize: 16 },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  squareBtn: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  squareActive: {
    borderWidth: 3,
    borderColor: '#99F6E4',
  },
  squareLabel: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 16,
  },
});
