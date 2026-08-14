import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { PrimaryButton } from '@/components/PrimaryButton';
import { useAppReady } from '@/src/lib/AppReadyContext';
import { CALIBRATION_DAYS } from '@/src/lib/config';
import { getUser, resetOnboardingForDemo } from '@/src/lib/db';
import { listBiometrics } from '@/src/lib/db/queries';
import { isDemoMode } from '@/src/lib/demo';

function healthAppLabel(connectedAt: string | null): string {
  if (!connectedAt) return 'Not connected';
  if (isDemoMode()) return 'Demo health sync';
  return 'Health Connect (Samsung Health)';
}

export default function HomeScreen() {
  const router = useRouter();
  const { demoMode, refreshProfile } = useAppReady();
  const [loading, setLoading] = useState(true);
  const [connectedLabel, setConnectedLabel] = useState('Not connected');
  const [daysOfData, setDaysOfData] = useState(0);
  const [testResultsPending, setTestResultsPending] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        setLoading(true);
        const user = await getUser();
        const bios = await listBiometrics(60);
        const nights = bios.filter((b) => b.hrv_rmssd_ms != null).length;
        if (!alive) return;
        setConnectedLabel(healthAppLabel(user?.health_connected_at ?? null));
        setDaysOfData(nights);
        setTestResultsPending((user?.test_results_pending ?? 0) === 1);
        setLoading(false);
      })();
      return () => {
        alive = false;
      };
    }, [])
  );

  const daysNeeded = Math.max(0, CALIBRATION_DAYS - daysOfData);
  const canCorrelate = daysNeeded === 0;

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.h1}>Diet Detective</Text>
        <Text style={styles.sub}>Trends between what you eat and how you feel</Text>

        {testResultsPending ? (
          <Pressable
            style={styles.alertCard}
            onPress={() => router.push('/experiments')}
          >
            <Text style={styles.alertTitle}>Test results ready</Text>
            <Text style={styles.alertBody}>
              Your elimination test finished its automatic rescan. Open Active/Past
              Tests to review and save.
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Connected health app</Text>
          <Text style={styles.cardValue}>{connectedLabel}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Overnight data collected</Text>
          <Text style={styles.cardValue}>
            {daysOfData} day{daysOfData === 1 ? '' : 's'}
          </Text>
          <Text style={styles.meta}>
            {canCorrelate
              ? 'Enough data to start looking for correlations.'
              : `${daysNeeded} more day${daysNeeded === 1 ? '' : 's'} needed before correlations can start (${CALIBRATION_DAYS} total).`}
          </Text>
        </View>

        {demoMode ? (
          <PrimaryButton
            label="Replay onboarding"
            style={{ backgroundColor: '#6B7280' }}
            onPress={async () => {
              const user = await getUser();
              if (user) await resetOnboardingForDemo(user.id);
              await refreshProfile();
              router.replace('/onboarding');
            }}
          />
        ) : null}
      </ScrollView>

      <View style={styles.bottomBar}>
        <PrimaryButton
          label="Log food"
          onPress={() => router.push('/log-food' as Href)}
          style={styles.logFoodBtn}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F5F2' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, paddingBottom: 24, flexGrow: 1 },
  h1: { fontSize: 28, fontWeight: '800', color: '#111827' },
  sub: { color: '#6B7280', marginBottom: 8, marginTop: 4 },
  alertCard: {
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRightWidth: 4,
    borderRightColor: '#DC2626',
  },
  alertTitle: { fontWeight: '800', color: '#991B1B', marginBottom: 4 },
  alertBody: { color: '#7F1D1D', lineHeight: 20, fontSize: 14 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 12,
  },
  cardTitle: { color: '#6B7280', fontSize: 13, fontWeight: '600' },
  cardValue: { fontSize: 20, fontWeight: '700', color: '#111827', marginTop: 4 },
  meta: { marginTop: 8, color: '#6B7280', lineHeight: 20 },
  bottomBar: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    backgroundColor: '#F7F5F2',
  },
  logFoodBtn: { backgroundColor: '#059669' },
});
