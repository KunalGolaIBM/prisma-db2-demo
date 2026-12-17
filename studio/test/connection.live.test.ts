import { describe, expect, it } from 'vitest';
import { connect, ConnectError, type ConnectForm } from '../src/connection.ts';

const base = process.env['DEMO_DB2_URL'];

function formFromUrl(url: string, password?: string): ConnectForm {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port,
    database: u.pathname.slice(1),
    user: decodeURIComponent(u.username),
    password: password ?? decodeURIComponent(u.password),
    dbOnThisComputer: false,
  };
}

describe.skipIf(!base)('connect (live)', () => {
  it('connects and reports Db2 12.1 or later', async () => {
    const conn = await connect(formFromUrl(base!));
    expect(conn.serverVersion).toMatch(/^12\.\d+/);
    expect(conn.canCreateSchema).toBe(true);
    expect(conn.displayUrl).not.toContain(new URL(base!).password);
  }, 60_000);

  it('a wrong password gives login_failed and never shows the password', async () => {
    const wrong = 'Wr0ng-Pa55-w0rd';
    const error = await connect(formFromUrl(base!, wrong)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConnectError);
    expect((error as ConnectError).code).toBe('login_failed');
    expect((error as ConnectError).message).not.toContain(wrong);
    expect(String((error as ConnectError).stack)).not.toContain(wrong);
  }, 60_000);

  it('an unused local port gives unreachable', async () => {
    const error = await connect({ ...formFromUrl(base!), port: '59999' }).catch((e: unknown) => e);
    expect((error as ConnectError).code).toBe('unreachable');
  }, 60_000);
});
