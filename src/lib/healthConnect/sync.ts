import { differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';
import { Platform } from 'react-native';

import { HEALTH_SYNC_DAYS, LATE_MEAL_HOURS } from '../config';
import { ensureLocalUser } from '../db';
import {
  listMeals,
  updateMealSleepJoin,
  upsertBiometricSummary,
} from '../db/queries';
import { newId } from '../id';
import { initializeHealthConnect } from './permissions';

type SleepSession = {
  startTime: string;
  endTime: string;
  stages?: { stage: number; startTime: string; endTime: string }[];
};

/** Health Connect SleepStageType (react-native-health-connect constants). */
const STAGE = {
  AWAKE: 1,
  SLEEPING: 2,
  OUT_OF_BED: 3,
  LIGHT: 4,
  DEEP: 5,
  REM: 6,
} as const;

function mean(nums: number[]): number | null {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function sleepDateForSession(startIso: string): string {
  const d = parseISO(startIso);
  // Sleep that starts after noon belongs to that calendar night; before noon → previous day.
  if (d.getHours() < 12) {
    return format(subDays(d, 1), 'yyyy-MM-dd');
  }
  return format(d, 'yyyy-MM-dd');
}

function stageMs(stages: SleepSession['stages'] | undefined) {
  let total = 0;
  let awake = 0;
  let deep = 0;
  let asleep = 0;
  for (const s of stages ?? []) {
    const ms =
      parseISO(s.endTime).getTime() - parseISO(s.startTime).getTime();
    if (ms <= 0) continue;
    total += ms;
    if (s.stage === STAGE.AWAKE || s.stage === STAGE.OUT_OF_BED) awake += ms;
    if (s.stage === STAGE.DEEP) deep += ms;
    if (
      s.stage === STAGE.SLEEPING ||
      s.stage === STAGE.LIGHT ||
      s.stage === STAGE.DEEP ||
      s.stage === STAGE.REM
    ) {
      asleep += ms;
    }
  }
  return { total, awake, deep, asleep };
}

function restlessnessFromStages(
  stages?: SleepSession['stages']
): number | null {
  const { total, awake } = stageMs(stages);
  if (total === 0) return null;
  return awake / total;
}

function deepFractionFromStages(
  stages?: SleepSession['stages']
): number | null {
  const { total, deep } = stageMs(stages);
  if (total === 0) return null;
  return deep / total;
}

function efficiencyFromStages(
  stages?: SleepSession['stages'],
  durationHours?: number
): number | null {
  const { total, asleep } = stageMs(stages);
  if (total > 0) return asleep / total;
  if (durationHours != null && durationHours > 0) return null;
  return null;
}

function inWindow(
  t: number,
  start: number,
  end: number
): boolean {
  return t >= start && t <= end;
}

export type SyncResult = {
  nightsUpserted: number;
  mealsJoined: number;
  warnings: string[];
  nights: {
    sleep_date: string;
    hrv_rmssd_ms: number | null;
    rhr_bpm: number | null;
    spo2_avg_pct: number | null;
    respiratory_rate_avg: number | null;
    sleep_restlessness_score: number | null;
    qc_flag: string | null;
  }[];
};

export async function syncHealthConnect(
  daysBack = HEALTH_SYNC_DAYS
): Promise<SyncResult> {
  const warnings: string[] = [];
  if (Platform.OS !== 'android') {
    return {
      nightsUpserted: 0,
      mealsJoined: 0,
      warnings: ['Health Connect is Android-only.'],
      nights: [],
    };
  }

  const ok = await initializeHealthConnect();
  if (!ok) {
    return {
      nightsUpserted: 0,
      mealsJoined: 0,
      warnings: ['Could not initialize Health Connect.'],
      nights: [],
    };
  }

  const { readRecords } = await import('react-native-health-connect');
  const user = await ensureLocalUser();
  const end = new Date();
  const start = subDays(end, daysBack);
  const timeRangeFilter = {
    operator: 'between' as const,
    startTime: start.toISOString(),
    endTime: end.toISOString(),
  };

  async function safeRead<T>(
    recordType: string,
    label: string
  ): Promise<T[]> {
    try {
      const res = await readRecords(recordType as 'SleepSession', {
        timeRangeFilter,
      });
      return res.records as T[];
    } catch (e) {
      warnings.push(`${label} read failed: ${String(e)}`);
      return [];
    }
  }

  const sleepSessions = await safeRead<SleepSession>(
    'SleepSession',
    'SleepSession'
  );

  const hrvRecords = await safeRead<{
    time: string;
    heartRateVariabilityMillis: number;
  }>('HeartRateVariabilityRmssd', 'HRV');

  const rhrRecords = await safeRead<{ time: string; beatsPerMinute: number }>(
    'RestingHeartRate',
    'RestingHeartRate'
  );

  const hrSamples = await safeRead<{
    startTime: string;
    endTime: string;
    samples?: { beatsPerMinute: number; time: string }[];
  }>('HeartRate', 'HeartRate');

  const skinRecords = await safeRead<{
    startTime: string;
    endTime: string;
    deltas?: { delta: { inCelsius: number }; time: string }[];
  }>('SkinTemperature', 'SkinTemperature');

  const spo2Records = await safeRead<{ time: string; percentage: number }>(
    'OxygenSaturation',
    'OxygenSaturation'
  );

  const respRecords = await safeRead<{ time: string; rate: number }>(
    'RespiratoryRate',
    'RespiratoryRate'
  );

  const stepRecords = await safeRead<{
    startTime: string;
    endTime: string;
    count: number;
  }>('Steps', 'Steps');

  const exerciseRecords = await safeRead<{
    startTime: string;
    endTime: string;
  }>('ExerciseSession', 'ExerciseSession');

  const nights: SyncResult['nights'] = [];
  let nightsUpserted = 0;

  for (const session of sleepSessions) {
    const sleepStart = parseISO(session.startTime);
    const sleepEnd = parseISO(session.endTime);
    const sleepStartMs = sleepStart.getTime();
    const sleepEndMs = sleepEnd.getTime();
    const sleep_date = sleepDateForSession(session.startTime);

    // Calendar day of the sleep_date (waking activity confounders)
    const dayStart = parseISO(`${sleep_date}T00:00:00`);
    const dayEnd = parseISO(`${sleep_date}T23:59:59.999`);

    const overnightHrv = hrvRecords
      .filter((r) => inWindow(parseISO(r.time).getTime(), sleepStartMs, sleepEndMs))
      .map((r) => r.heartRateVariabilityMillis);
    let hrv = mean(overnightHrv);

    const overnightRhr = rhrRecords
      .filter((r) =>
        inWindow(
          parseISO(r.time).getTime(),
          sleepStartMs,
          sleepEndMs + 6 * 3600_000
        )
      )
      .map((r) => r.beatsPerMinute);
    let rhr = mean(overnightRhr);

    if (rhr == null && hrSamples.length) {
      const bpm: number[] = [];
      for (const series of hrSamples) {
        for (const s of series.samples ?? []) {
          const t = parseISO(s.time).getTime();
          if (inWindow(t, sleepStartMs, sleepEndMs)) bpm.push(s.beatsPerMinute);
        }
      }
      rhr = mean(bpm);
      if (rhr != null && hrv == null && bpm.length > 5) {
        const diffs: number[] = [];
        for (let i = 1; i < bpm.length; i++) {
          diffs.push((bpm[i]! - bpm[i - 1]!) ** 2);
        }
        hrv = Math.sqrt(mean(diffs) ?? 0);
        warnings.push(
          `Used overnight HR proxy for HRV on ${sleep_date} (not true RMSSD).`
        );
      }
    }

    const skinDeltas: number[] = [];
    for (const rec of skinRecords) {
      for (const d of rec.deltas ?? []) {
        const t = parseISO(d.time).getTime();
        if (inWindow(t, sleepStartMs, sleepEndMs)) {
          skinDeltas.push(d.delta.inCelsius);
        }
      }
    }
    const skinDelta = mean(skinDeltas);

    const spo2 = mean(
      spo2Records
        .filter((r) =>
          inWindow(parseISO(r.time).getTime(), sleepStartMs, sleepEndMs)
        )
        .map((r) => r.percentage)
    );

    const resp = mean(
      respRecords
        .filter((r) =>
          inWindow(parseISO(r.time).getTime(), sleepStartMs, sleepEndMs)
        )
        .map((r) => r.rate)
    );

    let stepsDay = 0;
    for (const s of stepRecords) {
      const a = parseISO(s.startTime).getTime();
      const b = parseISO(s.endTime).getTime();
      // Count steps overlapping the wake day of sleep_date
      if (b >= dayStart.getTime() && a <= dayEnd.getTime()) {
        stepsDay += s.count;
      }
    }

    let exerciseMinutes = 0;
    for (const ex of exerciseRecords) {
      const a = parseISO(ex.startTime).getTime();
      const b = parseISO(ex.endTime).getTime();
      if (b >= dayStart.getTime() && a <= dayEnd.getTime()) {
        exerciseMinutes += Math.max(0, (b - a) / 60_000);
      }
    }

    const durationHours = (sleepEndMs - sleepStartMs) / 3_600_000;
    const restlessness = restlessnessFromStages(session.stages);
    const deepFrac = deepFractionFromStages(session.stages);
    const efficiency = efficiencyFromStages(session.stages, durationHours);

    let qc_flag: string | null = null;
    if (durationHours < 4) qc_flag = 'insufficient_sleep';
    else if (
      hrv == null &&
      rhr == null &&
      spo2 == null &&
      resp == null &&
      restlessness == null
    ) {
      qc_flag = 'missing_vitals';
    } else if (hrv == null) {
      qc_flag = 'missing_hrv';
    }

    await upsertBiometricSummary({
      id: newId(),
      user_id: user.id,
      sleep_date,
      sleep_start: session.startTime,
      sleep_end: session.endTime,
      hrv_rmssd_ms: hrv,
      rhr_bpm: rhr,
      skin_temp_delta_c: skinDelta,
      sleep_restlessness_score: restlessness,
      spo2_avg_pct: spo2,
      respiratory_rate_avg: resp,
      deep_sleep_fraction: deepFrac,
      sleep_efficiency: efficiency,
      sleep_duration_hours: durationHours,
      steps_day: stepsDay || null,
      exercise_minutes: exerciseMinutes || null,
      source: 'health_connect',
      qc_flag,
    });

    nights.push({
      sleep_date,
      hrv_rmssd_ms: hrv,
      rhr_bpm: rhr,
      spo2_avg_pct: spo2,
      respiratory_rate_avg: resp,
      sleep_restlessness_score: restlessness,
      qc_flag,
    });
    nightsUpserted += 1;
  }

  const meals = await listMeals();
  let mealsJoined = 0;
  const sortedSleep = [...sleepSessions].sort(
    (a, b) => parseISO(a.startTime).getTime() - parseISO(b.startTime).getTime()
  );

  for (const meal of meals) {
    const mealTime = parseISO(meal.captured_at).getTime();
    const next = sortedSleep.find(
      (s) => parseISO(s.startTime).getTime() > mealTime
    );
    if (!next) continue;
    const hours =
      (parseISO(next.startTime).getTime() - mealTime) / 3_600_000;
    const late = hours < LATE_MEAL_HOURS;
    await updateMealSleepJoin(meal.id, hours, late);
    mealsJoined += 1;
  }

  return { nightsUpserted, mealsJoined, warnings, nights };
}

export function daysSinceCalibration(startedOn: string | null): number {
  if (!startedOn) return 0;
  return Math.max(
    0,
    differenceInCalendarDays(new Date(), parseISO(startedOn))
  );
}
