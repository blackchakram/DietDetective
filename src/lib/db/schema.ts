export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  typical_sleep_start TEXT NOT NULL DEFAULT '23:00',
  disclaimer_accepted_at TEXT,
  calibration_started_on TEXT,
  onboarding_completed_at TEXT,
  health_connected_at TEXT,
  health_provider TEXT,
  last_health_sync_at TEXT,
  gut_conditions_json TEXT NOT NULL DEFAULT '[]',
  other_health_notes TEXT,
  test_results_pending INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS symptom_baselines (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  context TEXT NOT NULL,
  experiment_id TEXT,
  fluid_bloating INTEGER NOT NULL CHECK (fluid_bloating BETWEEN 1 AND 5),
  energy_focus INTEGER NOT NULL CHECK (energy_focus BETWEEN 1 AND 5),
  digestion INTEGER NOT NULL CHECK (digestion BETWEEN 1 AND 5),
  sleep_quality INTEGER NOT NULL CHECK (sleep_quality BETWEEN 1 AND 5),
  notes TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS manual_metric_logs (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  metric_id TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  value_real REAL,
  value_json TEXT,
  notes TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS ingredients (
  id TEXT PRIMARY KEY NOT NULL,
  canonical_name TEXT NOT NULL UNIQUE,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  category TEXT
);

CREATE TABLE IF NOT EXISTS meal_logs (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  photo_uri TEXT,
  photo_kind TEXT NOT NULL,
  raw_gemini_json TEXT,
  product_name TEXT,
  brand TEXT,
  parse_confidence REAL NOT NULL DEFAULT 0.6,
  hours_before_sleep REAL,
  late_meal_flag INTEGER NOT NULL DEFAULT 0,
  grounding_sources_json TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS meal_ingredients (
  meal_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  confidence REAL NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY (meal_id, ingredient_id),
  FOREIGN KEY (meal_id) REFERENCES meal_logs(id) ON DELETE CASCADE,
  FOREIGN KEY (ingredient_id) REFERENCES ingredients(id)
);

CREATE TABLE IF NOT EXISTS biometric_daily_summaries (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  sleep_date TEXT NOT NULL,
  sleep_start TEXT NOT NULL,
  sleep_end TEXT NOT NULL,
  hrv_rmssd_ms REAL,
  rhr_bpm REAL,
  skin_temp_delta_c REAL,
  sleep_restlessness_score REAL,
  spo2_avg_pct REAL,
  respiratory_rate_avg REAL,
  deep_sleep_fraction REAL,
  sleep_efficiency REAL,
  sleep_duration_hours REAL,
  steps_day REAL,
  exercise_minutes REAL,
  source TEXT NOT NULL DEFAULT 'health_connect',
  qc_flag TEXT,
  UNIQUE(user_id, sleep_date),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS insights (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  hit_rate REAL NOT NULL,
  mean_hrv_delta_pct REAL NOT NULL,
  primary_metric TEXT NOT NULL DEFAULT 'hrv',
  metric_signals_json TEXT NOT NULL DEFAULT '[]',
  analysis_window_days INTEGER NOT NULL DEFAULT 14,
  confidence_tier TEXT NOT NULL DEFAULT 'emerging',
  windows_confirmed INTEGER NOT NULL DEFAULT 1,
  n_exposed INTEGER NOT NULL,
  n_control INTEGER NOT NULL,
  collinear_ingredient_ids_json TEXT NOT NULL DEFAULT '[]',
  phase TEXT NOT NULL,
  copy_template_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (ingredient_id) REFERENCES ingredients(id)
);

CREATE TABLE IF NOT EXISTS experiments (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  status TEXT NOT NULL,
  start_date TEXT,
  challenge_date TEXT,
  outcome_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (ingredient_id) REFERENCES ingredients(id)
);

CREATE TABLE IF NOT EXISTS correlation_runs (
  id TEXT PRIMARY KEY NOT NULL,
  ran_at TEXT NOT NULL,
  days_of_data INTEGER NOT NULL,
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_meals_captured ON meal_logs(captured_at);
CREATE INDEX IF NOT EXISTS idx_bio_sleep_date ON biometric_daily_summaries(sleep_date);
CREATE INDEX IF NOT EXISTS idx_meal_ingredients_ingredient ON meal_ingredients(ingredient_id);
CREATE INDEX IF NOT EXISTS idx_manual_metrics_id_time ON manual_metric_logs(metric_id, recorded_at);
`;
