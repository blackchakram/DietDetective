import {
  ACTIVE_HIT_RATE,
  CALIBRATION_DAYS,
  CONTROL_GAP_PCT,
  CONTROL_MIN_NIGHTS,
  CO_OCCURRENCE_JACCARD,
  CORRELATION_WINDOWS_DAYS,
  ROLLING_BASELINE_DAYS,
  SOFT_HIT_RATE,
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
import type {
  BiometricDailySummary,
  Insight,
  InsightConfidenceTier,
  InsightPhase,
} from '../types';
import {
  METRIC_DEFS,
  adverseMagnitude,
  deltaPct,
  directionCopy,
  isActivityConfounder,
  isAdverseHit,
  isAdverseMean,
  metricValue,
  nightHasAnyOutcome,
  type MetricDef,
  type MetricSignal,
} from './metrics';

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

type NightExposure = {
  sleep_date: string;
  row: BiometricDailySummary;
  weight: number;
  ingredientIds: Set<string>;
};

type WindowCandidate = {
  windowDays: number;
  window_start: string;
  window_end: string;
  hit_rate: number;
  mean_delta_pct: number;
  primary: MetricSignal;
  signals: MetricSignal[];
  n_exposed: number;
  n_control: number;
  phase: InsightPhase;
};

/** Exposed group mean must be worse than control by CONTROL_GAP_PCT. */
function exposedWorseThanControl(
  def: MetricDef,
  exposedVals: number[],
  controlVals: number[]
): boolean {
  if (controlVals.length < CONTROL_MIN_NIGHTS) return false;
  const e = mean(exposedVals);
  const c = mean(controlVals);
  if (e == null || c == null || c === 0) return false;
  const gapPct = ((e - c) / Math.abs(c)) * 100;
  if (def.worseWhen === 'lower') return gapPct <= -CONTROL_GAP_PCT;
  return gapPct >= CONTROL_GAP_PCT;
}

function scoreIngredientInWindow(args: {
  ingredientId: string;
  nights: NightExposure[];
  windowDays: number;
  phaseGate: 'soft' | 'active';
}): WindowCandidate | null {
  const { ingredientId, nights, windowDays, phaseGate } = args;
  if (nights.length < SOFT_MIN_EXPOSED) return null;

  const windowNights = nights.slice(-windowDays);
  if (windowNights.length < SOFT_MIN_EXPOSED) return null;

  // Baseline from control-ish recent slice inside the window (prefer non-exposed).
  const baselineSlice = windowNights.slice(-ROLLING_BASELINE_DAYS);
  const exposed = windowNights.filter((n) =>
    n.ingredientIds.has(ingredientId)
  );
  const control = windowNights.filter(
    (n) => !n.ingredientIds.has(ingredientId)
  );
  if (exposed.length < SOFT_MIN_EXPOSED) return null;
  if (control.length < CONTROL_MIN_NIGHTS) return null;

  const baselines = new Map<string, number>();
  for (const def of METRIC_DEFS) {
    // Prefer control nights for baseline so exposure doesn't contaminate as much.
    const pool =
      control.length >= CONTROL_MIN_NIGHTS ? control : baselineSlice;
    const vals = pool
      .map((n) => metricValue(n.row, def))
      .filter((v): v is number => v != null);
    const m = mean(vals.slice(-ROLLING_BASELINE_DAYS));
    if (m != null) baselines.set(def.id, m);
  }
  if (!baselines.size) return null;

  const signals: MetricSignal[] = [];
  const minHit = phaseGate === 'soft' ? SOFT_HIT_RATE : ACTIVE_HIT_RATE;

  for (const def of METRIC_DEFS) {
    const baseline = baselines.get(def.id);
    if (baseline == null) continue;

    const exposedWith = exposed.filter((n) => metricValue(n.row, def) != null);
    const controlWith = control.filter((n) => metricValue(n.row, def) != null);
    if (exposedWith.length < SOFT_MIN_EXPOSED) continue;
    if (
      !exposedWorseThanControl(
        def,
        exposedWith.map((n) => metricValue(n.row, def)!),
        controlWith.map((n) => metricValue(n.row, def)!)
      )
    ) {
      continue;
    }

    let weightedHits = 0;
    let weightSum = 0;
    const deltas: number[] = [];

    for (const n of exposedWith) {
      const val = metricValue(n.row, def)!;
      const pct = deltaPct(val, baseline);
      if (pct == null) continue;
      const w = Math.max(n.weight, 0.3);
      weightSum += w;
      deltas.push(pct);
      if (isAdverseHit(def, pct)) weightedHits += w;
    }
    if (!deltas.length || weightSum === 0) continue;

    const hit_rate = weightedHits / weightSum;
    const mean_delta_pct = mean(deltas) ?? 0;
    const mean_adverse_pct = adverseMagnitude(def, mean_delta_pct);

    const softOk =
      phaseGate === 'soft' &&
      hit_rate >= minHit &&
      isAdverseMean(def, mean_delta_pct);
    const activeOk =
      phaseGate === 'active' &&
      hit_rate >= minHit &&
      mean_adverse_pct >= def.hitDeltaPct * 0.7;

    if (!softOk && !activeOk) continue;

    signals.push({
      metric_id: def.id,
      label: def.label,
      phrase: def.phrase,
      worse_when: def.worseWhen,
      hit_rate,
      mean_delta_pct,
      mean_adverse_pct,
      n_exposed: exposedWith.length,
      n_with_metric: exposedWith.length,
      direction_copy: directionCopy(def, mean_delta_pct),
    });
  }

  if (!signals.length) return null;

  signals.sort((a, b) => {
    const pa = METRIC_DEFS.find((m) => m.id === a.metric_id)?.priority ?? 0;
    const pb = METRIC_DEFS.find((m) => m.id === b.metric_id)?.priority ?? 0;
    if (pb !== pa) return pb - pa;
    return b.hit_rate - a.hit_rate;
  });

  const primary = signals[0]!;
  const corroboration =
    signals.length >= 2 ? Math.min(0.08, (signals.length - 1) * 0.03) : 0;

  return {
    windowDays,
    window_start: windowNights[0]!.sleep_date,
    window_end: windowNights[windowNights.length - 1]!.sleep_date,
    hit_rate: Math.min(1, primary.hit_rate + corroboration),
    mean_delta_pct: primary.mean_delta_pct,
    primary,
    signals,
    n_exposed: exposed.length,
    n_control: control.length,
    phase: phaseGate === 'soft' ? 'soft' : 'active',
  };
}

function tierFor(
  windowsConfirmed: number,
  longestWindow: number
): InsightConfidenceTier {
  if (windowsConfirmed >= 3 || longestWindow >= 60) return 'strong';
  if (windowsConfirmed >= 2 || longestWindow >= 30) return 'established';
  return 'emerging';
}

/**
 * Deterministic multi-metric, multi-window correlation engine.
 * Re-scores 14/30/60/90-day lookbacks each run: confirms, surfaces new, or drops stale.
 */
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

  const usableSorted = [...biometrics]
    .filter(
      (b) =>
        b.qc_flag !== 'insufficient_sleep' &&
        nightHasAnyOutcome(b) &&
        !isActivityConfounder(b)
    )
    .sort((a, b) => a.sleep_date.localeCompare(b.sleep_date));

  const daysOfData = usableSorted.length;
  const recent = usableSorted.slice(-ROLLING_BASELINE_DAYS);
  const baselineHrv = mean(
    recent
      .map((b) => b.hrv_rmssd_ms)
      .filter((v): v is number => v != null)
  );

  if (phaseGate === 'calibration' || recent.length === 0) {
    const notes =
      phaseGate === 'calibration'
        ? `Calibration day ${day + 1}/${CALIBRATION_DAYS}. Collecting baseline only.`
        : 'Not enough biometric nights for a baseline yet.';
    await replaceInsights([]);
    await recordCorrelationRun(daysOfData, notes);
    return { phaseGate, daysOfData, baselineHrv, insights: [], notes };
  }

  const scorePhase: 'soft' | 'active' =
    phaseGate === 'soft' ? 'soft' : 'active';

  const nightMap = new Map<string, NightExposure>();
  for (const b of usableSorted) {
    nightMap.set(b.sleep_date, {
      sleep_date: b.sleep_date,
      row: b,
      weight: 0,
      ingredientIds: new Set(),
    });
  }

  for (const meal of meals) {
    if (meal.late_meal_flag === 1) continue;
    if (meal.hours_before_sleep == null) continue;

    const mealMs = new Date(meal.captured_at).getTime();
    const matched = usableSorted.find((b) => {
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

  const nights = [...nightMap.values()].sort((a, b) =>
    a.sleep_date.localeCompare(b.sleep_date)
  );
  const ingredientIds = ingredients.map((i) => i.id);
  const mealSets = meals.map((m) => {
    const set = new Set(
      mealIngredients
        .filter((mi) => mi.meal_id === m.id)
        .map((mi) => mi.ingredient_id)
    );
    return set;
  });

  const now = new Date().toISOString();
  const insights: Insight[] = [];
  let washedOut = 0;

  for (const ingredientId of ingredientIds) {
    const byWindow: WindowCandidate[] = [];

    for (const windowDays of CORRELATION_WINDOWS_DAYS) {
      // Only evaluate a window if we have enough nights to make it meaningful.
      if (nights.length < Math.min(windowDays, SOFT_MIN_EXPOSED + CONTROL_MIN_NIGHTS)) {
        continue;
      }
      // Need roughly half the window present before trusting that lookback.
      if (windowDays > 14 && nights.length < windowDays * 0.5) {
        continue;
      }

      const candidate = scoreIngredientInWindow({
        ingredientId,
        nights,
        windowDays,
        phaseGate: scorePhase,
      });

      if (candidate) byWindow.push(candidate);
    }

    if (!byWindow.length) continue;

    // Washout: short-window-only signal that fails when 30d+ data is available.
    const onlyShort =
      byWindow.length === 1 && byWindow[0]!.windowDays === 14;
    const hasLongerData = nights.length >= 30;
    if (onlyShort && hasLongerData) {
      const stillAt30 = scoreIngredientInWindow({
        ingredientId,
        nights,
        windowDays: 30,
        phaseGate: scorePhase,
      });
      if (!stillAt30) {
        washedOut += 1;
        continue;
      }
      byWindow.push(stillAt30);
    }

    byWindow.sort((a, b) => b.windowDays - a.windowDays);
    const best = byWindow[0]!;
    const windows_confirmed = byWindow.length;
    const confidence_tier = tierFor(windows_confirmed, best.windowDays);

    // Soft phase: emerging OK. Active: prefer established+; allow emerging only if multi-metric.
    if (
      scorePhase === 'active' &&
      confidence_tier === 'emerging' &&
      best.signals.length < 2
    ) {
      // Keep as soft-labeled early signal rather than active test offer.
      best.phase = 'soft';
    }

    const windowBoost = Math.min(0.1, (windows_confirmed - 1) * 0.03);
    const hit_rate = Math.min(1, best.hit_rate + windowBoost);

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

    const phase: InsightPhase = best.phase;
    const copy_template_id =
      phase === 'soft'
        ? 'early_signal'
        : confidence_tier === 'strong'
          ? 'strong_correlation'
          : 'active_correlation';

    insights.push({
      id: newId(),
      user_id: user.id,
      ingredient_id: ingredientId,
      window_start: best.window_start,
      window_end: best.window_end,
      hit_rate,
      mean_hrv_delta_pct: best.mean_delta_pct,
      primary_metric: best.primary.metric_id,
      metric_signals_json: JSON.stringify(best.signals),
      analysis_window_days: best.windowDays,
      confidence_tier,
      windows_confirmed,
      n_exposed: best.n_exposed,
      n_control: best.n_control,
      collinear_ingredient_ids_json: JSON.stringify(collinear.slice(0, 5)),
      phase,
      copy_template_id,
      created_at: now,
    });
  }

  insights.sort((a, b) => {
    const tierRank = (t?: string) =>
      t === 'strong' ? 3 : t === 'established' ? 2 : 1;
    const d = tierRank(b.confidence_tier) - tierRank(a.confidence_tier);
    if (d !== 0) return d;
    return b.hit_rate - a.hit_rate;
  });

  await replaceInsights(insights);
  const healthCtx = formatUserHealthContext(user);
  const notes = `Phase=${phaseGate}; nights=${daysOfData}; insights=${insights.length}; washedOut=${washedOut}; windows=${CORRELATION_WINDOWS_DAYS.join('/')}${
    healthCtx ? `; healthContext=yes` : ''
  }`;
  await recordCorrelationRun(daysOfData, notes);

  return { phaseGate, daysOfData, baselineHrv, insights, notes };
}
