import { z } from 'zod';
import { addDays, DAY_MS, toUtc } from './dates.js';
import { dateStr } from './schemas.js';

export const MAX_CLEANING_TASKS = 200;

const title = z.string().trim().min(1).max(80);
/** A room or kind of cleaning ("Kitchen"). The list of categories is simply the ones tasks use. */
const category = z.string().trim().min(1).max(40);
const everyDays = z.number().int().min(1).max(3650);
export const cleaningInput = z.object({ title, category, everyDays, expires: dateStr });
export const cleaningPatch = cleaningInput.extend({ lastDone: dateStr }).partial();
export type CleaningInput = z.infer<typeof cleaningInput>;
export type CleaningPatch = z.infer<typeof cleaningPatch>;

export interface CleaningTask extends CleaningInput {
  id: string;
  /** Missing until it is marked as completed for the first time. */
  lastDone?: string;
}

/** Done today: the date it goes old moves forward by the task's own interval. */
export const completed = (t: CleaningTask, today: string) => ({ lastDone: today, expires: addDays(today, t.everyDays) });

/** Old from the expiry date on; "soon" is the last quarter of the interval. */
export function cleaningStatus(t: CleaningTask, today: string) {
  const daysLeft = Math.round((toUtc(t.expires) - toUtc(today)) / DAY_MS);
  const tone: 'old' | 'soon' | 'fresh' = daysLeft <= 0 ? 'old' : daysLeft <= t.everyDays / 4 ? 'soon' : 'fresh';
  return { daysLeft, tone };
}
