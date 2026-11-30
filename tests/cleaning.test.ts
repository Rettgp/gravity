import { cleaningStatus, completed, type CleaningTask } from '@gravity/shared';
import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';

const input = { title: 'Bathroom', category: 'Upstairs', everyDays: 7, expires: '2026-11-29' };

describe('cleaning service', () => {
  it('needs a signed-in, allowlisted family member for everything', async () => {
    const { cleaning } = makeApp();
    for (const [m, p] of [['GET', '/tasks'], ['POST', '/tasks'], ['PATCH', '/tasks/x'], ['DELETE', '/tasks/x']] as const) {
      expect((await cleaning(null, m, p)).status).toBe(401);
      expect((await cleaning('stranger', m, p)).status).toBe(403);
    }
  });

  it('adds, completes, edits and deletes a task the whole family shares', async () => {
    const { cleaning } = makeApp();
    const t = (await cleaning('mom', 'POST', '/tasks', { ...input, title: '  Bathroom ' })).body as CleaningTask;
    expect(t).toEqual({ ...input, id: t.id });
    const done = (await cleaning('dad', 'PATCH', '/tasks/' + t.id, completed(t, '2026-11-30'))).body;
    expect(done).toEqual({ ...t, lastDone: '2026-11-30', expires: '2026-12-07' });
    await cleaning('mom', 'PATCH', '/tasks/' + t.id, { expires: '2026-12-01', id: 'hijack' });
    expect((await cleaning('teen', 'GET', '/tasks')).body).toEqual([{ ...t, lastDone: '2026-11-30', expires: '2026-12-01' }]);
    expect((await cleaning('mom', 'DELETE', '/tasks/' + t.id)).status).toBe(204);
    expect((await cleaning('mom', 'GET', '/tasks')).body).toEqual([]);
    expect((await cleaning('mom', 'PATCH', '/tasks/' + t.id, { title: 'x' })).status).toBe(404);
  });

  it('moves a task to another category, and puts ones from before categories in Other', async () => {
    const { cleaning, db } = makeApp();
    const t = (await cleaning('mom', 'POST', '/tasks', input)).body as CleaningTask;
    expect((await cleaning('mom', 'PATCH', '/tasks/' + t.id, { category: ' Kitchen ' })).body).toEqual({ ...t, category: 'Kitchen' });
    const { category: _c, ...before } = t;
    await db.put('cleaning', { pk: 'TASK', sk: t.id, ...before });
    expect((await cleaning('mom', 'GET', '/tasks')).body).toEqual([{ ...t, category: 'Other' }]);
  });

  it('rejects bad input', async () => {
    const { cleaning } = makeApp();
    for (const bad of [{ title: ' ' }, { category: ' ' }, { category: undefined }, { everyDays: 0 }, { everyDays: 1.5 }, { expires: 'soon' }])
      expect((await cleaning('mom', 'POST', '/tasks', { ...input, ...bad })).status).toBe(400);
  });
});

describe('cleaningStatus', () => {
  const at = (expires: string, everyDays = 7) => cleaningStatus({ ...input, id: 'a', everyDays, expires }, '2026-11-29');
  it('is old from the expiry date on, soon in the last quarter, fresh before that', () => {
    expect(at('2026-11-27')).toEqual({ daysLeft: -2, tone: 'old' });
    expect(at('2026-11-29')).toEqual({ daysLeft: 0, tone: 'old' });
    expect(at('2026-11-30').tone).toBe('soon');
    expect(at('2026-12-01').tone).toBe('fresh');
    expect(at('2026-11-30', 1).tone).toBe('fresh'); // a daily task done today is not already "soon"
  });
});
