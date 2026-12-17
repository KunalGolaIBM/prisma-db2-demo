import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LISTEN_HOST, listenHost } from '../src/config.ts';
import { ConnectError, type Db2Connection } from '../src/connection.ts';
import { createServer, listen, type Runner } from '../src/server.ts';
import { STEP_IDS, type StepId, type StepOutput, type StepResult, type StepStatus } from '../src/steps.ts';

const PASSWORD = 's3cret-pw';
const conn: Db2Connection = {
  url: `db2://u:${PASSWORD}@db.example.com:50000/TESTDB?CurrentSchema=DEMO_BOOKSHOP`,
  displayUrl: 'db2://u:****@db.example.com:50000/TESTDB?CurrentSchema=DEMO_BOOKSHOP',
  serverVersion: '12.1.0.0',
  schema: 'DEMO_BOOKSHOP',
  canCreateSchema: true,
};
const form = { host: 'db.example.com', port: '50000', database: 'TESTDB', user: 'u', password: PASSWORD, dbOnThisComputer: false };

/** A fake runner: earlier-steps rule like the real one, and counts how often a step really starts. */
class FakeRunner implements Runner {
  starts: StepId[] = [];
  statuses = Object.fromEntries(STEP_IDS.map((s) => [s, 'idle'])) as Record<StepId, StepStatus>;
  outputs = new Map<StepId, StepOutput[]>();
  listeners = new Set<(id: StepId, o: StepOutput) => void>();
  running = new Map<StepId, Promise<StepResult>>();
  finish = new Map<StepId, () => void>();
  cleaned = 0;
  leak = '';
  status() {
    return { ...this.statuses };
  }
  output(id: StepId) {
    return [...(this.outputs.get(id) ?? [])];
  }
  subscribe(fn: (id: StepId, o: StepOutput) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  line(id: StepId, text: string) {
    const o: StepOutput = { stream: 'stdout', text, at: 1 };
    this.outputs.get(id)?.push(o);
    for (const fn of this.listeners) fn(id, o);
  }
  run(id: StepId): Promise<StepResult> {
    const r = this.running.get(id);
    if (r) return r;
    if (this.statuses[id] === 'done') return Promise.resolve({ id, ok: true, startedAt: 'x', durationMs: 1, output: [{ stream: 'stdout', text: `ran ${id} ${this.leak}`, at: 1 }] });
    if (id === 'migrate' && this.statuses.install !== 'done') return Promise.reject(new Error('Run the earlier steps first (install).'));
    this.starts.push(id);
    this.statuses[id] = 'running';
    this.outputs.set(id, []);
    const p = new Promise<StepResult>((resolve) => {
      this.finish.set(id, () => {
        this.statuses[id] = 'done';
        this.running.delete(id);
        resolve({ id, ok: true, startedAt: 'x', durationMs: 1, output: [{ stream: 'stdout', text: `ran ${id} ${this.leak}`, at: 1 }] });
      });
    });
    this.running.set(id, p);
    return p;
  }
  async prepareUpTo() {}
  async cleanup() {
    this.cleaned++;
    for (const s of STEP_IDS) this.statuses[s] = 'idle';
  }
}

let runner: FakeRunner;
let web: string;
let recDir: string;
let shop: http.Server;
let shopPort: number;
let shopRequests: { method: string; url: string; body: string }[];
let activity: http.ServerResponse[] = [];

/** A tiny stand-in for the bookshop: /api/books, /api/orders and the activity stream with request ids. */
function startShop(): Promise<void> {
  let nextId = 1;
  const emit = (e: object) => {
    const text = `data: ${JSON.stringify({ id: nextId++, at: 'now', ...e })}\n\n`;
    for (const res of activity) res.write(text);
  };
  shop = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url === '/api/activity') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write('data: {"id":0,"at":"old","kind":"request","title":"old"}\n\n');
        activity.push(res);
        return;
      }
      shopRequests.push({ method: req.method!, url: req.url!, body });
      if (req.url === '/' ) return void res.writeHead(200, { 'Content-Type': 'text/html' }).end('<meta name="api-base" content="/api"><h1>shop</h1>');
      const requestId = `r${nextId}`;
      emit({ requestId, kind: 'request', title: `Browser asked: ${req.method} ${req.url!.replace('/api', '')}` });
      if (req.url === '/api/orders') {
        emit({ requestId, kind: 'prisma', title: 'Prisma call' });
        emit({ requestId, kind: 'sql', title: 'INSERT into Order' });
        const out = JSON.parse(body).qty > 1;
        if (out) emit({ requestId, kind: 'rollback', title: 'rolled back' });
        res.writeHead(out ? 409 : 201, { 'Content-Type': 'application/json' }).end(JSON.stringify(out ? { error: 'out_of_stock' } : { id: 7 }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ books: [] }));
    });
  });
  return new Promise((resolve) =>
    shop.listen(0, '127.0.0.1', () => {
      shopPort = (shop.address() as AddressInfo).port;
      resolve();
    }),
  );
}

function makeApp(connectFn?: Parameters<typeof createServer>[0] extends infer O ? NonNullable<O> extends { connect?: infer C } ? C : never : never) {
  return createServer({
    runner: () => runner,
    connect: connectFn ?? (async () => conn),
    webDir: web,
    recordingsDir: recDir,
    shopPort,
  });
}

beforeAll(startShop);
afterAll(() => {
  for (const r of activity) r.end();
  shop.close();
});
beforeEach(() => {
  runner = new FakeRunner();
  shopRequests = [];
  const dir = mkdtempSync(join(tmpdir(), 'studio-server-'));
  web = join(dir, 'web');
  recDir = join(dir, 'rec');
  mkdirSync(web);
  writeFileSync(join(web, 'landing.html'), '<title>Db2 Books landing</title>');
  writeFileSync(join(web, 'demo.html'), '<title>Db2 Books demo</title>');
  writeFileSync(join(web, 'studio.css'), 'body{}');
});

describe('state and content', () => {
  it('is not connected before connect, and never holds the password', async () => {
    const app = makeApp();
    const before = await request(app).get('/api/state');
    expect(before.body).toMatchObject({ mode: 'live', connected: false });
    await request(app).post('/api/connect').send(form).expect(200);
    const after = await request(app).get('/api/state');
    expect(after.body).toMatchObject({ connected: true, db2Version: '12.1.0.0' });
    expect(JSON.stringify(after.body)).not.toContain(PASSWORD);
    expect(Object.keys(after.body.statuses)).toEqual([...STEP_IDS]);
  });

  it('serves steps.json and glossary.json', async () => {
    const res = await request(makeApp()).get('/api/content').expect(200);
    expect(res.body.steps.steps).toHaveLength(12);
    expect(res.body.glossary.Prisma.short).toBeTruthy();
  });

  it('serves the landing page, demo page and other files, and 404s for missing ones', async () => {
    const app = makeApp();
    expect((await request(app).get('/')).text).toContain('landing');
    expect((await request(app).get('/demo')).text).toContain('demo');
    expect((await request(app).get('/studio.css')).status).toBe(200);
    expect((await request(app).get('/nope.js')).status).toBe(404);
  });

  it('answers only to local host names', async () => {
    await request(makeApp()).get('/api/state').set('Host', 'evil.example.com').expect(403);
  });
});

describe('connect', () => {
  it('returns displayUrl, serverVersion and schema, never the password', async () => {
    const res = await request(makeApp()).post('/api/connect').send(form).expect(200);
    expect(res.body).toEqual({ displayUrl: conn.displayUrl, serverVersion: '12.1.0.0', schema: 'DEMO_BOOKSHOP' });
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
  });

  it('refuses a missing host with 400 missing_field (real form check)', async () => {
    const app = createServer({ runner: () => runner, webDir: web, recordingsDir: recDir, shopPort });
    const res = await request(app).post('/api/connect').send({ ...form, host: '' }).expect(400);
    expect(res.body.code).toBe('missing_field');
    expect(res.body.message).toMatch(/host/);
  });

  it('uses the wording from steps.json and does not echo the password', async () => {
    const app = makeApp(async () => {
      throw new ConnectError('login_failed', `raw text with ${PASSWORD}`);
    });
    const res = await request(app).post('/api/connect').send(form).expect(400);
    expect(res.body.code).toBe('login_failed');
    expect(res.body.message).toContain('Db2 did not accept the user name or password');
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
  });

  it('names the version when Db2 is too old', async () => {
    const app = makeApp(async () => {
      throw new ConnectError('too_old', 'This Db2 is version 11.5. The demo needs Db2 12.1 or later.');
    });
    const res = await request(app).post('/api/connect').send(form).expect(400);
    expect(res.body).toMatchObject({ code: 'too_old' });
    expect(res.body.message).toContain('11.5');
  });

  it('answers an unexpected failure without details', async () => {
    const app = makeApp(async () => {
      throw new Error(`boom PWD=${PASSWORD}`);
    });
    const res = await request(app).post('/api/connect').send(form).expect(500);
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
  });
});

describe('steps', () => {
  it('refuses a step whose earlier steps have not run, with 409', async () => {
    const res = await request(makeApp()).post('/api/steps/migrate/run').expect(409);
    expect(res.body.message).toContain('Run the earlier steps first');
    await request(makeApp()).post('/api/steps/nope/run').expect(404);
  });

  it('starts a step once when Run is posted twice', async () => {
    const app = makeApp();
    runner.statuses.install = 'idle';
    const [a, b] = await Promise.all([
      request(app).post('/api/steps/install/run'),
      request(app).post('/api/steps/install/run'),
    ]);
    expect([a.status, b.status]).toEqual([202, 202]);
    expect(a.body).toEqual({ id: 'install', status: 'running' });
    expect(runner.starts).toEqual(['install']);
    runner.finish.get('install')!();
    const c = await request(app).post('/api/steps/install/run').expect(200);
    expect(c.body).toEqual({ id: 'install', status: 'done' });
    expect(runner.starts).toEqual(['install']);
  });

  it('streams stored lines, then live lines, then done', async () => {
    const app = makeApp();
    await request(app).post('/api/steps/install/run').expect(202);
    runner.line('install', 'one');
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.on('listening', r));
    const port = (server.address() as AddressInfo).port;
    const text = await new Promise<string>((resolve) => {
      let got = '';
      http.get({ host: '127.0.0.1', port, path: '/api/steps/install/output' }, (res) => {
        res.setEncoding('utf8');
        res.on('data', (c) => {
          got += c;
          if (got.includes('one') && !got.includes('two')) {
            runner.line('install', 'two');
            runner.finish.get('install')!();
          }
        });
        res.on('end', () => resolve(got));
      });
    });
    server.close();
    expect(text.indexOf('one')).toBeLessThan(text.indexOf('two'));
    expect(text).toMatch(/event: done\ndata: {"status":"done"}/);
  });

  it('ends the stream at once for a step that is not running', async () => {
    const res = await request(makeApp()).get('/api/steps/why/output').expect(200);
    expect(res.text).toContain('event: done');
  });

  it('cleans up and forgets the statuses', async () => {
    const app = makeApp();
    runner.statuses.install = 'done';
    await request(app).post('/api/cleanup').expect(200);
    expect(runner.cleaned).toBe(1);
    expect((await request(app).get('/api/state')).body.statuses.install).toBe('idle');
  });
});

describe('shop proxy and recording', () => {
  const orderBody = (qty: number) => ({ customerEmail: 'a@b.c', qty });

  it('proxies the shop and says so plainly when it is not running', async () => {
    const res = await request(makeApp()).get('/shop/').expect(200);
    expect(res.text).toContain('shop');
    // the page lives under /shop/, so its API calls are pointed at /shop/api
    expect(res.text).toContain('content="/shop/api"');
    const dead = createServer({ runner: () => runner, webDir: web, shopPort: 1 });
    expect((await request(dead).get('/shop/api/books')).status).toBe(502);
  });

  it('captures exchanges with their activity, per step', async () => {
    const app = makeApp();
    await request(app).post('/api/connect').send(form);
    await request(app).post('/api/steps/shop/prepare');
    await request(app).post('/shop/api/orders').send(orderBody(1)).expect(201);
    await request(app).post('/api/steps/rollback/prepare');
    await request(app).post('/shop/api/orders').send(orderBody(5)).expect(409);

    // every run step must be done for the recording to include the later steps
    for (const id of STEP_IDS) if (id !== 'rollback') runner.statuses[id] = 'done';
    const res = await request(app).post('/api/record').expect(200);
    expect(res.body.steps).toEqual([...STEP_IDS]);
    expect(readdirSync(recDir)).toHaveLength(12);

    const read = (name: string) => JSON.parse(readFileSync(join(recDir, name), 'utf8'));
    const shopRec = read('07-shop.json');
    expect(shopRec.exchanges).toHaveLength(1);
    expect(shopRec.exchanges[0]).toMatchObject({
      action: 'POST /api/orders',
      request: { method: 'POST', path: '/api/orders', body: orderBody(1) },
      response: { status: 201, body: { id: 7 } },
    });
    expect(shopRec.exchanges[0].activity.map((e: { kind: string }) => e.kind)).toEqual(['request', 'prisma', 'sql']);
    const rollRec = read('08-rollback.json');
    expect(rollRec.exchanges[0].response).toEqual({ status: 409, body: { error: 'out_of_stock' } });
    expect(rollRec.exchanges[0].activity.map((e: { kind: string }) => e.kind)).toContain('rollback');
    expect(readFileSync(join(recDir, '07-shop.json'), 'utf8')).not.toContain(PASSWORD);
  });

  it('refuses to record when a recording would contain the password, and writes nothing', async () => {
    const app = makeApp();
    await request(app).post('/api/connect').send(form);
    runner.statuses.connect = 'done';
    runner.leak = PASSWORD;
    const res = await request(app).post('/api/record').expect(409);
    expect(res.body.code).toBe('secret_in_recording');
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
    expect(() => readdirSync(recDir)).toThrow();
  });

  it('has nothing to record before connecting or running', async () => {
    const app = makeApp();
    await request(app).post('/api/record').expect(409);
    await request(app).post('/api/connect').send(form);
    await request(app).post('/api/record').expect(409);
  });
});

describe('bind address', () => {
  it('is 127.0.0.1 unless the container asks for 0.0.0.0, and nothing else is accepted', async () => {
    expect(LISTEN_HOST).toBe('127.0.0.1');
    expect(listenHost({})).toBe('127.0.0.1');
    expect(listenHost({ LISTEN_HOST: '' })).toBe('127.0.0.1');
    expect(listenHost({ LISTEN_HOST: '0.0.0.0' })).toBe('0.0.0.0');
    expect(() => listenHost({ LISTEN_HOST: '192.168.1.20' })).toThrow(/127\.0\.0\.1 or 0\.0\.0\.0/);
    expect(() => listen(makeApp(), 0, '192.168.1.20')).toThrow(/127\.0\.0\.1/);
    const server = listen(makeApp(), 0);
    await new Promise((r) => server.on('listening', r));
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
    server.close();
  });

  it('still refuses a page that is not local when it listens on 0.0.0.0', async () => {
    const server = listen(makeApp(), 0, '0.0.0.0');
    await new Promise((r) => server.on('listening', r));
    const port = (server.address() as AddressInfo).port;
    const ask = (host: string) =>
      new Promise<number>((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path: '/api/state', headers: { Host: host } }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        }).on('error', reject);
      });
    expect(await ask(`127.0.0.1:${port}`)).toBe(200);
    expect(await ask('evil.example.com')).toBe(403);
    expect(await ask('10.0.0.5:8095')).toBe(403);
    server.close();
  });
});

describe('step results', () => {
  it('gives the result of a finished step and 404 before that', async () => {
    const app = makeApp();
    await request(app).get('/api/steps/install/result').expect(404);
    runner.statuses.install = 'done';
    const res = await request(app).get('/api/steps/install/result').expect(200);
    expect(res.body.id).toBe('install');
    await request(app).get('/api/steps/nope/result').expect(404);
  });
});
