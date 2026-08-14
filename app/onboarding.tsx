import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { Palette } from '@/constants/Colors';
import { useAppReady } from '@/src/lib/AppReadyContext';
import { isDemoMode } from '@/src/lib/demo';
import {
  completeOnboarding,
  ensureLocalUser,
  markHealthConnected,
} from '@/src/lib/db';
import {
  getGrantedHealthPermissions,
  requestHealthPermissions,
  syncHealthConnect,
} from '@/src/lib/healthConnect';
import { GUT_CONDITION_OPTIONS } from '@/src/lib/types';

const STEPS = 5;

export default function OnboardingScreen() {
  const router = useRouter();
  const { refreshProfile, demoMode } = useAppReady();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [healthSynced, setHealthSynced] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [conditions, setConditions] = useState<string[]>([]);
  const [otherNotes, setOtherNotes] = useState('');
  const [acceptedLegal, setAcceptedLegal] = useState(false);

  const canNext = useMemo(() => {
    if (step === 1) return healthSynced;
    if (step === 4) return acceptedLegal;
    return true;
  }, [step, healthSynced, acceptedLegal]);

  const toggleCondition = (id: string) => {
    setConditions((prev) => {
      if (id === 'none') return prev.includes('none') ? [] : ['none'];
      const withoutNone = prev.filter((c) => c !== 'none');
      return withoutNone.includes(id)
        ? withoutNone.filter((c) => c !== id)
        : [...withoutNone, id];
    });
  };

  const finish = async (skipped: boolean) => {
    setSaving(true);
    try {
      const user = await ensureLocalUser();
      await completeOnboarding(user.id, {
        gutConditions: skipped ? [] : conditions.filter((c) => c !== 'none'),
        otherHealthNotes: skipped ? null : otherNotes.trim() || null,
        healthConnected: healthSynced,
        skipped,
      });
      await refreshProfile();
      router.replace('/(tabs)');
    } catch (e) {
      Alert.alert('Could not finish onboarding', String(e));
    } finally {
      setSaving(false);
    }
  };

  const connectHealth = async () => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      if (Platform.OS !== 'android' || isDemoMode()) {
        const user = await ensureLocalUser();
        await markHealthConnected(user.id);
        setHealthSynced(true);
        setSyncMessage(
          demoMode || Platform.OS !== 'android'
            ? 'Demo sync complete. On a Galaxy Watch + Android build, this connects Health Connect.'
            : 'Connected.'
        );
        return;
      }
      await requestHealthPermissions();
      const granted = await getGrantedHealthPermissions();
      if (!granted.length) {
        setSyncMessage('No Health Connect permissions granted yet. Try again after allowing access.');
        return;
      }
      const result = await syncHealthConnect(7);
      const user = await ensureLocalUser();
      await markHealthConnected(user.id);
      setHealthSynced(true);
      setSyncMessage(
        `Synced ${result.nightsUpserted} sleep nights.${
          result.warnings.length ? ` Notes: ${result.warnings[0]}` : ''
        }`
      );
    } catch (e) {
      setSyncMessage(String(e));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <Text style={styles.stepLabel}>
          {step + 1} / {STEPS}
        </Text>
        <Pressable onPress={() => finish(true)} hitSlop={12} disabled={saving}>
          <Text style={styles.skip}>Skip</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {step === 0 ? (
          <View style={styles.step}>
            <Text style={styles.h1}>Welcome to Diet Detective</Text>
            <Image
              source={require('../assets/images/onboarding-welcome.png')}
              style={styles.hero}
              resizeMode="cover"
            />
            <Text style={styles.body}>
              Finding trends between what you eat and how you feel.
            </Text>
          </View>
        ) : null}

        {step === 1 ? (
          <View style={styles.step}>
            <Text style={styles.h1}>Sync your Health Tracking App.</Text>
            <Image
              source={require('../assets/images/onboarding-health-sync.png')}
              style={styles.hero}
              resizeMode="cover"
            />
            <Text style={styles.body}>
              Diet Detective needs to use data from your health tracking app to
              determine what effect various foods may be having.
            </Text>
            <PrimaryButton
              label={
                syncing
                  ? 'Connecting…'
                  : healthSynced
                    ? 'Health data connected'
                    : Platform.OS === 'android' && !demoMode
                      ? 'Connect Health Connect'
                      : 'Connect health data (demo)'
              }
              onPress={connectHealth}
              disabled={syncing || healthSynced}
            />
            {syncing ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
            {syncMessage ? <Text style={styles.hint}>{syncMessage}</Text> : null}
            {!healthSynced ? (
              <Text style={styles.hint}>
                Next stays disabled until health data is connected. Use Skip (top
                right) to continue without syncing while testing UI.
              </Text>
            ) : null}
          </View>
        ) : null}

        {step === 2 ? (
          <View style={styles.step}>
            <Text style={styles.h1}>Any known gut health conditions?</Text>
            <Text style={styles.body}>
              This stays on your device and is shared with the AI only as context
              when looking for food–biometric trends — never as a diagnosis.
            </Text>
            <View style={styles.chipWrap}>
              {GUT_CONDITION_OPTIONS.map((opt) => {
                const active = conditions.includes(opt.id);
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => toggleCondition(opt.id)}
                    style={[styles.chip, active && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {step === 3 ? (
          <View style={styles.step}>
            <Text style={styles.h1}>Anything else we should know?</Text>
            <Text style={styles.body}>
              Optional. Medications, recent illness, shift work, pregnancy, or other
              details that might affect overnight biometrics or digestion.
            </Text>
            <TextInput
              style={styles.input}
              multiline
              placeholder="e.g. I take an antihistamine most nights…"
              placeholderTextColor={Palette.neutral}
              value={otherNotes}
              onChangeText={setOtherNotes}
              textAlignVertical="top"
            />
            <Text style={styles.hint}>You can leave this blank.</Text>
          </View>
        ) : null}

        {step === 4 ? (
          <View style={styles.step}>
            <Text style={styles.h1}>Important disclaimer</Text>
            <View style={styles.legalBox}>
              <Text style={styles.legal}>
                Diet Detective only looks for trends between biometrics and foods
                eaten. It offers no medical advice, diagnosis, or treatment
                recommendations. A doctor or qualified clinician should be consulted
                before making any decisions based on information in this app.
              </Text>
            </View>
            <Pressable
              style={styles.checkRow}
              onPress={() => setAcceptedLegal((v) => !v)}
            >
              <View style={[styles.checkbox, acceptedLegal && styles.checkboxOn]}>
                {acceptedLegal ? <Text style={styles.checkMark}>✓</Text> : null}
              </View>
              <Text style={styles.checkLabel}>
                I understand — continue as a hypothesis / trend tool only
              </Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {step > 0 ? (
          <Pressable
            style={styles.backBtn}
            onPress={() => setStep((s) => Math.max(0, s - 1))}
            disabled={saving}
          >
            <Text style={styles.backText}>Back</Text>
          </Pressable>
        ) : (
          <View style={{ width: 88 }} />
        )}
        <View style={{ flex: 1 }} />
        {step < STEPS - 1 ? (
          <PrimaryButton
            label="Next"
            onPress={() => setStep((s) => s + 1)}
            disabled={!canNext || saving}
            style={styles.nextBtn}
          />
        ) : (
          <PrimaryButton
            label={saving ? 'Saving…' : 'Get started'}
            onPress={() => finish(false)}
            disabled={!canNext || saving}
            style={styles.nextBtn}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Palette.canvas },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 4,
  },
  stepLabel: { color: Palette.neutral, fontWeight: '600', fontSize: 13 },
  skip: { color: Palette.tertiary, fontWeight: '700', fontSize: 15 },
  content: { paddingHorizontal: 20, paddingBottom: 24, flexGrow: 1 },
  step: { flexGrow: 1 },
  h1: {
    fontSize: 28,
    fontWeight: '800',
    color: Palette.ink,
    marginTop: 8,
    marginBottom: 16,
    letterSpacing: -0.3,
  },
  hero: {
    width: '100%',
    height: 220,
    borderRadius: 16,
    backgroundColor: Palette.border,
    marginBottom: 16,
  },
  body: {
    fontSize: 17,
    lineHeight: 26,
    color: Palette.ink,
    marginBottom: 16,
  },
  hint: { marginTop: 12, color: Palette.neutral, fontSize: 13, lineHeight: 18 },
  chipWrap: { gap: 10 },
  chip: {
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  chipActive: { borderColor: Palette.tertiary, backgroundColor: Palette.tertiarySoft },
  chipText: { color: Palette.ink, fontSize: 15, fontWeight: '600' },
  chipTextActive: { color: Palette.tertiary },
  input: {
    minHeight: 140,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 12,
    padding: 14,
    backgroundColor: Palette.surface,
    fontSize: 16,
    color: Palette.ink,
  },
  legalBox: {
    backgroundColor: Palette.primarySoft,
    borderColor: Palette.secondary,
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
  },
  legal: { color: Palette.secondary, fontSize: 15, lineHeight: 23 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: Palette.neutral,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxOn: { backgroundColor: Palette.primary, borderColor: Palette.primary },
  checkMark: { color: Palette.white, fontWeight: '800', fontSize: 14 },
  checkLabel: { flex: 1, color: Palette.ink, fontSize: 15, lineHeight: 22 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: Palette.border,
    backgroundColor: Palette.canvas,
  },
  backBtn: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    minWidth: 88,
  },
  backText: { color: Palette.ink, fontWeight: '700', fontSize: 16 },
  nextBtn: { minWidth: 140 },
});
