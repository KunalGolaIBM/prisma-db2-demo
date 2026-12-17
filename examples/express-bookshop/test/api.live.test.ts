import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ActivityBus, activityMiddleware, type ActivityEvent } from '../src/activity.ts';
import { createApp } from '../src/app.ts';
import { createDb, type Db } from '../src/prisma/db.ts';
import { seed } from '../src/seed.ts';

const base = process.env['DEMO_DB2_URL'];
const SCHEMA = 'DEMO_BOOKSHOP_T3';
const url = base ? `${base}?CurrentSchema=${SCHEMA}` : '';

describe.skipIf(!base)('bookshop API (live)', () => {
  const bus = new ActivityBus();
  let db: Db;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    execFileSync('npx', ['prisma', 'db', 'migrate'], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'inherit',
    });
    db = createDb(url, { middleware: [activityMiddleware(bus)] });
    app = createApp({ db, bus });
  }, 300_000);

  beforeEach(async () => {
    await db.orm.Order.where((o) => o.id.gte(0)).deleteAll();
    await seed(db);
  });

  afterAll(async () => {
    await db?.close();
    dropSchema();
  }, 120_000);

  const bookId = async (title: string) => (await db.orm.Book.where({ title }).first())!.id;
  const stockOf = async (id: number) => (await db.orm.Book.where({ id }).first())!.stock;
  const order = (id: number, quantity: number) =>
    request(app).post('/api/orders').send({ customerEmail: 'ada@example.com', lines: [{ bookId: id, quantity }] });

  it('lists 6 books with author names, ordered by title', async () => {
    const res = await request(app).get('/api/books');
    expect(res.status).toBe(200);
    const titles = res.body.books.map((b: { title: string }) => b.title);
    expect(titles).toHaveLength(6);
    expect(titles).toEqual([...titles].sort());
    expect(res.body.books[0]).toMatchObject({ author: expect.any(String), priceCents: expect.any(Number) });
  });

  it('places an order and lowers the stock', async () => {
    const id = await bookId('A Field Guide to Clouds');
    const res = await order(id, 2);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ orderId: expect.any(Number), totalCents: 4400 });
    expect(await stockOf(id)).toBe(3);
  });

  it('refuses more copies than there are, and changes nothing', async () => {
    const id = await bookId('The Last Copy');
    const orders = (await db.orm.Order.all()).length;
    const res = await order(id, 2);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'out_of_stock', bookId: id, available: 1 });
    expect(await stockOf(id)).toBe(1);
    expect(await db.orm.Order.all()).toHaveLength(orders);
  });

  it('lets exactly one of two simultaneous orders for the last copy through', async () => {
    const id = await bookId('The Last Copy');
    const results = await Promise.all([order(id, 1), order(id, 1)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(id)).toBe(0);
  });

  it('answers 400 for a bad quantity or an unknown book', async () => {
    const id = await bookId('Winter Ledger');
    expect((await order(id, 0)).status).toBe(400);
    const unknown = await order(999999, 1);
    expect(unknown.status).toBe(400);
    expect(unknown.body.error).toBe('invalid_order');
  });

  it('reports sales', async () => {
    const id = await bookId('Winter Ledger');
    await order(id, 2);
    const res = await request(app).get('/api/report/sales');
    expect(res.body).toEqual({ orders: 1, copiesSold: 2, revenueCents: 1998, topBook: 'Winter Ledger' });
  });

  it('streams a request event, then SQL events, for a books request', async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      await fetch(`http://127.0.0.1:${port}/api/books`);
      const controller = new AbortController();
      const res = await fetch(`http://127.0.0.1:${port}/api/activity`, { signal: controller.signal });
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let text = '';
      while (!(text.includes('GET /books') && text.includes('SELECT from Book'))) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value);
      }
      controller.abort();
      const events = text
        .split('\n')
        .filter((l) => l.startsWith('data: '))
        .map((l) => JSON.parse(l.slice(6)) as ActivityEvent);
      const request = events.find((e) => e.kind === 'request' && e.title.includes('GET /books'));
      expect(request).toBeDefined();
      const sql = events.find((e) => e.kind === 'sql' && e.requestId === request!.requestId);
      expect(sql).toBeDefined();
      expect(sql!.id).toBeGreaterThan(request!.id);
    } finally {
      server.closeAllConnections();
      server.close();
    }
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
