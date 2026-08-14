import type { Insight } from '../types';

const TEMPLATES: Record<
  string,
  (vars: {
    ingredient: string;
    n: number;
    delta: string;
    hitRate: string;
    collinear?: string;
  }) => string
> = {
  early_signal: ({ ingredient, n, delta, hitRate, collinear }) =>
    `Early signal detected: on ${n} nights after meals containing ${ingredient}, sleeping HRV was about ${delta}% lower than your recent baseline (${hitRate}% of those nights). This is a preliminary correlation, not a diagnosis.${
      collinear ? ` Note: ${collinear} often appear in the same meals.` : ''
    }`,
  active_correlation: ({ ingredient, n, delta, hitRate, collinear }) =>
    `On ${n} nights after meals containing ${ingredient}, sleeping HRV was about ${delta}% lower than your recent baseline (${hitRate}% of those nights). This is a correlation, not a diagnosis.${
      collinear
        ? ` These often appear together: ${collinear}. A 7-day elimination can help separate them.`
        : ''
    } Would you like to run a 7-day elimination test for ${ingredient}?`,
};

export function renderInsightCopy(
  insight: Insight,
  ingredientName: string,
  collinearNames: string[] = []
): string {
  const fn = TEMPLATES[insight.copy_template_id] ?? TEMPLATES.active_correlation!;
  return fn({
    ingredient: ingredientName,
    n: insight.n_exposed,
    delta: Math.abs(insight.mean_hrv_delta_pct).toFixed(0),
    hitRate: Math.round(insight.hit_rate * 100).toString(),
    collinear: collinearNames.length ? collinearNames.join(', ') : undefined,
  });
}

export const DISCLAIMER =
  'DietDetective is an elimination-diet co-pilot and hypothesis generator. It does not diagnose allergies, intolerances, or any medical condition. Correlations are mathematical patterns in your logged meals and wearable data — always consult a clinician for health decisions.';
