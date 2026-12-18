import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createServer, listen } from '../src/server.ts';

// The local Db2 container, from DEMO_DB2_URL (db2://user:password@host:port/DATABASE). Nothing is stored in the repository.
const dbUrl = process.env['DEMO_DB2_URL'];
const shots = join(import.meta.dirname, 'screenshots');

let base = '';
let close = async () => {};

test.skip(!dbUrl, 'Set DEMO_DB2_URL to the local Db2 container to run the live click-through.');

test.beforeAll(async () => {
  execFileSync('npm', ['run', 'build:web'], { cwd: join(import.meta.dirname, '..'), stdio: 'ignore' });
  mkdirSync(shots, { recursive: true });
  const server = listen(createServer(), 0); // a free port, on 127.0.0.1 only
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = async () => {
    await fetch(`${base}/api/cleanup`, { method: 'POST' }).catch(() => {});
    server.close();
  };
});

test.afterAll(async () => {
  await close();
});

const stepButton = (page: Page, name: string) => page.locator('#stepnav button', { hasText: name });
const next = (page: Page) => page.locator('#next-btn').click();
const runStep = async (page: Page, button: string) => {
  await page.getByRole('button', { name: button, exact: true }).click();
  await expect(page.locator('.status-line .status')).toHaveText('Done', { timeout: 600_000 });
};

test('live mode: connect and click through all 12 steps', async ({ page }) => {
  const problems: string[] = [];
  // The one refused order (409) is on purpose: the browser logs it, so it is not a problem.
  const expected409 = (text: string) => /status of 409/.test(text);
  page.on('console', (m) => m.type() === 'error' && !expected409(m.text()) && problems.push(`console: ${m.text()} ${m.location().url}`));
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));

  // The landing page
  await page.goto(`${base}/`);
  await expect(page.getByRole('link', { name: 'Present the demo' })).toBeVisible();
  await expect(page.locator('#db-pill')).toHaveText('Db2 not connected');
  await page.screenshot({ path: join(shots, '1-landing.png') });
  await page.getByRole('link', { name: 'Present the demo' }).click();

  // Step 1: the words, with a glossary pop-up
  await expect(page.locator('#headline')).toContainText('Millions of developers');
  const term = page.locator('#main button.term').first();
  await term.hover();
  const popover = page.locator('#glossary-popover');
  await expect(popover).toBeVisible();
  const word = await term.getAttribute('data-term');
  const glossary = (await (await page.request.get(`${base}/api/content`)).json()).glossary as Record<string, { short: string }>;
  await expect(popover).toContainText(glossary[word!]!.short);
  await page.mouse.move(0, 0);
  await page.getByRole('button', { name: 'Glossary' }).click();
  await expect(page.locator('#glossary-dialog')).toContainText(glossary['migration']!.short);
  await page.keyboard.press('Escape');
  await next(page);

  // Step 2: connect (the "on this computer" box stays off)
  const u = new URL(dbUrl!);
  await expect(page.locator('#headline')).toContainText('Point the demo at any Db2');
  await page.fill('#f-host', u.hostname);
  await page.fill('#f-port', u.port);
  await page.fill('#f-database', u.pathname.slice(1));
  await page.fill('#f-user', decodeURIComponent(u.username));
  await page.fill('#f-password', decodeURIComponent(u.password));
  expect(await page.locator('#f-password').getAttribute('type')).toBe('password');
  await page.screenshot({ path: join(shots, '2-connect.png') });
  await page.click('#connect-btn');
  await expect(page.locator('#connect-summary')).toContainText('Connected to');
  await expect(page.locator('#db-pill')).toContainText(/Db2 connected . 12\.1/);
  expect(page.url()).not.toContain(decodeURIComponent(u.password));
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(decodeURIComponent(u.password));
  await next(page);

  // Steps 3 to 7
  await expect(page.locator('#headline')).toContainText('One command adds Db2');
  await runStep(page, 'Run the install');
  await expect(page.locator('.terminal')).not.toBeEmpty();
  await next(page);

  await runStep(page, 'Run the setup');
  await expect(page.locator('.file .name').first()).toBeVisible();
  await next(page);

  await runStep(page, 'Check the data model');
  await expect(page.locator('.file .caption').first()).toBeVisible();
  await next(page);

  await runStep(page, 'Create the tables');
  await expect(page.locator('.tables li')).not.toHaveCount(0);
  await page.screenshot({ path: join(shots, '6-migrate.png'), fullPage: true });
  await next(page);

  await runStep(page, 'Start the backend');
  await expect(page.locator('.file .name', { hasText: 'src/app.ts' })).toBeVisible();
  await next(page);

  // Step 8: the shop beside what the backend did
  await runStep(page, 'Open the shop');
  const shop = page.frameLocator('iframe.shop-frame');
  await expect(shop.locator('article.book').first()).toBeVisible({ timeout: 30_000 });
  await shop.locator('article.book', { hasText: 'The Quiet Harbour' }).getByRole('button', { name: 'Buy 1' }).click();
  const order = page.locator('.request', { hasText: 'POST /orders' }).first();
  await expect(order).toBeVisible({ timeout: 5_000 });
  for (const mark of ['①', '②', '③', '④']) await expect(order).toContainText(mark);
  await expect(order).toContainText('INSERT');
  await expect(order.locator('.hop.result')).toContainText('Answered 201');
  await page.screenshot({ path: join(shots, '8-shop-split.png'), fullPage: true });

  // Under the hood: the SQL tab lists statements with timing, never the password
  await page.getByRole('button', { name: 'Under the hood' }).click();
  await page.getByRole('tab', { name: 'Db2 SQL' }).click();
  await expect(page.locator('#sql-list .entry').first()).toContainText(' ms');
  expect(await page.locator('#hood').innerText()).not.toContain(decodeURIComponent(u.password));
  await page.getByRole('tab', { name: 'Activity' }).click();
  await expect(page.locator('#activity-list .entry').first()).toBeVisible();
  await page.getByRole('button', { name: 'Under the hood' }).click();
  await next(page);

  // Step 9: ordering more than the stock is refused and rolled back
  await expect(page.locator('#headline')).toContainText('never keeps half an order');
  const shop9 = page.frameLocator('iframe.shop-frame');
  await expect(shop9.locator('article.book').first()).toBeVisible({ timeout: 30_000 });
  await shop9.locator('article.book', { hasText: 'The Last Copy' }).getByRole('button', { name: 'Buy 3' }).click();
  const refused = page.locator('.request[data-outcome="rollback"]').first();
  await expect(refused).toBeVisible({ timeout: 5_000 });
  await expect(refused).toContainText('Rolled back');
  await expect(shop9.locator('article.book', { hasText: 'The Last Copy' })).toContainText('In stock: 1');
  await page.screenshot({ path: join(shots, '9-rollback.png'), fullPage: true });
  await next(page);

  // Step 10: change the business
  await runStep(page, 'Add star ratings');
  await expect(page.locator('#main')).toContainText('ALTER TABLE');
  // The shop restarts with the new column, and the seed rated each book, so the shop draws stars.
  const shop10 = page.frameLocator('iframe.shop-frame');
  await expect(shop10.locator('article.book').first()).toBeVisible({ timeout: 30_000 });
  await expect(shop10.locator('article.book .stars').first()).toBeVisible({ timeout: 15_000 });
  // The shop restarted, and the backend panel must work again: a click shows the four boxes
  await shop10.locator('article.book', { hasText: 'Winter Ledger' }).getByRole('button', { name: 'Buy 1' }).click();
  const order10 = page.locator('.request', { hasText: 'POST /orders' }).first();
  await expect(order10).toBeVisible({ timeout: 20_000 });
  for (const mark of ['①', '②', '③', '④']) await expect(order10).toContainText(mark);
  await expect(order10.locator('.hop.result')).toContainText('Answered 201');
  const books = (await (await page.request.get(`${base}/shop/api/books`)).json()).books as Record<string, unknown>[];
  expect(books.every((b) => typeof b['rating'] === 'number')).toBe(true);
  await next(page);

  // Step 11: an existing database
  await runStep(page, 'Read the sample database');
  await expect(page.locator('#inferred-count')).toContainText('models');
  const models = Number(/with (\d+) models/.exec(await page.locator('#inferred-count').innerText())![1]);
  expect(models).toBeGreaterThanOrEqual(10);
  await next(page);

  // Step 12
  await expect(page.locator('#headline')).toContainText('Developers can now pick Db2');
  await expect(page.locator('#next-btn')).toBeHidden();
  await expect(page.locator('#stepnav li.done')).toHaveCount(11); // nine steps that run something, plus Safe by default and What's next

  expect(problems).toEqual([]);
});

test('works at 1024 px wide', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(`${base}/demo#step-8`);
  await expect(page.locator('#headline')).toContainText('Place an order');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
