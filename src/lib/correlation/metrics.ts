import type { BiometricDailySummary } from '../types';

/**
 * Outcome metrics for ingredient ↔ overnight biometric correlations.
 * Gemini is NOT used here — scoring is deterministic so results are auditable.
 *
 * `worseWhen`: which way a % change vs baseline counts as an adverse "hit".
 */
export type MetricId =
  | 'hrv'
  | 'rhr'
  | 'skin_temp'
  | 'restlessness'
  | 'spo2'
  | 'respiratory_rate'
  | 'deep_sleep'
  | 'sleep_efficiency';

export type MetricDef = {
  id: MetricId;
  /** Field on biometric_daily_summaries */
  field: keyof BiometricDailySummary;
  label: string;
  shortLabel: string;
  /** Human phrase: "sleeping HRV", "resting heart rate", … */
  phrase: string;
  worseWhen: 'lower' | 'higher';
  /** |%| move vs baseline that counts as a hit on an exposed night */
  hitDeltaPct: number;
  /** Soft-phase mean adverse move required (same sign convention as hit) */
  softMeanDeltaPct: number;
  /** Ranking weight when choosing primary signal (HRV preferred when present) */
  priority: number;
};

export const METRIC_DEFS: MetricDef[] = [
  {
    id: 'hrv',
    field: 'hrv_rmssd_ms',
    label: 'Heart rate variability (HRV)',
    shortLabel: 'HRV',
    phrase: 'sleeping HRV',
    worseWhen: 'lower',
    hitDeltaPct: 15,
    softMeanDeltaPct: 8,
    priority: 100,
  },
  {
    id: 'rhr',
    field: 'rhr_bpm',
    label: 'Resting heart rate',
    shortLabel: 'RHR',
    phrase: 'resting heart rate',
    worseWhen: 'higher',
    hitDeltaPct: 8,
    softMeanDeltaPct: 5,
    priority: 80,
  },
  {
    id: 'restlessness',
    field: 'sleep_restlessness_score',
    label: 'Sleep restlessness',
    shortLabel: 'Restlessness',
    phrase: 'sleep restlessness',
    worseWhen: 'higher',
    hitDeltaPct: 25,
    softMeanDeltaPct: 15,
    priority: 70,
  },
  {
    id: 'skin_temp',
    field: 'skin_temp_delta_c',
    label: 'Overnight skin temperature',
    shortLabel: 'Skin temp',
    phrase: 'overnight skin temperature',
    worseWhen: 'higher',
    hitDeltaPct: 40,
    softMeanDeltaPct: 25,
    priority: 60,
  },
  {
    id: 'spo2',
    field: 'spo2_avg_pct',
    label: 'Blood oxygen (SpO₂)',
    shortLabel: 'SpO₂',
    phrase: 'overnight blood oxygen',
    worseWhen: 'lower',
    hitDeltaPct: 2,
    softMeanDeltaPct: 1.2,
    priority: 55,
  },
  {
    id: 'respiratory_rate',
    field: 'respiratory_rate_avg',
    label: 'Respiratory rate',
    shortLabel: 'Breathing rate',
    phrase: 'overnight breathing rate',
    worseWhen: 'higher',
    hitDeltaPct: 10,
    softMeanDeltaPct: 6,
    priority: 50,
  },
  {
    id: 'deep_sleep',
    field: 'deep_sleep_fraction',
    label: 'Deep sleep share',
    shortLabel: 'Deep sleep',
    phrase: 'deep sleep share',
    worseWhen: 'lower',
    hitDeltaPct: 20,
    softMeanDeltaPct: 12,
    priority: 45,
  },
  {
    id: 'sleep_efficiency',
    field: 'sleep_efficiency',
    label: 'Sleep efficiency',
    shortLabel: 'Sleep efficiency',
    phrase: 'sleep efficiency',
    worseWhen: 'lower',
    hitDeltaPct: 8,
    softMeanDeltaPct: 5,
    priority: 40,
  },
];

export type MetricSignal = {
  metric_id: MetricId;
  label: string;
  phrase: string;
  worse_when: 'lower' | 'higher';
  hit_rate: number;
  /** Signed % change vs baseline (raw). */
  mean_delta_pct: number;
  /** Always ≥0: magnitude of adverse move when mean is adverse; else 0. */
  mean_adverse_pct: number;
  n_exposed: number;
  n_with_metric: number;
  direction_copy: string;
};

export function metricValue(
  row: BiometricDailySummary,
  def: MetricDef
): number | null {
  const v = row[def.field];
  return typeof v === 'number' && !Number.isNaN(v) ? v : null;
}

/** True if this night is a high-activity confounder (hard workout / huge step day). */
export function isActivityConfounder(row: BiometricDailySummary): boolean {
  if ((row.exercise_minutes ?? 0) >= 45) return true;
  if ((row.steps_day ?? 0) >= 15000) return true;
  return false;
}

export function nightHasAnyOutcome(row: BiometricDailySummary): boolean {
  return METRIC_DEFS.some((d) => metricValue(row, d) != null);
}

export function deltaPct(value: number, baseline: number): number | null {
  if (baseline === 0) return null;
  return ((value - baseline) / Math.abs(baseline)) * 100;
}

export function isAdverseHit(
  def: MetricDef,
  pct: number
): boolean {
  if (def.worseWhen === 'lower') return pct <= -def.hitDeltaPct;
  return pct >= def.hitDeltaPct;
}

export function isAdverseMean(
  def: MetricDef,
  meanPct: number
): boolean {
  if (def.worseWhen === 'lower') return meanPct <= -def.softMeanDeltaPct;
  return meanPct >= def.softMeanDeltaPct;
}

export function adverseMagnitude(def: MetricDef, meanPct: number): number {
  if (def.worseWhen === 'lower') return meanPct < 0 ? Math.abs(meanPct) : 0;
  return meanPct > 0 ? meanPct : 0;
}

export function directionCopy(def: MetricDef, meanPct: number): string {
  const mag = Math.abs(meanPct).toFixed(0);
  if (def.worseWhen === 'lower') {
    return meanPct <= 0
      ? `about ${mag}% lower`
      : `about ${mag}% higher (not adverse)`;
  }
  return meanPct >= 0
    ? `about ${mag}% higher`
    : `about ${mag}% lower (not adverse)`;
}

export function parseMetricSignals(json: string | null | undefined): MetricSignal[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as MetricSignal[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function metricDefById(id: string): MetricDef | undefined {
  return METRIC_DEFS.find((m) => m.id === id);
}
