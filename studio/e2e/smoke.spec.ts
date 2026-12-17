import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

// The studio to check. By default the container from scripts/demo-smoke.md on 127.0.0.1:8095.
// Set SMOKE_CONTAINER to the container's name to check that its port is published to 127.0.0.1 only.
// It needs no Db2 and no password: it proves the studio starts and its pages load, nothing more.
const base = process.env['SMOKE_URL'] ?? 'http://127.0.0.1:8095';
const container = process.env['SMOKE_CONTAINER'];
const runtime = process.env['CONTAINER_TOOL'] ?? 'podman';

test('the landing page loads and names Db2', async ({ request }) => {
  const res = await request.get(`${base}/`);
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toMatch(/<title>[^<]*Db2[^<]*<\/title>/);
  expect(html).toContain('href="https://github.com/KunalGolaIBM/prisma-db2-demo/blob/main/docs/tutorial.md"');
});

test('the studio says it is not connected', async ({ request }) => {
  const res = await request.get(`${base}/api/state`);
  expect(res.status()).toBe(200);
  const state = await res.json();
  expect(state.connected).toBe(false);
  expect(state.mode).toBe('live');
});

test('a page for another host name is refused', async ({ request }) => {
  const res = await request.get(`${base}/api/state`, { headers: { Host: 'evil.example.com' } });
  expect(res.status()).toBe(403);
});

test('the demo page shows the connect form', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto(`${base}/demo`);
  await expect(page.locator('#headline')).toContainText('Millions of developers');
  await page.locator('#next-btn').click();
  await expect(page.locator('#connect-form')).toBeVisible();
  await expect(page.locator('#connect-btn')).toBeVisible();
  await expect(page.locator('#db-pill')).toHaveText('Db2 not connected');
  expect(problems).toEqual([]);
});

test('the port is published to 127.0.0.1 only', async () => {
  test.skip(!container, 'Set SMOKE_CONTAINER to the container name to check the published port.');
  const ports = execFileSync(runtime, ['port', container!], { encoding: 'utf8' }).trim().split('\n');
  expect(ports.length).toBeGreaterThan(0);
  for (const line of ports) expect(line).toMatch(/->\s*127\.0\.0\.1:\d+$/);
});
