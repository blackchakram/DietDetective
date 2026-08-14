import { canonicalizeIngredient, newId } from '../id';
import type {
  BiometricDailySummary,
  Experiment,
  ExperimentStatus,
  Insight,
  MealIngredientRow,
  MealLog,
  MealParseResult,
  PhotoKind,
  SymptomBaseline,
  SymptomContext,
} from '../types';
import { ensureLocalUser, getDb } from './index';

export async function saveSymptomBaseline(input: {
  context: SymptomContext;
  experimentId?: string | null;
  fluid_bloating: number;
  energy_focus: number;
  digestion: number;
  sleep_quality: number;
  notes?: string | null;
}): Promise<SymptomBaseline> {
  const user = await ensureLocalUser();
  const db = await getDb();
  const row: SymptomBaseline = {
    id: newId(),
    user_id: user.id,
    recorded_at: new Date().toISOString(),
    context: input.context,
    experiment_id: input.experimentId ?? null,
    fluid_bloating: input.fluid_bloating,
    energy_focus: input.energy_focus,
    digestion: input.digestion,
    sleep_quality: input.sleep_quality,
    notes: input.notes ?? null,
  };
  await db.runAsync(
    `INSERT INTO symptom_baselines
     (id, user_id, recorded_at, context, experiment_id, fluid_bloating, energy_focus, digestion, sleep_quality, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.user_id,
      row.recorded_at,
      row.context,
      row.experiment_id,
      row.fluid_bloating,
      row.energy_focus,
      row.digestion,
      row.sleep_quality,
      row.notes,
    ]
  );
  return row;
}

export async function getLatestOnboardingBaseline(): Promise<SymptomBaseline | null> {
  const db = await getDb();
  return db.getFirstAsync<SymptomBaseline>(
    `SELECT * FROM symptom_baselines WHERE context = 'onboarding' ORDER BY recorded_at DESC LIMIT 1`
  );
}

async function upsertIngredient(
  canonicalName: string,
  category?: string | null
): Promise<string> {
  const db = await getDb();
  const existing = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM ingredients WHERE canonical_name = ?`,
    [canonicalName]
  );
  if (existing) {
    if (category) {
      await db.runAsync(
        `UPDATE ingredients SET category = COALESCE(category, ?) WHERE id = ?`,
        [category, existing.id]
      );
    }
    return existing.id;
  }
  const id = newId();
  await db.runAsync(
    `INSERT INTO ingredients (id, canonical_name, aliases_json, category) VALUES (?, ?, '[]', ?)`,
    [id, canonicalName, category ?? null]
  );
  return id;
}

export async function saveMealLog(input: {
  photoUri: string | null;
  photoKind: PhotoKind;
  capturedAt: string;
  parse: MealParseResult;
  rawJson: string;
}): Promise<string> {
  const user = await ensureLocalUser();
  const db = await getDb();
  const mealId = newId();

  await db.runAsync(
    `INSERT INTO meal_logs
     (id, user_id, captured_at, photo_uri, photo_kind, raw_gemini_json, product_name, brand, parse_confidence, hours_before_sleep, late_meal_flag, grounding_sources_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)`,
    [
      mealId,
      user.id,
      input.capturedAt,
      input.photoUri,
      input.photoKind,
      input.rawJson,
      input.parse.productName ?? null,
      input.parse.brand ?? null,
      input.parse.parseConfidence,
      input.parse.groundingSources
        ? JSON.stringify(input.parse.groundingSources)
        : null,
    ]
  );

  for (const ing of input.parse.ingredients) {
    const canonical = canonicalizeIngredient(ing.canonicalName || ing.displayName);
    if (!canonical) continue;
    const ingredientId = await upsertIngredient(canonical, ing.category);
    await db.runAsync(
      `INSERT OR REPLACE INTO meal_ingredients (meal_id, ingredient_id, display_name, confidence, source)
       VALUES (?, ?, ?, ?, ?)`,
      [mealId, ingredientId, ing.displayName, ing.confidence, ing.source]
    );
  }

  return mealId;
}

export async function listMeals(): Promise<MealLog[]> {
  const db = await getDb();
  return db.getAllAsync<MealLog>(
    `SELECT * FROM meal_logs ORDER BY captured_at DESC`
  );
}

export async function listLoggedIngredients(): Promise<
  { id: string; canonical_name: string; display_name: string; use_count: number }[]
> {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT i.id, i.canonical_name,
            MIN(mi.display_name) AS display_name,
            COUNT(mi.meal_id) AS use_count
     FROM ingredients i
     JOIN meal_ingredients mi ON mi.ingredient_id = i.id
     GROUP BY i.id
     ORDER BY use_count DESC, i.canonical_name ASC`
  );
}

export async function getMeal(id: string): Promise<MealLog | null> {
  const db = await getDb();
  return db.getFirstAsync<MealLog>(`SELECT * FROM meal_logs WHERE id = ?`, [id]);
}

export async function getMealIngredients(
  mealId: string
): Promise<MealIngredientRow[]> {
  const db = await getDb();
  return db.getAllAsync<MealIngredientRow>(
    `SELECT mi.*, i.canonical_name
     FROM meal_ingredients mi
     JOIN ingredients i ON i.id = mi.ingredient_id
     WHERE mi.meal_id = ?
     ORDER BY mi.confidence DESC`,
    [mealId]
  );
}

export async function upsertBiometricSummary(
  row: Omit<BiometricDailySummary, 'id'> & { id?: string }
): Promise<void> {
  const db = await getDb();
  const id = row.id ?? newId();
  await db.runAsync(
    `INSERT INTO biometric_daily_summaries
     (id, user_id, sleep_date, sleep_start, sleep_end, hrv_rmssd_ms, rhr_bpm, skin_temp_delta_c, sleep_restlessness_score, source, qc_flag)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, sleep_date) DO UPDATE SET
       sleep_start = excluded.sleep_start,
       sleep_end = excluded.sleep_end,
       hrv_rmssd_ms = excluded.hrv_rmssd_ms,
       rhr_bpm = excluded.rhr_bpm,
       skin_temp_delta_c = excluded.skin_temp_delta_c,
       sleep_restlessness_score = excluded.sleep_restlessness_score,
       source = excluded.source,
       qc_flag = excluded.qc_flag`,
    [
      id,
      row.user_id,
      row.sleep_date,
      row.sleep_start,
      row.sleep_end,
      row.hrv_rmssd_ms,
      row.rhr_bpm,
      row.skin_temp_delta_c,
      row.sleep_restlessness_score,
      row.source,
      row.qc_flag,
    ]
  );
}

export async function listBiometrics(limit = 14): Promise<BiometricDailySummary[]> {
  const db = await getDb();
  return db.getAllAsync<BiometricDailySummary>(
    `SELECT * FROM biometric_daily_summaries ORDER BY sleep_date DESC LIMIT ?`,
    [limit]
  );
}

export async function updateMealSleepJoin(
  mealId: string,
  hoursBeforeSleep: number,
  lateMealFlag: boolean
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE meal_logs SET hours_before_sleep = ?, late_meal_flag = ? WHERE id = ?`,
    [hoursBeforeSleep, lateMealFlag ? 1 : 0, mealId]
  );
}

export async function replaceInsights(rows: Insight[]): Promise<void> {
  const db = await getDb();
  await db.execAsync(`DELETE FROM insights`);
  for (const row of rows) {
    await db.runAsync(
      `INSERT INTO insights
       (id, user_id, ingredient_id, window_start, window_end, hit_rate, mean_hrv_delta_pct, n_exposed, n_control, collinear_ingredient_ids_json, phase, copy_template_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.user_id,
        row.ingredient_id,
        row.window_start,
        row.window_end,
        row.hit_rate,
        row.mean_hrv_delta_pct,
        row.n_exposed,
        row.n_control,
        row.collinear_ingredient_ids_json,
        row.phase,
        row.copy_template_id,
        row.created_at,
      ]
    );
  }
}

export async function listInsights(): Promise<Insight[]> {
  const db = await getDb();
  return db.getAllAsync<Insight>(
    `SELECT ins.*, i.canonical_name AS ingredient_name
     FROM insights ins
     JOIN ingredients i ON i.id = ins.ingredient_id
     ORDER BY ins.hit_rate DESC, ins.mean_hrv_delta_pct ASC`
  );
}

export async function recordCorrelationRun(
  daysOfData: number,
  notes: string
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO correlation_runs (id, ran_at, days_of_data, notes) VALUES (?, ?, ?, ?)`,
    [newId(), new Date().toISOString(), daysOfData, notes]
  );
}

/** Dev/demo helper: guarantee sample Diet Findings after a scan. */
export async function seedTestActiveCorrelation(): Promise<void> {
  const user = await ensureLocalUser();
  const db = await getDb();

  async function ensureIngredient(
    canonical: string,
    aliases: string[],
    category: string
  ): Promise<string> {
    const existing = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM ingredients WHERE canonical_name = ?`,
      [canonical]
    );
    if (existing) return existing.id;
    const id = newId();
    await db.runAsync(
      `INSERT INTO ingredients (id, canonical_name, aliases_json, category)
       VALUES (?, ?, ?, ?)`,
      [id, canonical, JSON.stringify(aliases), category]
    );
    return id;
  }

  const tomatoId = await ensureIngredient('tomato', ['tomatoes'], 'nightshade');
  const milkId = await ensureIngredient('milk', ['dairy milk'], 'dairy');
  const soyId = await ensureIngredient('soy', ['soya'], 'legume');

  const now = new Date().toISOString();
  const end = now.slice(0, 10);
  const start = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);

  await db.runAsync(`DELETE FROM insights`);

  // Clear single-ingredient finding
  await db.runAsync(
    `INSERT INTO insights
     (id, user_id, ingredient_id, window_start, window_end, hit_rate, mean_hrv_delta_pct,
      n_exposed, n_control, collinear_ingredient_ids_json, phase, copy_template_id, created_at)
     VALUES (?, ?, ?, ?, ?, 0.82, -16.5, 5, 4, '[]', 'active', 'active_correlation', ?)`,
    [newId(), user.id, tomatoId, start, end, now]
  );

  // Unclear multi-suspect finding (milk vs soy)
  await db.runAsync(
    `INSERT INTO insights
     (id, user_id, ingredient_id, window_start, window_end, hit_rate, mean_hrv_delta_pct,
      n_exposed, n_control, collinear_ingredient_ids_json, phase, copy_template_id, created_at)
     VALUES (?, ?, ?, ?, ?, 0.74, -14.0, 6, 4, ?, 'active', 'active_correlation', ?)`,
    [newId(), user.id, milkId, start, end, JSON.stringify([soyId]), now]
  );
}

export async function getLastCorrelationRun(): Promise<{
  id: string;
  ran_at: string;
  days_of_data: number;
  notes: string | null;
} | null> {
  const db = await getDb();
  return db.getFirstAsync(
    `SELECT * FROM correlation_runs ORDER BY ran_at DESC LIMIT 1`
  );
}

export async function createExperiment(input: {
  ingredientId: string;
  status?: ExperimentStatus;
}): Promise<Experiment> {
  const user = await ensureLocalUser();
  const db = await getDb();
  const row: Experiment = {
    id: newId(),
    user_id: user.id,
    ingredient_id: input.ingredientId,
    status: input.status ?? 'offered',
    start_date: null,
    challenge_date: null,
    outcome_json: null,
    created_at: new Date().toISOString(),
  };
  await db.runAsync(
    `INSERT INTO experiments (id, user_id, ingredient_id, status, start_date, challenge_date, outcome_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.user_id,
      row.ingredient_id,
      row.status,
      row.start_date,
      row.challenge_date,
      row.outcome_json,
      row.created_at,
    ]
  );
  return row;
}

export async function updateExperiment(
  id: string,
  patch: Partial<
    Pick<Experiment, 'status' | 'start_date' | 'challenge_date' | 'outcome_json'>
  >
): Promise<void> {
  const db = await getDb();
  const current = await db.getFirstAsync<Experiment>(
    `SELECT * FROM experiments WHERE id = ?`,
    [id]
  );
  if (!current) return;
  await db.runAsync(
    `UPDATE experiments SET status = ?, start_date = ?, challenge_date = ?, outcome_json = ? WHERE id = ?`,
    [
      patch.status ?? current.status,
      patch.start_date !== undefined ? patch.start_date : current.start_date,
      patch.challenge_date !== undefined
        ? patch.challenge_date
        : current.challenge_date,
      patch.outcome_json !== undefined
        ? patch.outcome_json
        : current.outcome_json,
      id,
    ]
  );
}

export async function listExperiments(): Promise<Experiment[]> {
  const db = await getDb();
  return db.getAllAsync<Experiment>(
    `SELECT e.*, i.canonical_name AS ingredient_name
     FROM experiments e
     JOIN ingredients i ON i.id = e.ingredient_id
     ORDER BY e.created_at DESC`
  );
}

export async function getExperiment(id: string): Promise<Experiment | null> {
  const db = await getDb();
  return db.getFirstAsync<Experiment>(
    `SELECT e.*, i.canonical_name AS ingredient_name
     FROM experiments e
     JOIN ingredients i ON i.id = e.ingredient_id
     WHERE e.id = ?`,
    [id]
  );
}

export async function getActiveExperiment(): Promise<Experiment | null> {
  const db = await getDb();
  return db.getFirstAsync<Experiment>(
    `SELECT e.*, i.canonical_name AS ingredient_name
     FROM experiments e
     JOIN ingredients i ON i.id = e.ingredient_id
     WHERE e.status IN ('eliminating', 'challenge')
     ORDER BY e.created_at DESC
     LIMIT 1`
  );
}

export async function hasMealWithIngredientOnOrAfter(
  ingredientId: string,
  onOrAfterDate: string
): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) as n
     FROM meal_logs m
     JOIN meal_ingredients mi ON mi.meal_id = m.id
     WHERE mi.ingredient_id = ?
       AND date(m.captured_at) >= date(?)`,
    [ingredientId, onOrAfterDate]
  );
  return (row?.n ?? 0) > 0;
}

/** First calendar date a meal containing this ingredient was logged on/after. */
export async function getFirstMealDateWithIngredientOnOrAfter(
  ingredientId: string,
  onOrAfterDate: string
): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ d: string }>(
    `SELECT date(m.captured_at) as d
     FROM meal_logs m
     JOIN meal_ingredients mi ON mi.meal_id = m.id
     WHERE mi.ingredient_id = ?
       AND date(m.captured_at) >= date(?)
     ORDER BY m.captured_at ASC
     LIMIT 1`,
    [ingredientId, onOrAfterDate]
  );
  return row?.d ?? null;
}

/** True if we have overnight HRV for a sleep night on/after the given date. */
export async function hasSleepMetricsOnOrAfter(
  onOrAfterDate: string
): Promise<boolean> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) as n
     FROM biometric_daily_summaries
     WHERE date(sleep_date) >= date(?)
       AND hrv_rmssd_ms IS NOT NULL`,
    [onOrAfterDate]
  );
  return (row?.n ?? 0) > 0;
}

export async function listPastExperiments(): Promise<Experiment[]> {
  const db = await getDb();
  return db.getAllAsync<Experiment>(
    `SELECT e.*, i.canonical_name AS ingredient_name
     FROM experiments e
     JOIN ingredients i ON i.id = e.ingredient_id
     WHERE e.status IN ('complete', 'declined', 'results_ready')
     ORDER BY e.created_at DESC`
  );
}

/** Raw join helpers for the correlation engine. */
export async function loadCorrelationDataset() {
  const db = await getDb();
  const meals = await db.getAllAsync<MealLog>(`SELECT * FROM meal_logs`);
  const mealIngredients = await db.getAllAsync<
    MealIngredientRow & { canonical_name: string }
  >(
    `SELECT mi.*, i.canonical_name FROM meal_ingredients mi JOIN ingredients i ON i.id = mi.ingredient_id`
  );
  const biometrics = await db.getAllAsync<BiometricDailySummary>(
    `SELECT * FROM biometric_daily_summaries ORDER BY sleep_date ASC`
  );
  const ingredients = await db.getAllAsync<{
    id: string;
    canonical_name: string;
  }>(`SELECT id, canonical_name FROM ingredients`);
  return { meals, mealIngredients, biometrics, ingredients };
}
