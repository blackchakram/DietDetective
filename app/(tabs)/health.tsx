import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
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

import { PrimaryButton } from '@/components/PrimaryButton';
import { Palette } from '@/constants/Colors';
import { getUser, updateUserHealthProfile } from '@/src/lib/db';
import { GUT_CONDITION_OPTIONS } from '@/src/lib/types';

export default function SettingsScreen() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [conditions, setConditions] = useState<string[]>([]);
  const [otherNotes, setOtherNotes] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    const user = await getUser();
    if (user) {
      setUserId(user.id);
      try {
        const parsed = JSON.parse(user.gut_conditions_json || '[]') as string[];
        setConditions(Array.isArray(parsed) ? parsed : []);
      } catch {
        setConditions([]);
      }
      setOtherNotes(user.other_health_notes ?? '');
    }
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const toggleCondition = (id: string) => {
    setConditions((prev) => {
      if (id === 'none') return prev.includes('none') ? [] : ['none'];
      const withoutNone = prev.filter((c) => c !== 'none');
      return withoutNone.includes(id)
        ? withoutNone.filter((c) => c !== id)
        : [...withoutNone, id];
    });
  };

  const save = async () => {
    if (!userId) return;
    setSaving(true);
    try {
      const cleaned = conditions.includes('none')
        ? []
        : conditions.filter((c) => c !== 'none');
      await updateUserHealthProfile(userId, {
        gutConditions: cleaned,
        otherHealthNotes: otherNotes.trim() || null,
      });
      Alert.alert('Saved', 'Your health details were updated.');
      await refresh();
    } catch (e) {
      Alert.alert('Could not save', String(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.h1}>Settings</Text>
      <Text style={styles.sub}>
        Update the health context Diet Detective uses when looking at meal and
        recovery patterns. Connect or refresh your health app from the home screen.
      </Text>

      <Text style={styles.section}>Gut / GI conditions</Text>
      <Text style={styles.hint}>
        Select any that apply. This helps interpretation — it is not a diagnosis.
      </Text>
      <View style={styles.chipWrap}>
        {GUT_CONDITION_OPTIONS.map((opt) => {
          const on = conditions.includes(opt.id);
          return (
            <Pressable
              key={opt.id}
              style={[styles.chip, on && styles.chipOn]}
              onPress={() => toggleCondition(opt.id)}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.section}>Other health notes</Text>
      <Text style={styles.hint}>
        Optional context (medications, recent diet changes, anything useful).
      </Text>
      <TextInput
        style={styles.notes}
        value={otherNotes}
        onChangeText={setOtherNotes}
        placeholder="Add notes…"
        placeholderTextColor={Palette.neutral}
        multiline
        textAlignVertical="top"
      />

      <PrimaryButton
        label={saving ? 'Saving…' : 'Save health details'}
        onPress={save}
        disabled={saving}
        style={{ marginTop: 16 }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 48, backgroundColor: Palette.canvas, flexGrow: 1 },
  h1: { fontSize: 24, fontWeight: '800', color: Palette.ink },
  sub: { color: Palette.neutral, marginTop: 8, marginBottom: 8, lineHeight: 20 },
  section: {
    marginTop: 20,
    fontSize: 13,
    fontWeight: '700',
    color: Palette.neutral,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  hint: { color: Palette.neutral, fontSize: 13, lineHeight: 18, marginBottom: 10 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipOn: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  chipText: { color: Palette.ink, fontWeight: '600', fontSize: 13 },
  chipTextOn: { color: Palette.white },
  notes: {
    minHeight: 110,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 12,
    backgroundColor: Palette.surface,
    padding: 12,
    color: Palette.ink,
    fontSize: 15,
    lineHeight: 21,
  },
});
