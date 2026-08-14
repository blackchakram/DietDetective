export type PhotoKind = 'front_package' | 'ingredient_panel' | 'restaurant_meal';

export type SymptomContext =
  | 'onboarding'
  | 'elimination_day7'
  | 'challenge_morning'
  | 'daily_checkin';

export type IngredientSource = 'ocr' | 'grounded_label' | 'estimated';

export type InsightPhase = 'soft' | 'active';

export type ExperimentStatus =
  | 'offered'
  | 'eliminating'
  | 'challenge'
  | 'results_ready'
  | 'complete'
  | 'declined';

export type ParsedIngredient = {
  displayName: string;
  canonicalName: string;
  confidence: number;
  source: IngredientSource;
  category?: string | null;
};

export type MealParseResult = {
  productName?: string | null;
  brand?: string | null;
  ingredients: ParsedIngredient[];
  parseConfidence: number;
  groundingSources?: string[];
  notes?: string | null;
};

export type UserProfile = {
  id: string;
  created_at: string;
  timezone: string;
  typical_sleep_start: string;
  disclaimer_accepted_at: string | null;
  calibration_started_on: string | null;
  onboarding_completed_at: string | null;
  health_connected_at: string | null;
  health_provider: string | null;
  last_health_sync_at: string | null;
  gut_conditions_json: string;
  other_health_notes: string | null;
  test_results_pending: number;
};

export const GUT_CONDITION_OPTIONS = [
  { id: 'none', label: 'None that I know of' },
  { id: 'ibs', label: 'IBS (Irritable Bowel Syndrome)' },
  { id: 'ibd', label: "IBD (Crohn's / Ulcerative Colitis)" },
  { id: 'celiac', label: 'Celiac disease' },
  { id: 'gerd', label: 'GERD / acid reflux' },
  { id: 'sibo', label: 'SIBO' },
  { id: 'food_allergy', label: 'Known food allergy / intolerance' },
  { id: 'other', label: 'Other (describe on next screen)' },
] as const;

export type SymptomBaseline = {
  id: string;
  user_id: string;
  recorded_at: string;
  context: SymptomContext;
  experiment_id: string | null;
  fluid_bloating: number;
  energy_focus: number;
  digestion: number;
  sleep_quality: number;
  notes: string | null;
};

export type ManualMetricLog = {
  id: string;
  user_id: string;
  metric_id: string;
  recorded_at: string;
  value_real: number | null;
  value_json: string | null;
  notes: string | null;
};

export type MealLog = {
  id: string;
  user_id: string;
  captured_at: string;
  photo_uri: string | null;
  photo_kind: PhotoKind;
  raw_gemini_json: string | null;
  product_name: string | null;
  brand: string | null;
  parse_confidence: number;
  hours_before_sleep: number | null;
  late_meal_flag: number;
  grounding_sources_json: string | null;
};

export type MealIngredientRow = {
  meal_id: string;
  ingredient_id: string;
  display_name: string;
  confidence: number;
  source: IngredientSource;
  canonical_name?: string;
};

export type BiometricDailySummary = {
  id: string;
  user_id: string;
  sleep_date: string;
  sleep_start: string;
  sleep_end: string;
  hrv_rmssd_ms: number | null;
  rhr_bpm: number | null;
  skin_temp_delta_c: number | null;
  sleep_restlessness_score: number | null;
  spo2_avg_pct?: number | null;
  respiratory_rate_avg?: number | null;
  deep_sleep_fraction?: number | null;
  sleep_efficiency?: number | null;
  sleep_duration_hours?: number | null;
  steps_day?: number | null;
  exercise_minutes?: number | null;
  source: string;
  qc_flag: string | null;
};

export type InsightConfidenceTier = 'emerging' | 'established' | 'strong';

export type Insight = {
  id: string;
  user_id: string;
  ingredient_id: string;
  ingredient_name?: string;
  window_start: string;
  window_end: string;
  hit_rate: number;
  /** Primary metric mean % delta (kept name for backcompat; not always HRV). */
  mean_hrv_delta_pct: number;
  primary_metric?: string;
  metric_signals_json?: string;
  /** Longest lookback (days) that still supports this finding. */
  analysis_window_days?: number;
  /** emerging = short window only; established/strong = longer confirmation. */
  confidence_tier?: InsightConfidenceTier | string;
  /** How many lookback windows (14/30/60/90) independently confirmed. */
  windows_confirmed?: number;
  n_exposed: number;
  n_control: number;
  collinear_ingredient_ids_json: string;
  phase: InsightPhase;
  copy_template_id: string;
  created_at: string;
};

export type Experiment = {
  id: string;
  user_id: string;
  ingredient_id: string;
  ingredient_name?: string;
  status: ExperimentStatus;
  start_date: string | null;
  challenge_date: string | null;
  outcome_json: string | null;
  created_at: string;
};
