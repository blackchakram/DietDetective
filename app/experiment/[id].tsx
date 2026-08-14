import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { DisclaimerBanner } from '@/components/DisclaimerBanner';
import { PrimaryButton } from '@/components/PrimaryButton';
import { SymptomSliders } from '@/components/SymptomSliders';
import { Palette } from '@/constants/Colors';
import { getExperiment, saveSymptomBaseline } from '@/src/lib/db/queries';
import {
  advanceToChallenge,
  completeExperiment,
  declineExperiment,
  eliminationDayNumber,
  startElimination,
} from '@/src/lib/experiments/loop';
import type { Experiment } from '@/src/lib/types';

export default function ExperimentDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [exp, setExp] = useState<Experiment | null>(null);
  const [busy, setBusy] = useState(false);
  const [symptoms, setSymptoms] = useState({
    fluid_bloating: 3,
    energy_focus: 3,
    digestion: 3,
    sleep_quality: 3,
  });

  const refresh = useCallback(async () => {
    if (!id) return;
    setExp(await getExperiment(id));
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  if (!exp) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  const day = eliminationDayNumber(exp.start_date);

  const act = async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true);
    try {
      await fn();
      await refresh();
      Alert.alert('Updated', okMsg);
    } catch (e) {
      Alert.alert('Error', String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.h1}>{exp.ingredient_name}</Text>
      <Text style={styles.meta}>Status: {exp.status}</Text>
      <DisclaimerBanner compact />

      {exp.status === 'offered' ? (
        <>
          <Text style={styles.body}>
            Run a 7-day elimination of {exp.ingredient_name}, then a single challenge
            dinner on day 8. Track overnight HRV rebound and re-rate symptoms. This is
            an N-of-1 hypothesis check — not a diagnosis.
          </Text>
          <PrimaryButton
            label="Start 7-day elimination"
            disabled={busy}
            onPress={() =>
              act(() => startElimination(exp.id), 'Elimination started. Avoid this ingredient for 7 days.')
            }
          />
          <View style={{ height: 10 }} />
          <PrimaryButton
            label="Decline"
            disabled={busy}
            style={{ backgroundColor: Palette.neutral }}
            onPress={() =>
              act(async () => {
                await declineExperiment(exp.id);
                router.back();
              }, 'Declined')
            }
          />
        </>
      ) : null}

      {exp.status === 'eliminating' ? (
        <>
          <Text style={styles.body}>
            Elimination day {day ?? '?'}/7. Avoid {exp.ingredient_name}. Challenge
            date: {exp.challenge_date}.
          </Text>
          {(day ?? 0) >= 7 ? (
            <>
              <Text style={styles.section}>Day-7 symptom check-in</Text>
              <SymptomSliders
                values={symptoms}
                onChange={(k, v) => setSymptoms((s) => ({ ...s, [k]: v }))}
              />
              <View style={{ height: 12 }} />
              <PrimaryButton
                label="Save check-in & open challenge day"
                disabled={busy}
                onPress={() =>
                  act(async () => {
                    await saveSymptomBaseline({
                      context: 'elimination_day7',
                      experimentId: exp.id,
                      ...symptoms,
                    });
                    await advanceToChallenge(exp.id);
                  }, 'Challenge day unlocked. Consume the test food with dinner tonight.')
                }
              />
            </>
          ) : (
            <Text style={styles.meta}>Come back on day 7 to unlock the challenge.</Text>
          )}
        </>
      ) : null}

      {exp.status === 'challenge' ? (
        <>
          <Text style={styles.body}>
            Challenge day: consume {exp.ingredient_name} with dinner, then rate
            symptoms the next morning and complete the experiment after Health Connect
            sync.
          </Text>
          <Text style={styles.section}>Morning after challenge</Text>
          <SymptomSliders
            values={symptoms}
            onChange={(k, v) => setSymptoms((s) => ({ ...s, [k]: v }))}
          />
          <View style={{ height: 12 }} />
          <PrimaryButton
            label="Save symptoms & complete experiment"
            disabled={busy}
            onPress={() =>
              act(async () => {
                await saveSymptomBaseline({
                  context: 'challenge_morning',
                  experimentId: exp.id,
                  ...symptoms,
                });
                await completeExperiment(exp.id);
              }, 'Experiment completed. Review outcome below after refresh.')
            }
          />
        </>
      ) : null}

      {exp.status === 'complete' && exp.outcome_json ? (
        <View style={styles.card}>
          <Text style={styles.section}>Outcome (hypothesis only)</Text>
          <Text style={styles.raw} selectable>
            {exp.outcome_json}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 48 },
  h1: { fontSize: 24, fontWeight: '800' },
  meta: { color: Palette.neutral, marginTop: 4, marginBottom: 8 },
  body: { color: Palette.ink, lineHeight: 20, marginBottom: 12 },
  section: { fontWeight: '700', fontSize: 16, marginTop: 12, marginBottom: 8 },
  card: {
    marginTop: 16,
    backgroundColor: Palette.canvas,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  raw: { fontFamily: 'monospace', fontSize: 12, color: Palette.ink },
});
