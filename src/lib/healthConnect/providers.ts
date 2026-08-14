/** Supported health data sources for Diet Detective. */

export type HealthProviderId =
  | 'samsung_health'
  | 'google_fit'
  | 'fitbit'
  | 'oura'
  | 'apple_health'
  | 'demo';

export type HealthProviderKind = 'device' | 'online' | 'demo';

export type HealthProvider = {
  id: HealthProviderId;
  name: string;
  kind: HealthProviderKind;
  /** Short hint shown in the picker. */
  blurb: string;
};

export const HEALTH_PROVIDERS: HealthProvider[] = [
  {
    id: 'samsung_health',
    name: 'Samsung Health',
    kind: 'device',
    blurb: 'Via Health Connect on Android (Galaxy Watch recommended).',
  },
  {
    id: 'google_fit',
    name: 'Google Fit',
    kind: 'device',
    blurb: 'Via Health Connect on Android.',
  },
  {
    id: 'apple_health',
    name: 'Apple Health',
    kind: 'device',
    blurb: 'Coming soon on iOS; use Health Connect on Android if mirrored.',
  },
  {
    id: 'fitbit',
    name: 'Fitbit',
    kind: 'online',
    blurb: 'Connect online if the app isn’t available on this phone.',
  },
  {
    id: 'oura',
    name: 'Oura',
    kind: 'online',
    blurb: 'Pull overnight recovery from your Oura account.',
  },
  {
    id: 'demo',
    name: 'Demo data',
    kind: 'demo',
    blurb: 'Use sample overnight metrics for trying the app.',
  },
];

export function providerDisplayName(id: string | null | undefined): string {
  if (!id) return 'Not connected';
  return HEALTH_PROVIDERS.find((p) => p.id === id)?.name ?? id;
}
