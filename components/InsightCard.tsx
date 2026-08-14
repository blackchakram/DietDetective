import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Insight } from '@/src/lib/types';
import { ELIMINATION_DAYS } from '@/src/lib/config';
import {
  metricDefById,
  parseMetricSignals,
} from '@/src/lib/correlation/metrics';
import { Palette } from '@/constants/Colors';

export type InsightSuspect = {
  id: string;
  name: string;
  tested: boolean;
  /** Set when a completed test exists for this ingredient. */
  negativeEffect?: boolean | null;
  /** Hit rate from the post-test rescan, if available (0–1). */
  postHitRate?: number | null;
  /** Hit rate from the finding before that test concluded (0–1). */
  originalHitRate?: number | null;
};

function withArticle(name: string): string {
  const n = name.trim().toLowerCase();
  return /^[aeiou]/.test(n) ? `an ${n}` : `a ${n}`;
}

export function pluralizeIngredient(name: string): string {
  const raw = name.trim();
  if (!raw) return raw;
  const lower = raw.toLowerCase();
  if (lower.endsWith('s')) return raw;
  if (lower.endsWith('y') && !/[aeiou]y$/i.test(raw)) {
    return `${raw.slice(0, -1)}ies`;
  }
  if (
    lower.endsWith('o') ||
    lower.endsWith('ch') ||
    lower.endsWith('sh') ||
    lower.endsWith('x')
  ) {
    return `${raw}es`;
  }
  return `${raw}s`;
}

function avoidLabel(name: string): string {
  const plural = pluralizeIngredient(name.trim().toLowerCase());
  return plural.charAt(0).toUpperCase() + plural.slice(1);
}

function joinNames(names: string[]): string {
  const cleaned = names.map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (cleaned.length <= 1) return cleaned[0] ?? 'these ingredients';
  if (cleaned.length === 2) return `${cleaned[0]} and ${cleaned[1]}`;
  return `${cleaned.slice(0, -1).join(', ')}, and ${cleaned[cleaned.length - 1]}`;
}

function singleCopy(name: string, metricLabel = 'your recovery metrics'): string {
  const n = name.trim().toLowerCase() || 'this ingredient';
  return `Eating ${n} seems to be having a negative effect on ${metricLabel}. To better test this effect, this test will have you completely avoid ${n} for ${ELIMINATION_DAYS} days. After the ${ELIMINATION_DAYS} days are up, eat something with ${withArticle(n)}, wait for that night's sleep recovery metrics to come in, and we'll see what happens and what it means.`;
}

function multiCopy(metricLabel = 'your recovery metrics'): string {
  return `Something you're eating seems to be having a negative effect on ${metricLabel}, but we can't tell which ingredient — these often appear in the same meals. A ${ELIMINATION_DAYS}-day test of one suspect at a time is how we separate them. After avoidance, reintroduce that one, wait for overnight metrics, and we'll compare. Suspects:`;
}

function tierLabel(tier?: string): string | null {
  if (tier === 'strong') return 'Strong · multi-week';
  if (tier === 'established') return 'Established · 30+ days';
  if (tier === 'emerging') return 'Emerging · needs more weeks';
  return null;
}

/** Actionable tip to strengthen observational confidence before / beside a formal test. */
function confidenceAdvice(
  insight: Insight,
  suspects: InsightSuspect[],
  focusName: string
): string {
  const plural = pluralizeIngredient(focusName);
  const untested = suspects.filter((s) => !s.tested);
  const isCluster = suspects.length > 1 && untested.length > 1;
  const exposed = insight.n_exposed;
  const control = insight.n_control;
  const tier = insight.confidence_tier ?? 'emerging';
  const windowDays = insight.analysis_window_days ?? 14;

  if (isCluster) {
    const first =
      (untested[0]?.name ?? suspects[0]?.name ?? focusName).trim().toLowerCase() ||
      focusName;
    return `Improve confidence by: Testing one suspect at a time — start by avoiding ${pluralizeIngredient(first)} alone`;
  }

  if (control < 4 || control < exposed) {
    return `Improve confidence by: Logging more dinners that do not include ${plural}`;
  }

  if (exposed < 6 || tier === 'emerging' || windowDays <= 14) {
    return `Improve confidence by: Eating more ${plural} with dinners`;
  }

  if (tier === 'established' && (insight.windows_confirmed ?? 1) < 3) {
    return `Improve confidence by: Keeping ${plural} in some dinners over the next few weeks while we re-check longer windows`;
  }

  if (untested.some((s) => !s.tested)) {
    return `Improve confidence by: Running a ${ELIMINATION_DAYS}-day avoidance test for ${focusName}`;
  }

  return `Improve confidence by: Eating more ${plural} with dinners on separate nights from other suspects`;
}

function fullyTestedStatusLine(suspects: InsightSuspect[]): {
  text: string;
  confirmedNegative: boolean;
} {
  const labels = suspects.map((s) =>
    pluralizeIngredient(s.name.trim().toLowerCase() || 'ingredient')
  );
  const namePhrase = joinNames(labels);
  const anyNegative = suspects.some((s) => s.negativeEffect === true);
  const allClear = suspects.every((s) => s.negativeEffect === false);
  const verb =
    labels.length > 1 || /s$/i.test(namePhrase) ? 'seem' : 'seems';

  if (allClear) {
    return {
      text: `Tested - ${namePhrase} do not seem to be having a negative effect`,
      confirmedNegative: false,
    };
  }
  return {
    text: `Tested - ${namePhrase} ${verb} to be having a negative effect`,
    confirmedNegative: anyNegative || suspects.every((s) => s.negativeEffect == null),
  };
}

/** Confidence after relevant tests conclude (falls back to original scan). */
export function confidenceAfterTests(
  insightHitRate: number,
  suspects: InsightSuspect[]
): { displayRate: number; originalRate: number; updated: boolean } {
  const tested = suspects.filter((s) => s.tested);
  const storedOriginals = tested
    .map((s) => s.originalHitRate)
    .filter((n): n is number => typeof n === 'number' && !Number.isNaN(n));
  const originalRate = storedOriginals.length
    ? storedOriginals.reduce((a, b) => a + b, 0) / storedOriginals.length
    : insightHitRate;

  if (!tested.length) {
    return { displayRate: insightHitRate, originalRate, updated: false };
  }

  const rates: number[] = [];
  for (const s of tested) {
    if (typeof s.postHitRate === 'number' && !Number.isNaN(s.postHitRate)) {
      rates.push(Math.max(0, Math.min(1, s.postHitRate)));
    } else if (s.negativeEffect === false) {
      rates.push(Math.min(originalRate, 0.25));
    } else if (s.negativeEffect === true) {
      rates.push(Math.max(originalRate, 0.7));
    }
  }

  if (!rates.length) {
    return { displayRate: insightHitRate, originalRate, updated: false };
  }

  const testedAvg = rates.reduce((a, b) => a + b, 0) / rates.length;
  const untestedCount = suspects.length - tested.length;
  const displayRate =
    untestedCount > 0
      ? (testedAvg * tested.length + insightHitRate * untestedCount) /
        suspects.length
      : testedAvg;

  return {
    displayRate,
    originalRate,
    updated: Math.round(displayRate * 100) !== Math.round(originalRate * 100),
  };
}

export function InsightCard({
  insight,
  suspects,
  onStartExperiment,
  startDisabled = false,
}: {
  insight: Insight;
  /** Primary + collinear suspects for this finding. */
  suspects: InsightSuspect[];
  onStartExperiment?: (ingredientId: string) => void;
  startDisabled?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const conf = confidenceAfterTests(insight.hit_rate, suspects);
  const confidencePct = Math.round(conf.displayRate * 100);
  const originalPct = Math.round(conf.originalRate * 100);
  const signals = parseMetricSignals(insight.metric_signals_json);
  const primary =
    signals.find((s) => s.metric_id === insight.primary_metric) ?? signals[0];
  const primaryDef = metricDefById(insight.primary_metric ?? 'hrv');
  const metricLabel =
    primary?.phrase ?? primaryDef?.phrase ?? 'your recovery metrics';
  const deltaPct = Math.abs(
    primary?.mean_delta_pct ?? insight.mean_hrv_delta_pct
  ).toFixed(0);
  const direction =
    primary?.direction_copy ?? `about ${deltaPct}% lower`;

  const untested = suspects.filter((s) => !s.tested);
  const testedCount = suspects.length - untested.length;
  const isCluster = suspects.length > 1;
  const useSingleCopy = untested.length <= 1;
  const focusName =
    (untested[0]?.name ?? suspects[0]?.name ?? 'ingredient').trim().toLowerCase() ||
    'ingredient';

  const showPartiallyTested = testedCount > 0 && untested.length > 0;
  const showFullyTested = testedCount > 0 && untested.length === 0;
  const testedStatus = showFullyTested ? fullyTestedStatusLine(suspects) : null;
  const testedNames = suspects
    .filter((s) => s.tested)
    .map((s) => s.name.trim().toLowerCase())
    .filter(Boolean);

  const advice = confidenceAdvice(insight, suspects, focusName);
  const ingredientNames = suspects
    .map((s) => s.name.trim().toLowerCase())
    .filter(Boolean)
    .join(', ');

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.topLeft}>
          <Text style={styles.confidenceLabel}>Confidence</Text>
          {ingredientNames ? (
            <Text style={styles.ingredientNames}>{ingredientNames}</Text>
          ) : null}
          {tierLabel(insight.confidence_tier) ? (
            <Text style={styles.tierBadge}>
              {tierLabel(insight.confidence_tier)}
            </Text>
          ) : null}
          <Text style={styles.adviceLine}>{advice}</Text>
          {showPartiallyTested ? (
            <Text style={styles.statusBadgeBlue}>Partially Tested</Text>
          ) : null}
          {testedStatus ? (
            <Text
              style={
                testedStatus.confirmedNegative
                  ? styles.statusBadgeRed
                  : styles.statusBadgeGreen
              }
            >
              {testedStatus.text}
            </Text>
          ) : null}
        </View>
        <Text style={styles.confidenceValue}>{confidencePct}%</Text>
      </View>

      <View style={styles.statusDivider} />

      {!showFullyTested ? (
        useSingleCopy ? (
          <Text style={styles.copy}>{singleCopy(focusName, metricLabel)}</Text>
        ) : (
          <>
            <Text style={styles.copy}>{multiCopy(metricLabel)}</Text>
            <View style={styles.suspectList}>
              {suspects.map((s) => {
                const label = s.name.trim().toLowerCase();
                return (
                  <Text
                    key={s.id}
                    style={[
                      styles.suspectItem,
                      s.tested && styles.suspectStruck,
                    ]}
                  >
                    • {label}
                  </Text>
                );
              })}
            </View>
          </>
        )
      ) : null}

      {!showFullyTested && useSingleCopy && isCluster && testedCount > 0 ? (
        <View style={styles.suspectList}>
          {suspects.map((s) => {
            const label = s.name.trim().toLowerCase();
            return (
              <Text
                key={s.id}
                style={[styles.suspectItem, s.tested && styles.suspectStruck]}
              >
                • {label}
              </Text>
            );
          })}
        </View>
      ) : null}

      <Pressable
        style={styles.tellMore}
        onPress={() => setExpanded((v) => !v)}
        accessibilityRole="button"
      >
        <Text style={styles.tellMoreText}>Tell me more</Text>
        <Text style={styles.chevron}>{expanded ? '▾' : '▸'}</Text>
      </Pressable>

      {expanded ? (
        <View style={styles.details}>
          <Text style={styles.detailLine}>
            On {insight.n_exposed} nights after meals containing these ingredients,{' '}
            {metricLabel} was {direction} than nights without them (
            {originalPct}% of those nights in the original scan).
          </Text>
          <Text style={styles.detailLine}>
            Lookback: last ~{insight.analysis_window_days ?? 14} days
            {insight.windows_confirmed && insight.windows_confirmed > 1
              ? ` · confirmed in ${insight.windows_confirmed} time windows`
              : ''}
            {insight.confidence_tier
              ? ` · tier: ${insight.confidence_tier}`
              : ''}
            .
          </Text>
          {isCluster ? (
            <Text style={styles.detailLine}>
              We cannot tell which of these co-occurring ingredients is responsible
              until you test them one at a time.
            </Text>
          ) : null}
          {signals.length > 1 ? (
            <Text style={styles.detailLine}>
              Other metrics that also moved adversely:{' '}
              {signals
                .filter((s) => s.metric_id !== primary?.metric_id)
                .map((s) => {
                  const d = metricDefById(s.metric_id);
                  return `${d?.shortLabel ?? s.label} (${s.direction_copy})`;
                })
                .join('; ')}
              .
            </Text>
          ) : null}
          {(showPartiallyTested || showFullyTested) && conf.updated ? (
            <Text style={styles.detailLine}>
              Confidence was updated after your test
              {testedNames.length
                ? ` of ${joinNames(testedNames)}`
                : ''}
              . It was {originalPct}% from the original scan and is now{' '}
              {confidencePct}% based on the post-test rescan.
            </Text>
          ) : (showPartiallyTested || showFullyTested) ? (
            <Text style={styles.detailLine}>
              Confidence reflects your completed test
              {testedNames.length
                ? ` of ${joinNames(testedNames)}`
                : ''}{' '}
              together with the latest scan for this finding ({confidencePct}%).
            </Text>
          ) : null}
          <Text style={styles.detailLine}>
            Window: {insight.window_start} → {insight.window_end}
          </Text>
          <Text style={styles.detailLine}>
            Exposed nights: {insight.n_exposed} · Comparison nights:{' '}
            {insight.n_control}
          </Text>
          <Text style={styles.detailLine}>
            Primary signal: {primaryDef?.label ?? insight.primary_metric} (
            {direction})
          </Text>
          <Text style={styles.detailNote}>
            This is a statistical pattern in your logs — not a medical diagnosis.
          </Text>
        </View>
      ) : null}

      {onStartExperiment
        ? untested.map((s) => (
            <Pressable
              key={s.id}
              style={[styles.btn, startDisabled && styles.btnDisabled]}
              onPress={() => onStartExperiment(s.id)}
              disabled={startDisabled}
              accessibilityState={{ disabled: startDisabled }}
            >
              <Text
                style={[styles.btnText, startDisabled && styles.btnTextDisabled]}
              >
                Start Test - Avoid {avoidLabel(s.name)}
              </Text>
            </Pressable>
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Palette.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: Palette.border,
    marginBottom: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  topLeft: { flex: 1, paddingRight: 12 },
  confidenceLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Palette.neutral,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  ingredientNames: {
    marginTop: 4,
    fontSize: 16,
    fontWeight: '700',
    color: Palette.ink,
    lineHeight: 22,
    textTransform: 'capitalize',
  },
  tierBadge: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '600',
    color: Palette.tertiary,
    lineHeight: 18,
  },
  adviceLine: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.ink,
  },
  statusDivider: {
    alignSelf: 'center',
    width: '80%',
    height: StyleSheet.hairlineWidth,
    backgroundColor: Palette.border,
    marginTop: 2,
    marginBottom: 12,
  },
  statusBadgeBlue: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
    color: Palette.tertiary,
    lineHeight: 18,
  },
  statusBadgeRed: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
    color: Palette.error,
    lineHeight: 18,
  },
  statusBadgeGreen: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
    color: Palette.primary,
    lineHeight: 18,
  },
  confidenceValue: {
    fontSize: 18,
    fontWeight: '800',
    color: Palette.tertiary,
  },
  copy: { color: Palette.ink, lineHeight: 22, fontSize: 15 },
  suspectList: { marginTop: 10, gap: 4 },
  suspectItem: { color: Palette.ink, fontSize: 15, lineHeight: 22 },
  suspectStruck: {
    color: Palette.neutral,
    textDecorationLine: 'line-through',
  },
  tellMore: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    paddingVertical: 4,
  },
  tellMoreText: {
    color: Palette.tertiary,
    fontWeight: '700',
    fontSize: 14,
  },
  chevron: {
    color: Palette.tertiary,
    marginLeft: 6,
    fontSize: 12,
    fontWeight: '700',
  },
  details: {
    marginTop: 8,
    backgroundColor: Palette.canvas,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 12,
    gap: 8,
  },
  detailLine: {
    color: Palette.ink,
    fontSize: 13,
    lineHeight: 19,
  },
  detailNote: {
    color: Palette.neutral,
    fontSize: 12,
    lineHeight: 17,
    fontStyle: 'italic',
    marginTop: 2,
  },
  btn: {
    marginTop: 10,
    backgroundColor: Palette.primary,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  btnDisabled: {
    backgroundColor: Palette.border,
  },
  btnText: { color: Palette.white, fontWeight: '700', textAlign: 'center' },
  btnTextDisabled: { color: Palette.neutral },
});
