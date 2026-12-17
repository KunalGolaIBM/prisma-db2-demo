import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { dropSchema } from './drop-schema.ts';

const base = process.env['DEMO_DB2_URL'];
const SCHEMA = 'DEMO_BOOKSHOP_T4';
const url = base ? `${base}?CurrentSchema=${SCHEMA}` : '';
const PORT = 8196;
const shop = `http://127.0.0.1:${PORT}`;

test.skip(!base, 'DEMO_DB2_URL is not set');

let server: ChildProcess | undefined;

test.beforeAll(async () => {
  const env = { ...process.env, DATABASE_URL: url, PORT: String(PORT) };
  execFileSync('npx', ['prisma', 'db', 'migrate'], { env, stdio: 'inherit' });
  execFileSync('node', ['src/seed.ts'], { env, stdio: 'inherit' });
  server = spawn('node', ['src/server.ts'], { env, stdio: 'inherit' });
  for (let i = 0; i < 60; i++) {
    if ((await fetch(`${shop}/api/books`).catch(() => null))?.ok) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('The shop did not start');
});

test.afterAll(() => {
  server?.kill();
  if (base) dropSchema(url, SCHEMA);
});

test('buy a book, then try to buy more than is left', async ({ page }) => {
  await page.goto(`${shop}/`);
  await expect(page.locator('article.book')).toHaveCount(6);

  const clouds = page.locator('article.book', { hasText: 'A Field Guide to Clouds' });
  await expect(clouds).toContainText('In stock: 5');
  await clouds.getByRole('button', { name: 'Buy 1' }).click();
  await expect(page.getByRole('status')).toContainText(/Order \d+ placed: \$22\.00/);
  await expect(clouds).toContainText('In stock: 4');

  const last = page.locator('article.book', { hasText: 'The Last Copy' });
  await last.getByRole('button', { name: 'Buy 3' }).click();
  await expect(page.getByRole('status')).toContainText('only 1 copy left');
  await expect(last).toContainText('In stock: 1');
});
