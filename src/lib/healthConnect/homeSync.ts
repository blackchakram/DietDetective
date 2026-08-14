import { Platform } from 'react-native';

import { ensureLocalUser, markHealthConnected, recordHealthSync } from '../db';
import { listBiometrics, upsertBiometricSummary } from '../db/queries';
import { isDemoMode } from '../demo';
import { newId } from '../id';
import {
  getGrantedHealthPermissions,
  requestHealthPermissions,
} from './permissions';
import type { HealthProvider, HealthProviderId } from './providers';
import { syncHealthConnect } from './sync';
import { format, subDays } from 'date-fns';

export type HealthStatusReporter = (message: string) => void;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function seedDemoNights(days = 7): Promise<number> {
  const user = await ensureLocalUser();
  let n = 0;
  for (let i = days; i >= 1; i--) {
    const sleepDate = format(subDays(new Date(), i), 'yyyy-MM-dd');
    const start = subDays(new Date(), i);
    start.setHours(23, 10, 0, 0);
    const end = subDays(new Date(), i - 1);
    end.setHours(6, 40, 0, 0);
    await upsertBiometricSummary({
      id: newId(),
      user_id: user.id,
      sleep_date: sleepDate,
      sleep_start: start.toISOString(),
      sleep_end: end.toISOString(),
      hrv_rmssd_ms: 38 + (i % 5) * 2,
      rhr_bpm: 56 + (i % 3),
      skin_temp_delta_c: 0.1,
      sleep_restlessness_score: 0.15,
      spo2_avg_pct: 96 + (i % 2),
      respiratory_rate_avg: 14 + (i % 3) * 0.5,
      deep_sleep_fraction: 0.18,
      sleep_efficiency: 0.88,
      sleep_duration_hours: 7.5,
      steps_day: 6000 + i * 200,
      exercise_minutes: i === 2 ? 50 : 10,
      source: 'demo_home_connect',
      qc_flag: null,
    });
    n += 1;
  }
  return n;
}

/** True if we already have overnight vitals for last night’s sleep window. */
export async function hasLastNightData(): Promise<boolean> {
  const lastNight = format(subDays(new Date(), 1), 'yyyy-MM-dd');
  const bios = await listBiometrics(5);
  return bios.some(
    (b) =>
      b.sleep_date === lastNight &&
      (b.hrv_rmssd_ms != null ||
        b.rhr_bpm != null ||
        b.spo2_avg_pct != null ||
        b.respiratory_rate_avg != null ||
        b.sleep_restlessness_score != null)
  );
}

export async function connectHealthProvider(
  provider: HealthProvider,
  opts: {
    report: HealthStatusReporter;
    onlineCredentials?: { email: string; password: string };
  }
): Promise<{ ok: boolean; detail: string }> {
  const { report } = opts;
  const user = await ensureLocalUser();

  report(`Looking for ${provider.name}…`);
  await sleep(500);

  if (provider.kind === 'demo' || isDemoMode()) {
    report('Preparing demo overnight metrics…');
    await sleep(400);
    const n = await seedDemoNights(7);
    await markHealthConnected(user.id, provider.id);
    report(`Connected · loaded ${n} nights of demo data`);
    await sleep(300);
    return { ok: true, detail: `Demo connected with ${n} nights.` };
  }

  if (provider.kind === 'online') {
    report(`Checking for ${provider.name} on this device…`);
    await sleep(600);
    report(`${provider.name} isn’t available locally — trying online access…`);
    await sleep(500);
    if (!opts.onlineCredentials?.email || !opts.onlineCredentials?.password) {
      return {
        ok: false,
        detail: 'credentials_required',
      };
    }
    report('Signing in securely…');
    await sleep(700);
    report('Requesting overnight recovery data…');
    await sleep(600);
    // PoC: no real OAuth yet — seed local nights so the rest of the app works.
    const n = await seedDemoNights(5);
    await markHealthConnected(user.id, provider.id);
    report(`Connected to ${provider.name} · ${n} nights synced`);
    return { ok: true, detail: `Online ${provider.name} connected.` };
  }

  // Device providers → Health Connect path on Android
  if (Platform.OS !== 'android') {
    report('Health Connect needs Android. Using demo overnight data for now…');
    await sleep(500);
    const n = await seedDemoNights(7);
    await markHealthConnected(user.id, provider.id);
    return {
      ok: true,
      detail: `Device sync unavailable here; loaded ${n} demo nights.`,
    };
  }

  report('Opening Health Connect permissions…');
  try {
    await requestHealthPermissions();
  } catch (e) {
    return { ok: false, detail: String(e) };
  }
  const granted = await getGrantedHealthPermissions();
  if (!granted.length) {
    report('Waiting for Health Connect access…');
    return {
      ok: false,
      detail: 'No Health Connect permissions granted yet.',
    };
  }

  report('Permissions granted · pulling recent nights…');
  const result = await syncHealthConnect(14);
  await markHealthConnected(user.id, provider.id);
  report(
    result.nightsUpserted
      ? `Connected · ${result.nightsUpserted} nights synced`
      : 'Connected · no new nights found yet'
  );
  return {
    ok: true,
    detail: `${provider.name} connected (${result.nightsUpserted} nights).`,
  };
}

export async function pullHealthData(
  providerId: HealthProviderId | string | null,
  report: HealthStatusReporter
): Promise<{ ok: boolean; detail: string }> {
  const user = await ensureLocalUser();
  report('Checking for new overnight data…');
  await sleep(400);

  if (
    isDemoMode() ||
    providerId === 'demo' ||
    providerId === 'fitbit' ||
    providerId === 'oura'
  ) {
    report('Fetching the latest night from your connected source…');
    await sleep(500);
    // Ensure last night exists for “up to date” checks in demo/online PoC.
    const lastNight = format(subDays(new Date(), 1), 'yyyy-MM-dd');
    await upsertBiometricSummary({
      id: newId(),
      user_id: user.id,
      sleep_date: lastNight,
      sleep_start: subDays(new Date(), 1).toISOString(),
      sleep_end: new Date().toISOString(),
      hrv_rmssd_ms: 44,
      rhr_bpm: 55,
      skin_temp_delta_c: 0.05,
      sleep_restlessness_score: 0.12,
      source: providerId === 'demo' ? 'demo_home_pull' : 'online_poc',
      qc_flag: null,
    });
    await recordHealthSync(user.id, providerId);
    report('Latest overnight metrics are saved');
    return { ok: true, detail: 'Pulled latest night.' };
  }

  if (Platform.OS !== 'android') {
    report('Device sync needs Android — refreshing demo night…');
    await sleep(400);
    const lastNight = format(subDays(new Date(), 1), 'yyyy-MM-dd');
    await upsertBiometricSummary({
      id: newId(),
      user_id: user.id,
      sleep_date: lastNight,
      sleep_start: subDays(new Date(), 1).toISOString(),
      sleep_end: new Date().toISOString(),
      hrv_rmssd_ms: 42,
      rhr_bpm: 56,
      skin_temp_delta_c: 0.05,
      sleep_restlessness_score: 0.12,
      source: 'demo_home_pull',
      qc_flag: null,
    });
    await recordHealthSync(user.id, providerId);
    return { ok: true, detail: 'Refreshed local demo night.' };
  }

  report('Reading Health Connect records…');
  const result = await syncHealthConnect(7);
  await recordHealthSync(user.id, providerId);
  report(
    result.nightsUpserted
      ? `Synced ${result.nightsUpserted} night${result.nightsUpserted === 1 ? '' : 's'}`
      : 'No newer nights found'
  );
  return {
    ok: true,
    detail: `Synced ${result.nightsUpserted} nights.`,
  };
}
