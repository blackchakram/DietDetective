import { Platform } from 'react-native';

/** Request broadly; correlate only metrics that actually sync for this device. */
export const HEALTH_RECORD_TYPES = [
  'HeartRateVariabilityRmssd',
  'RestingHeartRate',
  'SleepSession',
  'HeartRate',
  'SkinTemperature',
  'OxygenSaturation',
  'RespiratoryRate',
  'Steps',
  'ExerciseSession',
] as const;

export type HealthRecordType = (typeof HEALTH_RECORD_TYPES)[number];

export async function initializeHealthConnect(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const { initialize } = await import('react-native-health-connect');
    return await initialize();
  } catch (e) {
    console.warn('Health Connect initialize failed', e);
    return false;
  }
}

export async function requestHealthPermissions(): Promise<string[]> {
  if (Platform.OS !== 'android') return [];
  const { requestPermission } = await import('react-native-health-connect');
  const granted = await requestPermission(
    HEALTH_RECORD_TYPES.map((recordType) => ({
      accessType: 'read' as const,
      recordType,
    }))
  );
  return granted.map((g) => `${g.accessType}:${g.recordType}`);
}

export async function getGrantedHealthPermissions(): Promise<string[]> {
  if (Platform.OS !== 'android') return [];
  try {
    const { getGrantedPermissions } = await import('react-native-health-connect');
    const granted = await getGrantedPermissions();
    return granted.map((g) => `${g.accessType}:${g.recordType}`);
  } catch {
    return [];
  }
}
