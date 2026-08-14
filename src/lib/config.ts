/** Central knobs for correlation + Gemini. Easy to tune without rewriting parsers. */

export const GEMINI_MODEL =
  process.env.EXPO_PUBLIC_GEMINI_MODEL ?? 'gemini-2.5-flash';

export const LATE_MEAL_HOURS = 3;

/** Overnight HRV drop vs baseline that counts as a "hit" for an exposed night. */
export const HRV_HIT_DROP_PCT = 15;

/** Soft insights need at least this many exposed nights (tightened). */
export const SOFT_MIN_EXPOSED = 4;

/** Soft-phase minimum hit rate (tightened from 0.5). */
export const SOFT_HIT_RATE = 0.65;

/** Active experiment offer threshold. */
export const ACTIVE_HIT_RATE = 0.8;

/** Control nights required before we trust exposed-vs-control. */
export const CONTROL_MIN_NIGHTS = 3;

/**
 * Exposed mean must be at least this % worse than control mean
 * (same units as metric % gap between group means).
 */
export const CONTROL_GAP_PCT = 4;

/** Default confidence by photo kind when Gemini omits a score. */
export const DEFAULT_CONFIDENCE = {
  ingredient_panel: 0.95,
  front_package: 0.85,
  restaurant_meal: 0.6,
} as const;

export const CALIBRATION_DAYS = 7;
export const SOFT_INSIGHT_DAYS = 14;
export const ROLLING_BASELINE_DAYS = 14;

/**
 * Re-evaluate correlations across expanding lookbacks.
 * Longer windows raise confidence; short-only signals wash out when longer data disagrees.
 */
export const CORRELATION_WINDOWS_DAYS = [14, 30, 60, 90] as const;

/** How many nights of Health Connect history to pull each sync. */
export const HEALTH_SYNC_DAYS = 90;

/** Minimum days between correlation scans. */
export const MIN_DAYS_BETWEEN_SCANS = 3;

export const CO_OCCURRENCE_JACCARD = 0.4;

export const ELIMINATION_DAYS = 7;
