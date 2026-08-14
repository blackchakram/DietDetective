import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';

import { ELIMINATION_DAYS } from '../config';
import { runCorrelationEngine } from '../correlation/engine';
import { setTestResultsPending } from '../db';
import {
  createExperiment,
  getActiveExperiment,
  getExperiment,
  getFirstMealDateWithIngredientOnOrAfter,
  hasMealWithIngredientOnOrAfter,
  hasSleepMetricsOnOrAfter,
  listBiometrics,
  listInsights,
  seedTestActiveCorrelation,
  updateExperiment,
  upsertBiometricSummary,
} from '../db/queries';
import { todayDateString } from '../id';
import type { BiometricDailySummary, Experiment, Insight } from '../types';

export type TestOutcomeView = {
  /** Combined plain-English blurb for lists / archive. */
  summary: string;
  /** Whether staying away looked helpful. */
  elimLine: string;
  /** Whether reintroduction showed a sudden change. */
  reintroLine: string;
  /** Extra metrics for the collapsible section. */
  detailLines: string[];
  /** True if the test supports a negative effect from this ingredient. */
  negativeEffect: boolean;
};

export type TestProgress = {
  experiment: Experiment;
  ingredientName: string;
  daysRemaining: number;
  challengeDateLabel: string;
  eliminationDone: boolean;
  reintroLogged: boolean;
  sleepMetricsReady: boolean;
  feelNote: string;
  /** Required steps 1–3 complete (optional feel note does not block). */
  canFinish: boolean;
  resultsReady: boolean;
  outcome: TestOutcomeView | null;
};

export async function offerExperiment(ingredientId: string) {
  const active = await getActiveExperiment();
  if (active) {
    if (active.ingredient_id === ingredientId) return active;
    throw new Error(
      'To keep tests accurate, you are only allowed to run one test at a time.'
    );
  }
  return createExperiment({ ingredientId, status: 'offered' });
}

export async function startElimination(experimentId: string) {
  const active = await getActiveExperiment();
  if (active && active.id !== experimentId) {
    throw new Error(
      'To keep tests accurate, you are only allowed to run one test at a time.'
    );
  }
  const start = todayDateString();
  const challenge = format(addDays(parseISO(start), ELIMINATION_DAYS), 'yyyy-MM-dd');
  await updateExperiment(experimentId, {
    status: 'eliminating',
    start_date: start,
    challenge_date: challenge,
    outcome_json: null,
  });
  await setTestResultsPending(false);
  return getExperiment(experimentId);
}

export async function declineExperiment(experimentId: string) {
  await updateExperiment(experimentId, { status: 'declined' });
}

export async function advanceToChallenge(experimentId: string) {
  await updateExperiment(experimentId, { status: 'challenge' });
  return getExperiment(experimentId);
}

function parseOutcome(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function avgHrv(rows: BiometricDailySummary[]): number | null {
  const withHrv = rows.filter((b) => b.hrv_rmssd_ms != null);
  if (!withHrv.length) return null;
  return withHrv.reduce((s, r) => s + (r.hrv_rmssd_ms ?? 0), 0) / withHrv.length;
}

function fmtMs(n: number | null): string {
  if (n == null || Number.isNaN(n)) return '—';
  return `${Math.round(n)} ms`;
}

/**
 * Plain-English n-of-1 narrative from elimination vs reintro HRV (+ optional rescan insight).
 */
export function buildTestOutcomeView(input: {
  ingredientName: string;
  baselineAvg: number | null;
  elimAvg: number | null;
  challengeAvg: number | null;
  elimNights: number;
  challengeNights: number;
  insight: Insight | null;
  feelNote?: string | null;
}): TestOutcomeView {
  const name = input.ingredientName.trim().toLowerCase() || 'this ingredient';
  const HRV_HELP_PCT = 5; // elim vs baseline
  const HRV_DIP_PCT = 8; // challenge vs elim

  let elimHelped: boolean | null = null;
  if (input.elimAvg != null && input.baselineAvg != null && input.baselineAvg > 0) {
    const changePct =
      ((input.elimAvg - input.baselineAvg) / input.baselineAvg) * 100;
    if (changePct >= HRV_HELP_PCT) elimHelped = true;
    else if (changePct <= -HRV_HELP_PCT) elimHelped = false;
    else elimHelped = null;
  } else if (input.elimAvg != null && input.challengeAvg != null && input.elimAvg > 0) {
    elimHelped = null;
  }

  let reintroDip: boolean | null = null;
  if (input.challengeAvg != null && input.elimAvg != null && input.elimAvg > 0) {
    const changePct =
      ((input.challengeAvg - input.elimAvg) / input.elimAvg) * 100;
    if (changePct <= -HRV_DIP_PCT) reintroDip = true;
    else if (changePct >= HRV_DIP_PCT) reintroDip = false;
    else reintroDip = null;
  } else if (input.insight && input.insight.mean_hrv_delta_pct <= -HRV_DIP_PCT) {
    reintroDip = true;
  } else if (input.insight && input.insight.mean_hrv_delta_pct > -4) {
    reintroDip = false;
  }

  if (elimHelped == null && reintroDip === true && input.elimAvg != null) {
    elimHelped = true;
  }
  if (elimHelped == null && reintroDip === false && input.insight == null) {
    elimHelped = null;
  }

  const elimLine =
    elimHelped === true
      ? `Avoiding ${name} looked helpful — your overnight recovery was better while you stayed ${name}-free.`
      : elimHelped === false
        ? `Avoiding ${name} did not clearly help — overnight recovery was not better during the ${name}-free days.`
        : `We could not clearly tell whether avoiding ${name} helped — there was not a clear improvement in overnight recovery during the ${name}-free window.`;

  const reintroLine =
    reintroDip === true
      ? `When you had ${name} again, we saw a sudden drop in overnight recovery afterward.`
      : reintroDip === false
        ? `When you had ${name} again, we did not see a clear sudden change in overnight recovery.`
        : `When you had ${name} again, we could not clearly tell whether it caused a sudden change.`;

  const summary = `${elimLine} ${reintroLine}`;

  // Confirmed negative if avoiding helped and/or reintro dipped; otherwise not.
  const negativeEffect =
    reintroDip === true || elimHelped === true
      ? true
      : reintroDip === false || elimHelped === false
        ? false
        : !!(input.insight && input.insight.mean_hrv_delta_pct <= -HRV_DIP_PCT);

  const detailLines: string[] = [
    `Before the test (baseline HRV): ${fmtMs(input.baselineAvg)}`,
    `While avoiding ${name} (${input.elimNights} night${input.elimNights === 1 ? '' : 's'}): ${fmtMs(input.elimAvg)}`,
    `After eating ${name} again (${input.challengeNights} night${input.challengeNights === 1 ? '' : 's'}): ${fmtMs(input.challengeAvg)}`,
  ];

  if (input.feelNote?.trim()) {
    detailLines.push(`How you felt after eating ${name} again: ${input.feelNote.trim()}`);
  }

  if (input.insight) {
    const conf = Math.round(input.insight.hit_rate * 100);
    const delta = Math.abs(input.insight.mean_hrv_delta_pct).toFixed(0);
    detailLines.push(
      `Rescan: ${name} still correlated with about ${conf}% confidence (HRV ~${delta}% lower on exposed nights).`
    );
    detailLines.push(
      `Rescan window: ${input.insight.window_start} → ${input.insight.window_end} (${input.insight.n_exposed} exposed / ${input.insight.n_control} comparison nights).`
    );
  } else {
    detailLines.push(
      `Rescan did not find a strong ongoing correlation for ${name}.`
    );
  }

  detailLines.push(
    'This is an n-of-1 pattern in your logs — not a medical diagnosis.'
  );

  return { summary, elimLine, reintroLine, detailLines, negativeEffect };
}

function outcomeViewFromStored(raw: Record<string, unknown>): TestOutcomeView | null {
  if (typeof raw.elimLine === 'string' && typeof raw.reintroLine === 'string') {
    const detailLines = Array.isArray(raw.detailLines)
      ? raw.detailLines.filter((x): x is string => typeof x === 'string')
      : [];
    const negativeEffect =
      typeof raw.negativeEffect === 'boolean'
        ? raw.negativeEffect
        : true;
    return {
      summary:
        typeof raw.summary === 'string'
          ? raw.summary
          : `${raw.elimLine} ${raw.reintroLine}`,
      elimLine: raw.elimLine,
      reintroLine: raw.reintroLine,
      detailLines,
      negativeEffect,
    };
  }
  if (typeof raw.summary === 'string') {
    return {
      summary: raw.summary,
      elimLine: raw.summary,
      reintroLine: '',
      detailLines: [],
      negativeEffect:
        typeof raw.negativeEffect === 'boolean' ? raw.negativeEffect : true,
    };
  }
  return null;
}

async function measureTestWindows(experiment: Experiment): Promise<{
  baselineAvg: number | null;
  elimAvg: number | null;
  challengeAvg: number | null;
  elimNights: number;
  challengeNights: number;
}> {
  const bios = await listBiometrics(60);
  const start = experiment.start_date;
  const challenge = experiment.challenge_date;

  const baselineRows = bios.filter(
    (b) => start && b.sleep_date < start && b.hrv_rmssd_ms != null
  );
  const elimRows = bios.filter(
    (b) =>
      start &&
      challenge &&
      b.sleep_date >= start &&
      b.sleep_date < challenge &&
      b.hrv_rmssd_ms != null
  );
  const challengeRows = bios.filter(
    (b) => challenge && b.sleep_date >= challenge && b.hrv_rmssd_ms != null
  );

  return {
    baselineAvg: avgHrv(baselineRows),
    elimAvg: avgHrv(elimRows),
    challengeAvg: avgHrv(challengeRows),
    elimNights: elimRows.length,
    challengeNights: challengeRows.length,
  };
}

export async function getTestProgress(
  experiment: Experiment
): Promise<TestProgress> {
  const ingredientName = experiment.ingredient_name ?? 'ingredient';
  const today = todayDateString();
  const challenge = experiment.challenge_date ?? today;
  const daysRemaining = Math.max(
    0,
    differenceInCalendarDays(parseISO(challenge), parseISO(today))
  );
  const eliminationDone = daysRemaining === 0;
  const reintroLogged =
    eliminationDone &&
    (await hasMealWithIngredientOnOrAfter(experiment.ingredient_id, challenge));

  let sleepMetricsReady = false;
  if (reintroLogged) {
    const reintroDate = await getFirstMealDateWithIngredientOnOrAfter(
      experiment.ingredient_id,
      challenge
    );
    if (reintroDate) {
      const daysSinceReintro = differenceInCalendarDays(
        parseISO(today),
        parseISO(reintroDate)
      );
      // Next calendar day + overnight HRV available for the reintro window.
      const hasMetrics = await hasSleepMetricsOnOrAfter(reintroDate);
      sleepMetricsReady = daysSinceReintro >= 1 && hasMetrics;
    }
  }

  const stored = parseOutcome(experiment.outcome_json);
  const feelNote = typeof stored.feelNote === 'string' ? stored.feelNote : '';
  const resultsReady =
    experiment.status === 'results_ready' || stored.scanDone === true || stored.autoScanDone === true;

  const canFinish =
    eliminationDone && reintroLogged && sleepMetricsReady && !resultsReady;

  return {
    experiment,
    ingredientName,
    daysRemaining,
    challengeDateLabel: format(parseISO(challenge), 'MMM d, yyyy'),
    eliminationDone,
    reintroLogged,
    sleepMetricsReady,
    feelNote,
    canFinish,
    resultsReady,
    outcome: resultsReady ? outcomeViewFromStored(stored) : null,
  };
}

/** Persist optional subjective note for the active test. */
export async function saveFeelNote(
  experimentId: string,
  note: string
): Promise<void> {
  const exp = await getExperiment(experimentId);
  if (!exp) return;
  const prev = parseOutcome(exp.outcome_json);
  await updateExperiment(experimentId, {
    outcome_json: JSON.stringify({
      ...prev,
      feelNote: note,
    }),
  });
}

/**
 * Run the post-test scan, archive findings, and move the test to Past tests.
 */
export async function finishTest(experimentId: string): Promise<void> {
  const experiment = await getExperiment(experimentId);
  if (!experiment) {
    throw new Error('Test not found');
  }

  const progress = await getTestProgress(experiment);
  if (!progress.canFinish) {
    throw new Error('Finish the required checklist steps first');
  }

  const beforeInsights = await listInsights();
  const beforeMatch =
    beforeInsights.find((i) => {
      if (i.ingredient_id === experiment.ingredient_id) return true;
      try {
        const ids = JSON.parse(i.collinear_ingredient_ids_json) as string[];
        return ids.includes(experiment.ingredient_id);
      } catch {
        return false;
      }
    }) ?? null;
  const originalHitRate = beforeMatch?.hit_rate ?? null;

  await runCorrelationEngine();
  if (__DEV__) {
    await seedTestActiveCorrelation();
  }

  const insights = await listInsights();
  const match =
    insights.find((i) => {
      if (i.ingredient_id === experiment.ingredient_id) return true;
      try {
        const ids = JSON.parse(i.collinear_ingredient_ids_json) as string[];
        return ids.includes(experiment.ingredient_id);
      } catch {
        return false;
      }
    }) ?? null;

  let windows = await measureTestWindows(experiment);

  if (__DEV__ && (windows.elimAvg == null || windows.challengeAvg == null)) {
    windows = {
      baselineAvg: windows.baselineAvg ?? 42,
      elimAvg: windows.elimAvg ?? 51,
      challengeAvg: windows.challengeAvg ?? 38,
      elimNights: windows.elimNights || 6,
      challengeNights: windows.challengeNights || 2,
    };
  }

  const view = buildTestOutcomeView({
    ingredientName: progress.ingredientName,
    baselineAvg: windows.baselineAvg,
    elimAvg: windows.elimAvg,
    challengeAvg: windows.challengeAvg,
    elimNights: windows.elimNights,
    challengeNights: windows.challengeNights,
    insight: match,
    feelNote: progress.feelNote,
  });

  // If the rescan dropped the finding entirely and the test cleared the effect,
  // persist a low post hit rate so Correlations confidence updates.
  let postHitRate = match?.hit_rate ?? null;
  if (postHitRate == null && view.negativeEffect === false) {
    postHitRate = Math.min(originalHitRate ?? 0.2, 0.2);
  }
  if (postHitRate == null && view.negativeEffect === true) {
    postHitRate = Math.max(originalHitRate ?? 0.7, 0.7);
  }

  const prev = parseOutcome(experiment.outcome_json);
  await updateExperiment(experiment.id, {
    status: 'complete',
    outcome_json: JSON.stringify({
      ...prev,
      scanDone: true,
      scannedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
      ...view,
      elimAvgHrv: windows.elimAvg,
      challengeAvgHrv: windows.challengeAvg,
      baselineAvgHrv: windows.baselineAvg,
      originalHitRate,
      postHitRate,
      postDelta: match?.mean_hrv_delta_pct ?? null,
    }),
  });
  await setTestResultsPending(false);
}

/** @deprecated Prefer finishTest — kept for any leftover callers. */
export async function saveAndEndTest(experimentId: string): Promise<void> {
  const exp = await getExperiment(experimentId);
  if (!exp) return;
  const prev = parseOutcome(exp.outcome_json);
  await updateExperiment(experimentId, {
    status: 'complete',
    outcome_json: JSON.stringify({
      ...prev,
      endedAt: new Date().toISOString(),
      summary:
        (typeof prev.summary === 'string' && prev.summary) ||
        'Test completed. N-of-1 results are for personal hypothesis checking only.',
    }),
  });
  await setTestResultsPending(false);
}

/** Dev helper: complete required checklist so Finish Test can enable. */
export async function simulateTestReadyForDev(experimentId: string): Promise<void> {
  if (!__DEV__) return;
  const exp = await getExperiment(experimentId);
  if (!exp) return;

  const today = todayDateString();
  const yesterday = format(addDays(parseISO(today), -1), 'yyyy-MM-dd');
  await updateExperiment(experimentId, {
    status: 'challenge',
    start_date: format(addDays(parseISO(today), -ELIMINATION_DAYS - 1), 'yyyy-MM-dd'),
    challenge_date: yesterday,
  });

  const { saveMealLog } = await import('../db/queries');
  const name = exp.ingredient_name ?? 'tomato';
  await saveMealLog({
    photoUri: null,
    photoKind: 'restaurant_meal',
    capturedAt: `${yesterday}T18:00:00.000Z`,
    parse: {
      productName: `Reintro ${name}`,
      brand: 'Test',
      parseConfidence: 1,
      ingredients: [
        {
          displayName: name,
          canonicalName: name,
          confidence: 1,
          source: 'estimated',
        },
      ],
    },
    rawJson: '{}',
  });

  // Overnight metrics for the night after reintro.
  const { ensureLocalUser } = await import('../db');
  const user = await ensureLocalUser();
  await upsertBiometricSummary({
    user_id: user.id,
    sleep_date: today,
    sleep_start: `${yesterday}T23:30:00.000Z`,
    sleep_end: `${today}T07:00:00.000Z`,
    hrv_rmssd_ms: 36,
    rhr_bpm: 58,
    skin_temp_delta_c: 0.1,
    sleep_restlessness_score: 2,
    source: 'dev_simulate',
    qc_flag: null,
  });
}

export function eliminationDayNumber(
  startDate: string | null
): number | null {
  if (!startDate) return null;
  const start = parseISO(startDate);
  const today = parseISO(todayDateString());
  const diff = Math.floor((today.getTime() - start.getTime()) / 86_400_000) + 1;
  return diff;
}
