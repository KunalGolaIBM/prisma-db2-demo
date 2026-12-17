import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { connect, openDb2, type Db2Connection } from '../src/connection.ts';
import { StepRunner } from '../src/runner.ts';

const base = process.env['DEMO_DB2_URL'];

describe.skipIf(!base)('steps (live)', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'steps-live-'));
  let connection: Db2Connection | undefined;
  const runner = new StepRunner({ workspace, connection: () => connection });

  afterAll(async () => {
    await runner.cleanup();
    rmSync(workspace, { recursive: true, force: true });
  }, 300_000);

  it('runs every step up to the rating change, then cleans up', async () => {
    const u = new URL(base!);
    connection = await connect({
      host: u.hostname,
      port: u.port,
      database: u.pathname.slice(1),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      dbOnThisComputer: false,
    });

    await runner.prepareUpTo('change');
    const result = await runner.run('change');
    expect(result.ok).toBe(true);
    expect(runner.status()).toMatchObject({ install: 'done', init: 'done', model: 'done', migrate: 'done', shop: 'done', change: 'done' });

    const { books } = (await (await fetch('http://127.0.0.1:8096/api/books')).json()) as { books: Record<string, unknown>[] };
    expect(books).toHaveLength(6);
    for (const book of books) {
      expect(book['rating']).toBeGreaterThanOrEqual(3);
      expect(book['rating']).toBeLessThanOrEqual(5);
    }

    const existing = await runner.run('existing');
    expect(existing.ok).toBe(true);
    expect(existing.files?.['src/prisma/inferred.prisma']).toContain('model Employee');

    const everything = JSON.stringify(Object.fromEntries((['install', 'migrate', 'change', 'existing'] as const).map((id) => [id, runner.output(id)])));
    expect(everything).not.toContain(new URL(base!).password);

    await runner.cleanup();
    const db = await openDb2(connection.url);
    try {
      const left = await db.query('SELECT COUNT(*) AS N FROM SYSCAT.TABLES WHERE TABSCHEMA IN (?, ?)', ['DEMO_BOOKSHOP', 'DEMO_SAMPLE']);
      expect(Number(left[0]?.['N'])).toBe(0);
    } finally {
      await db.close();
    }
  }, 600_000);
});
