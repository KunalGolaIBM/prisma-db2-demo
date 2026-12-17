import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/prisma/db.ts';
import { seed } from '../src/seed.ts';

const base = process.env['DEMO_DB2_URL'];
const SCHEMA = 'DEMO_BOOKSHOP_T1';
const url = base ? `${base}?CurrentSchema=${SCHEMA}` : '';

describe.skipIf(!base)('seed (live)', () => {
  let db: Db;

  beforeAll(() => {
    execFileSync('npx', ['prisma', 'db', 'migrate'], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'inherit',
    });
    db = createDb(url);
  }, 300_000);

  afterAll(async () => {
    await db?.close();
    dropSchema();
  }, 120_000);

  it('seeds 3 authors, 6 books and 2 customers, and is repeatable', async () => {
    expect(await seed(db)).toEqual({ authors: 3, books: 6, customers: 2 });
    await seed(db);
    expect(await db.orm.Book.all()).toHaveLength(6);
    expect(await db.orm.Author.all()).toHaveLength(3);
    expect(await db.orm.Customer.all()).toHaveLength(2);
  });

  it('keeps one copy of "The Last Copy"', async () => {
    const book = await db.orm.Book.where({ title: 'The Last Copy' }).first();
    expect(book?.stock).toBe(1);
  });
});

/** Drops every table, the packages and the schema, as the basic example's clean script does. */
function dropSchema(): void {
  const ibmdb = createRequire(import.meta.url)('ibm_db');
  const u = new URL(url);
  const conn = ibmdb.openSync(
    `DATABASE=${u.pathname.slice(1)};HOSTNAME=${u.hostname};PORT=${u.port};PROTOCOL=TCPIP;` +
      `UID=${decodeURIComponent(u.username)};PWD=${decodeURIComponent(u.password)}`,
  );
  const run = (sql: string, params: unknown[] = []): Record<string, string>[] => {
    const result = conn.querySync(sql, params);
    if (result instanceof Error) throw result;
    return Array.isArray(result) ? result : [];
  };
  try {
    const fks = run('SELECT TABNAME, CONSTNAME FROM SYSCAT.REFERENCES WHERE TABSCHEMA = ?', [SCHEMA]);
    for (const fk of fks) {
      run(`ALTER TABLE "${SCHEMA}"."${fk['TABNAME']}" DROP CONSTRAINT "${fk['CONSTNAME']}"`);
    }
    const tables = run("SELECT TABNAME FROM SYSCAT.TABLES WHERE TABSCHEMA = ? AND TYPE = 'T'", [SCHEMA]);
    for (const t of tables) run(`DROP TABLE "${SCHEMA}"."${t['TABNAME']}"`);
    for (const p of run('SELECT PKGNAME FROM SYSCAT.PACKAGES WHERE PKGSCHEMA = ?', [SCHEMA])) {
      try {
        run(`DROP PACKAGE "${SCHEMA}"."${p['PKGNAME']}"`);
      } catch (error) {
        if (!String(error).includes('SQL0805N')) throw error;
      }
    }
    if (run('SELECT 1 FROM SYSCAT.SCHEMATA WHERE SCHEMANAME = ?', [SCHEMA]).length > 0) {
      run(`DROP SCHEMA "${SCHEMA}" RESTRICT`);
    }
  } finally {
    conn.closeSync();
  }
}
