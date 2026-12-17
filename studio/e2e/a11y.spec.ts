import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Checks the tour build in studio/dist-tour with axe, and takes the tour screenshots.
// STUDIO_URL=http://127.0.0.1:8095 checks the Live pages (/ and /demo) instead; the studio must be running.
const site = join(import.meta.dirname, '..', 'dist-tour');
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const live = process.env['STUDIO_URL'];
let server: Server;
let base = live ?? '';

test.beforeAll(async () => {
  if (live) return;
  server = createServer((req, res) => {
    let file = normalize(join(site, decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)));
    if (!file.startsWith(site) || !existsSync(file)) return void res.writeHead(404).end('not found');
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => server?.close());

const demo = live ? '/demo' : '/demo.html';
const pages = [live ? '/' : '/index.html', ...Array.from({ length: 12 }, (_, i) => `${demo}#step-${i + 1}`)];

test('no serious or critical accessibility issues', async ({ page }) => {
  const found: string[] = [];
  const minor: string[] = [];
  for (const path of pages) {
    await page.goto(base + path);
    await page.reload();
    await page.waitForLoadState('networkidle');
    const { violations } = await new AxeBuilder({ page }).analyze();
    for (const v of violations) {
      const line = `${path} ${v.impact} ${v.id}: ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.target.join(' ')}`;
      (v.impact === 'serious' || v.impact === 'critical' ? found : minor).push(line);
    }
  }
  if (minor.length) console.log('MINOR\n' + [...new Set(minor)].join('\n'));
  expect(found).toEqual([]);
});

test('screenshots of tour steps 6, 8 and 10', async ({ page }) => {
  test.skip(!!live, 'tour build only');
  const shot = (n: number) => page.screenshot({ path: join(import.meta.dirname, 'screenshots', `tour-step-${n}.png`), fullPage: true });
  await page.goto(`${base}/demo.html#step-6`);
  await page.reload();
  await page.getByRole('button', { name: 'Prepare earlier steps' }).click().catch(() => {});
  await page.waitForTimeout(500);
  await shot(6);
  await page.goto(`${base}/demo.html#step-8`);
  await page.reload();
  await page.getByRole('button', { name: 'Prepare earlier steps' }).click();
  await page.getByRole('button', { name: 'Open the shop', exact: true }).click();
  const shop = page.frameLocator('iframe.shop-frame');
  await shop.locator('button.click-here').click();
  await expect(page.locator('.request', { hasText: 'POST /orders' }).first()).toBeVisible();
  await expect(shop.locator('#banner')).toContainText('Order 1 placed');
  await shot(8);
  await page.goto(`${base}/demo.html#step-10`);
  await page.reload();
  await page.getByRole('button', { name: 'Prepare earlier steps' }).click();
  await page.getByRole('button', { name: 'Add star ratings', exact: true }).click();
  await expect(shop.locator('article.book .stars').first()).toBeVisible();
  await shot(10);
});
