import { expect, test, type Locator, type Page } from '@playwright/test';
import { ART, expectNoOverflow, goTo, isoToday, signIn, watchErrors } from './helpers';

/** A real touch swipe (CDP), so touch-action and the drag library are exercised as on a phone. */
async function swipe(page: Page, row: Locator, dx: number, dy = 0) {
  await row.scrollIntoViewIfNeeded();
  const b = (await row.boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [{ x, y }]);
  for (let i = 1; i <= 10; i++) {
    await send('touchMove', [{ x: x + (dx * i) / 10, y: y + (dy * i) / 10 }]);
    await page.waitForTimeout(16);
  }
  await send('touchEnd', []);
}

test('cleaning: add, go old to the top, complete, edit and delete', async ({ page }, info) => {
  const errors = watchErrors(page);
  const tag = info.project.name;
  const phone = tag === 'mobile';
  await page.emulateMedia({ colorScheme: phone ? 'dark' : 'light' });
  await signIn(page, 'mom');
  await goTo(page, 'Cleaning');

  const [bath, oven] = ['Clean the bathroom ' + tag, 'Deep clean the oven ' + tag];
  // A category is required. The first one is typed; after that it is a dropdown, with "new" as a choice.
  const add = page.getByRole('button', { name: 'Add', exact: true });
  const select = page.locator('.cl-add').getByLabel('Category or location', { exact: true });
  for (const [t, cat] of [[bath, 'Upstairs'], [oven, 'Kitchen']] as const) {
    await page.getByLabel('Task title').fill(t);
    if (cat === 'Kitchen') await select.selectOption('+ New category…');
    if (cat === 'Kitchen') await expect(add).toBeDisabled();
    await page.getByLabel('New category or location').fill(cat);
    await add.click();
    await expect(page.getByRole('heading', { name: t })).toBeVisible();
  }
  await expect(select).toHaveValue('Kitchen');
  const row = (t: string) => page.locator('.cl-row').filter({ hasText: t });
  const old = page.getByRole('region', { name: 'Needs cleaning' });
  const act = async (t: string, name: string, dx: number) => {
    const btn = row(t).getByRole('button', { name: new RegExp('^' + name) });
    if (phone) {
      await swipe(page, row(t).locator('.cl-face'), dx);
      await expect(row(t)).toHaveAttribute('data-open', dx > 0 ? 'lead' : 'trail');
      await page.waitForTimeout(600);
      await expect(btn).toBeInViewport({ ratio: 0.99 });
      await page.screenshot({ path: `${ART}/cleaning-swipe-${name.split(' ')[0]!.toLowerCase()}.png` });
    }
    await btn.click();
  };

  // Moving the expiry date to today makes it old: red, and above everything else.
  await act(oven, 'Edit', -150);
  await page.getByLabel(/^Expiry date/).fill(isoToday());
  await page.getByRole('button', { name: 'Monthly' }).click();
  await page.screenshot({ path: `${ART}/cleaning-edit-${tag}.png` });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(old.getByText(oven)).toBeVisible();
  await expect(page.locator('.cl-row').first()).toContainText('Due today');
  await expect(row(oven)).toContainText('Every 30 days');
  await expectNoOverflow(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${ART}/cleaning-${tag}.png` });

  // Grouped by category: the one with an old task first. The choice survives a reload.
  await page.getByRole('button', { name: 'By category' }).click();
  await page.reload();
  await expect(page.locator('.cl-group')).toHaveText([/Kitchen\s+1 old/, /Upstairs/]);
  await page.screenshot({ path: `${ART}/cleaning-groups-${tag}.png` });

  // Filters combine, and an empty result says so.
  const byCat = page.getByRole('group', { name: 'Filter by category' });
  const byStatus = page.getByRole('group', { name: 'Filter by status' });
  await byCat.getByRole('button', { name: 'Upstairs' }).click();
  await expect(page.locator('.cl-row')).toHaveCount(1);
  await byStatus.getByRole('button', { name: '1 Expired', exact: true }).click();
  await expect(page.getByText('No tasks match these filters.')).toBeVisible();
  await page.screenshot({ path: `${ART}/cleaning-filter-${tag}.png` });
  await byCat.getByRole('button', { name: 'All' }).click();
  await expect(row(oven)).toBeVisible();
  await expect(row(bath)).toHaveCount(0);
  await expectNoOverflow(page);
  await byCat.getByRole('button', { name: 'Upstairs' }).click();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('.cl-row')).toHaveCount(2);
  await page.getByRole('button', { name: 'By status' }).click();

  if (phone) {
    // A mostly vertical drag scrolls; it must not open the card. Touching elsewhere shuts an open one.
    await swipe(page, row(bath).locator('.cl-face'), 20, -120);
    await expect(row(bath)).not.toHaveAttribute('data-open');
    await swipe(page, row(bath).locator('.cl-face'), -150);
    await expect(row(bath)).toHaveAttribute('data-open', 'trail');
    await page.getByRole('heading', { level: 1 }).tap();
    await expect(row(bath)).not.toHaveAttribute('data-open');
    await page.waitForTimeout(500);
  }

  await act(oven, 'Mark as completed', 130);
  await expect(old).toBeHidden();
  await expect(row(oven)).toContainText('30 days left');
  await byStatus.getByRole('button', { name: 'Done' }).click(); // the bathroom is not due, but nobody has cleaned it
  await expect(page.locator('.cl-row')).toHaveCount(1);
  await page.reload(); // it was saved, not just shown
  const today = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  await expect(row(oven)).toContainText('Cleaned ' + today);

  for (const t of [bath, oven]) {
    await act(t, 'Delete', -150);
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(row(t)).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
