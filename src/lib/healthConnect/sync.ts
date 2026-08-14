import { differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';
import { Platform } from 'react-native';

import { LATE_MEAL_HOURS } from '../config';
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

function restlessnessFromStages(
  stages?: SleepSession['stages']
): number | null {
  if (!stages?.length) return null;
  let total = 0;
  let restless = 0;
  for (const s of stages) {
    const ms =
      parseISO(s.endTime).getTime() - parseISO(s.startTime).getTime();
    if (ms <= 0) continue;
    total += ms;
    // Health Connect SleepStageType: AWAKE=1, OUT_OF_BED=2, LIGHT often higher — treat 1/2 as restless.
    if (s.stage === 1 || s.stage === 2) restless += ms;
  }
  if (total === 0) return null;
  return restless / total;
}

export type SyncResult = {
  nightsUpserted: number;
  mealsJoined: number;
  warnings: string[];
  nights: {
    sleep_date: string;
    hrv_rmssd_ms: number | null;
    rhr_bpm: number | null;
    sleep_restlessness_score: number | null;
    qc_flag: string | null;
  }[];
};

export async function syncHealthConnect(daysBack = 14): Promise<SyncResult> {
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

  let sleepSessions: SleepSession[] = [];
  try {
    const sleep = await readRecords('SleepSession', { timeRangeFilter });
    sleepSessions = sleep.records as SleepSession[];
  } catch (e) {
    warnings.push(`SleepSession read failed: ${String(e)}`);
  }

  let hrvRecords: { time: string; heartRateVariabilityMillis: number }[] = [];
  try {
    const hrv = await readRecords('HeartRateVariabilityRmssd', {
      timeRangeFilter,
    });
    hrvRecords = hrv.records as typeof hrvRecords;
  } catch (e) {
    warnings.push(
      `HRV read failed (Samsung may not write HRV to Health Connect): ${String(e)}`
    );
  }

  let rhrRecords: { time: string; beatsPerMinute: number }[] = [];
  try {
    const rhr = await readRecords('RestingHeartRate', { timeRangeFilter });
    rhrRecords = rhr.records as typeof rhrRecords;
  } catch (e) {
    warnings.push(`RestingHeartRate read failed: ${String(e)}`);
  }

  let hrSamples: { startTime: string; endTime: string; samples?: { beatsPerMinute: number; time: string }[] }[] = [];
  try {
    const hr = await readRecords('HeartRate', { timeRangeFilter });
    hrSamples = hr.records as typeof hrSamples;
  } catch {
    // optional fallback
  }

  let skinRecords: { startTime: string; endTime: string; deltas?: { delta: { inCelsius: number }; time: string }[] }[] = [];
  try {
    const skin = await readRecords('SkinTemperature', { timeRangeFilter });
    skinRecords = skin.records as typeof skinRecords;
  } catch (e) {
    warnings.push(`SkinTemperature unavailable: ${String(e)}`);
  }

  const nights: SyncResult['nights'] = [];
  let nightsUpserted = 0;

  for (const session of sleepSessions) {
    const sleepStart = parseISO(session.startTime);
    const sleepEnd = parseISO(session.endTime);
    const sleep_date = sleepDateForSession(session.startTime);

    const overnightHrv = hrvRecords
      .filter((r) => {
        const t = parseISO(r.time).getTime();
        return t >= sleepStart.getTime() && t <= sleepEnd.getTime();
      })
      .map((r) => r.heartRateVariabilityMillis);

    let hrv = mean(overnightHrv);

    const overnightRhr = rhrRecords
      .filter((r) => {
        const t = parseISO(r.time).getTime();
        return t >= sleepStart.getTime() && t <= sleepEnd.getTime() + 6 * 3600_000;
      })
      .map((r) => r.beatsPerMinute);
    let rhr = mean(overnightRhr);

    // Fallback: mean overnight HR samples as proxy if RHR missing
    if (rhr == null && hrSamples.length) {
      const bpm: number[] = [];
      for (const series of hrSamples) {
        for (const s of series.samples ?? []) {
          const t = parseISO(s.time).getTime();
          if (t >= sleepStart.getTime() && t <= sleepEnd.getTime()) {
            bpm.push(s.beatsPerMinute);
          }
        }
      }
      rhr = mean(bpm);
      if (rhr != null && hrv == null && bpm.length > 5) {
        // crude RMSSD-like proxy from successive differences — QC flagged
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

    let skinDelta: number | null = null;
    const skinDeltas: number[] = [];
    for (const rec of skinRecords) {
      for (const d of rec.deltas ?? []) {
        const t = parseISO(d.time).getTime();
        if (t >= sleepStart.getTime() && t <= sleepEnd.getTime()) {
          skinDeltas.push(d.delta.inCelsius);
        }
      }
    }
    skinDelta = mean(skinDeltas);

    const restlessness = restlessnessFromStages(session.stages);
    const durationHours =
      (sleepEnd.getTime() - sleepStart.getTime()) / 3_600_000;
    let qc_flag: string | null = null;
    if (durationHours < 4) qc_flag = 'insufficient_sleep';
    else if (hrv == null) qc_flag = 'missing_hrv';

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
      source: 'health_connect',
      qc_flag,
    });

    nights.push({
      sleep_date,
      hrv_rmssd_ms: hrv,
      rhr_bpm: rhr,
      sleep_restlessness_score: restlessness,
      qc_flag,
    });
    nightsUpserted += 1;
  }

  // Join meals → next sleep session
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
