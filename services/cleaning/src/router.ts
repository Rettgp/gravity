import { randomUUID } from 'node:crypto';
import { HttpError, MAX_CLEANING_TASKS, cleaningInput, cleaningPatch, createRouter, parse, type CleaningTask, type Db, type Route } from '@gravity/shared/server';

export const CLEANING_PREFIX = '/api/cleaning';

export interface CleaningDeps {
  db: Db;
  table: string;
  allowlist: () => Promise<string[]>;
}

const PK = 'TASK';
// Tasks made before categories existed land in "Other".
const strip = ({ pk: _pk, sk: _sk, ...rest }: Record<string, unknown>) => ({ category: 'Other', ...rest }) as unknown as CleaningTask;

/** One list shared by the whole family. */
export function buildCleaningRouter({ db, table, allowlist }: CleaningDeps) {
  const routes: Route[] = [
    { method: 'GET', path: '/tasks', handler: async () => (await db.query(table, PK)).map(strip) },
    {
      method: 'POST',
      path: '/tasks',
      handler: async ({ body }) => {
        const input = parse(cleaningInput, body);
        if ((await db.query(table, PK)).length >= MAX_CLEANING_TASKS) throw new HttpError(400, 'The cleaning list is full. Delete some tasks first');
        const task: CleaningTask = { ...input, id: randomUUID() };
        await db.put(table, { pk: PK, sk: task.id, ...task });
        return { status: 201, body: task };
      },
    },
    {
      method: 'PATCH',
      path: '/tasks/:id',
      handler: async ({ params, body }) => {
        const patch = parse(cleaningPatch, body);
        const prev = await db.get(table, PK, params.id!);
        if (!prev) throw new HttpError(404, 'Task not found');
        const next: CleaningTask = { ...strip(prev), ...patch };
        await db.put(table, { pk: PK, sk: next.id, ...next });
        return next;
      },
    },
    {
      method: 'DELETE',
      path: '/tasks/:id',
      handler: async ({ params }) => {
        await db.delete(table, PK, params.id!);
        return { status: 204 };
      },
    },
  ];

  return createRouter({ prefix: CLEANING_PREFIX, routes, allowlist });
}
