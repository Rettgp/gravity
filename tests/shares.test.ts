import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';

const NOW = Date.parse('2026-09-28T12:00:00Z') / 1000;
const SHOW_ALL = { photos: true, links: true, costs: true, priority: true };

async function setup() {
  const app = makeApp();
  const { planner } = app;
  await planner('mom', 'PUT', '/years/2026/settings', { name: 'Jones', currency: 'USD' });
  const gifts: [string, Record<string, unknown>][] = [
    ['g1', { recipient: 'Mom', idea: 'Cardigan', buyer: 'Grandma', actual: '175', link: 'https://shop.example/c', image: 'https://img.example/c.jpg', notes: 'size M, secret', tracking: 'UPS 1Z', priority: 'High' }],
    ['g2', { recipient: 'Emma', idea: 'Paints', buyer: 'grandma ', budget: 48, link: 'javascript:alert(1)' }],
    ['g3', { recipient: 'Jack', idea: 'Skates', buyer: 'Dad' }],
    ['g4', { recipient: 'Grandma', idea: 'Scarf', buyer: 'Grandma' }], // for the person the link is for
    ['g5', { recipient: 'Emma', idea: 'Surprise', buyer: 'Grandma', hidden: true }], // mom's surprise
  ];
  for (const [id, g] of gifts) await planner('mom', 'PUT', '/years/2026/items/gifts/' + id, g);
  const create = (body: Record<string, unknown>) => planner('dad', 'POST', '/years/2026/shares', { collection: 'gifts', label: 'Grandma', scope: { kind: 'buyer', buyer: 'Grandma' }, show: SHOW_ALL, expiresAt: null, ...body });
  return { ...app, create };
}

describe('planner: gift share links', () => {
  it('family-only management routes', async () => {
    const { planner } = makeApp();
    for (const [m, p] of [['GET', '/years/2026/shares'], ['POST', '/years/2026/shares'], ['PUT', '/shares/abcdefabcdef'], ['POST', '/shares/abcdefabcdef/rotate'], ['DELETE', '/shares/abcdefabcdef']] as const) {
      expect((await planner(null, m, p, {})).status, `${m} ${p}`).toBe(401);
      expect((await planner('stranger', m, p, {})).status, `${m} ${p}`).toBe(403);
    }
  });

  it('shows only the scoped, whitelisted gift fields without signing in', async () => {
    const { create, viewShare } = await setup();
    const res = await create({});
    expect(res.status).toBe(200);
    const share = (res.body as any).share;
    expect(share.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const page = await viewShare(share.token);
    expect(page.status).toBe(200);
    const body = page.body as any;
    expect(body).toMatchObject({ label: 'Grandma', year: 2026, occasion: 'christmas', family: 'Jones', currency: 'USD' });
    // Grandma's list only; never her own gift or a surprise; buyer matched loosely.
    expect(body.gifts.map((g: any) => g.id).sort()).toEqual(['g1', 'g2']);
    const g1 = body.gifts.find((g: any) => g.id === 'g1');
    expect(g1).toEqual({ id: 'g1', recipient: 'Mom', idea: 'Cardigan', image: 'https://img.example/c.jpg', link: 'https://shop.example/c', cost: 175, priority: 'High' });
    expect(JSON.stringify(body)).not.toMatch(/secret|UPS|buyer|hiddenBy|dad@|mom@/);
    // Unsafe links are dropped.
    expect(body.gifts.find((g: any) => g.id === 'g2').link).toBeUndefined();
  });

  it('leaves out what the share hides', async () => {
    const { create, viewShare } = await setup();
    const share = ((await create({ scope: { kind: 'recipients', recipients: ['jack', 'Mom'] }, show: { photos: false, links: false, costs: false, priority: false } })).body as any).share;
    const gifts = ((await viewShare(share.token)).body as any).gifts;
    expect(gifts).toEqual([
      { id: 'g1', recipient: 'Mom', idea: 'Cardigan' },
      { id: 'g3', recipient: 'Jack', idea: 'Skates' },
    ]);
  });

  it('turned off, expired, rotated, deleted and made-up links all give the same 404', async () => {
    const app = await setup();
    const { planner, viewShare, create } = app;
    const s = ((await create({ expiresAt: NOW + 86400 })).body as any).share;
    const missing = { status: 404, body: { error: 'This link is not available' } };
    expect((await viewShare(s.token)).status).toBe(200);

    expect((await planner('mom', 'PUT', '/shares/' + s.id, { enabled: false })).status).toBe(200);
    expect(await viewShare(s.token)).toEqual(missing);
    await planner('mom', 'PUT', '/shares/' + s.id, { enabled: true });

    const rotated = ((await planner('mom', 'POST', '/shares/' + s.id + '/rotate')).body as any).share;
    expect(rotated.token).not.toBe(s.token);
    expect(await viewShare(s.token)).toEqual(missing);
    expect((await viewShare(rotated.token)).status).toBe(200);

    expect(await viewShare('x'.repeat(32))).toEqual(missing);
    expect(await viewShare('../../etc')).toEqual(missing);

    expect((await planner('mom', 'DELETE', '/shares/' + s.id)).status).toBe(200);
    expect(await viewShare(rotated.token)).toEqual(missing);

    const old = ((await create({})).body as any).share;
    await app.db.put('planner', { ...(await app.db.get('planner', 'HH#main', 'SHARE#' + old.id))!, doc: { ...old, expiresAt: NOW - 1 } });
    expect(await viewShare(old.token)).toEqual(missing);
  });

  it('counts visits for the family list, and validates input', async () => {
    const { planner, create, viewShare } = await setup();
    const s = ((await create({})).body as any).share;
    await viewShare(s.token);
    await viewShare(s.token);
    const list = ((await planner('mom', 'GET', '/years/2026/shares')).body as any).shares;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: s.id, visits: 2, lastVisitAt: NOW, active: true, label: 'Grandma' });
    expect(((await planner('mom', 'GET', '/years/2027/shares')).body as any).shares).toEqual([]);

    expect((await create({ collection: 'todos' })).status).toBe(400);
    expect((await create({ expiresAt: NOW - 10 })).status).toBe(400);
    expect((await create({ label: '' })).status).toBe(400);
    expect((await create({ extra: 1 })).status).toBe(400);
    expect((await planner('mom', 'PUT', '/shares/' + s.id, { token: 'mine' })).status).toBe(400);
    expect((await planner('mom', 'PUT', '/shares/nope', {})).status).toBe(404);
    expect((await planner('mom', 'POST', '/years/2030/shares', { collection: 'gifts', label: 'x', scope: { kind: 'all' }, show: SHOW_ALL, expiresAt: null })).status).toBe(404);
  });
});
