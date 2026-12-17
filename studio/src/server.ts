import { mkdtempSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import type { ActivityEvent } from '../../examples/express-bookshop/src/activity.ts';
import { listenHost, PACKAGE_SOURCE, SHOP_PORT, STUDIO_PORT } from './config.ts';
import { connect as realConnect, ConnectError, type ConnectForm, type Db2Connection } from './connection.ts';
import { assertNoSecrets, saveRecording, type Recording, type ShopExchange } from './recordings.ts';
import { redact } from './redact.ts';
import { StepRunner } from './runner.ts';
import { STEP_IDS, STEPS, type StepId, type StepResult } from './steps.ts';

const here = import.meta.dirname;

/** What the server needs from a step runner. Tests give it a fake. */
export type Runner = Pick<StepRunner, 'status' | 'output' | 'subscribe' | 'run' | 'prepareUpTo' | 'cleanup'>;

export interface ServerOptions {
  /** Makes the runner; it is given a function that returns the current connection. */
  runner?: (connection: () => Db2Connection | undefined) => Runner;
  connect?: (form: ConnectForm) => Promise<Db2Connection>;
  contentDir?: string;
  webDir?: string;
  recordingsDir?: string;
  shopPort?: number;
}

const isStepId = (id: string): id is StepId => (STEP_IDS as readonly string[]).includes(id);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8'));

/** Listens to the shop's own activity stream, so each shop request can be matched with what the backend did. */
function shopTap(port: number) {
  let events: ActivityEvent[] = [];
  let open: http.ClientRequest | undefined;
  return {
    /** Connects when needed; resolves once the shop has sent its backlog (or is not there). */
    async ensure(): Promise<void> {
      if (open) return;
      events = [];
      await new Promise<void>((resolve) => {
        const req = http.get({ host: '127.0.0.1', port, path: '/api/activity' }, (res) => {
          let rest = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => {
            const parts = (rest + chunk).split('\n\n');
            rest = parts.pop() ?? '';
            for (const part of parts) {
              const data = part.split('\n').find((l) => l.startsWith('data: '));
              if (data) events.push(JSON.parse(data.slice(6)) as ActivityEvent);
            }
          });
          res.on('close', () => (open = undefined));
          setTimeout(resolve, 50);
        });
        open = req;
        req.on('error', () => {
          open = undefined;
          resolve();
        });
      });
    },
    lastId: () => events.at(-1)?.id ?? 0,
    since: (id: number) => events.filter((e) => e.id > id),
  };
}

const CONTENT_DIR = join(here, '..', 'content');

export function createServer(opts: ServerOptions = {}): express.Express {
  const contentDir = opts.contentDir ?? CONTENT_DIR;
  const webDir = opts.webDir ?? join(here, '..', 'web');
  const recordingsDir = opts.recordingsDir ?? join(here, '..', 'recordings', 'bookshop');
  const shopPort = opts.shopPort ?? SHOP_PORT;
  const doConnect = opts.connect ?? ((form: ConnectForm) => realConnect(form));

  // The password lives here, in memory, and nowhere else.
  let connection: Db2Connection | undefined;
  let password = '';
  let currentStep: StepId = 'why';
  const exchanges = new Map<StepId, ShopExchange[]>();
  const pending = new Set<Promise<void>>();
  const claimed = new Set<string>();
  const tap = shopTap(shopPort);

  const runner = (opts.runner ?? ((c) => new StepRunner({ workspace: mkdtempSync(join(tmpdir(), 'db2-demo-')), connection: c })))(
    () => connection,
  );
  const connectErrors = (): Record<string, string> => {
    try {
      return readJson(join(contentDir, 'bookshop', 'steps.json')).connect?.errors ?? {};
    } catch {
      return {};
    }
  };

  const app = express();
  app.disable('x-powered-by');

  // Only pages served from this computer may talk to the studio (blocks other sites and DNS tricks).
  app.use((req, res, next) => {
    const host = req.headers.host ?? '';
    const origin = req.headers.origin;
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host) || (origin && new URL(origin).host !== host)) {
      res.status(403).json({ code: 'forbidden', message: 'The studio only answers pages opened from this computer.' });
      return;
    }
    next();
  });

  const json = express.json();

  app.get('/api/state', (_req, res) => {
    res.json({
      mode: 'live',
      connected: connection !== undefined,
      ...(connection ? { db2Version: connection.serverVersion, displayUrl: connection.displayUrl, schema: connection.schema } : {}),
      statuses: runner.status(),
    });
  });

  app.get('/api/content', (_req, res) => {
    res.json({ steps: readJson(join(contentDir, 'bookshop', 'steps.json')), glossary: readJson(join(contentDir, 'glossary.json')) });
  });

  app.post('/api/connect', json, async (req, res) => {
    const body = (req.body ?? {}) as Partial<ConnectForm>;
    const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
    const form: ConnectForm = {
      host: str(body.host),
      port: str(body.port),
      database: str(body.database),
      user: str(body.user),
      password: str(body.password),
      dbOnThisComputer: body.dbOnThisComputer === true,
      ...(str(body.schema) ? { schema: str(body.schema) } : {}),
    };
    try {
      const conn = await doConnect(form);
      connection = conn;
      password = form.password;
      res.json({ displayUrl: conn.displayUrl, serverVersion: conn.serverVersion, schema: conn.schema });
    } catch (error) {
      if (error instanceof ConnectError) {
        // "too_old" keeps the error's own text, because it names the version that was found.
        const message = (error.code !== 'too_old' && connectErrors()[error.code]) || error.message;
        res.status(400).json({ code: error.code, message: redact(message, [form.password]) });
      } else {
        res.status(500).json({ code: 'internal', message: 'Something went wrong while connecting. Check the details and try again.' });
      }
    }
  });

  /** Starts `start()` and answers at once; a refusal that comes straight back becomes a 409. */
  async function begin(id: string, res: express.Response, start: (id: StepId) => Promise<unknown>, busy: string) {
    if (!isStepId(id)) {
      res.status(404).json({ code: 'unknown_step', message: `There is no step called "${id}".` });
      return;
    }
    currentStep = id;
    const started = start(id);
    started.catch(() => {});
    try {
      const done = await Promise.race([started.then(() => true), wait(0).then(() => false)]);
      const status = runner.status()[id];
      res.status(done ? 200 : 202).json({ id, status: done ? status : busy });
    } catch (error) {
      res.status(409).json({ code: 'cannot_run', message: error instanceof Error ? error.message : String(error) });
    }
  }
  app.post('/api/steps/:id/run', (req, res) => begin(req.params.id, res, (id) => runner.run(id), 'running'));
  app.post('/api/steps/:id/prepare', (req, res) => begin(req.params.id, res, (id) => runner.prepareUpTo(id), 'preparing'));

  // Server-Sent Events: lines so far, then live lines, then "done".
  app.get('/api/steps/:id/output', (req, res) => {
    const id = req.params.id;
    if (!isStepId(id)) {
      res.status(404).json({ code: 'unknown_step', message: `There is no step called "${id}".` });
      return;
    }
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.flushHeaders();
    const send = (out: unknown) => res.write(`data: ${JSON.stringify(out)}\n\n`);
    // Subscribing and reading happen in one turn, so no line is missed or sent twice.
    const stop = runner.subscribe((stepId, out) => stepId === id && send(out));
    for (const line of runner.output(id)) send(line);
    req.on('close', stop);
    const finish = () => {
      stop();
      res.write(`event: done\ndata: ${JSON.stringify({ status: runner.status()[id] })}\n\n`);
      res.end();
    };
    if (runner.status()[id] === 'running') runner.run(id).then(finish, finish);
    else finish();
  });

  // What a finished step produced (files, data). Only a step that is done has one.
  app.get('/api/steps/:id/result', async (req, res) => {
    const id = req.params.id;
    if (!isStepId(id)) {
      res.status(404).json({ code: 'unknown_step', message: `There is no step called "${id}".` });
      return;
    }
    if (runner.status()[id] !== 'done') {
      res.status(404).json({ code: 'no_result', message: 'This step has not finished yet.' });
      return;
    }
    res.json(await runner.run(id)); // a finished step answers with its saved result
  });

  app.post('/api/cleanup', async (_req, res) => {
    try {
      await runner.cleanup();
      exchanges.clear();
      currentStep = 'why';
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ code: 'cleanup_failed', message: redact(String((error as Error)?.message ?? error), [password]) });
    }
  });

  app.post('/api/record', async (_req, res) => {
    if (!connection) {
      res.status(409).json({ code: 'not_connected', message: 'Connect to Db2 first.' });
      return;
    }
    await Promise.all(pending);
    const statuses = runner.status();
    const recordings: Recording[] = [];
    for (const [index, id] of STEP_IDS.entries()) {
      let result: StepResult;
      if (STEPS[id].runs) {
        if (statuses[id] !== 'done') continue;
        result = await runner.run(id); // a finished step answers with its saved result
      } else {
        if (STEP_IDS.slice(0, index).some((s) => STEPS[s].runs && statuses[s] !== 'done')) continue;
        result = { id, ok: true, startedAt: new Date().toISOString(), durationMs: 0, output: [] };
      }
      recordings.push({
        story: 'bookshop',
        step: id,
        recordedAt: new Date().toISOString(),
        db2Version: connection.serverVersion,
        packageSource: PACKAGE_SOURCE,
        versions: { node: process.versions.node },
        result,
        ...(exchanges.get(id)?.length ? { exchanges: exchanges.get(id)! } : {}),
      });
    }
    if (!recordings.some((r) => STEPS[r.step].runs)) {
      res.status(409).json({ code: 'nothing_to_record', message: 'Run at least one step first.' });
      return;
    }
    try {
      for (const rec of recordings) assertNoSecrets(rec, [password]); // all or nothing
      const files = [];
      for (const rec of recordings) files.push(basename(await saveRecording(recordingsDir, rec, [password])));
      res.json({ saved: files, steps: recordings.map((r) => r.step) });
    } catch (error) {
      res.status(409).json({ code: 'secret_in_recording', message: (error as Error).message });
    }
  });

  // The shop, proxied. Its API calls are saved as exchanges of the current step (steps "shop" and "rollback").
  app.use('/shop', (req, res) => {
    const step = isStepId(String(req.headers['x-demo-step'])) ? (req.headers['x-demo-step'] as StepId) : currentStep;
    const path = req.url.split('?')[0]!;
    const capture = (step === 'shop' || step === 'rollback' || step === 'change') && path.startsWith('/api/') && path !== '/api/activity';
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', async () => {
      const body = Buffer.concat(chunks);
      if (capture) await tap.ensure();
      const startId = tap.lastId();
      const headers: http.OutgoingHttpHeaders = { ...req.headers, host: `127.0.0.1:${shopPort}`, 'accept-encoding': 'identity' };
      delete headers.origin;
      delete headers['x-demo-step'];
      const up = http.request({ host: '127.0.0.1', port: shopPort, method: req.method, path: req.url, headers }, (upstream) => {
        const parts: Buffer[] = [];
        upstream.on('data', (c: Buffer) => parts.push(c));
        upstream.on('end', () => {
          let reply = Buffer.concat(parts);
          // The shop page lives under /shop/, so its API calls must go to /shop/api (not to the studio's own /api).
          if (/html/.test(String(upstream.headers['content-type']))) {
            reply = Buffer.from(reply.toString('utf8').replace('name="api-base" content="/api"', 'name="api-base" content="/shop/api"'));
          }
          const out: http.OutgoingHttpHeaders = { ...upstream.headers, 'content-length': String(reply.length) };
          for (const h of ['connection', 'keep-alive', 'transfer-encoding']) delete out[h];
          res.writeHead(upstream.statusCode ?? 502, out);
          res.end(reply);
          if (capture) {
            const job = wait(100).then(() => {
              const asJson = (buf: Buffer, type: string | undefined) => {
                const text = buf.toString('utf8');
                if (!/json/.test(type ?? '')) return text;
                try {
                  return JSON.parse(text);
                } catch {
                  return text;
                }
              };
              const mine = tap.since(startId);
              const title = `Browser asked: ${req.method} ${path.slice('/api'.length)}`;
              const first = mine.find((e) => e.kind === 'request' && e.title === title && e.requestId && !claimed.has(e.requestId));
              if (first?.requestId) claimed.add(first.requestId);
              const list = exchanges.get(step) ?? [];
              list.push({
                action: `${req.method} ${path}`,
                request: {
                  method: req.method,
                  path,
                  ...(body.length ? { body: asJson(body, req.headers['content-type']) } : {}),
                },
                response: { status: upstream.statusCode ?? 0, body: asJson(reply, upstream.headers['content-type']) },
                activity: first?.requestId ? mine.filter((e) => e.requestId === first.requestId) : [],
              });
              exchanges.set(step, list);
            });
            pending.add(job);
            job.finally(() => pending.delete(job));
          }
        });
      });
      up.on('error', () => {
        res.status(502).json({ code: 'shop_not_running', message: 'The shop is not running yet. Run the "Open the shop" step first.' });
      });
      up.end(body);
    });
  });

  app.get('/shop-activity', (req, res) => {
    const up = http.get({ host: '127.0.0.1', port: shopPort, path: '/api/activity' }, (upstream) => {
      res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.flushHeaders();
      upstream.pipe(res);
    });
    up.on('error', () => {
      res.status(502).json({ code: 'shop_not_running', message: 'The shop is not running yet. Run the "Open the shop" step first.' });
    });
    req.on('close', () => up.destroy());
  });

  app.get('/', (_req, res, next) => res.sendFile(join(webDir, 'landing.html'), (e) => e && next()));
  app.get('/demo', (_req, res, next) => res.sendFile(join(webDir, 'demo.html'), (e) => e && next()));
  app.use(express.static(webDir, { index: false }));
  app.use((_req, res) => res.status(404).json({ code: 'not_found', message: 'There is nothing at this address.' }));

  return app;
}

/**
 * Listens on the local computer (127.0.0.1). Inside the container it listens on 0.0.0.0, and the run command
 * publishes the port to 127.0.0.1 on the host only. Pages for any other host name are refused either way.
 */
export function listen(app: express.Express, port = STUDIO_PORT, host = listenHost()): http.Server {
  if (host !== '127.0.0.1' && host !== '0.0.0.0') throw new Error('The studio listens on 127.0.0.1 only (or 0.0.0.0 inside its container).');
  return app.listen(port, host);
}

function main(): void {
  listen(createServer()).on('listening', () => console.log(`Db2 Books studio: http://127.0.0.1:${STUDIO_PORT}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
