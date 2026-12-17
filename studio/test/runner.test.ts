import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db2Connection, Db2Session } from '../src/connection.ts';
import { StepRunner, type Exec } from '../src/runner.ts';
import { STEP_IDS, type StepOutput } from '../src/steps.ts';

const PASSWORD = 's3cret';
const connection: Db2Connection = {
  url: `db2://db2inst1:${PASSWORD}@db.example.com:50000/TESTDB?CurrentSchema=DEMO_BOOKSHOP`,
  displayUrl: 'db2://db2inst1:****@db.example.com:50000/TESTDB?CurrentSchema=DEMO_BOOKSHOP',
  serverVersion: '12.1.0.0',
  schema: 'DEMO_BOOKSHOP',
  canCreateSchema: true,
};

interface Call {
  cmd: string;
  args: string[];
  env: Record<string, string>;
}

/** A fake command executor: records each command and answers after a short pause. */
function fakeExec(lines: string[] = ['ok']): { exec: Exec; calls: Call[] } {
  const calls: Call[] = [];
  const exec: Exec = (cmd, args, o) => {
    calls.push({ cmd, args, env: o.env });
    const exit = new Promise<number>((resolve) =>
      setTimeout(() => {
        for (const text of lines) o.onLine('stdout', text);
        resolve(0);
      }, 20),
    );
    return { exit, kill() {} };
  };
  return { exec, calls };
}

/** A fake Db2: records every statement and answers table lists. */
function fakeDb(tables: Record<string, string[]>): { openDb: () => Promise<Db2Session>; sql: string[] } {
  const sql: string[] = [];
  const session: Db2Session = {
    async query(text, params = []) {
      sql.push(text);
      if (text.includes('SYSCAT.REFERENCES')) return [];
      if (text.includes('SYSCAT.TABLES')) {
        return (tables[String(params[0])] ?? []).map((TABNAME) => ({ TABNAME }));
      }
      if (text.includes('SYSCAT.PACKAGES')) return [];
      if (text.includes('SYSCAT.SCHEMATA')) return [{ ONE: 1 }];
      return [];
    },
    async close() {},
  };
  return { openDb: async () => session, sql };
}

let workspace: string;
beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'runner-test-'));
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

function makeRunner(exec: Exec, extra: Partial<ConstructorParameters<typeof StepRunner>[0]> = {}) {
  return new StepRunner({ workspace, connection: () => connection, exec, openDb: fakeDb({}).openDb, ...extra });
}

describe('StepRunner', () => {
  it('runs a step once when it is started twice at the same time', async () => {
    const { exec, calls } = fakeExec();
    const runner = makeRunner(exec);
    await runner.run('connect');
    const [a, b] = await Promise.all([runner.run('install'), runner.run('install')]);
    expect(a).toBe(b);
    expect(a.ok).toBe(true);
    expect(calls.filter((c) => c.cmd === 'npm' && c.args[0] === 'install')).toHaveLength(1);
    expect(runner.status().install).toBe('done');
  });

  it('refuses a step whose earlier steps are not done', async () => {
    const runner = makeRunner(fakeExec().exec);
    await expect(runner.run('migrate')).rejects.toThrow('Run the earlier steps first');
  });

  it('refuses connect without a connection', async () => {
    const runner = makeRunner(fakeExec().exec, { connection: () => undefined });
    await expect(runner.run('connect')).rejects.toThrow(/connect/i);
  });

  it('prepareUpTo runs the missing earlier steps in order', async () => {
    const { exec, calls } = fakeExec();
    const runner = makeRunner(exec);
    await runner.prepareUpTo('migrate');
    const commands = calls.map((c) => [c.cmd, ...c.args].join(' '));
    const at = (text: string) => commands.findIndex((c) => c.includes(text));
    expect(at('npm install')).toBeGreaterThanOrEqual(0);
    expect(at('prisma orm init')).toBeGreaterThan(at('npm install'));
    expect(at('prisma contract emit')).toBeGreaterThan(at('prisma orm init'));
    expect(commands.some((c) => c.includes('migration plan'))).toBe(false);
    const status = runner.status();
    expect(['install', 'init', 'model'].map((id) => status[id as keyof typeof status])).toEqual(['done', 'done', 'done']);
    expect(status.migrate).toBe('idle');
  });

  it('passes the database URL only in the environment', async () => {
    const { exec, calls } = fakeExec();
    const runner = makeRunner(exec);
    await runner.prepareUpTo('migrate');
    for (const call of calls) {
      expect(call.args.join(' ')).not.toContain(PASSWORD);
      expect(call.env['DATABASE_URL']).toBe(connection.url);
    }
  });

  it('does not pass colour settings to commands, so Node prints no NO_COLOR warning', async () => {
    process.env['FORCE_COLOR'] = '1';
    process.env['NO_COLOR'] = '1';
    try {
      const { exec, calls } = fakeExec();
      const runner = makeRunner(exec);
      await runner.prepareUpTo('migrate');
      expect(calls.length).toBeGreaterThan(0);
      for (const call of calls) {
        expect(call.env).not.toHaveProperty('NO_COLOR');
        expect(call.env).not.toHaveProperty('FORCE_COLOR');
      }
    } finally {
      delete process.env['FORCE_COLOR'];
      delete process.env['NO_COLOR'];
    }
  });

  it('stores output with the password redacted, and keeps it for a reloaded page', async () => {
    const { exec } = fakeExec([`connecting with PWD=${PASSWORD} and ${connection.url}`, 'done']);
    const runner = makeRunner(exec);
    const seen: StepOutput[] = [];
    runner.subscribe((id, out) => id === "install" && seen.push(out));
    await runner.run('connect');
    const result = await runner.run('install');
    const stored = runner.output('install');
    expect(stored.length).toBeGreaterThan(2);
    expect(stored).toEqual(result.output);
    const all = JSON.stringify([stored, seen, result]);
    expect(all).not.toContain(PASSWORD);
    expect(stored.some((o) => o.text.includes('PWD=****'))).toBe(true);
    expect(seen.length).toBe(stored.length);
  });

  it('hides the scratch folder and the package file location in output', async () => {
    const tarball = '/Users/someone/repo/vendor/prisma-ibm-db2-0.1.0.tgz';
    const { exec } = fakeExec([`db2-books@ ${workspace}/app`, `prisma-ibm-db2@file:${tarball}`]);
    const runner = makeRunner(exec, { tarball });
    await runner.run('connect');
    const text = JSON.stringify(await runner.run('install'));
    expect(text).not.toContain(workspace);
    expect(text).not.toContain('/Users/');
    expect(text).toContain('db2-books@ .');
  });

  it('marks a step failed when its command fails', async () => {
    const exec: Exec = (_cmd, _args, o) => {
      o.onLine('stderr', 'boom');
      return { exit: Promise.resolve(1), kill() {} };
    };
    const runner = makeRunner(exec);
    await runner.run('connect');
    const result = await runner.run('install');
    expect(result.ok).toBe(false);
    expect(runner.status().install).toBe('failed');
    expect(runner.output('install').some((o) => o.text === 'boom')).toBe(true);
  });

  it('lists every step in the status', () => {
    const status = makeRunner(fakeExec().exec).status();
    expect(Object.keys(status)).toEqual([...STEP_IDS]);
  });

  it('cleanup in a named schema drops only the bookshop and prisma tables', async () => {
    const db = fakeDb({
      MYAPP: ['Author', 'Book', 'Customer', 'Order', 'OrderLine', 'prisma_migrations', 'MyOwnTable'],
      DEMO_SAMPLE: [],
    });
    const named = { ...connection, schema: 'MYAPP', canCreateSchema: false };
    const runner = makeRunner(fakeExec().exec, { connection: () => named, openDb: db.openDb });
    await runner.cleanup();
    const drops = db.sql.filter((s) => s.startsWith('DROP'));
    expect(drops).toContain('DROP TABLE "MYAPP"."Author"');
    expect(drops).toContain('DROP TABLE "MYAPP"."OrderLine"');
    expect(drops).toContain('DROP TABLE "MYAPP"."prisma_migrations"');
    expect(drops.join('\n')).not.toContain('MyOwnTable');
    expect(drops.join('\n')).not.toContain('DROP SCHEMA "MYAPP"');
    expect(drops.join('\n')).not.toContain('DEMO_BOOKSHOP');
  });

  it('cleanup of the demo schema drops its tables and the schema, and the workspace app folder', async () => {
    const db = fakeDb({ DEMO_BOOKSHOP: ['Author', 'Book'], DEMO_SAMPLE: ['EMPLOYEE'] });
    const { exec } = fakeExec();
    const runner = makeRunner(exec, { openDb: db.openDb });
    await runner.run('connect');
    await runner.run('install');
    expect(existsSync(join(workspace, 'app'))).toBe(true);
    await runner.cleanup();
    const drops = db.sql.filter((s) => s.startsWith('DROP'));
    expect(drops).toContain('DROP TABLE "DEMO_BOOKSHOP"."Author"');
    expect(drops).toContain('DROP SCHEMA "DEMO_BOOKSHOP" RESTRICT');
    expect(drops).toContain('DROP TABLE "DEMO_SAMPLE"."EMPLOYEE"');
    expect(drops).toContain('DROP SCHEMA "DEMO_SAMPLE" RESTRICT');
    expect(existsSync(join(workspace, 'app'))).toBe(false);
    expect(runner.status().install).toBe('idle');
  });
});
