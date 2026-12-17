import { spawn } from 'node:child_process';
import { realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { BOOKSHOP_SCHEMA, SAMPLE_SCHEMA, SHOP_PORT } from './config.ts';
import { openDb2, type Db2Connection, type Db2Session } from './connection.ts';
import { redact } from './redact.ts';
import {
  STEP_IDS,
  STEPS,
  type StepContext,
  type StepId,
  type StepOutcome,
  type StepOutput,
  type StepResult,
  type StepStatus,
} from './steps.ts';

export interface ExecOptions {
  cwd: string;
  env: Record<string, string>;
  onLine: (stream: 'stdout' | 'stderr', text: string) => void;
}
export interface ExecHandle {
  exit: Promise<number>;
  kill(): void;
}
/** Starts a command (no shell). Tests give the runner a fake one. */
export type Exec = (cmd: string, args: string[], options: ExecOptions) => ExecHandle;

/** The real command executor: spawns the command and reports its output line by line. */
export const spawnExec: Exec = (cmd, args, { cwd, env, onLine }) => {
  const child = spawn(cmd, args, { cwd, env, shell: false, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const [stream, pipe] of [['stdout', child.stdout], ['stderr', child.stderr]] as const) {
    let rest = '';
    pipe.setEncoding('utf8');
    pipe.on('data', (chunk: string) => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop() ?? '';
      for (const line of lines) onLine(stream, line);
    });
    pipe.on('end', () => rest && onLine(stream, rest));
  }
  const exit = new Promise<number>((resolve) => {
    child.on('error', (error) => {
      onLine('stderr', `Could not start ${cmd}: ${error.message}`);
      resolve(-1);
    });
    child.on('close', (code) => resolve(code ?? -1));
  });
  // A whole process group, so `npm start` takes its node child with it.
  return { exit, kill: () => child.pid && void process.kill(-child.pid, 'SIGTERM') };
};

export interface RunnerOptions {
  workspace: string;
  connection: () => Db2Connection | undefined;
  exec?: Exec;
  openDb?: (url: string) => Promise<Db2Session>;
  /** The finished bookshop to copy. Defaults to examples/express-bookshop in this repository. */
  bookshopDir?: string;
  /** The prisma-ibm-db2 package file. Defaults to vendor/prisma-ibm-db2-0.1.0.tgz. */
  tarball?: string;
  /** A schema the presenter chose for step "existing"; without one the small DEMO_SAMPLE database is used. */
  existingSchema?: () => string | undefined;
}

const BOOKSHOP_TABLES = ['Author', 'Book', 'Customer', 'Order', 'OrderLine'];
const repoRoot = join(import.meta.dirname, '..', '..');

export class StepRunner {
  readonly #opts: RunnerOptions;
  readonly #exec: Exec;
  readonly #statuses = Object.fromEntries(STEP_IDS.map((id) => [id, 'idle'])) as Record<StepId, StepStatus>;
  readonly #outputs = new Map<StepId, StepOutput[]>();
  readonly #results = new Map<StepId, StepResult>();
  readonly #running = new Map<StepId, Promise<StepResult>>();
  readonly #listeners = new Set<(id: StepId, out: StepOutput) => void>();
  #shop: ExecHandle | undefined;

  constructor(opts: RunnerOptions) {
    this.#opts = opts;
    this.#exec = opts.exec ?? spawnExec;
  }

  get #tarball() {
    return this.#opts.tarball ?? join(repoRoot, 'vendor', 'prisma-ibm-db2-0.1.0.tgz');
  }

  get #appDir() {
    return join(this.#opts.workspace, 'app');
  }

  status(): Record<StepId, StepStatus> {
    return { ...this.#statuses };
  }

  output(id: StepId): StepOutput[] {
    return [...(this.#outputs.get(id) ?? [])];
  }

  subscribe(fn: (id: StepId, out: StepOutput) => void): () => void {
    this.#listeners.add(fn);
    return () => void this.#listeners.delete(fn);
  }

  /** Runs a step. A second call while it runs gets the same promise. */
  run(id: StepId): Promise<StepResult> {
    const running = this.#running.get(id);
    if (running) return running;
    const finished = this.#results.get(id);
    if (finished?.ok) return Promise.resolve(finished);

    const index = STEP_IDS.indexOf(id);
    if (id === 'connect' && !this.#opts.connection()) {
      return Promise.reject(new Error('Connect to Db2 first.'));
    }
    const missing = STEP_IDS.slice(0, index).filter((s) => STEPS[s].runs && this.#statuses[s] !== 'done');
    if (missing.length > 0) {
      return Promise.reject(new Error(`Run the earlier steps first (${missing.join(', ')}).`));
    }

    this.#statuses[id] = 'running';
    this.#outputs.set(id, []);
    const promise = this.#execute(id).finally(() => this.#running.delete(id));
    this.#running.set(id, promise);
    return promise;
  }

  /** Runs every earlier step that has not been done yet, in order. */
  async prepareUpTo(id: StepId): Promise<void> {
    for (const earlier of STEP_IDS.slice(0, STEP_IDS.indexOf(id))) {
      if (!STEPS[earlier].runs || this.#statuses[earlier] === 'done') continue;
      const result = await this.run(earlier);
      if (!result.ok) throw new Error(`Step "${earlier}" failed.`);
    }
  }

  /** Drops what the demo made in Db2, stops the shop and removes the scratch app. */
  async cleanup(): Promise<void> {
    await this.#stopShop();
    const conn = this.#opts.connection();
    if (conn) {
      const db = await this.#openDb(conn.url);
      try {
        const own = conn.schema === BOOKSHOP_SCHEMA;
        await dropFrom(db, conn.schema, own ? undefined : isBookshopTable, own);
        await dropFrom(db, SAMPLE_SCHEMA, undefined, true);
      } finally {
        await db.close();
      }
    }
    rmSync(this.#appDir, { recursive: true, force: true });
    for (const id of STEP_IDS) this.#statuses[id] = 'idle';
    this.#outputs.clear();
    this.#results.clear();
  }

  #openDb(url: string) {
    return (this.#opts.openDb ?? openDb2)(url);
  }

  #emit(id: StepId, stream: StepOutput['stream'], text: string, started: number): void {
    const conn = this.#opts.connection();
    const secrets = conn ? [decodeURIComponent(new URL(conn.url).password)] : [];
    const out: StepOutput = { stream, text: this.#hidePaths(redact(text, secrets)), at: Date.now() - started };
    this.#outputs.get(id)?.push(out);
    for (const fn of this.#listeners) fn(id, out);
  }

  /** Output shows the scratch app as "." and the package file by name, never a folder on this computer. */
  #hidePaths(text: string): string {
    let real = this.#appDir;
    try {
      real = realpathSync(this.#appDir);
    } catch {}
    let out = text.split(this.#tarball).join('prisma-ibm-db2-0.1.0.tgz');
    for (const dir of new Set([real, this.#appDir])) out = out.split(dir).join('.');
    return out;
  }

  async #execute(id: StepId): Promise<StepResult> {
    const started = Date.now();
    const startedAt = new Date(started).toISOString();
    const conn = this.#opts.connection();
    const note = (text: string) => this.#emit(id, 'note', text, started);
    let ok = true;
    let outcome: StepOutcome | void = undefined;
    try {
      if (id === 'connect' && conn) note(`Connected to ${conn.displayUrl} (Db2 ${conn.serverVersion})`);
      const def = STEPS[id];
      if (def.run) outcome = await def.run(this.#context(id, conn!, started));
    } catch (error) {
      ok = false;
      note(error instanceof Error ? error.message : String(error));
    }
    const result: StepResult = {
      id,
      ok,
      startedAt,
      durationMs: Date.now() - started,
      output: this.#outputs.get(id)!,
      ...(outcome?.files ? { files: redactFiles(outcome.files, conn) } : {}),
      ...(outcome?.data !== undefined ? { data: outcome.data } : {}),
    };
    this.#results.set(id, result);
    this.#statuses[id] = ok ? 'done' : 'failed';
    return result;
  }

  #context(id: StepId, conn: Db2Connection, started: number): StepContext {
    const note = (text: string) => this.#emit(id, 'note', text, started);
    const env = (extra: Record<string, string> = {}): Record<string, string> => {
      const base = { ...process.env } as Record<string, string>;
      delete base['DEMO_DB2_URL'];
      // The pages show plain text. Node warns when both of these are set, so pass neither.
      delete base['NO_COLOR'];
      delete base['FORCE_COLOR'];
      return { ...base, DATABASE_URL: conn.url, ...extra };
    };
    const start = (cmd: string, args: string[], extra: Record<string, string>, onLine: ExecOptions['onLine']) => {
      note(`$ ${[cmd, ...args].join(' ')}`);
      return this.#exec(cmd, args, { cwd: this.#appDir, env: env(extra), onLine });
    };
    return {
      connection: conn,
      appDir: this.#appDir,
      bookshopDir: this.#opts.bookshopDir ?? join(repoRoot, 'examples', 'express-bookshop'),
      tarball: this.#tarball,
      existingSchema: this.#opts.existingSchema?.(),
      note,
      openDb: () => this.#openDb(conn.url),
      cmd: async (cmd, args, extra = {}) => {
        const code = await start(cmd, args, extra, (stream, text) => this.#emit(id, stream, text, started)).exit;
        if (code !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(' ')} stopped with an error (exit code ${code}).`);
      },
      startShop: async (extra = {}) => {
        let ready = false;
        const handle = start('npm', ['start'], { PORT: String(SHOP_PORT), ...extra }, (stream, text) => {
          if (!ready) this.#emit(id, stream, text, started);
        });
        this.#shop = handle;
        const stopped = handle.exit.then(() => false);
        for (let i = 0; i < 120; i++) {
          const up = await Promise.race([stopped, shopAnswers()]);
          if (up === false) throw new Error('The shop stopped before it was ready.');
          if (up === true) {
            ready = true;
            note(`The shop is open at http://127.0.0.1:${SHOP_PORT}`);
            return;
          }
          await delay(500);
        }
        throw new Error('The shop did not start within a minute.');
      },
      stopShop: () => this.#stopShop(),
    };
  }

  async #stopShop(): Promise<void> {
    const shop = this.#shop;
    this.#shop = undefined;
    if (!shop) return;
    shop.kill();
    await Promise.race([shop.exit, delay(5000)]);
  }
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function shopAnswers(): Promise<boolean | undefined> {
  try {
    const res = await fetch(`http://127.0.0.1:${SHOP_PORT}/api/books`);
    return res.ok ? true : undefined;
  } catch {
    return undefined;
  }
}

function redactFiles(files: Record<string, string>, conn: Db2Connection | undefined) {
  const secrets = conn ? [decodeURIComponent(new URL(conn.url).password)] : [];
  return Object.fromEntries(Object.entries(files).map(([name, text]) => [name, redact(text, secrets)]));
}

const isBookshopTable = (name: string) => BOOKSHOP_TABLES.includes(name) || /^prisma_/i.test(name);

/** Drops tables (all, or those the filter accepts) of one schema, and the schema itself when `dropSchema` is set. */
async function dropFrom(
  db: Db2Session,
  schema: string,
  accept: ((table: string) => boolean) | undefined,
  dropSchema: boolean,
): Promise<void> {
  const tables = (await db.query('SELECT TABNAME FROM SYSCAT.TABLES WHERE TABSCHEMA = ? AND TYPE = ?', [schema, 'T']))
    .map((r) => String(r['TABNAME']))
    .filter((t) => !accept || accept(t));
  const refs = await db.query('SELECT TABNAME, CONSTNAME FROM SYSCAT.REFERENCES WHERE TABSCHEMA = ?', [schema]);
  for (const ref of refs) {
    if (tables.includes(String(ref['TABNAME']))) {
      await db.query(`ALTER TABLE "${schema}"."${ref['TABNAME']}" DROP CONSTRAINT "${ref['CONSTNAME']}"`);
    }
  }
  for (const table of tables) await db.query(`DROP TABLE "${schema}"."${table}"`);
  if (!dropSchema) return;
  const packages = await db.query('SELECT PKGNAME FROM SYSCAT.PACKAGES WHERE PKGSCHEMA = ?', [schema]);
  for (const p of packages) {
    await db.query(`DROP PACKAGE "${schema}"."${p['PKGNAME']}"`).catch((e) => {
      if (!/SQL0805N/.test(String(e))) throw e;
    });
  }
  if ((await db.query('SELECT 1 AS ONE FROM SYSCAT.SCHEMATA WHERE SCHEMANAME = ?', [schema])).length > 0) {
    await db.query(`DROP SCHEMA "${schema}" RESTRICT`);
  }
}
