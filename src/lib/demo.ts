import { Platform } from 'react-native';

import { subDays, format } from 'date-fns';

import { getDb, ensureLocalUser } from './db';
import { newId, todayDateString } from './id';
import type { MealParseResult } from './types';

/** UI preview mode: web always, or set EXPO_PUBLIC_DEMO_MODE=1 */
export function isDemoMode(): boolean {
  if (process.env.EXPO_PUBLIC_DEMO_MODE === '1') return true;
  if (process.env.EXPO_PUBLIC_DEMO_MODE === '0') return false;
  return Platform.OS === 'web';
}

let seeded = false;

/**
 * Populate SQLite with sample meals / biometrics / insights so UI screens
 * are reviewable without Health Connect or Gemini.
 */
export async function seedDemoDataIfNeeded(): Promise<void> {
  if (!isDemoMode() || seeded) return;
  const db = await getDb();
  const user = await ensureLocalUser();

  const already = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) as n FROM meal_logs`
  );
  if ((already?.n ?? 0) > 0) {
    seeded = true;
    return;
  }

  // Seed sample data for UI tabs, but leave onboarding incomplete so the flow is reviewable.
  // (Use Skip in the upper-right to enter the app.)
  await db.runAsync(
    `UPDATE users SET calibration_started_on = COALESCE(calibration_started_on, ?) WHERE id = ?`,
    [format(subDays(new Date(), 16), 'yyyy-MM-dd'), user.id]
  );

  const tomatoId = newId();
  const glutenId = newId();
  const dairyId = newId();
  await db.runAsync(
    `INSERT INTO ingredients (id, canonical_name, aliases_json, category) VALUES
     (?, 'tomato', '["tomatoes"]', 'nightshade'),
     (?, 'gluten', '["wheat","flour"]', 'gluten'),
     (?, 'dairy', '["milk","cheese"]', 'dairy')`,
    [tomatoId, glutenId, dairyId]
  );

  // 7 sample meals / nights so Find correlations unlocks in demo UI
  for (let i = 0; i < 7; i++) {
    const day = subDays(new Date(), i + 1);
    const captured = new Date(day);
    captured.setHours(19, 30, 0, 0);
    const mealId = newId();
    const sleepStart = new Date(day);
    sleepStart.setHours(23, 15, 0, 0);
    const sleepEnd = new Date(day);
    sleepEnd.setDate(sleepEnd.getDate() + 1);
    sleepEnd.setHours(6, 45, 0, 0);
    const sleepDate = format(day, 'yyyy-MM-dd');
    const hrv = 42 - i * 2; // lower after tomato-heavy nights in demo narrative
    const late = i === 0 ? 1 : 0;

    await db.runAsync(
      `INSERT INTO meal_logs
       (id, user_id, captured_at, photo_uri, photo_kind, raw_gemini_json, product_name, brand, parse_confidence, hours_before_sleep, late_meal_flag, grounding_sources_json)
       VALUES (?, ?, ?, NULL, 'restaurant_meal', '{}', ?, 'Demo Kitchen', 0.6, ?, ?, NULL)`,
      [
        mealId,
        user.id,
        captured.toISOString(),
        i % 2 === 0 ? 'Margherita pizza' : 'Garden salad',
        late ? 2.1 : 3.8,
        late,
      ]
    );

    const ings =
      i % 2 === 0
        ? [
            [tomatoId, 'tomato', 0.9],
            [glutenId, 'gluten', 0.85],
            [dairyId, 'dairy', 0.8],
          ]
        : [[tomatoId, 'tomato', 0.7]];

    for (const [ingId, name, conf] of ings) {
      await db.runAsync(
        `INSERT INTO meal_ingredients (meal_id, ingredient_id, display_name, confidence, source)
         VALUES (?, ?, ?, ?, 'estimated')`,
        [mealId, ingId, name, conf]
      );
    }

    await db.runAsync(
      `INSERT INTO biometric_daily_summaries
       (id, user_id, sleep_date, sleep_start, sleep_end, hrv_rmssd_ms, rhr_bpm, skin_temp_delta_c, sleep_restlessness_score,
        spo2_avg_pct, respiratory_rate_avg, deep_sleep_fraction, sleep_efficiency, sleep_duration_hours,
        steps_day, exercise_minutes, source, qc_flag)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 0.16, 0.86, 7.4, 7000, 15, 'demo', NULL)`,
      [
        newId(),
        user.id,
        sleepDate,
        sleepStart.toISOString(),
        sleepEnd.toISOString(),
        hrv,
        58 + i,
        0.12 + i * 0.02,
        96 - (i % 3) * 0.5,
        14 + i * 0.3,
      ]
    );
  }

  const tomatoSignals = JSON.stringify([
    {
      metric_id: 'hrv',
      label: 'Heart rate variability (HRV)',
      phrase: 'sleeping HRV',
      worse_when: 'lower',
      hit_rate: 0.82,
      mean_delta_pct: -16.5,
      mean_adverse_pct: 16.5,
      n_exposed: 4,
      n_with_metric: 4,
      direction_copy: 'about 17% lower',
    },
    {
      metric_id: 'rhr',
      label: 'Resting heart rate',
      phrase: 'resting heart rate',
      worse_when: 'higher',
      hit_rate: 0.75,
      mean_delta_pct: 9.2,
      mean_adverse_pct: 9.2,
      n_exposed: 4,
      n_with_metric: 4,
      direction_copy: 'about 9% higher',
    },
    {
      metric_id: 'restlessness',
      label: 'Sleep restlessness',
      phrase: 'sleep restlessness',
      worse_when: 'higher',
      hit_rate: 0.7,
      mean_delta_pct: 28,
      mean_adverse_pct: 28,
      n_exposed: 4,
      n_with_metric: 4,
      direction_copy: 'about 28% higher',
    },
  ]);

  await db.runAsync(
    `INSERT INTO insights
     (id, user_id, ingredient_id, window_start, window_end, hit_rate, mean_hrv_delta_pct,
      primary_metric, metric_signals_json, analysis_window_days, confidence_tier, windows_confirmed,
      n_exposed, n_control, collinear_ingredient_ids_json, phase, copy_template_id, created_at)
     VALUES (?, ?, ?, ?, ?, 0.82, -16.5, 'hrv', ?, 30, 'established', 2, 4, 3, ?, 'active', 'active_correlation', ?)`,
    [
      newId(),
      user.id,
      tomatoId,
      format(subDays(new Date(), 14), 'yyyy-MM-dd'),
      todayDateString(),
      tomatoSignals,
      JSON.stringify([glutenId, dairyId]),
      new Date().toISOString(),
    ]
  );

  await db.runAsync(
    `INSERT INTO insights
     (id, user_id, ingredient_id, window_start, window_end, hit_rate, mean_hrv_delta_pct,
      primary_metric, metric_signals_json, analysis_window_days, confidence_tier, windows_confirmed,
      n_exposed, n_control, collinear_ingredient_ids_json, phase, copy_template_id, created_at)
     VALUES (?, ?, ?, ?, ?, 0.68, -9.0, 'hrv', ?, 14, 'emerging', 1, 4, 4, '[]', 'soft', 'early_signal', ?)`,
    [
      newId(),
      user.id,
      glutenId,
      format(subDays(new Date(), 14), 'yyyy-MM-dd'),
      todayDateString(),
      JSON.stringify([
        {
          metric_id: 'hrv',
          label: 'Heart rate variability (HRV)',
          phrase: 'sleeping HRV',
          worse_when: 'lower',
          hit_rate: 0.68,
          mean_delta_pct: -9,
          mean_adverse_pct: 9,
          n_exposed: 4,
          n_with_metric: 4,
          direction_copy: 'about 9% lower',
        },
      ]),
      new Date().toISOString(),
    ]
  );

  await db.runAsync(
    `INSERT INTO experiments
     (id, user_id, ingredient_id, status, start_date, challenge_date, outcome_json, created_at)
     VALUES (?, ?, ?, 'offered', NULL, NULL, NULL, ?)`,
    [newId(), user.id, tomatoId, new Date().toISOString()]
  );

  seeded = true;
}

/** Deterministic fake Gemini parse for UI work without an API key. */
export function mockParseMeal(photoKind: string): MealParseResult {
  if (photoKind === 'ingredient_panel') {
    return {
      productName: 'Demo Crackers',
      brand: 'Demo Brand',
      parseConfidence: 0.95,
      ingredients: [
        {
          displayName: 'Wheat flour',
          canonicalName: 'gluten',
          confidence: 0.95,
          source: 'ocr',
          category: 'gluten',
        },
        {
          displayName: 'Sunflower oil',
          canonicalName: 'sunflower oil',
          confidence: 0.9,
          source: 'ocr',
        },
        {
          displayName: 'Sea salt',
          canonicalName: 'salt',
          confidence: 0.92,
          source: 'ocr',
        },
      ],
      notes: 'Demo OCR parse — not from Gemini',
    };
  }
  if (photoKind === 'front_package') {
    return {
      productName: 'Tomato Basil Pasta Sauce',
      brand: 'Demo Pantry',
      parseConfidence: 0.85,
      ingredients: [
        {
          displayName: 'Tomatoes',
          canonicalName: 'tomato',
          confidence: 0.9,
          source: 'grounded_label',
          category: 'nightshade',
        },
        {
          displayName: 'Basil',
          canonicalName: 'basil',
          confidence: 0.85,
          source: 'grounded_label',
        },
        {
          displayName: 'Olive oil',
          canonicalName: 'olive oil',
          confidence: 0.8,
          source: 'grounded_label',
        },
      ],
      groundingSources: ['https://example.com/demo-label'],
      notes: 'Demo grounded parse — not from Gemini',
    };
  }
  return {
    productName: 'Plated meal (demo)',
    brand: null,
    parseConfidence: 0.6,
    ingredients: [
      {
        displayName: 'Tomato',
        canonicalName: 'tomato',
        confidence: 0.55,
        source: 'estimated',
        category: 'nightshade',
      },
      {
        displayName: 'Cheese',
        canonicalName: 'dairy',
        confidence: 0.5,
        source: 'estimated',
        category: 'dairy',
      },
      {
        displayName: 'Bread',
        canonicalName: 'gluten',
        confidence: 0.45,
        source: 'estimated',
        category: 'gluten',
      },
    ],
    notes: 'Demo restaurant estimate — not from Gemini',
  };
}
