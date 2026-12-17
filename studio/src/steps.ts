import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PACKAGE_SOURCE, SAMPLE_SCHEMA, SHOP_PORT } from './config.ts';
import type { Db2Connection, Db2Session } from './connection.ts';

export const STEP_IDS = [
  'why', 'connect', 'install', 'init', 'model', 'migrate', 'backend', 'shop', 'rollback', 'change', 'existing', 'next',
] as const;
export type StepId = (typeof STEP_IDS)[number];

export interface StepOutput {
  stream: 'stdout' | 'stderr' | 'note';
  text: string;
  at: number;
}

export interface StepResult {
  id: StepId;
  ok: boolean;
  startedAt: string;
  durationMs: number;
  output: StepOutput[];
  files?: Record<string, string>;
  data?: unknown;
}

export type StepStatus = 'idle' | 'running' | 'done' | 'failed';

/** What a step may do. The runner provides it. */
export interface StepContext {
  connection: Db2Connection;
  /** The scratch copy of the bookshop. */
  appDir: string;
  /** The finished bookshop in this repository (read only). */
  bookshopDir: string;
  /** The prisma-ibm-db2 package file, when PACKAGE_SOURCE is 'tarball'. */
  tarball: string;
  /** Runs a command in the app folder; throws when it fails. DATABASE_URL is always set in its environment. */
  cmd(cmd: string, args: string[], env?: Record<string, string>): Promise<void>;
  note(text: string): void;
  startShop(env?: Record<string, string>): Promise<void>;
  stopShop(): Promise<void>;
  openDb(): Promise<Db2Session>;
  /** An existing schema the presenter chose to read in step "existing", if any. */
  existingSchema: string | undefined;
}

export interface StepOutcome {
  files?: Record<string, string>;
  data?: unknown;
}

export interface StepDef {
  /** Steps that run something must be done before later steps may run. */
  runs: boolean;
  run?: (ctx: StepContext) => Promise<StepOutcome | void>;
}

const SAMPLE_SQL = join(import.meta.dirname, '..', 'content', 'sample-tables.sql');
// Files the bookshop generates; the demo makes them again with `prisma contract emit`.
const GENERATED = /^contract(-v2)?\.(json|d\.ts)$/;
const SHOP_FILES = ['src', 'public', 'prisma.config.ts', 'tsconfig.json'];

const read = (ctx: StepContext, ...path: string[]) => readFileSync(join(ctx.appDir, ...path), 'utf8');
const readAll = (ctx: StepContext, paths: string[]) =>
  Object.fromEntries(paths.map((p) => [p, read(ctx, ...p.split('/'))]));

/** The db2:// URL with a different schema. */
export function withSchema(url: string, schema: string): string {
  const u = new URL(url);
  u.searchParams.set('CurrentSchema', schema);
  return u.toString();
}

async function tableList(ctx: StepContext, schema: string) {
  const db = await ctx.openDb();
  try {
    const rows = await db.query(
      'SELECT TABNAME, COLCOUNT FROM SYSCAT.TABLES WHERE TABSCHEMA = ? AND TYPE = ? ORDER BY TABNAME',
      [schema, 'T'],
    );
    return rows.map((r) => ({ name: String(r['TABNAME']), columns: Number(r['COLCOUNT']) }));
  } finally {
    await db.close();
  }
}

/** Loads the small DEMO_SAMPLE database, unless it is already there. */
async function ensureSample(ctx: StepContext): Promise<void> {
  const db = await ctx.openDb();
  try {
    const have = await db.query('SELECT COUNT(*) AS N FROM SYSCAT.TABLES WHERE TABSCHEMA = ?', [SAMPLE_SCHEMA]);
    if (Number(have[0]?.['N']) > 0) return;
    ctx.note(`Loading a small sample database into schema ${SAMPLE_SCHEMA}`);
    await db.query(`CREATE SCHEMA ${SAMPLE_SCHEMA}`).catch((e) => {
      if (!/SQL0601N/.test(String(e))) throw e;
    });
    const text = readFileSync(SAMPLE_SQL, 'utf8').replace(/^--.*$/gm, '');
    for (const statement of text.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) {
      await db.query(statement);
    }
  } finally {
    await db.close();
  }
}

/** Copies the finished bookshop over the starter files that `prisma orm init` made. */
function copyBookshop(ctx: StepContext): void {
  for (const name of SHOP_FILES) {
    cpSync(join(ctx.bookshopDir, name), join(ctx.appDir, name), {
      recursive: true,
      force: true,
      filter: (src) => !GENERATED.test(src.split('/').pop()!),
    });
  }
}

/** The bookshop's package.json, pointed at the right place for prisma-ibm-db2 and without its test tools. */
export function writePackageJson(ctx: StepContext): void {
  const pkg = JSON.parse(readFileSync(join(ctx.bookshopDir, 'package.json'), 'utf8'));
  pkg.name = 'db2-books';
  pkg.dependencies['prisma-ibm-db2'] = PACKAGE_SOURCE === 'tarball' ? `file:${ctx.tarball}` : '0.1.0';
  // The container carries a ready-built copy of IBM's Db2 driver, so the install needs no download and no compiling.
  const driver = process.env['DEMO_IBM_DB_PACKAGE'];
  if (driver) pkg.dependencies['ibm_db'] = `file:${driver}`;
  for (const name of ['@playwright/test', '@types/supertest', 'supertest', 'vitest']) delete pkg.devDependencies[name];
  writeFileSync(join(ctx.appDir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
}

export const STEPS: Record<StepId, StepDef> = {
  why: { runs: false },
  connect: { runs: true },
  install: {
    runs: true,
    async run(ctx) {
      rmSync(ctx.appDir, { recursive: true, force: true });
      mkdirSync(ctx.appDir, { recursive: true });
      writePackageJson(ctx);
      await ctx.cmd('npm', ['install', '--prefer-offline']);
      await ctx.cmd('npm', ['ls', '--depth=0']);
    },
  },
  init: {
    runs: true,
    async run(ctx) {
      await ctx.cmd('npx', ['prisma', 'orm', 'init', '--target', 'prisma-ibm-db2', '--authoring', 'psl', '--skip-install', '--yes']);
      copyBookshop(ctx);
      ctx.note('Copied the bookshop data model and code over the starter files');
      return { files: readAll(ctx, ['prisma.config.ts', 'src/prisma/contract.prisma']) };
    },
  },
  model: {
    runs: true,
    async run(ctx) {
      await ctx.cmd('npx', ['prisma', 'contract', 'emit']);
      return { files: readAll(ctx, ['src/prisma/contract.prisma']) };
    },
  },
  migrate: {
    runs: true,
    async run(ctx) {
      await ctx.cmd('npx', ['prisma', 'migration', 'plan', '--name', 'init']);
      await ctx.cmd('npx', ['prisma', 'db', 'migrate', '--yes']);
      await ctx.cmd('npm', ['run', 'seed']);
      return { data: { schema: ctx.connection.schema, tables: await tableList(ctx, ctx.connection.schema) } };
    },
  },
  backend: {
    runs: true,
    async run(ctx) {
      return { files: readAll(ctx, ['src/app.ts', 'src/orders.ts', 'src/prisma/db.ts']) };
    },
  },
  shop: {
    runs: true,
    async run(ctx) {
      await ctx.startShop();
      return { data: { url: `http://127.0.0.1:${SHOP_PORT}` } };
    },
  },
  rollback: { runs: false },
  change: {
    runs: true,
    async run(ctx) {
      const v2 = { CONTRACT: 'v2' };
      await ctx.cmd('npx', ['prisma', 'contract', 'emit'], v2);
      await ctx.cmd('npx', ['prisma', 'migration', 'plan', '--name', 'add-rating'], v2);
      await ctx.cmd('npx', ['prisma', 'db', 'migrate', '--yes'], v2);
      // With the rating column in place, the seed gives each book 3 to 5 stars.
      await ctx.cmd('npm', ['run', 'seed'], v2);
      await ctx.stopShop();
      await ctx.startShop(v2);
      return { files: readAll(ctx, ['src/prisma/contract-v2.prisma']) };
    },
  },
  existing: {
    runs: true,
    async run(ctx) {
      const schema = ctx.existingSchema ?? SAMPLE_SCHEMA;
      if (!ctx.existingSchema) await ensureSample(ctx);
      const out = 'src/prisma/inferred.prisma';
      await ctx.cmd('npx', ['prisma', 'contract', 'infer', '--output', out], {
        DATABASE_URL: withSchema(ctx.connection.url, schema),
      });
      return { files: readAll(ctx, [out]), data: { schema, tables: await tableList(ctx, schema) } };
    },
  },
  next: { runs: false },
};
