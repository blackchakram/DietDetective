import * as SQLite from 'expo-sqlite';

import { newId, todayDateString } from '../id';
import type { UserProfile } from '../types';
import { SCHEMA_SQL } from './schema';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 2,
    sql: `
      ALTER TABLE users ADD COLUMN onboarding_completed_at TEXT;
      ALTER TABLE users ADD COLUMN health_connected_at TEXT;
      ALTER TABLE users ADD COLUMN gut_conditions_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE users ADD COLUMN other_health_notes TEXT;
    `,
  },
  {
    version: 3,
    sql: `
      ALTER TABLE users ADD COLUMN test_results_pending INTEGER NOT NULL DEFAULT 0;
    `,
  },
];

async function applyMigrations(db: SQLite.SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ version: number }>(
    `SELECT MAX(version) as version FROM schema_migrations`
  );
  let current = row?.version ?? 0;
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    // ALTER may fail column-already-exists on re-run; apply statements one by one
    for (const stmt of m.sql
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)) {
      try {
        await db.execAsync(stmt);
      } catch {
        // ignore duplicate column errors on older DBs
      }
    }
    await db.runAsync(
      `INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)`,
      [m.version, new Date().toISOString()]
    );
    current = m.version;
  }
}

export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('dietdetective.db');
      await db.execAsync(SCHEMA_SQL);
      await db.runAsync(
        `INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (1, ?)`,
        [new Date().toISOString()]
      );
      await applyMigrations(db);
      return db;
    })();
  }
  return dbPromise;
}

export async function ensureLocalUser(): Promise<UserProfile> {
  const db = await getDb();
  const existing = await db.getFirstAsync<UserProfile>(
    `SELECT * FROM users LIMIT 1`
  );
  if (existing) return existing;

  const profile: UserProfile = {
    id: newId(),
    created_at: new Date().toISOString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    typical_sleep_start: '23:00',
    disclaimer_accepted_at: null,
    calibration_started_on: null,
    onboarding_completed_at: null,
    health_connected_at: null,
    gut_conditions_json: '[]',
    other_health_notes: null,
    test_results_pending: 0,
  };

  await db.runAsync(
    `INSERT INTO users
     (id, created_at, timezone, typical_sleep_start, disclaimer_accepted_at, calibration_started_on,
      onboarding_completed_at, health_connected_at, gut_conditions_json, other_health_notes, test_results_pending)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      profile.id,
      profile.created_at,
      profile.timezone,
      profile.typical_sleep_start,
      profile.disclaimer_accepted_at,
      profile.calibration_started_on,
      profile.onboarding_completed_at,
      profile.health_connected_at,
      profile.gut_conditions_json,
      profile.other_health_notes,
      profile.test_results_pending,
    ]
  );
  return profile;
}

export async function acceptDisclaimer(userId: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE users SET disclaimer_accepted_at = ?, calibration_started_on = COALESCE(calibration_started_on, ?) WHERE id = ?`,
    [now, todayDateString(), userId]
  );
}

export async function completeOnboarding(
  userId: string,
  input: {
    gutConditions: string[];
    otherHealthNotes: string | null;
    healthConnected: boolean;
    skipped?: boolean;
  }
): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE users SET
       onboarding_completed_at = ?,
       disclaimer_accepted_at = COALESCE(disclaimer_accepted_at, ?),
       calibration_started_on = COALESCE(calibration_started_on, ?),
       gut_conditions_json = ?,
       other_health_notes = ?,
       health_connected_at = CASE
         WHEN ? = 1 THEN COALESCE(health_connected_at, ?)
         ELSE health_connected_at
       END
     WHERE id = ?`,
    [
      now,
      now,
      todayDateString(),
      JSON.stringify(input.gutConditions),
      input.otherHealthNotes,
      input.healthConnected ? 1 : 0,
      now,
      userId,
    ]
  );
}

export async function markHealthConnected(userId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE users SET health_connected_at = COALESCE(health_connected_at, ?) WHERE id = ?`,
    [new Date().toISOString(), userId]
  );
}

export async function resetOnboardingForDemo(userId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE users SET
       onboarding_completed_at = NULL,
       disclaimer_accepted_at = NULL,
       health_connected_at = NULL,
       gut_conditions_json = '[]',
       other_health_notes = NULL
     WHERE id = ?`,
    [userId]
  );
}

export async function setTestResultsPending(pending: boolean): Promise<void> {
  const user = await ensureLocalUser();
  const db = await getDb();
  await db.runAsync(`UPDATE users SET test_results_pending = ? WHERE id = ?`, [
    pending ? 1 : 0,
    user.id,
  ]);
}

export async function getUser(): Promise<UserProfile | null> {
  const db = await getDb();
  return db.getFirstAsync<UserProfile>(`SELECT * FROM users LIMIT 1`);
}

/** Context string for Gemini / correlation prompts. */
export function formatUserHealthContext(user: UserProfile | null): string {
  if (!user) return '';
  let conditions: string[] = [];
  try {
    conditions = JSON.parse(user.gut_conditions_json || '[]') as string[];
  } catch {
    conditions = [];
  }
  const parts: string[] = [];
  if (conditions.length) {
    parts.push(`Known gut / GI conditions: ${conditions.join(', ')}.`);
  }
  if (user.other_health_notes?.trim()) {
    parts.push(`Additional health context from user: ${user.other_health_notes.trim()}`);
  }
  if (!parts.length) return '';
  return (
    `User health context (for correlation only — never diagnose):\n${parts.join('\n')}`
  );
}
