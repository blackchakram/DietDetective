import {
  ACTIVE_HIT_RATE,
  CALIBRATION_DAYS,
  CO_OCCURRENCE_JACCARD,
  HRV_HIT_DROP_PCT,
  ROLLING_BASELINE_DAYS,
  SOFT_INSIGHT_DAYS,
  SOFT_MIN_EXPOSED,
} from '../config';
import { getUser, formatUserHealthContext } from '../db';
import {
  loadCorrelationDataset,
  recordCorrelationRun,
  replaceInsights,
} from '../db/queries';
import { daysSinceCalibration } from '../healthConnect/sync';
import { newId } from '../id';
import type { Insight, InsightPhase } from '../types';

function mean(nums: number[]): number | null {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function jaccard<T>(a: Set<T>, b: Set<T>): number {
  if (!a.size && !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

export type CorrelationResult = {
  phaseGate: 'calibration' | 'soft' | 'active';
  daysOfData: number;
  baselineHrv: number | null;
  insights: Insight[];
  notes: string;
};

export async function runCorrelationEngine(): Promise<CorrelationResult> {
  const user = await getUser();
  if (!user) {
    return {
      phaseGate: 'calibration',
      daysOfData: 0,
      baselineHrv: null,
      insights: [],
      notes: 'No local user profile.',
    };
  }

  const day = daysSinceCalibration(user.calibration_started_on);
  const phaseGate: CorrelationResult['phaseGate'] =
    day < CALIBRATION_DAYS
      ? 'calibration'
      : day < SOFT_INSIGHT_DAYS
        ? 'soft'
        : 'active';

  const { meals, mealIngredients, biometrics, ingredients } =
    await loadCorrelationDataset();

  const usableNights = biometrics.filter(
    (b) => b.hrv_rmssd_ms != null && b.qc_flag !== 'insufficient_sleep'
  );
  const daysOfData = usableNights.length;

  const recent = usableNights.slice(-ROLLING_BASELINE_DAYS);
  const baselineHrv = mean(recent.map((b) => b.hrv_rmssd_ms as number));

  if (phaseGate === 'calibration' || baselineHrv == null) {
    const notes =
      phaseGate === 'calibration'
        ? `Calibration day ${day + 1}/${CALIBRATION_DAYS}. Collecting baseline only.`
        : 'Not enough HRV nights for a baseline yet.';
    await replaceInsights([]);
    await recordCorrelationRun(daysOfData, notes);
    return { phaseGate, daysOfData, baselineHrv, insights: [], notes };
  }

  // Meal → night map (non-late meals only for ingredient scoring)
  type NightExposure = {
    sleep_date: string;
    hrv: number;
    weight: number;
    ingredientIds: Set<string>;
  };

  const nightMap = new Map<string, NightExposure>();
  for (const b of usableNights) {
    nightMap.set(b.sleep_date, {
      sleep_date: b.sleep_date,
      hrv: b.hrv_rmssd_ms as number,
      weight: 0,
      ingredientIds: new Set(),
    });
  }

  // Derive sleep_date from meal hours_before_sleep + captured_at via biometric sleep_start match
  for (const meal of meals) {
    if (meal.late_meal_flag === 1) continue;
    if (meal.hours_before_sleep == null) continue;

    const mealMs = new Date(meal.captured_at).getTime();
    const matched = usableNights.find((b) => {
      const start = new Date(b.sleep_start).getTime();
      return start > mealMs && start - mealMs < 36 * 3600_000;
    });
    if (!matched) continue;

    const night = nightMap.get(matched.sleep_date);
    if (!night) continue;

    const ings = mealIngredients.filter((mi) => mi.meal_id === meal.id);
    for (const mi of ings) {
      night.ingredientIds.add(mi.ingredient_id);
    }
    night.weight = Math.max(night.weight, meal.parse_confidence);
  }

  const nights = [...nightMap.values()];
  const ingredientIds = ingredients.map((i) => i.id);
  const mealSets = meals.map((m) => {
    const set = new Set(
      mealIngredients
        .filter((mi) => mi.meal_id === m.id)
        .map((mi) => mi.ingredient_id)
    );
    return set;
  });

  const insights: Insight[] = [];
  const now = new Date().toISOString();
  const window_start =
    recent[0]?.sleep_date ?? usableNights[0]?.sleep_date ?? now.slice(0, 10);
  const window_end =
    recent[recent.length - 1]?.sleep_date ??
    usableNights[usableNights.length - 1]?.sleep_date ??
    now.slice(0, 10);

  for (const ingredientId of ingredientIds) {
    const exposed = nights.filter((n) => n.ingredientIds.has(ingredientId));
    const control = nights.filter((n) => !n.ingredientIds.has(ingredientId));
    if (exposed.length === 0) continue;

    let weightedHits = 0;
    let weightSum = 0;
    const deltas: number[] = [];

    for (const n of exposed) {
      const w = Math.max(n.weight, 0.3);
      weightSum += w;
      const deltaPct = ((n.hrv - baselineHrv) / baselineHrv) * 100;
      deltas.push(deltaPct);
      if (deltaPct <= -HRV_HIT_DROP_PCT) weightedHits += w;
    }

    const hit_rate = weightSum > 0 ? weightedHits / weightSum : 0;
    const mean_hrv_delta_pct = mean(deltas) ?? 0;

    const minExposed =
      phaseGate === 'soft' ? SOFT_MIN_EXPOSED : SOFT_MIN_EXPOSED;
    if (exposed.length < minExposed) continue;

    // Soft: elevated hit rate; Active: >= 80%
    const softOk = phaseGate === 'soft' && hit_rate >= 0.5 && mean_hrv_delta_pct <= -8;
    const activeOk =
      phaseGate === 'active' &&
      hit_rate >= ACTIVE_HIT_RATE &&
      mean_hrv_delta_pct <= -HRV_HIT_DROP_PCT * 0.7;

    if (!softOk && !activeOk) continue;

    const phase: InsightPhase = phaseGate === 'soft' ? 'soft' : 'active';

    // Co-occurrence via Jaccard on meal indices containing each ingredient
    const collinear: string[] = [];
    for (const other of ingredientIds) {
      if (other === ingredientId) continue;
      const indicesA = new Set<number>();
      const indicesB = new Set<number>();
      mealSets.forEach((s, idx) => {
        if (s.has(ingredientId)) indicesA.add(idx);
        if (s.has(other)) indicesB.add(idx);
      });
      const jac = jaccard(indicesA, indicesB);
      if (jac >= CO_OCCURRENCE_JACCARD && indicesA.size >= 2) {
        collinear.push(other);
      }
    }

    insights.push({
      id: newId(),
      user_id: user.id,
      ingredient_id: ingredientId,
      window_start,
      window_end,
      hit_rate,
      mean_hrv_delta_pct,
      n_exposed: exposed.length,
      n_control: control.length,
      collinear_ingredient_ids_json: JSON.stringify(collinear.slice(0, 5)),
      phase,
      copy_template_id: phase === 'soft' ? 'early_signal' : 'active_correlation',
      created_at: now,
    });
  }

  insights.sort((a, b) => b.hit_rate - a.hit_rate);
  await replaceInsights(insights);
  const healthCtx = formatUserHealthContext(user);
  const notes = `Phase=${phaseGate}; nights=${daysOfData}; insights=${insights.length}${
    healthCtx ? `; healthContext=yes` : ''
  }`;
  await recordCorrelationRun(daysOfData, notes);

  return { phaseGate, daysOfData, baselineHrv, insights, notes };
}
