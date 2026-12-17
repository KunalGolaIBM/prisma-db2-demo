import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ActivityBus, activityMiddleware, requestScope } from '../src/activity.ts';
import { createDb, type Db } from '../src/prisma/db.ts';
import { seed } from '../src/seed.ts';

const base = process.env['DEMO_DB2_URL'];
const SCHEMA = 'DEMO_BOOKSHOP_T2';
const url = base ? `${base}?CurrentSchema=${SCHEMA}` : '';

describe.skipIf(!base)('activity middleware (live)', () => {
  const bus = new ActivityBus();
  let db: Db;

  beforeAll(async () => {
    execFileSync('npx', ['prisma', 'db', 'migrate'], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'inherit',
    });
    db = createDb(url, { middleware: [activityMiddleware(bus)] });
    await seed(db);
  }, 300_000);

  afterAll(async () => {
    await db?.close();
    dropSchema();
  }, 120_000);

  it('reports one SELECT with the request id, row count and no parameter values', async () => {
    const isbn = '9780000000066';
    const before = bus.recent().at(-1)?.id ?? 0;
    const book = await requestScope.run({ requestId: 'r1' }, () => db.orm.Book.where({ isbn }).first());
    expect(book?.title).toBe('The Last Copy');
    const events = bus.recent().filter((e) => e.id > before && e.kind === 'sql');
    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event!.requestId).toBe('r1');
    expect(event!.detail).toMatch(/^SELECT/);
    expect(event!.detail).not.toContain(isbn);
    expect(event!.rows).toBe(1);
    expect(event!.title).toMatch(/^SELECT from Book/);
    expect(typeof event!.durationMs).toBe('number');
  });
});

/** Drops every table, the packages and the schema. */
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
