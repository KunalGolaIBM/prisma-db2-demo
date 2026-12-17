import { createRequire } from 'node:module';
import { BOOKSHOP_SCHEMA, LOCAL_DB_HOST } from './config.ts';

export interface ConnectForm {
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
  dbOnThisComputer: boolean;
  schema?: string;
}

export interface Db2Connection {
  /** The full db2:// URL, with the password. Kept in memory only. */
  url: string;
  /** The same URL with the password hidden. */
  displayUrl: string;
  serverVersion: string;
  schema: string;
  canCreateSchema: boolean;
}

export type ConnectErrorCode =
  | 'missing_field'
  | 'unreachable'
  | 'private_address'
  | 'login_failed'
  | 'too_old'
  | 'no_schema_rights';

export class ConnectError extends Error {
  readonly code: ConnectErrorCode;
  constructor(code: ConnectErrorCode, message: string) {
    super(message);
    this.name = 'ConnectError';
    this.code = code;
  }
}

/** A small Db2 session: one connection, plain rows back. */
export interface Db2Session {
  query(sql: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  close(): Promise<void>;
}

const FIELD_NAMES: [keyof ConnectForm, string][] = [
  ['host', 'host'],
  ['port', 'port'],
  ['database', 'database name'],
  ['user', 'user name'],
  ['password', 'password'],
];

/** Builds the db2:// URL for a form. */
export function toDb2Url(form: ConnectForm): string {
  for (const [key, label] of FIELD_NAMES) {
    if (key === 'host' && form.dbOnThisComputer) continue;
    if (String(form[key]).trim() === '') {
      throw new ConnectError('missing_field', `Please fill in the ${label}.`);
    }
  }
  const host = form.dbOnThisComputer ? LOCAL_DB_HOST : form.host.trim();
  const schema = form.schema?.trim() || BOOKSHOP_SCHEMA;
  return (
    `db2://${encodeURIComponent(form.user.trim())}:${encodeURIComponent(form.password)}` +
    `@${host}:${form.port.trim()}/${form.database.trim()}?CurrentSchema=${encodeURIComponent(schema)}`
  );
}

type Opener = (url: string) => Promise<Db2Session>;

/** Opens a Db2 session from a db2:// URL. The keyword string ibm_db needs is built here and nowhere else. */
export const openDb2: Opener = async (url) => {
  const u = new URL(url);
  const keywords =
    `DATABASE=${u.pathname.slice(1)};HOSTNAME=${u.hostname};PORT=${u.port};PROTOCOL=TCPIP;` +
    `UID=${decodeURIComponent(u.username)};PWD=${decodeURIComponent(u.password)};CONNECTTIMEOUT=15`;
  const ibmdb = createRequire(import.meta.url)('ibm_db');
  const conn = await new Promise<any>((resolve, reject) => {
    ibmdb.open(keywords, (err: Error | null, c: unknown) => (err ? reject(err) : resolve(c)));
  });
  return {
    query: (sql, params = []) =>
      new Promise((resolve, reject) => {
        conn.query(sql, params, (err: Error | null, rows: Record<string, unknown>[]) =>
          err ? reject(err) : resolve(Array.isArray(rows) ? rows : []),
        );
      }),
    close: () => new Promise<void>((resolve) => conn.close(() => resolve())),
  };
};

function isPrivateAddress(host: string): boolean {
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Checks the form against a real Db2: login, version 12.1 or later, and the right to create a schema. */
export async function connect(form: ConnectForm, options: { open?: Opener } = {}): Promise<Db2Connection> {
  const url = toDb2Url(form);
  const u = new URL(url);
  const open = options.open ?? openDb2;

  let session: Db2Session;
  try {
    session = await open(url);
  } catch (error) {
    const text = String((error as Error)?.message ?? error);
    if (/SQL30082N/.test(text)) {
      throw new ConnectError(
        'login_failed',
        'Db2 did not accept that user name and password. Check both, and that the user may connect to this database.',
      );
    }
    if (!form.dbOnThisComputer && isPrivateAddress(u.hostname)) {
      throw new ConnectError(
        'private_address',
        `${u.hostname} looks like a private address inside a container, which this computer cannot reach. ` +
          'If Db2 runs in Docker or Podman on this computer, tick "My Db2 is running in Docker or Podman on this computer" and enter the published port.',
      );
    }
    throw new ConnectError(
      'unreachable',
      `Could not reach Db2 at ${u.hostname}:${u.port}. Check the host, the port and the database name, and that Db2 is running.`,
    );
  }

  try {
    const rows = await session.query('SELECT SERVICE_LEVEL FROM SYSIBMADM.ENV_INST_INFO');
    const level = String(rows[0]?.['SERVICE_LEVEL'] ?? '');
    const m = /v(\d+)\.(\d+)[\d.]*/i.exec(level);
    if (!m) throw new ConnectError('unreachable', 'Connected, but could not tell which Db2 version this is.');
    const [major, minor] = [Number(m[1]), Number(m[2])];
    if (major < 12 || (major === 12 && minor < 1)) {
      throw new ConnectError(
        'too_old',
        `This Db2 is version ${major}.${minor}. The demo needs Db2 12.1 or later.`,
      );
    }

    const canCreateSchema = await probeCreateSchema(session);
    const schema = form.schema?.trim() || BOOKSHOP_SCHEMA;
    if (!canCreateSchema && !form.schema?.trim()) {
      throw new ConnectError(
        'no_schema_rights',
        'This user cannot create a schema. Type the name of an existing, empty schema you may use.',
      );
    }
    return {
      url,
      displayUrl: `db2://${u.username}:****@${u.host}${u.pathname}${u.search}`,
      serverVersion: /v([\d.]+)/i.exec(level)![1]!,
      schema,
      canCreateSchema,
    };
  } finally {
    await session.close();
  }
}

/** Tries to create and drop a throw-away schema. */
async function probeCreateSchema(session: Db2Session): Promise<boolean> {
  try {
    await session.query('CREATE SCHEMA DEMO_PROBE');
  } catch (error) {
    return /SQL0601N/.test(String(error)); // already there: we may create schemas
  }
  await session.query('DROP SCHEMA DEMO_PROBE RESTRICT').catch(() => {});
  return true;
}
