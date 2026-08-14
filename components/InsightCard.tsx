import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Insight } from '@/src/lib/types';
import { ELIMINATION_DAYS } from '@/src/lib/config';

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

function singleCopy(name: string): string {
  const n = name.trim().toLowerCase() || 'this ingredient';
  return `Eating ${n} seems to be having a negative effect on your HRV. To better test this effect, this test will have you completely avoid ${n} for ${ELIMINATION_DAYS} days. After the ${ELIMINATION_DAYS} days are up, eat something with ${withArticle(n)}, wait for that night's sleep recovery metrics to come in, and we'll see what happens and what it means.`;
}

const MULTI_COPY = `Something you're eating seems to be having a negative effect on your HRV, but we can't narrow it down to just one thing. To better test this effect, this test will have you completely avoid one of the suspect ingredients for ${ELIMINATION_DAYS} days. After the ${ELIMINATION_DAYS} days are up, eat that ingredient again, wait for that night's sleep recovery metrics to come in, and we'll see if that ingredient was causing the effect. The possible ingredients are:`;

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
  const deltaPct = Math.abs(insight.mean_hrv_delta_pct).toFixed(0);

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

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.topLeft}>
          <Text style={styles.confidenceLabel}>Confidence</Text>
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

      {!showFullyTested ? (
        useSingleCopy ? (
          <Text style={styles.copy}>{singleCopy(focusName)}</Text>
        ) : (
          <>
            <Text style={styles.copy}>{MULTI_COPY}</Text>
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
            On {insight.n_exposed} nights after meals containing these ingredients,
            sleeping HRV was about {deltaPct}% lower than your recent baseline (
            {originalPct}% of those nights in the original scan).
          </Text>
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
            Mean HRV change vs baseline (original scan): −{deltaPct}%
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
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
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
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  statusBadgeBlue: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
    color: '#2563EB',
    lineHeight: 18,
  },
  statusBadgeRed: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
    color: '#DC2626',
    lineHeight: 18,
  },
  statusBadgeGreen: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
    color: '#059669',
    lineHeight: 18,
  },
  confidenceValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  copy: { color: '#111827', lineHeight: 22, fontSize: 15 },
  suspectList: { marginTop: 10, gap: 4 },
  suspectItem: { color: '#111827', fontSize: 15, lineHeight: 22 },
  suspectStruck: {
    color: '#9CA3AF',
    textDecorationLine: 'line-through',
  },
  tellMore: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    paddingVertical: 4,
  },
  tellMoreText: {
    color: '#2563EB',
    fontWeight: '700',
    fontSize: 14,
  },
  chevron: {
    color: '#2563EB',
    marginLeft: 6,
    fontSize: 12,
    fontWeight: '700',
  },
  details: {
    marginTop: 8,
    backgroundColor: '#F9FAFB',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 12,
    gap: 8,
  },
  detailLine: {
    color: '#374151',
    fontSize: 13,
    lineHeight: 19,
  },
  detailNote: {
    color: '#6B7280',
    fontSize: 12,
    lineHeight: 17,
    fontStyle: 'italic',
    marginTop: 2,
  },
  btn: {
    marginTop: 10,
    backgroundColor: '#111827',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  btnDisabled: {
    backgroundColor: '#E5E7EB',
  },
  btnText: { color: '#fff', fontWeight: '700', textAlign: 'center' },
  btnTextDisabled: { color: '#9CA3AF' },
});
