import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { PrimaryButton } from '@/components/PrimaryButton';
import {
  finishTest,
  getTestProgress,
  saveFeelNote,
  simulateTestReadyForDev,
  type TestProgress,
} from '@/src/lib/experiments/loop';
import {
  getActiveExperiment,
  listPastExperiments,
} from '@/src/lib/db/queries';
import type { Experiment } from '@/src/lib/types';

function pluralizeIngredient(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('s')) return name;
  if (lower.endsWith('y') && !/[aeiou]y$/i.test(name)) {
    return `${name.slice(0, -1)}ies`;
  }
  if (lower.endsWith('o') || lower.endsWith('ch') || lower.endsWith('sh') || lower.endsWith('x')) {
    return `${name}es`;
  }
  return `${name}s`;
}

function CheckRow({
  done,
  label,
  disabled,
  trailing,
}: {
  done: boolean;
  label: string;
  disabled?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <View style={[styles.checkRow, disabled && styles.checkRowDisabled]}>
      <View
        style={[
          styles.checkBox,
          done && styles.checkBoxDone,
          disabled && styles.checkBoxDisabled,
        ]}
      >
        {done ? <Text style={styles.checkMark}>✓</Text> : null}
      </View>
      <View style={styles.checkContent}>
        <Text
          style={[
            styles.checkLabel,
            done && styles.checkLabelDone,
            disabled && styles.checkLabelDisabled,
          ]}
        >
          {label}
        </Text>
        {trailing}
      </View>
    </View>
  );
}

export default function ExperimentsScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [expandedPastId, setExpandedPastId] = useState<string | null>(null);
  const [progress, setProgress] = useState<TestProgress | null>(null);
  const [past, setPast] = useState<Experiment[]>([]);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const active = await getActiveExperiment();
      const pastRows = await listPastExperiments();
      setPast(pastRows);
      if (!active) {
        setProgress(null);
        return;
      }
      setProgress(await getTestProgress(active));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const onFinishTest = async () => {
    if (!progress?.canFinish) return;
    setBusy(true);
    try {
      await finishTest(progress.experiment.id);
      await refresh();
    } catch (e) {
      Alert.alert('Could not finish test', String(e));
    } finally {
      setBusy(false);
    }
  };

  const DEFAULT_FEEL_NOTE = "I didn't feel any different";

  const openNoteEditor = () => {
    if (!progress?.reintroLogged) return;
    setNoteDraft(progress.feelNote.trim() || DEFAULT_FEEL_NOTE);
    setNoteModalOpen(true);
  };

  const saveNote = async () => {
    if (!progress) return;
    setBusy(true);
    try {
      const note = noteDraft.trim() || DEFAULT_FEEL_NOTE;
      await saveFeelNote(progress.experiment.id, note);
      setNoteModalOpen(false);
      await refresh();
    } catch (e) {
      Alert.alert('Could not save note', String(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  const name = progress?.ingredientName ?? 'ingredient';
  const plural = pluralizeIngredient(name);

  return (
    <ScrollView contentContainerStyle={styles.list}>
      <Text style={styles.pageTitle}>Active/Past Tests</Text>

      {progress ? (
        <View style={styles.activeCard}>
          <Text style={styles.activeTitle}>Testing {name}</Text>

          <CheckRow
            done={progress.eliminationDone}
            label={`Stay ${name} free for ${progress.daysRemaining} more day${
              progress.daysRemaining === 1 ? '' : 's'
            }`}
          />
          <CheckRow
            done={progress.reintroLogged}
            label={`Log a food with ${plural} after ${progress.challengeDateLabel}`}
          />
          <CheckRow
            done={progress.sleepMetricsReady}
            label="Wait for the next day for sleep metrics to be gathered"
          />
          <CheckRow
            done={progress.feelNote.trim().length > 0}
            disabled={!progress.reintroLogged}
            label={`Log how you felt after eating ${plural} again`}
            trailing={
              <View style={styles.noteRow}>
                {progress.feelNote.trim() ? (
                  <Text style={styles.notePreview} numberOfLines={2}>
                    {progress.feelNote.trim()}
                  </Text>
                ) : null}
                <Pressable
                  onPress={openNoteEditor}
                  disabled={!progress.reintroLogged}
                  style={[
                    styles.pencilBtn,
                    !progress.reintroLogged && styles.pencilBtnDisabled,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Edit how you felt"
                  accessibilityState={{ disabled: !progress.reintroLogged }}
                >
                  <Text
                    style={[
                      styles.pencil,
                      !progress.reintroLogged && styles.pencilDisabled,
                    ]}
                  >
                    ✎
                  </Text>
                </Pressable>
              </View>
            }
          />

          <>
            <Text style={styles.hint}>
              When all steps are done, use the button below to see a summary of
              this test's findings.
            </Text>
            <PrimaryButton
              label={busy ? 'Working…' : 'Finish Test'}
              onPress={onFinishTest}
              disabled={busy || !progress.canFinish}
              style={{ marginTop: 12 }}
            />
          </>

          {__DEV__ ? (
            <Pressable
              style={styles.devBtn}
              onPress={async () => {
                setBusy(true);
                try {
                  await simulateTestReadyForDev(progress.experiment.id);
                  await refresh();
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Text style={styles.devBtnText}>Dev: simulate checklist complete</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={styles.emptyCard}>
          <Text style={styles.empty}>
            No active test. When Insights finds a correlation, tap Start Test to begin.
          </Text>
        </View>
      )}

      <View style={styles.divider} />
      <Text style={styles.pastHeader}>Past tests</Text>

      {!past.length ? (
        <Text style={styles.empty}>No past tests yet.</Text>
      ) : (
        past.map((item) => {
          const ingredient = (item.ingredient_name ?? 'ingredient').toLowerCase();
          let elimLine = '';
          let reintroLine = '';
          let detailLines: string[] = [];
          let summary = '';
          try {
            const o = item.outcome_json ? JSON.parse(item.outcome_json) : {};
            elimLine = typeof o.elimLine === 'string' ? o.elimLine : '';
            reintroLine = typeof o.reintroLine === 'string' ? o.reintroLine : '';
            summary = typeof o.summary === 'string' ? o.summary : '';
            detailLines = Array.isArray(o.detailLines)
              ? o.detailLines.filter((x: unknown): x is string => typeof x === 'string')
              : [];
          } catch {
            summary = '';
          }
          const expanded = expandedPastId === item.id;
          return (
            <View key={item.id} style={styles.pastCard}>
              <Pressable onPress={() => router.push(`/experiment/${item.id}`)}>
                <Text style={styles.pastTitle}>
                  {item.ingredient_name ?? 'Ingredient'}
                </Text>
                <Text style={styles.meta}>
                  {item.status === 'complete' ? 'Completed' : item.status}
                  {item.start_date ? ` · started ${item.start_date}` : ''}
                </Text>
              </Pressable>

              {elimLine || reintroLine ? (
                <View style={styles.resultsBox}>
                  {elimLine ? (
                    <View style={styles.resultSection}>
                      <Text style={styles.resultsLabel}>
                        Results from avoiding {ingredient}
                      </Text>
                      <Text style={styles.resultsBody}>{elimLine}</Text>
                    </View>
                  ) : null}
                  {reintroLine ? (
                    <View style={[styles.resultSection, elimLine ? { marginTop: 12 } : null]}>
                      <Text style={styles.resultsLabel}>
                        Results from reintroducing {ingredient}
                      </Text>
                      <Text style={styles.resultsBody}>{reintroLine}</Text>
                    </View>
                  ) : null}
                  {detailLines.length ? (
                    <>
                      <Pressable
                        style={styles.tellMore}
                        onPress={() =>
                          setExpandedPastId((id) => (id === item.id ? null : item.id))
                        }
                        accessibilityRole="button"
                      >
                        <Text style={styles.tellMoreText}>Further details</Text>
                        <Text style={styles.chevron}>{expanded ? '▾' : '▸'}</Text>
                      </Pressable>
                      {expanded ? (
                        <View style={styles.details}>
                          {detailLines.map((line) => (
                            <Text key={line} style={styles.detailLine}>
                              {line}
                            </Text>
                          ))}
                        </View>
                      ) : null}
                    </>
                  ) : null}
                </View>
              ) : summary ? (
                <Text style={styles.pastSummary}>{summary}</Text>
              ) : null}
            </View>
          );
        })
      )}

      <Modal
        visible={noteModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setNoteModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              How did you feel after eating {plural} again?
            </Text>
            <TextInput
              style={styles.noteInput}
              value={noteDraft}
              onChangeText={setNoteDraft}
              placeholder="How did you feel?"
              placeholderTextColor="#9CA3AF"
              multiline
              autoFocus
              selectTextOnFocus
            />
            <View style={styles.modalActions}>
              <Pressable
                style={styles.modalCancel}
                onPress={() => setNoteModalOpen(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <PrimaryButton
                label={busy ? 'Saving…' : 'Save note'}
                onPress={saveNote}
                disabled={busy}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: 16, flexGrow: 1, backgroundColor: '#F3F4F6', paddingBottom: 40 },
  pageTitle: { fontSize: 22, fontWeight: '800', color: '#111827', marginBottom: 14 },
  activeCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  activeTitle: { fontSize: 20, fontWeight: '800', color: '#111827', marginBottom: 14 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12, gap: 10 },
  checkRowDisabled: { opacity: 0.45 },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkBoxDone: { backgroundColor: '#059669', borderColor: '#059669' },
  checkBoxDisabled: { borderColor: '#E5E7EB' },
  checkMark: { color: '#fff', fontWeight: '800', fontSize: 13 },
  checkContent: { flex: 1 },
  checkLabel: { color: '#374151', fontSize: 15, lineHeight: 22 },
  checkLabelDone: { color: '#6B7280' },
  checkLabelDisabled: { color: '#9CA3AF' },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 6,
    gap: 8,
  },
  notePreview: { flex: 1, color: '#4B5563', fontSize: 13, lineHeight: 18 },
  pencilBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  pencilBtnDisabled: { opacity: 0.5 },
  pencil: { fontSize: 18, color: '#2563EB' },
  pencilDisabled: { color: '#9CA3AF' },
  hint: { color: '#6B7280', fontSize: 13, lineHeight: 18, marginTop: 4 },
  resultsBox: {
    marginTop: 12,
    backgroundColor: '#ECFDF5',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#6EE7B7',
    padding: 12,
  },
  resultSection: {},
  resultsLabel: { fontWeight: '800', color: '#065F46', marginBottom: 6 },
  resultsBody: { color: '#047857', lineHeight: 21, fontSize: 14 },
  tellMore: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingVertical: 2,
  },
  tellMoreText: { color: '#047857', fontWeight: '700', fontSize: 13 },
  chevron: { color: '#047857', marginLeft: 6, fontSize: 12, fontWeight: '700' },
  details: {
    marginTop: 8,
    backgroundColor: '#F0FDF4',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    padding: 10,
    gap: 8,
  },
  detailLine: { color: '#065F46', fontSize: 12, lineHeight: 18 },
  emptyCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  empty: { color: '#6B7280', lineHeight: 20 },
  divider: {
    height: 1,
    backgroundColor: '#D1D5DB',
    marginVertical: 22,
  },
  pastHeader: {
    fontSize: 13,
    fontWeight: '700',
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 10,
  },
  pastCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  pastTitle: { fontWeight: '700', fontSize: 16, color: '#111827' },
  meta: { color: '#6B7280', marginTop: 4, fontSize: 13 },
  pastSummary: { color: '#4B5563', marginTop: 8, lineHeight: 19, fontSize: 13 },
  devBtn: { marginTop: 12, paddingVertical: 8 },
  devBtnText: { color: '#9CA3AF', fontSize: 12, fontWeight: '600' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 10,
  },
  noteInput: {
    minHeight: 100,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 10,
    padding: 12,
    textAlignVertical: 'top',
    color: '#111827',
    fontSize: 15,
  },
  modalActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  modalCancel: { paddingVertical: 12, paddingHorizontal: 10 },
  modalCancelText: { color: '#6B7280', fontWeight: '600' },
});
