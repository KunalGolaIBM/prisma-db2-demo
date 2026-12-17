import { describe, expect, it } from 'vitest';
import { connect, ConnectError, toDb2Url, type ConnectForm, type Db2Session } from '../src/connection.ts';
import { redact } from '../src/redact.ts';

const form: ConnectForm = {
  host: 'db.example.com',
  port: '50000',
  database: 'TESTDB',
  user: 'db2inst1',
  password: 's3cret',
  dbOnThisComputer: false,
};

/** A fake Db2 session: answers the version query and the schema probe. */
function fakeSession(serviceLevel: string, canCreate = true): Db2Session {
  return {
    async query(sql) {
      if (sql.includes('ENV_INST_INFO')) return [{ SERVICE_LEVEL: serviceLevel }];
      if (sql.startsWith('CREATE SCHEMA') && !canCreate) throw new Error('SQL0552N not authorized');
      return [];
    },
    async close() {},
  };
}

async function failure(promise: Promise<unknown>): Promise<ConnectError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ConnectError);
    return error as ConnectError;
  }
  throw new Error('expected connect to fail');
}

describe('toDb2Url', () => {
  it('encodes special characters and sets the default schema', () => {
    const url = toDb2Url({ ...form, user: 'a@b', password: 'p:w/d#?%' });
    expect(url).toBe('db2://a%40b:p%3Aw%2Fd%23%3F%25@db.example.com:50000/TESTDB?CurrentSchema=DEMO_BOOKSHOP');
    const parsed = new URL(url);
    expect(decodeURIComponent(parsed.password)).toBe('p:w/d#?%');
  });

  it('uses a named schema when given', () => {
    expect(toDb2Url({ ...form, schema: 'MYAPP' })).toContain('CurrentSchema=MYAPP');
  });

  it('uses host.docker.internal for Db2 on this computer', () => {
    expect(toDb2Url({ ...form, host: 'ignored', dbOnThisComputer: true })).toContain('@host.docker.internal:50000/');
  });

  it('refuses an empty field', () => {
    expect(() => toDb2Url({ ...form, host: ' ' })).toThrowError(ConnectError);
    try {
      toDb2Url({ ...form, password: '' });
    } catch (error) {
      expect((error as ConnectError).code).toBe('missing_field');
      expect((error as ConnectError).message).toMatch(/password/i);
    }
  });
});

describe('connect', () => {
  it('returns the connection with a display URL that hides the password', async () => {
    const conn = await connect(form, { open: async () => fakeSession('DB2 v12.1.0.0') });
    expect(conn.serverVersion).toBe('12.1.0.0');
    expect(conn.schema).toBe('DEMO_BOOKSHOP');
    expect(conn.canCreateSchema).toBe(true);
    expect(conn.url).toContain('s3cret');
    expect(conn.displayUrl).toBe('db2://db2inst1:****@db.example.com:50000/TESTDB?CurrentSchema=DEMO_BOOKSHOP');
  });

  it('reports an empty host as missing_field', async () => {
    const error = await failure(connect({ ...form, host: '' }, { open: async () => fakeSession('DB2 v12.1.0.0') }));
    expect(error.code).toBe('missing_field');
  });

  it('refuses Db2 older than 12.1 and names both versions', async () => {
    const error = await failure(connect(form, { open: async () => fakeSession('DB2 v11.5.9.0') }));
    expect(error.code).toBe('too_old');
    expect(error.message).toContain('11.5');
    expect(error.message).toContain('12.1');
  });

  it('points a refused private container address to the local-Db2 box', async () => {
    const open = async () => {
      throw new Error('[IBM][CLI Driver] SQL30081N A communication error has been detected. 10.88.0.6');
    };
    const error = await failure(connect({ ...form, host: '10.88.0.6' }, { open }));
    expect(error.code).toBe('private_address');
    expect(error.message).toMatch(/Docker or Podman on this computer/i);
    expect(error.message).not.toContain('s3cret');
  });

  it('calls an ordinary refused connection unreachable', async () => {
    const open = async () => {
      throw new Error('SQL30081N communication error');
    };
    const error = await failure(connect(form, { open }));
    expect(error.code).toBe('unreachable');
  });

  it('maps a bad login to login_failed without echoing the password', async () => {
    const open = async () => {
      throw new Error('SQL30082N Security processing failed with reason "24" (USERNAME AND/OR PASSWORD INVALID) PWD=s3cret');
    };
    const error = await failure(connect(form, { open }));
    expect(error.code).toBe('login_failed');
    expect(error.message).not.toContain('s3cret');
  });

  it('asks for a named schema when the user cannot create one', async () => {
    const error = await failure(connect(form, { open: async () => fakeSession('DB2 v12.1.0.0', false) }));
    expect(error.code).toBe('no_schema_rights');
    const named = await connect({ ...form, schema: 'MYAPP' }, { open: async () => fakeSession('DB2 v12.1.0.0', false) });
    expect(named.canCreateSchema).toBe(false);
    expect(named.schema).toBe('MYAPP');
  });
});

describe('redact', () => {
  it('removes secrets, PWD= values and URL passwords', () => {
    const out = redact('x PWD=s3cret;HOST=a db2://u:s3cret@h:1/D and s3cret again', ['s3cret']);
    expect(out).not.toContain('s3cret');
    expect(out).toContain('PWD=****');
    expect(out).toContain('db2://u:****@h:1/D');
  });

  it('removes a password that was URL-encoded', () => {
    expect(redact('db2://u:p%40ss@h', ['p@ss'])).not.toContain('p%40ss');
  });

  it('ignores empty secrets', () => {
    expect(redact('hello', [''])).toBe('hello');
  });
});
