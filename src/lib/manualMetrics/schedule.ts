import { differenceInCalendarDays, format, parseISO, startOfDay } from 'date-fns';

import {
  getActiveExperiment,
  getLatestManualMetricLog,
  listManualMetricLogsSince,
} from '../db/queries';

export type ManualMetricId =
  | 'weight'
  | 'symptoms'
  | 'blood_pressure'
  | 'waist';

export type ManualMetricDef = {
  id: ManualMetricId;
  /** Checklist label */
  label: string;
  /** Short hint under the row */
  hint: string;
  /**
   * Ask again this many calendar days after the last log.
   * 1 = daily, 3 = every ~3 days, 7 = weekly.
   */
  frequencyDays: number;
  /** How the log modal collects a value */
  input: 'weight_lb' | 'symptoms' | 'blood_pressure' | 'waist_in';
  /** Prefer morning collection */
  morningPreferred: boolean;
};

/**
 * Metrics the watch / Health Connect usually cannot supply reliably for
 * diet–recovery correlations. Frequency is intentional — not everything daily.
 */
export const MANUAL_METRIC_DEFS: ManualMetricDef[] = [
  {
    id: 'weight',
    label: 'Morning weight',
    hint: 'Same scale, after waking — tracks fluid retention trends',
    frequencyDays: 1,
    input: 'weight_lb',
    morningPreferred: true,
  },
  {
    id: 'symptoms',
    label: 'Gut & energy check-in',
    hint: 'Bloating, digestion, energy, sleep quality — 1 worst, 5 best',
    frequencyDays: 1,
    input: 'symptoms',
    morningPreferred: true,
  },
  {
    id: 'blood_pressure',
    label: 'Blood pressure',
    hint: 'Home cuff if you have one — autonomic / inflammation context',
    frequencyDays: 3,
    input: 'blood_pressure',
    morningPreferred: true,
  },
  {
    id: 'waist',
    label: 'Waist measurement',
    hint: 'Optional weekly marker for bloating / fluid shifts',
    frequencyDays: 7,
    input: 'waist_in',
    morningPreferred: true,
  },
];

export type ChecklistItem = {
  def: ManualMetricDef;
  due: boolean;
  doneToday: boolean;
  lastLoggedAt: string | null;
  /** Why it’s on today’s list */
  dueReason: string;
};

function todayLocal(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

function daysSinceLog(iso: string | null): number | null {
  if (!iso) return null;
  try {
    return differenceInCalendarDays(
      startOfDay(new Date()),
      startOfDay(parseISO(iso))
    );
  } catch {
    return null;
  }
}

/**
 * Build today’s manual measurement checklist.
 * Due items are those past their cadence (or never logged).
 * Items already logged today show as done.
 */
export async function getTodaysManualChecklist(): Promise<ChecklistItem[]> {
  const today = todayLocal();
  const active = await getActiveExperiment();
  const items: ChecklistItem[] = [];

  for (const def of MANUAL_METRIC_DEFS) {
    const last = await getLatestManualMetricLog(def.id);
    const lastAt = last?.recorded_at ?? null;
    const since = daysSinceLog(lastAt);
    const doneToday = lastAt != null && lastAt.slice(0, 10) === today;

    // During an active elimination / challenge, keep daily symptoms on the list.
    let frequency = def.frequencyDays;
    if (def.id === 'symptoms' && active) {
      frequency = 1;
    }

    const due = !doneToday && (since == null || since >= frequency);

    let dueReason = '';
    if (doneToday) {
      dueReason = 'Logged today';
    } else if (since == null) {
      dueReason = 'Not logged yet';
    } else if (frequency === 1) {
      dueReason = 'Daily';
    } else if (frequency === 7) {
      dueReason = 'Weekly';
    } else {
      dueReason = `Every ${frequency} days`;
    }

    items.push({
      def,
      due,
      doneToday,
      lastLoggedAt: lastAt,
      dueReason,
    });
  }

  // Only show items still due today; completed ones drop off the Overview list.
  return items.filter((i) => i.due);
}

export async function recentManualWeightLbs(
  days = 14
): Promise<{ date: string; lbs: number }[]> {
  const since = new Date();
  since.setDate(since.getDate() - days);
  const rows = await listManualMetricLogsSince('weight', since.toISOString());
  return rows
    .filter((r) => r.value_real != null)
    .map((r) => ({
      date: r.recorded_at.slice(0, 10),
      lbs: r.value_real as number,
    }));
}
