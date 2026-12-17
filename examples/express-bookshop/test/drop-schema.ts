import { createRequire } from 'node:module';

/** Drops every table, the packages and the schema named in a test's connection string. */
export function dropSchema(url: string, schema: string): void {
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
    const fks = run('SELECT TABNAME, CONSTNAME FROM SYSCAT.REFERENCES WHERE TABSCHEMA = ?', [schema]);
    for (const fk of fks) {
      run(`ALTER TABLE "${schema}"."${fk['TABNAME']}" DROP CONSTRAINT "${fk['CONSTNAME']}"`);
    }
    const tables = run("SELECT TABNAME FROM SYSCAT.TABLES WHERE TABSCHEMA = ? AND TYPE = 'T'", [schema]);
    for (const t of tables) run(`DROP TABLE "${schema}"."${t['TABNAME']}"`);
    for (const p of run('SELECT PKGNAME FROM SYSCAT.PACKAGES WHERE PKGSCHEMA = ?', [schema])) {
      try {
        run(`DROP PACKAGE "${schema}"."${p['PKGNAME']}"`);
      } catch (error) {
        if (!String(error).includes('SQL0805N')) throw error;
      }
    }
    if (run('SELECT 1 FROM SYSCAT.SCHEMATA WHERE SCHEMANAME = ?', [schema]).length > 0) {
      run(`DROP SCHEMA "${schema}" RESTRICT`);
    }
  } finally {
    conn.closeSync();
  }
}
