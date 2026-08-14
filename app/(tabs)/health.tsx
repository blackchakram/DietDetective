import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { PrimaryButton } from '@/components/PrimaryButton';
import { runCorrelationEngine } from '@/src/lib/correlation/engine';
import { listBiometrics } from '@/src/lib/db/queries';
import {
  getGrantedHealthPermissions,
  requestHealthPermissions,
  syncHealthConnect,
} from '@/src/lib/healthConnect';
import type { BiometricDailySummary } from '@/src/lib/types';

export default function SettingsScreen() {
  const [busy, setBusy] = useState(false);
  const [granted, setGranted] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [nights, setNights] = useState<BiometricDailySummary[]>([]);

  const refreshLocal = async () => {
    setNights(await listBiometrics(7));
    setGranted(await getGrantedHealthPermissions());
  };

  const request = async () => {
    if (Platform.OS !== 'android') {
      Alert.alert('Android only', 'Health Connect requires a physical Android device.');
      return;
    }
    setBusy(true);
    try {
      const g = await requestHealthPermissions();
      setGranted(g);
      Alert.alert('Permissions', g.length ? g.join('\n') : 'No permissions granted');
    } catch (e) {
      Alert.alert('Permission error', String(e));
    } finally {
      setBusy(false);
    }
  };

  const sync = async () => {
    setBusy(true);
    try {
      const result = await syncHealthConnect(14);
      setWarnings(result.warnings);
      await refreshLocal();
      await runCorrelationEngine();
      Alert.alert(
        'Sync complete',
        `${result.nightsUpserted} nights, ${result.mealsJoined} meals joined.`
      );
    } catch (e) {
      Alert.alert('Sync failed', String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.h1}>Settings</Text>
      <Text style={styles.sub}>
        Pair Galaxy Watch → Samsung Health → Health Connect, then grant read access.
        Foreground sync only for this PoC.
      </Text>

      {Platform.OS !== 'android' ? (
        <Text style={styles.warn}>
          This build is not Android — Health Connect APIs are unavailable here.
        </Text>
      ) : null}

      <PrimaryButton
        label="Request Health Connect permissions"
        onPress={request}
        disabled={busy}
      />
      <View style={{ height: 10 }} />
      <PrimaryButton
        label={busy ? 'Working…' : 'Sync last 14 nights'}
        onPress={sync}
        disabled={busy}
        style={{ backgroundColor: '#111827' }}
      />
      <View style={{ height: 10 }} />
      <PrimaryButton
        label="Refresh local summaries"
        onPress={refreshLocal}
        style={{ backgroundColor: '#4B5563' }}
      />

      {busy ? <ActivityIndicator style={{ marginTop: 16 }} /> : null}

      {granted.length ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Granted</Text>
          <Text style={styles.mono}>{granted.join('\n')}</Text>
        </View>
      ) : null}

      {warnings.length ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Warnings</Text>
          {warnings.map((w) => (
            <Text key={w} style={styles.warn}>
              • {w}
            </Text>
          ))}
        </View>
      ) : null}

      <Text style={styles.section}>Last 7 sleep nights</Text>
      {!nights.length ? (
        <Text style={styles.sub}>No biometric rows yet.</Text>
      ) : (
        nights.map((n) => (
          <View key={n.id} style={styles.card}>
            <Text style={styles.cardTitle}>{n.sleep_date}</Text>
            <Text>
              HRV: {n.hrv_rmssd_ms?.toFixed(1) ?? '—'} ms · RHR:{' '}
              {n.rhr_bpm?.toFixed(0) ?? '—'} bpm
            </Text>
            <Text style={styles.meta}>
              Restlessness: {n.sleep_restlessness_score?.toFixed(2) ?? '—'} · Skin Δ:{' '}
              {n.skin_temp_delta_c?.toFixed(2) ?? '—'}°C
            </Text>
            {n.qc_flag ? <Text style={styles.warn}>QC: {n.qc_flag}</Text> : null}
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 48, backgroundColor: '#F3F4F6', flexGrow: 1 },
  h1: { fontSize: 24, fontWeight: '800' },
  sub: { color: '#6B7280', marginVertical: 8, lineHeight: 20 },
  section: { marginTop: 20, fontSize: 18, fontWeight: '700', marginBottom: 8 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  cardTitle: { fontWeight: '700', marginBottom: 4 },
  meta: { color: '#6B7280', marginTop: 4, fontSize: 13 },
  warn: { color: '#B45309', marginTop: 4 },
  mono: { fontFamily: 'monospace', fontSize: 11, color: '#374151' },
});
