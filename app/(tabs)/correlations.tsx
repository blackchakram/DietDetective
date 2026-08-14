import { differenceInCalendarDays, parseISO } from 'date-fns';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { InsightCard, type InsightSuspect } from '@/components/InsightCard';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Palette } from '@/constants/Colors';
import { CALIBRATION_DAYS, MIN_DAYS_BETWEEN_SCANS } from '@/src/lib/config';
import { runCorrelationEngine } from '@/src/lib/correlation/engine';
import { getDb } from '@/src/lib/db';
import {
  getActiveExperiment,
  getLastCorrelationRun,
  listBiometrics,
  listInsights,
  listPastExperiments,
  seedTestActiveCorrelation,
} from '@/src/lib/db/queries';
import { offerExperiment, startElimination } from '@/src/lib/experiments/loop';
import { nightHasAnyOutcome } from '@/src/lib/correlation/metrics';
import type { Insight } from '@/src/lib/types';

type TestMode = 'live' | 'not_enough' | 'enough';

function CorrelationsHeader({
  testMode,
  onTestMode,
}: {
  testMode: TestMode;
  onTestMode: (mode: TestMode) => void;
}) {
  return (
    <View style={styles.headerRow}>
      <Text style={styles.h1}>Correlations</Text>
      {__DEV__ ? (
        <View style={styles.testRow}>
          <Pressable
            style={[styles.testChip, testMode === 'not_enough' && styles.testChipOn]}
            onPress={() => onTestMode('not_enough')}
          >
            <Text
              style={[
                styles.testChipText,
                testMode === 'not_enough' && styles.testChipTextOn,
              ]}
            >
              not enough data
            </Text>
          </Pressable>
          <Pressable
            style={[styles.testChip, testMode === 'enough' && styles.testChipOn]}
            onPress={() => onTestMode('enough')}
          >
            <Text
              style={[
                styles.testChipText,
                testMode === 'enough' && styles.testChipTextOn,
              ]}
            >
              enough data
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export default function CorrelationsScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [insights, setInsights] = useState<Insight[]>([]);
  const [nameMap, setNameMap] = useState<Record<string, string>>({});
  const [daysOfData, setDaysOfData] = useState(0);
  const [lastScanAt, setLastScanAt] = useState<string | null>(null);
  const [testMode, setTestMode] = useState<TestMode>('live');
  /** When true, pretend no scan has run yet (dev "enough data" preview). */
  const [forceNoScan, setForceNoScan] = useState(false);
  const [hasActiveTest, setHasActiveTest] = useState(false);
  const [testedIngredientIds, setTestedIngredientIds] = useState<Set<string>>(
    new Set()
  );
  const [testVerdicts, setTestVerdicts] = useState<
    Record<string, boolean | null>
  >({});
  const [testPostHitRates, setTestPostHitRates] = useState<
    Record<string, number | null>
  >({});
  const [testOriginalHitRates, setTestOriginalHitRates] = useState<
    Record<string, number | null>
  >({});

  const refresh = useCallback(async () => {
    setLoading(true);
    const rows = await listInsights();
    const bios = await listBiometrics(90);
    const last = await getLastCorrelationRun();
    const active = await getActiveExperiment();
    const past = await listPastExperiments();
    const db = await getDb();
    const ings = await db.getAllAsync<{ id: string; canonical_name: string }>(
      `SELECT id, canonical_name FROM ingredients`
    );
    const map: Record<string, string> = {};
    for (const i of ings) map[i.id] = i.canonical_name;
    setNameMap(map);
    setInsights(rows);
    setDaysOfData(bios.filter((b) => nightHasAnyOutcome(b)).length);
    setLastScanAt(last?.ran_at ?? null);
    setHasActiveTest(!!active);

    const completed = past.filter((e) => e.status === 'complete');
    setTestedIngredientIds(new Set(completed.map((e) => e.ingredient_id)));
    const verdicts: Record<string, boolean | null> = {};
    const postRates: Record<string, number | null> = {};
    const originalRates: Record<string, number | null> = {};
    for (const e of completed) {
      try {
        const o = e.outcome_json ? JSON.parse(e.outcome_json) : {};
        verdicts[e.ingredient_id] =
          typeof o.negativeEffect === 'boolean' ? o.negativeEffect : null;
        postRates[e.ingredient_id] =
          typeof o.postHitRate === 'number' ? o.postHitRate : null;
        originalRates[e.ingredient_id] =
          typeof o.originalHitRate === 'number' ? o.originalHitRate : null;
      } catch {
        verdicts[e.ingredient_id] = null;
        postRates[e.ingredient_id] = null;
        originalRates[e.ingredient_id] = null;
      }
    }
    setTestVerdicts(verdicts);
    setTestPostHitRates(postRates);
    setTestOriginalHitRates(originalRates);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const onTestMode = (mode: TestMode) => {
    setTestMode(mode);
    if (mode === 'enough') setForceNoScan(true);
    if (mode === 'not_enough') setForceNoScan(false);
  };

  const effectiveDays =
    testMode === 'not_enough'
      ? 0
      : testMode === 'enough'
        ? Math.max(daysOfData, CALIBRATION_DAYS)
        : daysOfData;
  const effectiveLastScan = forceNoScan ? null : lastScanAt;

  const daysNeeded = Math.max(0, CALIBRATION_DAYS - effectiveDays);
  const enoughData = daysNeeded === 0;
  const hasScanned = !!effectiveLastScan;

  const daysSinceScan = effectiveLastScan
    ? Math.max(0, differenceInCalendarDays(new Date(), parseISO(effectiveLastScan)))
    : null;
  const waitMore =
    daysSinceScan != null
      ? Math.max(0, MIN_DAYS_BETWEEN_SCANS - daysSinceScan)
      : 0;
  const scanAllowed = enoughData && (!hasScanned || waitMore === 0);

  const activeInsights = insights.filter((i) => i.phase === 'active');

  const buildSuspects = (ins: Insight): InsightSuspect[] => {
    let collinearIds: string[] = [];
    try {
      collinearIds = JSON.parse(ins.collinear_ingredient_ids_json) as string[];
    } catch {
      collinearIds = [];
    }
    const ids = [ins.ingredient_id, ...collinearIds.filter((id) => id !== ins.ingredient_id)];
    return ids.map((id) => ({
      id,
      name: nameMap[id] ?? (id === ins.ingredient_id ? ins.ingredient_name : null) ?? 'ingredient',
      tested: testedIngredientIds.has(id),
      negativeEffect: testedIngredientIds.has(id)
        ? (testVerdicts[id] ?? null)
        : null,
      postHitRate: testedIngredientIds.has(id)
        ? (testPostHitRates[id] ?? null)
        : null,
      originalHitRate: testedIngredientIds.has(id)
        ? (testOriginalHitRates[id] ?? null)
        : null,
    }));
  };

  const sortedFindings = [...activeInsights].sort((a, b) => {
    const aDone = buildSuspects(a).every((s) => s.tested);
    const bDone = buildSuspects(b).every((s) => s.tested);
    if (aDone === bDone) return 0;
    return aDone ? 1 : -1;
  });

  const run = async () => {
    if (!enoughData) return;
    if (!scanAllowed && hasScanned) return;
    setRunning(true);
    try {
      await runCorrelationEngine();
      // Dev/testing: always show a sample correlation block after a scan.
      if (__DEV__) {
        await seedTestActiveCorrelation();
      }
      setForceNoScan(false);
      await refresh();
    } catch (e) {
      Alert.alert('Correlation failed', String(e));
    } finally {
      setRunning(false);
    }
  };

  const startExp = async (ingredientId: string) => {
    if (hasActiveTest) {
      Alert.alert(
        'Test already active',
        'To keep tests accurate, you are only allowed to run one test at a time.'
      );
      return;
    }
    try {
      const exp = await offerExperiment(ingredientId);
      await startElimination(exp.id);
      router.push('/experiments');
    } catch (e) {
      Alert.alert('Could not start test', String(e));
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  if (!enoughData) {
    return (
      <View style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content}>
          <CorrelationsHeader testMode={testMode} onTestMode={onTestMode} />
          <Text style={styles.message}>
            More data needs to be collected before we can explore any connections
            between diet and health. Please continue logging meals and collecting
            health app data for {daysNeeded} more day
            {daysNeeded === 1 ? '' : 's'}.
          </Text>
        </ScrollView>
      </View>
    );
  }

  if (!hasScanned) {
    return (
      <View style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content}>
          <CorrelationsHeader testMode={testMode} onTestMode={onTestMode} />
          <Text style={styles.message}>
            You've collected enough data to see if we can find any connections
            between diet and health! Click below to do a search for connections.
          </Text>
        </ScrollView>
        <View style={styles.footer}>
          <PrimaryButton
            label={running ? 'Finding correlations…' : 'Find correlations'}
            onPress={run}
            disabled={running}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <CorrelationsHeader testMode={testMode} onTestMode={onTestMode} />

        <View style={styles.scanCard}>
          {waitMore > 0 ? (
            <Text style={styles.message}>
              Your last scan was {daysSinceScan} day
              {daysSinceScan === 1 ? '' : 's'} ago. Wait {waitMore} more before
              scanning again.
            </Text>
          ) : (
            <Text style={styles.message}>
              {daysSinceScan === 0
                ? 'You scanned today. Run another?'
                : `${daysSinceScan} day${daysSinceScan === 1 ? '' : 's'} since your last check. Run another?`}
            </Text>
          )}
          <PrimaryButton
            label={running ? 'Updating…' : 'Update data'}
            onPress={run}
            disabled={running || !scanAllowed}
            style={{ marginTop: 12 }}
          />
        </View>

        <Text style={styles.section}>Diet Findings</Text>
        {hasActiveTest ? (
          <Text style={styles.oneTestNote}>
            To keep tests accurate, you are only allowed to run one test at a time.
          </Text>
        ) : null}
        {!sortedFindings.length ? (
          <Text style={styles.empty}>
            No diet findings from your last scan. Keep logging meals and check
            again after more data.
          </Text>
        ) : (
          sortedFindings.map((ins) => (
            <InsightCard
              key={ins.id}
              insight={ins}
              suspects={buildSuspects(ins)}
              startDisabled={hasActiveTest}
              onStartExperiment={(ingredientId) => startExp(ingredientId)}
            />
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.canvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 32, flexGrow: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  h1: { fontSize: 24, fontWeight: '800', color: Palette.ink, flexShrink: 0 },
  testRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end', flex: 1 },
  testChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  testChipOn: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  testChipText: { fontSize: 10, fontWeight: '700', color: Palette.neutral },
  testChipTextOn: { color: Palette.white },
  message: { color: Palette.ink, fontSize: 16, lineHeight: 24 },
  scanCard: {
    backgroundColor: Palette.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 14,
    marginBottom: 20,
  },
  section: {
    fontSize: 13,
    fontWeight: '700',
    color: Palette.neutral,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 10,
  },
  oneTestNote: {
    color: Palette.secondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
    marginTop: -4,
  },
  empty: { color: Palette.neutral, lineHeight: 20 },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    backgroundColor: Palette.canvas,
  },
});
