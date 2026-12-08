import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { HttpError, PLANNER_GIFT_COLLECTIONS, plannerHouseholdPk, type Db, type Res } from '@gravity/shared/server';
import type { Doc, PlannerStore } from './store.js';

/**
 * Gift share links: a read-only page of one gift list that opens without signing in. This is the ONE place Gravity
 * serves family data without an allowlisted JWT, so it is deliberately narrow:
 *  - the token is 192 random bits, so it cannot be guessed, and it opens only GET /api/share/<token>;
 *  - the page is built from a whitelist of gift fields (never notes, tracking, buyer or who hid what);
 *  - surprise (hidden) gifts and gifts for the person the link is for are never included;
 *  - an unknown, turned-off and expired link all answer the same 404.
 */

const HH = plannerHouseholdPk();
const shareSk = (id: string) => `SHARE#${id}`;
const tokenPk = (token: string) => `SHARETOKEN#${token}`;
export const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const ID_RE = /^[a-z0-9]{12}$/;
const MAX_SHARES = 100;
const MAX_VISITS_KEPT = 20;

const newToken = () => randomBytes(24).toString('base64url'); // 24 bytes = 32 characters
const newId = () => randomBytes(9).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').padEnd(12, '0').slice(0, 12);

const name = z.string().trim().min(1).max(80);
const scope = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('all') }),
  z.object({ kind: z.literal('buyer'), buyer: name }),
  z.object({ kind: z.literal('recipients'), recipients: z.array(name).min(1).max(50) }),
]);
const show = z.object({ photos: z.boolean(), links: z.boolean(), costs: z.boolean(), priority: z.boolean() });
const fields = {
  label: name,
  scope,
  show,
  /** Unix seconds; null = never ends. */
  expiresAt: z.number().int().positive().nullable(),
};
export const createShareSchema = z.object({ collection: z.enum(PLANNER_GIFT_COLLECTIONS), ...fields }).strict();
export const updateShareSchema = z.object({ ...fields, enabled: z.boolean() }).partial().strict();

export interface Share {
  id: string;
  token: string;
  year: number;
  collection: (typeof PLANNER_GIFT_COLLECTIONS)[number];
  label: string;
  scope: z.infer<typeof scope>;
  show: z.infer<typeof show>;
  expiresAt: number | null;
  enabled: boolean;
  createdBy: string;
  createdAt: number;
  visits: number;
  lastVisitAt: number | null;
  /** Most recent first. */
  recentVisits: number[];
}

const key = (v: unknown) => String(v ?? '').trim().toLowerCase();
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const cost = (g: Doc) => (String(g.actual ?? '').trim() !== '' ? num(g.actual) : num(g.budget));
const hasCost = (g: Doc) => String(g.actual ?? '').trim() !== '' || num(g.budget) > 0;
const httpLink = (v: unknown) => {
  try {
    const u = new URL(String(v ?? '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
};

/** The gifts a share shows, reduced to the whitelisted fields it allows. */
export function shareGifts(share: Pick<Share, 'label' | 'scope' | 'show'>, gifts: Doc[]) {
  const scoped = gifts.filter((g) => {
    if (g.hiddenBy) return false;
    const r = key(g.recipient);
    if (r === key(share.label) || (share.scope.kind === 'buyer' && r === key(share.scope.buyer))) return false;
    if (share.scope.kind === 'buyer') return key(g.buyer) === key(share.scope.buyer);
    if (share.scope.kind === 'recipients') return share.scope.recipients.some((x) => key(x) === r);
    return true;
  });
  return scoped.map((g) => {
    const out: Record<string, unknown> = { id: String(g.id), recipient: String(g.recipient ?? '').trim() || 'No recipient', idea: String(g.idea ?? '') };
    if (g.store) out.store = String(g.store);
    if (share.show.photos && typeof g.image === 'string' && httpLink(g.image)) out.image = g.image;
    if (share.show.links && httpLink(g.link)) out.link = httpLink(g.link);
    if (share.show.costs && hasCost(g)) out.cost = cost(g);
    if (share.show.priority && g.priority) out.priority = String(g.priority);
    return out;
  });
}

/** What the family sees in the Shared links list (no gift data). */
const summary = (s: Share, now: number) => ({ ...s, active: s.enabled && (s.expiresAt === null || s.expiresAt > now) });

export function shareService(db: Db, table: string, store: PlannerStore, now: () => Date) {
  const secs = () => Math.floor(now().getTime() / 1000);
  const save = (s: Share, user: string) => db.put(table, { pk: HH, sk: shareSk(s.id), doc: s, updatedBy: user, updatedAt: secs() });
  const get = async (id: string) => {
    if (!ID_RE.test(id)) throw new HttpError(404, 'Not found');
    const row = await db.get(table, HH, shareSk(id));
    if (!row) throw new HttpError(404, 'Not found');
    return row.doc as Share;
  };
  const checkExpiry = (t: number | null | undefined) => {
    if (t != null && (t <= secs() || t > secs() + 400 * 86400)) throw new HttpError(400, 'End date must be in the next 400 days');
  };

  return {
    async list(year: number) {
      const rows = await db.query(table, HH, 'SHARE#');
      return rows.map((r) => r.doc as Share).filter((s) => s.year === year).sort((a, b) => b.createdAt - a.createdAt).map((s) => summary(s, secs()));
    },

    async create(year: number, body: z.infer<typeof createShareSchema>, user: string) {
      if (!(await store.getSettings(year))) throw new HttpError(404, 'Year not set up yet');
      checkExpiry(body.expiresAt);
      if ((await db.query(table, HH, 'SHARE#')).length >= MAX_SHARES) throw new HttpError(400, 'Too many share links: delete some old ones first');
      const s: Share = { ...body, id: newId(), token: newToken(), year, enabled: true, createdBy: user, createdAt: secs(), visits: 0, lastVisitAt: null, recentVisits: [] };
      await db.put(table, { pk: tokenPk(s.token), sk: 'T', id: s.id });
      await save(s, user);
      return summary(s, secs());
    },

    async update(id: string, patch: z.infer<typeof updateShareSchema>, user: string) {
      const s = await get(id);
      if (patch.expiresAt !== undefined) checkExpiry(patch.expiresAt);
      const next = { ...s, ...patch };
      await save(next, user);
      return summary(next, secs());
    },

    /** A new address for the same share; the old one stops working at once. */
    async rotate(id: string, user: string) {
      const s = await get(id);
      const next = { ...s, token: newToken() };
      await db.put(table, { pk: tokenPk(next.token), sk: 'T', id });
      await save(next, user);
      await db.delete(table, tokenPk(s.token), 'T');
      return summary(next, secs());
    },

    async remove(id: string) {
      const s = await get(id);
      await db.delete(table, tokenPk(s.token), 'T');
      await db.delete(table, HH, shareSk(id));
    },

    /** The public page. Every way of not finding it is the same 404, so a link that has ended reveals nothing. */
    async view(token: string): Promise<Res> {
      const missing = { status: 404, body: { error: 'This link is not available' } };
      if (!TOKEN_RE.test(token)) return missing;
      const ref = await db.get(table, tokenPk(token), 'T');
      const row = ref && (await db.get(table, HH, shareSk(String(ref.id))));
      const s = row?.doc as Share | undefined;
      const t = secs();
      if (!s || s.token !== token || !s.enabled || (s.expiresAt !== null && s.expiresAt <= t)) return missing;
      const settings = (await store.getSettings(s.year)) ?? {};
      const gifts = (await store.listItems(s.year))[s.collection] ?? [];
      await db.put(table, { ...row!, doc: { ...s, visits: s.visits + 1, lastVisitAt: t, recentVisits: [t, ...s.recentVisits].slice(0, MAX_VISITS_KEPT) } });
      return {
        status: 200,
        body: {
          label: s.label,
          year: s.year,
          occasion: s.collection === 'gifts' ? 'christmas' : 'birthday',
          family: typeof settings.name === 'string' ? settings.name : undefined,
          currency: typeof settings.currency === 'string' ? settings.currency : 'USD',
          show: s.show,
          gifts: shareGifts(s, gifts),
        },
      };
    },
  };
}
