import { format, formatDistanceToNow, parseISO } from 'date-fns';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { PrimaryButton } from '@/components/PrimaryButton';
import { CALIBRATION_DAYS } from '@/src/lib/config';
import { Palette } from '@/constants/Colors';
import { getUser } from '@/src/lib/db';
import {
  getActiveExperiment,
  getLastCorrelationRun,
  listBiometrics,
  listInsights,
  listMeals,
  listPastExperiments,
  saveManualMetricLog,
  saveSymptomBaseline,
} from '@/src/lib/db/queries';
import { getTestProgress } from '@/src/lib/experiments/loop';
import { nightHasAnyOutcome } from '@/src/lib/correlation/metrics';
import {
  getTodaysManualChecklist,
  type ChecklistItem,
  type ManualMetricDef,
} from '@/src/lib/manualMetrics/schedule';
import {
  HEALTH_PROVIDERS,
  connectHealthProvider,
  hasLastNightData,
  providerDisplayName,
  pullHealthData,
  type HealthProvider,
} from '@/src/lib/healthConnect';

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never';
  try {
    return formatDistanceToNow(parseISO(iso), { addSuffix: true });
  } catch {
    return iso;
  }
}

function uniqueFoodDays(capturedAts: string[]): number {
  const days = new Set<string>();
  for (const iso of capturedAts) {
    try {
      days.add(format(parseISO(iso), 'yyyy-MM-dd'));
    } catch {
      // ignore bad timestamps
    }
  }
  return days.size;
}

function countUntestedFindings(
  insights: { ingredient_id: string; collinear_ingredient_ids_json: string; phase: string }[],
  testedIds: Set<string>
): number {
  let n = 0;
  for (const ins of insights) {
    if (ins.phase !== 'active') continue;
    let collinear: string[] = [];
    try {
      collinear = JSON.parse(ins.collinear_ingredient_ids_json) as string[];
    } catch {
      collinear = [];
    }
    const suspects = [
      ins.ingredient_id,
      ...collinear.filter((id) => id !== ins.ingredient_id),
    ];
    if (suspects.some((id) => !testedIds.has(id))) n += 1;
  }
  return n;
}

type CorrelationsOverview =
  | {
      kind: 'in_progress';
      ingredientName: string;
      daysDoing: number;
      daysRemaining: number;
    }
  | {
      kind: 'untested';
      untestedCount: number;
    }
  | {
      kind: 'idle';
      lastScanAt: string | null;
    };

export default function HomeScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [providerId, setProviderId] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [daysOfData, setDaysOfData] = useState(0);
  const [upToDate, setUpToDate] = useState(false);
  const [foodDays, setFoodDays] = useState(0);
  const [lastMealAt, setLastMealAt] = useState<string | null>(null);
  const [correlations, setCorrelations] = useState<CorrelationsOverview>({
    kind: 'idle',
    lastScanAt: null,
  });
  const [testResultsPending, setTestResultsPending] = useState(false);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [credOpen, setCredOpen] = useState(false);
  const [pendingProvider, setPendingProvider] = useState<HealthProvider | null>(
    null
  );
  const [credEmail, setCredEmail] = useState('');
  const [credPassword, setCredPassword] = useState('');
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [logOpen, setLogOpen] = useState(false);
  const [loggingDef, setLoggingDef] = useState<ManualMetricDef | null>(null);
  const [weightLb, setWeightLb] = useState('');
  const [waistIn, setWaistIn] = useState('');
  const [bpSys, setBpSys] = useState('');
  const [bpDia, setBpDia] = useState('');
  const [symBloat, setSymBloat] = useState('3');
  const [symEnergy, setSymEnergy] = useState('3');
  const [symDigest, setSymDigest] = useState('3');
  const [symSleep, setSymSleep] = useState('3');
  const [savingMetric, setSavingMetric] = useState(false);

  const refresh = useCallback(async () => {
    const user = await getUser();
    const bios = await listBiometrics(90);
    const meals = await listMeals();
    const active = await getActiveExperiment();
    const insights = await listInsights();
    const past = await listPastExperiments();
    const lastRun = await getLastCorrelationRun();
    const measureToday = await getTodaysManualChecklist();
    const nights = bios.filter((b) => nightHasAnyOutcome(b)).length;
    const connectedNow = !!user?.health_connected_at;
    setConnected(connectedNow);
    setProviderId(user?.health_provider ?? null);
    setLastSyncAt(user?.last_health_sync_at ?? user?.health_connected_at ?? null);
    setDaysOfData(nights);
    setFoodDays(uniqueFoodDays(meals.map((m) => m.captured_at)));
    setLastMealAt(meals[0]?.captured_at ?? null);
    setTestResultsPending((user?.test_results_pending ?? 0) === 1);
    setUpToDate(connectedNow ? await hasLastNightData() : false);
    setChecklist(measureToday);

    const testedIds = new Set(
      past.filter((e) => e.status === 'complete').map((e) => e.ingredient_id)
    );
    const untestedCount = countUntestedFindings(insights, testedIds);

    if (active?.start_date) {
      const progress = await getTestProgress(active);
      const start = parseISO(active.start_date);
      const today = parseISO(format(new Date(), 'yyyy-MM-dd'));
      const daysDoing = Math.max(
        1,
        Math.floor((today.getTime() - start.getTime()) / 86_400_000) + 1
      );
      // Remaining: elimination days left + reintro day + overnight metrics day.
      let daysRemaining = 0;
      if (!progress.eliminationDone) {
        daysRemaining = progress.daysRemaining + 2;
      } else if (!progress.reintroLogged) {
        daysRemaining = 2;
      } else if (!progress.sleepMetricsReady) {
        daysRemaining = 1;
      } else {
        daysRemaining = 0;
      }
      setCorrelations({
        kind: 'in_progress',
        ingredientName: progress.ingredientName,
        daysDoing,
        daysRemaining,
      });
    } else if (untestedCount > 0) {
      setCorrelations({ kind: 'untested', untestedCount });
    } else {
      setCorrelations({
        kind: 'idle',
        lastScanAt: lastRun?.ran_at ?? null,
      });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        await refresh();
        if (alive) setLoading(false);
      })();
      return () => {
        alive = false;
      };
    }, [refresh])
  );

  const healthDaysNeeded = Math.max(0, CALIBRATION_DAYS - daysOfData);
  const foodDaysNeeded = Math.max(0, CALIBRATION_DAYS - foodDays);
  const enoughFood = foodDaysNeeded === 0;

  const runConnect = async (
    provider: HealthProvider,
    credentials?: { email: string; password: string }
  ) => {
    setBusy(true);
    setPickerOpen(false);
    setCredOpen(false);
    setStatusLine(`Starting ${provider.name} connection…`);
    try {
      const result = await connectHealthProvider(provider, {
        report: setStatusLine,
        onlineCredentials: credentials,
      });
      if (!result.ok && result.detail === 'credentials_required') {
        setPendingProvider(provider);
        setCredEmail('');
        setCredPassword('');
        setCredOpen(true);
        setStatusLine(
          `${provider.name} needs a quick sign-in to pull overnight data online.`
        );
        return;
      }
      if (!result.ok) {
        setStatusLine(result.detail);
        return;
      }
      await refresh();
      setStatusLine(null);
    } catch (e) {
      setStatusLine(String(e));
    } finally {
      setBusy(false);
    }
  };

  const onPullData = async () => {
    setBusy(true);
    setStatusLine('Starting data pull…');
    try {
      await pullHealthData(providerId, setStatusLine);
      await refresh();
      setStatusLine(null);
    } catch (e) {
      setStatusLine(String(e));
    } finally {
      setBusy(false);
    }
  };

  const openLog = (item: ChecklistItem) => {
    if (item.doneToday) return;
    setLoggingDef(item.def);
    setWeightLb('');
    setWaistIn('');
    setBpSys('');
    setBpDia('');
    setSymBloat('3');
    setSymEnergy('3');
    setSymDigest('3');
    setSymSleep('3');
    setLogOpen(true);
  };

  const saveLog = async () => {
    if (!loggingDef) return;
    setSavingMetric(true);
    try {
      if (loggingDef.input === 'weight_lb') {
        const n = Number(weightLb);
        if (!Number.isFinite(n) || n <= 0) return;
        await saveManualMetricLog({
          metricId: loggingDef.id,
          valueReal: n,
          valueJson: JSON.stringify({ unit: 'lb' }),
        });
      } else if (loggingDef.input === 'waist_in') {
        const n = Number(waistIn);
        if (!Number.isFinite(n) || n <= 0) return;
        await saveManualMetricLog({
          metricId: loggingDef.id,
          valueReal: n,
          valueJson: JSON.stringify({ unit: 'in' }),
        });
      } else if (loggingDef.input === 'blood_pressure') {
        const sys = Number(bpSys);
        const dia = Number(bpDia);
        if (!Number.isFinite(sys) || !Number.isFinite(dia) || sys <= 0 || dia <= 0)
          return;
        await saveManualMetricLog({
          metricId: loggingDef.id,
          valueReal: sys,
          valueJson: JSON.stringify({ systolic: sys, diastolic: dia }),
        });
      } else if (loggingDef.input === 'symptoms') {
        const fluid_bloating = Math.min(5, Math.max(1, Number(symBloat) || 3));
        const energy_focus = Math.min(5, Math.max(1, Number(symEnergy) || 3));
        const digestion = Math.min(5, Math.max(1, Number(symDigest) || 3));
        const sleep_quality = Math.min(5, Math.max(1, Number(symSleep) || 3));
        await saveSymptomBaseline({
          context: 'daily_checkin',
          fluid_bloating,
          energy_focus,
          digestion,
          sleep_quality,
        });
        await saveManualMetricLog({
          metricId: loggingDef.id,
          valueJson: JSON.stringify({
            fluid_bloating,
            energy_focus,
            digestion,
            sleep_quality,
          }),
        });
      }
      setLogOpen(false);
      setLoggingDef(null);
      await refresh();
    } finally {
      setSavingMetric(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  const providerName = providerDisplayName(providerId);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.sub}>
          Trends between what you eat and how you feel
        </Text>

        {testResultsPending ? (
          <Pressable
            style={styles.alertCard}
            onPress={() => router.push('/experiments')}
          >
            <Text style={styles.alertTitle}>Test results ready</Text>
            <Text style={styles.alertBody}>
              Your elimination test finished its automatic rescan. Open Active/Past
              Tests to review and save.
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.healthCard}>
          <Text style={styles.cardTitle}>Health data</Text>

          <View style={styles.healthMainRow}>
            <Text style={styles.healthLine}>
              {connected
                ? `Connected to ${providerName}`
                : 'Not connected to a health app'}
            </Text>

            {connected && upToDate ? (
              <View style={styles.upToDateBox}>
                <Text style={styles.upToDateCheck}>✓</Text>
                <Text style={styles.upToDateText}>Up to date!</Text>
              </View>
            ) : (
              <Pressable
                style={[styles.sideBtn, busy && styles.sideBtnDisabled]}
                onPress={() => {
                  if (busy) return;
                  if (!connected) setPickerOpen(true);
                  else onPullData();
                }}
                disabled={busy}
              >
                <Text style={styles.sideBtnText}>
                  {!connected ? 'Connect' : busy ? 'Working…' : 'Pull Data'}
                </Text>
              </Pressable>
            )}
          </View>

          <Text style={styles.meta}>
            Last pulled: {formatRelativeTime(lastSyncAt)}
          </Text>
          <Text style={styles.meta}>
            {daysOfData} day{daysOfData === 1 ? '' : 's'} of overnight data
            {healthDaysNeeded > 0
              ? ` · ${healthDaysNeeded} more needed for correlations`
              : ''}
          </Text>

          {statusLine ? (
            <Text style={styles.statusLine}>{statusLine}</Text>
          ) : null}

          {checklist.length > 0 ? (
            <View style={styles.measureBlock}>
              <Text style={styles.measureTitle}>Measure these today:</Text>
              {checklist.map((item) => (
                <Pressable
                  key={item.def.id}
                  style={styles.measureRow}
                  onPress={() => openLog(item)}
                  disabled={item.doneToday}
                >
                  <View
                    style={[
                      styles.checkBox,
                      item.doneToday && styles.checkBoxDone,
                    ]}
                  >
                    {item.doneToday ? (
                      <Text style={styles.checkMark}>✓</Text>
                    ) : null}
                  </View>
                  <View style={styles.measureTextCol}>
                    <Text
                      style={[
                        styles.measureLabel,
                        item.doneToday && styles.measureLabelDone,
                      ]}
                    >
                      {item.def.label}
                    </Text>
                    <Text style={styles.measureHint}>
                      {item.dueReason}
                      {item.def.hint ? ` · ${item.def.hint}` : ''}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        <View style={styles.healthCard}>
          <Text style={styles.cardTitle}>Food Logging</Text>

          <View style={styles.healthMainRow}>
            <Text style={styles.healthLine}>
              {enoughFood
                ? 'Enough food logged to start correlations'
                : 'Not enough food logged for correlations yet'}
            </Text>

            <Pressable
              style={styles.sideBtn}
              onPress={() => router.push('/log-food' as Href)}
            >
              <Text style={styles.sideBtnText}>Log Food</Text>
            </Pressable>
          </View>

          <Text style={styles.meta}>
            Last food logged: {formatRelativeTime(lastMealAt)}
          </Text>
          <Text style={styles.meta}>
            {foodDays} day{foodDays === 1 ? '' : 's'} of food logged
            {foodDaysNeeded > 0
              ? ` · ${foodDaysNeeded} more needed for correlations`
              : ''}
          </Text>
        </View>

        <View style={styles.healthCard}>
          <Text style={styles.cardTitle}>Correlations</Text>

          <View style={styles.healthMainRow}>
            <Text style={styles.healthLine}>
              {correlations.kind === 'in_progress'
                ? `Test in progress: ${correlations.ingredientName}`
                : correlations.kind === 'untested'
                  ? `${correlations.untestedCount} untested correlation${
                      correlations.untestedCount === 1 ? '' : 's'
                    } available`
                  : 'No untested correlations right now'}
            </Text>

            {correlations.kind === 'in_progress' ? (
              <Pressable
                style={styles.sideBtn}
                onPress={() => router.push('/experiments')}
              >
                <Text style={styles.sideBtnText}>Test Details</Text>
              </Pressable>
            ) : correlations.kind === 'untested' ? (
              <Pressable
                style={styles.sideBtn}
                onPress={() => router.push('/correlations')}
              >
                <Text style={styles.sideBtnText}>Start a Test</Text>
              </Pressable>
            ) : null}
          </View>

          <Text style={styles.meta}>
            {correlations.kind === 'in_progress'
              ? `${correlations.daysDoing} day${
                  correlations.daysDoing === 1 ? '' : 's'
                } in · ${correlations.daysRemaining} more day${
                  correlations.daysRemaining === 1 ? '' : 's'
                } to go (includes reintro + overnight check)`
              : correlations.kind === 'untested'
                ? `You have ${correlations.untestedCount} finding${
                    correlations.untestedCount === 1 ? '' : 's'
                  } left to test in Correlations`
                : correlations.lastScanAt
                  ? `Last correlation check: ${formatRelativeTime(
                      correlations.lastScanAt
                    )}`
                  : 'No correlation check yet — run Find correlations in Correlations'}
          </Text>
        </View>
      </ScrollView>

      <Modal
        visible={pickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Choose a health app</Text>
            <Text style={styles.modalSub}>
              We’ll look on this phone first, then use a secure online connection
              if needed.
            </Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {HEALTH_PROVIDERS.filter((p) => p.id !== 'demo' || __DEV__).map(
                (p) => (
                <Pressable
                  key={p.id}
                  style={styles.providerRow}
                  onPress={() => runConnect(p)}
                >
                  <Text style={styles.providerName}>{p.name}</Text>
                  <Text style={styles.providerBlurb}>{p.blurb}</Text>
                </Pressable>
              )
              )}
            </ScrollView>
            <Pressable
              style={styles.modalCancel}
              onPress={() => setPickerOpen(false)}
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={credOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCredOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              Sign in to {pendingProvider?.name ?? 'your account'}
            </Text>
            <Text style={styles.modalSub}>
              We couldn’t use an on-device app, so enter the account that stores
              your overnight data. Diet Detective only uses this to request
              recovery metrics.
            </Text>
            <TextInput
              style={styles.input}
              value={credEmail}
              onChangeText={setCredEmail}
              placeholder="Email"
              placeholderTextColor="#9CA3AF"
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <TextInput
              style={styles.input}
              value={credPassword}
              onChangeText={setCredPassword}
              placeholder="Password"
              placeholderTextColor="#9CA3AF"
              secureTextEntry
            />
            <PrimaryButton
              label={busy ? 'Connecting…' : 'Connect'}
              disabled={busy || !credEmail.trim() || !credPassword}
              onPress={() => {
                if (!pendingProvider) return;
                runConnect(pendingProvider, {
                  email: credEmail.trim(),
                  password: credPassword,
                });
              }}
            />
            <Pressable
              style={styles.modalCancel}
              onPress={() => {
                setCredOpen(false);
                setStatusLine(null);
              }}
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <Modal
        visible={logOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setLogOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {loggingDef?.label ?? 'Log measurement'}
            </Text>
            <Text style={styles.modalSub}>{loggingDef?.hint}</Text>

            {loggingDef?.input === 'weight_lb' ? (
              <TextInput
                style={styles.input}
                value={weightLb}
                onChangeText={setWeightLb}
                placeholder="Weight (lb)"
                placeholderTextColor="#9CA3AF"
                keyboardType="decimal-pad"
              />
            ) : null}

            {loggingDef?.input === 'waist_in' ? (
              <TextInput
                style={styles.input}
                value={waistIn}
                onChangeText={setWaistIn}
                placeholder="Waist (inches)"
                placeholderTextColor="#9CA3AF"
                keyboardType="decimal-pad"
              />
            ) : null}

            {loggingDef?.input === 'blood_pressure' ? (
              <>
                <TextInput
                  style={styles.input}
                  value={bpSys}
                  onChangeText={setBpSys}
                  placeholder="Systolic"
                  placeholderTextColor="#9CA3AF"
                  keyboardType="number-pad"
                />
                <TextInput
                  style={styles.input}
                  value={bpDia}
                  onChangeText={setBpDia}
                  placeholder="Diastolic"
                  placeholderTextColor="#9CA3AF"
                  keyboardType="number-pad"
                />
              </>
            ) : null}

            {loggingDef?.input === 'symptoms' ? (
              <>
                <Text style={styles.modalSub}>
                  Rate each from 1 (worst) to 5 (best).
                </Text>
                {(
                  [
                    ['Bloating (1 worst – 5 best)', symBloat, setSymBloat],
                    ['Energy / focus (1 worst – 5 best)', symEnergy, setSymEnergy],
                    ['Digestion (1 worst – 5 best)', symDigest, setSymDigest],
                    ['Sleep quality (1 worst – 5 best)', symSleep, setSymSleep],
                  ] as const
                ).map(([label, val, setVal]) => (
                  <View key={label} style={styles.symRow}>
                    <Text style={styles.symLabel}>{label}</Text>
                    <TextInput
                      style={styles.symInput}
                      value={val}
                      onChangeText={setVal}
                      keyboardType="number-pad"
                      maxLength={1}
                    />
                  </View>
                ))}
              </>
            ) : null}

            <PrimaryButton
              label={savingMetric ? 'Saving…' : 'Save'}
              disabled={savingMetric}
              onPress={saveLog}
            />
            <Pressable
              style={styles.modalCancel}
              onPress={() => {
                setLogOpen(false);
                setLoggingDef(null);
              }}
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.canvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, paddingBottom: 24, flexGrow: 1 },
  sub: { color: Palette.neutral, marginBottom: 14 },
  alertCard: {
    backgroundColor: Palette.errorSoft,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#FFC5C0',
    borderRightWidth: 4,
    borderRightColor: Palette.error,
  },
  alertTitle: { fontWeight: '800', color: Palette.error, marginBottom: 4 },
  alertBody: { color: '#9B2C24', lineHeight: 20, fontSize: 14 },
  healthCard: {
    backgroundColor: Palette.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: Palette.border,
    marginBottom: 12,
  },
  healthMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 6,
  },
  cardTitle: {
    color: Palette.secondary,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  healthLine: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    color: Palette.ink,
  },
  meta: { marginTop: 6, color: Palette.neutral, lineHeight: 19, fontSize: 13 },
  sideBtn: {
    backgroundColor: Palette.primary,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    minWidth: 96,
    alignItems: 'center',
  },
  sideBtnDisabled: { opacity: 0.55 },
  sideBtnText: { color: Palette.white, fontWeight: '700', fontSize: 13 },
  upToDateBox: {
    borderWidth: 1.5,
    borderColor: Palette.neutral,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 96,
    backgroundColor: Palette.primarySoft,
  },
  upToDateCheck: {
    color: Palette.primary,
    fontWeight: '800',
    fontSize: 16,
    marginBottom: 2,
  },
  upToDateText: { color: Palette.ink, fontWeight: '700', fontSize: 12 },
  statusLine: {
    marginTop: 12,
    width: '100%',
    alignSelf: 'stretch',
    color: Palette.tertiary,
    fontSize: 13,
    lineHeight: 18,
  },
  measureBlock: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Palette.border,
  },
  measureTitle: {
    color: Palette.secondary,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 10,
  },
  measureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Palette.neutral,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    backgroundColor: Palette.surface,
  },
  checkBoxDone: {
    borderColor: Palette.primary,
    backgroundColor: Palette.primarySoft,
  },
  checkMark: { color: Palette.primary, fontWeight: '800', fontSize: 13 },
  measureTextCol: { flex: 1 },
  measureLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: Palette.ink,
    lineHeight: 20,
  },
  measureLabelDone: {
    color: Palette.neutral,
    textDecorationLine: 'line-through',
  },
  measureHint: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.neutral,
  },
  symRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  symLabel: { color: Palette.ink, fontSize: 14, flex: 1 },
  symInput: {
    width: 48,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    textAlign: 'center',
    color: Palette.ink,
    backgroundColor: Palette.canvas,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(28,42,14,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: Palette.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 18,
    paddingBottom: 28,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', color: Palette.ink },
  modalSub: { color: Palette.neutral, marginTop: 6, marginBottom: 12, lineHeight: 19 },
  providerRow: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Palette.canvas,
  },
  providerName: { fontWeight: '700', color: Palette.ink, fontSize: 16 },
  providerBlurb: { color: Palette.neutral, marginTop: 3, fontSize: 13, lineHeight: 18 },
  modalCancel: { paddingVertical: 14, alignItems: 'center' },
  modalCancelText: { color: Palette.neutral, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 10,
    color: Palette.ink,
    fontSize: 15,
  },
});
