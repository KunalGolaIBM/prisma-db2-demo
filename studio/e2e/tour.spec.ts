import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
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

let site = '';
let server: Server;
let base = '';

test.beforeAll(async () => {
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

  // Step 8: let the tour run the earlier steps, then open the shop
  await page.goto(`${base}/demo.html#step-8`);
  await page.reload();
  await page.getByRole('button', { name: 'Prepare earlier steps' }).click();
  await run(page, 'Open the shop');
  const shop = page.frameLocator('iframe.shop-frame');
  await expect(shop.locator('article.book')).toHaveCount(real ? 6 : 2);
  await expect(shop.locator('button.click-here')).toHaveCount(1);
  await expect(shop.locator('button.click-here')).toHaveAccessibleName(/Buy 1/);

  // Another action: nothing is sent, nothing is made up
  await shop.locator('article.book', { hasText: 'The Last Copy' }).getByRole('button', { name: 'Buy 3' }).click();
  await expect(shop.locator('#banner')).toContainText('Try this in Live mode');
  await expect(page.locator('.request[data-outcome="rollback"]')).toHaveCount(0);
  await expect(shop.locator('button.click-here')).toHaveCount(1);

  // The recorded click shows the four boxes
  await shop.locator('button.click-here').click();
  const order = page.locator('.request', { hasText: 'POST /orders' }).first();
  await expect(order).toBeVisible({ timeout: 5_000 });
  for (const mark of ['①', '②', '③', '④']) await expect(order).toContainText(mark);
  await expect(order).toContainText('INSERT');
  await expect(order.locator('.hop.result')).toContainText('Answered 201');
  await expect(shop.locator('#banner')).toContainText('Order 1 placed');
  await expect(shop.locator('button.click-here')).toHaveCount(0);

  // Step 9: the refused order, rolled back
  await page.locator('#next-btn').click();
  const shop9 = page.frameLocator('iframe.shop-frame');
  await expect(shop9.locator('button.click-here')).toHaveCount(1);
  await shop9.locator('button.click-here').click();
  await expect(page.locator('.request[data-outcome="rollback"]').first()).toContainText('Rolled back');
  await expect(shop9.locator('#banner')).toContainText('only 1 copy left');

  // Step 10: the recorded shop with stars
  await page.locator('#next-btn').click();
  await run(page, 'Add star ratings');
  await expect(page.frameLocator('iframe.shop-frame').locator('article.book .stars').first()).toBeVisible();
  await expect(page.locator('#main')).toContainText('ALTER TABLE');

  // Nothing left the static server
  expect(outside).toEqual([]);
  expect(problems).toEqual([]);
});
