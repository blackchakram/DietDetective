/** Central knobs for correlation + Gemini. Easy to tune without rewriting parsers. */

export const GEMINI_MODEL =
  process.env.EXPO_PUBLIC_GEMINI_MODEL ?? 'gemini-2.5-flash';

export const LATE_MEAL_HOURS = 3;

/** Overnight HRV drop vs baseline that counts as a "hit" for an exposed night. */
export const HRV_HIT_DROP_PCT = 15;

/** Soft insights (days 8–14) need at least this many exposed nights. */
export const SOFT_MIN_EXPOSED = 3;

/** Active experiment offer threshold. */
export const ACTIVE_HIT_RATE = 0.8;

/** Default confidence by photo kind when Gemini omits a score. */
export const DEFAULT_CONFIDENCE = {
  ingredient_panel: 0.95,
  front_package: 0.85,
  restaurant_meal: 0.6,
} as const;

export const CALIBRATION_DAYS = 7;
export const SOFT_INSIGHT_DAYS = 14;
export const ROLLING_BASELINE_DAYS = 14;

/** Minimum days between correlation scans. */
export const MIN_DAYS_BETWEEN_SCANS = 3;

export const CO_OCCURRENCE_JACCARD = 0.4;

export const ELIMINATION_DAYS = 7;
