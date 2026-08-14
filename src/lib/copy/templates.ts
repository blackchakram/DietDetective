import type { Insight } from '../types';
import {
  metricDefById,
  parseMetricSignals,
} from '../correlation/metrics';
import { ELIMINATION_DAYS } from '../config';

const TEMPLATES: Record<
  string,
  (vars: {
    ingredient: string;
    n: number;
    delta: string;
    hitRate: string;
    metricPhrase: string;
    direction: string;
    windowDays: string;
    tier: string;
    otherMetrics?: string;
    collinear?: string;
  }) => string
> = {
  early_signal: ({
    ingredient,
    n,
    hitRate,
    metricPhrase,
    direction,
    windowDays,
    otherMetrics,
    collinear,
  }) =>
    `Early signal (last ~${windowDays} days): on ${n} nights after meals containing ${ingredient}, ${metricPhrase} was ${direction} than nights without it (${hitRate}% of exposed nights). This is preliminary — we'll re-check as more weeks of data come in.${
      otherMetrics ? ` Also moved adversely: ${otherMetrics}.` : ''
    }${
      collinear
        ? ` We can't tell which ingredient yet: ${collinear} often appear in the same meals.`
        : ''
    }`,
  active_correlation: ({
    ingredient,
    n,
    hitRate,
    metricPhrase,
    direction,
    windowDays,
    otherMetrics,
    collinear,
  }) =>
    `Over the last ~${windowDays} days, on ${n} nights after meals containing ${ingredient}, ${metricPhrase} was ${direction} than nights without it (${hitRate}% of exposed nights). This is a correlation, not a diagnosis.${
      otherMetrics ? ` Also moved adversely: ${otherMetrics}.` : ''
    }${
      collinear
        ? ` We can't tell which one yet — ${collinear} often appear together. A ${ELIMINATION_DAYS}-day elimination of one suspect can help separate them.`
        : ''
    } Would you like to run a ${ELIMINATION_DAYS}-day elimination test for ${ingredient}?`,
  strong_correlation: ({
    ingredient,
    n,
    hitRate,
    metricPhrase,
    direction,
    windowDays,
    tier,
    otherMetrics,
    collinear,
  }) =>
    `Stronger pattern (${tier}, ~${windowDays}-day lookback): on ${n} nights after meals containing ${ingredient}, ${metricPhrase} was ${direction} than nights without it (${hitRate}% of exposed nights). Confirmed across multiple time windows as you kept logging.${
      otherMetrics ? ` Also moved adversely: ${otherMetrics}.` : ''
    }${
      collinear
        ? ` Still ambiguous among co-occurring foods (${collinear}) until you test one at a time.`
        : ''
    } Would you like to run a ${ELIMINATION_DAYS}-day elimination test for ${ingredient}?`,
};

export function renderInsightCopy(
  insight: Insight,
  ingredientName: string,
  collinearNames: string[] = []
): string {
  const fn = TEMPLATES[insight.copy_template_id] ?? TEMPLATES.active_correlation!;
  const signals = parseMetricSignals(insight.metric_signals_json);
  const primary =
    signals.find((s) => s.metric_id === insight.primary_metric) ?? signals[0];
  const def = metricDefById(insight.primary_metric ?? 'hrv');
  const metricPhrase = primary?.phrase ?? def?.phrase ?? 'sleeping HRV';
  const direction =
    primary?.direction_copy ??
    `about ${Math.abs(insight.mean_hrv_delta_pct).toFixed(0)}% lower`;
  const otherMetrics = signals
    .filter((s) => s.metric_id !== (primary?.metric_id ?? insight.primary_metric))
    .map((s) => {
      const d = metricDefById(s.metric_id);
      return `${d?.shortLabel ?? s.label} (${s.direction_copy})`;
    })
    .slice(0, 3)
    .join('; ');

  return fn({
    ingredient: ingredientName,
    n: insight.n_exposed,
    delta: Math.abs(insight.mean_hrv_delta_pct).toFixed(0),
    hitRate: Math.round(insight.hit_rate * 100).toString(),
    metricPhrase,
    direction,
    windowDays: String(insight.analysis_window_days ?? 14),
    tier: insight.confidence_tier ?? 'emerging',
    otherMetrics: otherMetrics || undefined,
    collinear: collinearNames.length ? collinearNames.join(', ') : undefined,
  });
}

export const DISCLAIMER =
  'DietDetective is an elimination-diet co-pilot and hypothesis generator. It does not diagnose allergies, intolerances, or any medical condition. Correlations are mathematical patterns in your logged meals and wearable data — always consult a clinician for health decisions.';
