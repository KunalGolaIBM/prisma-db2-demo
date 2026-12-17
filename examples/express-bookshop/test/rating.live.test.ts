import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dropSchema } from './drop-schema.ts';

const base = process.env['DEMO_DB2_URL'];
const SCHEMA = 'DEMO_BOOKSHOP_T5';
const url = base ? `${base}?CurrentSchema=${SCHEMA}` : '';
const root = join(import.meta.dirname, '..');
const work = join(root, '.work', 'rating');

/** Runs a command in the scratch copy of the bookshop, so the real migrations stay as they are. */
function run(cmd: string, args: string[], contract?: 'v2'): string {
  const result = spawnSync(cmd, args, {
    cwd: work,
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: url, ...(contract ? { CONTRACT: contract } : {}) },
  });
  const output = `${result.stdout}${result.stderr}`;
  if (result.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed:\n${output}`);
  return output;
}

describe.skipIf(!base)('add a book rating (live)', () => {
  beforeAll(() => {
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
    for (const name of ['package.json', 'prisma.config.ts', 'src', 'migrations']) {
      cpSync(join(root, name), join(work, name), { recursive: true });
    }
    run('npx', ['prisma', 'db', 'migrate']);
    run('node', ['src/seed.ts']);
  }, 300_000);

  afterAll(() => {
    dropSchema(url, SCHEMA);
    rmSync(work, { recursive: true, force: true });
  }, 120_000);

  it('plans an ALTER TABLE, keeps the 6 books, and the API shows rating: null', async () => {
    run('npx', ['prisma', 'contract', 'emit'], 'v2');
    const plan = run('npx', ['prisma', 'migration', 'plan', '--name', 'add-rating'], 'v2');
    expect(plan).toContain('ALTER TABLE "Book" ADD COLUMN "rating" INTEGER');

    run('npx', ['prisma', 'db', 'migrate'], 'v2');

    // The scratch copy now runs on the v2 contract.
    process.env['CONTRACT'] = 'v2';
    const { createDb } = await import(join(work, 'src', 'prisma', 'db.ts'));
    const { createApp } = await import(join(work, 'src', 'app.ts'));
    const { ActivityBus } = await import(join(work, 'src', 'activity.ts'));
    const db = createDb(url);
    try {
      const res = await request(createApp({ db, bus: new ActivityBus() })).get('/api/books');
      expect(res.body.books).toHaveLength(6);
      expect(res.body.books.every((b: { rating: unknown }) => b.rating === null)).toBe(true);
    } finally {
      delete process.env['CONTRACT'];
      await db.close();
    }
  }, 300_000);
});
