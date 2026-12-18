import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { buildTour } from '../build-tour.ts';

// Tour mode needs no Db2 and no studio server: a plain static file server is all there is.
const fixtures = join(import.meta.dirname, '..', 'test', 'fixtures', 'recordings');
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
// TOUR_SITE=<folder> checks an already built tour (the real recordings) instead of the fixtures.
const real = process.env['TOUR_SITE'];
const BANNER = real ? /^Recorded on .+ on Db2 12\.1\.\d+\.\d+, package from the release file$/ : 'Recorded on 17 December 2026 on Db2 12.1.0.0, package from the release file';

const shots = join(import.meta.dirname, 'screenshots');
let site = '';
let server: Server;
let base = '';

test.beforeAll(async () => {
  mkdirSync(shots, { recursive: true });
  site = real ?? mkdtempSync(join(tmpdir(), 'tour-site-'));
  if (!real) await buildTour(fixtures, site);
  server = createServer((req, res) => {
    let file = normalize(join(site, decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)));
    if (!file.startsWith(site) || !existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => {
  server.close();
  if (!real) rmSync(site, { recursive: true, force: true });
});

const run = async (page: Page, button: string) => {
  await page.getByRole('button', { name: button, exact: true }).click();
  await expect(page.locator('.status-line .status')).toHaveText('Done', { timeout: 10_000 });
};

test('tour mode: all 12 steps carry the recorded banner, and the shop answers only what was recorded', async ({ page }) => {
  const problems: string[] = [];
  const outside: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('request', (r) => !r.url().startsWith(base) && !r.url().startsWith('data:') && outside.push(r.url()));

  // Landing
  await page.goto(`${base}/`);
  await expect(page.locator('#mode-badge')).toHaveText('Tour mode');
  await expect(page.locator('#db-pill')).toContainText(real ? 'Recorded on Db2 12.1.' : 'Recorded on Db2 12.1.0.0');
  await expect(page.getByRole('link', { name: 'Present the demo' })).toBeVisible();
  await page.getByRole('link', { name: 'Present the demo' }).click();

  // Every step shows its words and the banner
  for (let n = 1; n <= 12; n++) {
    await page.goto(`${base}/demo.html#step-${n}`);
    await page.reload();
    await expect(page.locator('#step-label')).toContainText(`STEP ${n} OF 12`);
    await expect(page.locator('#headline')).not.toBeEmpty();
    await expect(page.locator('.tour-banner')).toHaveText(BANNER);
    await expect(page.locator('#mode-badge')).toHaveText('Tour mode');
  }

  // Step 2 shows the recorded server, not a form
  await page.goto(`${base}/demo.html#step-2`);
  await page.reload();
  await expect(page.locator('#connect-summary')).toContainText('recorded on db2://');
  await expect(page.locator('#f-password')).toHaveCount(0);

  // Step 3 replays the recorded output
  await page.goto(`${base}/demo.html#step-3`);
  await page.reload();
  await run(page, 'Run the install');
  await expect(page.locator('.terminal')).toContainText(real ? /added \d+ packages/ : 'added 143 packages');

  // Step 8 opens directly: the shop is there and the backend panel is beside it, nothing to prepare
  await page.goto(`${base}/demo.html#step-8`);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Prepare earlier steps' })).toHaveCount(0);
  const shop = page.frameLocator('iframe.shop-frame');
  await expect(shop.locator('article.book')).toHaveCount(real ? 6 : 2);
  await expect(page.getByRole('region', { name: 'Behind the scenes (backend)' })).toBeVisible();
  await expect(shop.locator('button.click-here')).toHaveCount(1);

  // Any book works, not only the recorded one: the stock drops and the four boxes come from the recorded SQL
  const other = real ? 'Winter Ledger' : 'The Last Copy';
  const stock = async (f: typeof shop, title: string) => Number(/In stock: (\d+)/.exec(await f.locator('article.book', { hasText: title }).locator('.stock').innerText())![1]);
  const before = await stock(shop, other);
  await shop.locator('article.book', { hasText: other }).getByRole('button', { name: 'Buy 1' }).click();
  await expect(shop.locator('#banner')).toContainText('placed');
  expect(await stock(shop, other)).toBe(before - 1);
  const order = page.locator('.request', { hasText: 'POST /orders' }).first();
  await expect(order).toBeVisible({ timeout: 5_000 });
  for (const mark of ['①', '②', '③', '④']) await expect(order).toContainText(mark);
  await expect(order).toContainText('INSERT');
  await expect(order).toContainText(other);
  await expect(order.locator('.hop.result')).toContainText('Answered 201');
  await expect(order).toContainText('Simulated in Tour mode from the SQL recorded in a real run. Use Live mode to run it on your own Db2.');
  await page.screenshot({ path: join(shots, 'tour-8-after-click.png'), fullPage: true });

  // The recorded click, first on a fresh page, is replayed as recorded and is not labelled as simulated
  await page.reload();
  await shop.locator('button.click-here').click();
  const recorded = page.locator('.request', { hasText: 'POST /orders' }).first();
  await expect(recorded.locator('.hop.result')).toContainText('Answered 201', { timeout: 5_000 });
  await expect(recorded).not.toContainText('Simulated');
  await expect(shop.locator('#banner')).toContainText('Order 1 placed');
  await expect(shop.locator('button.click-here')).toHaveCount(0);

  // The Db2 SQL tab of "Under the hood" has the statements of these clicks too
  await page.locator('#hood-toggle').click();
  await page.locator('#tab-sql').click();
  await expect(page.locator('#sql-list')).toContainText('UPDATE');
  await page.locator('#hood-toggle').click();

  // Step 9 opens directly. Ordering more than the stock is refused and rolled back; the stock stays.
  await expect(page.locator('#stepnav li').nth(8)).not.toHaveClass(/done/);
  await page.goto(`${base}/demo.html#step-9`);
  await page.reload();
  const shop9 = page.frameLocator('iframe.shop-frame');
  await expect(shop9.locator('article.book')).toHaveCount(real ? 6 : 2);
  await shop9.locator('article.book', { hasText: 'The Last Copy' }).getByRole('button', { name: 'Buy 3' }).click();
  await expect(shop9.locator('#banner')).toContainText('only 1 copy left. Nothing was charged.');
  await expect(page.locator('.request[data-outcome="rollback"]').first()).toContainText('Rolled back');
  await expect(shop9.locator('article.book', { hasText: 'The Last Copy' })).toContainText('In stock: 1');
  await expect(page.locator('#stepnav li').nth(8)).toHaveClass(/done/);
  await page.screenshot({ path: join(shots, 'tour-9-after-click.png'), fullPage: true });

  // Step 10 opens directly with the stars, and a click works
  await page.goto(`${base}/demo.html#step-10`);
  await page.reload();
  const shop10 = page.frameLocator('iframe.shop-frame');
  await expect(shop10.locator('article.book .stars').first()).toBeVisible();
  await expect(page.locator('#main')).toContainText('ALTER TABLE');
  await shop10.locator('article.book', { hasText: other }).getByRole('button', { name: 'Buy 1' }).click();
  await expect(page.locator('.request', { hasText: 'POST /orders' }).first().locator('.hop.result')).toContainText('Answered 201');
  await page.screenshot({ path: join(shots, 'tour-10-after-click.png'), fullPage: true });

  // Last step: green tick, and a way back to the home page
  await page.goto(`${base}/demo.html#step-12`);
  await page.reload();
  await expect(page.locator('#stepnav li').nth(11)).toHaveClass(/done/);
  await page.getByRole('link', { name: 'Back to home' }).click();
  await expect(page).toHaveURL(/index\.html$|\/$/);
  await expect(page.getByRole('link', { name: 'Build it yourself' })).toHaveAttribute('href', 'https://github.com/KunalGolaIBM/prisma-db2-demo/blob/main/docs/tutorial.md');

  // Nothing left the static server
  expect(outside).toEqual([]);
  expect(problems).toEqual([]);
});
