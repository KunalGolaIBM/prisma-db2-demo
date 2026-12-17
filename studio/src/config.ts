/** Where the studio and the bookshop listen, and which Db2 schemas the demo may touch. */
export const STUDIO_PORT = 8095;
export const SHOP_PORT = 8096;
/** The address the studio listens on unless told otherwise. */
export const LISTEN_HOST = '127.0.0.1';

/**
 * The address to listen on. Only 127.0.0.1 (default) or 0.0.0.0 are allowed. The container sets 0.0.0.0 through
 * LISTEN_HOST, which is safe only because its port is published to 127.0.0.1 on the host.
 */
export function listenHost(env: Record<string, string | undefined> = process.env): string {
  const host = env['LISTEN_HOST'] || LISTEN_HOST;
  if (host !== '127.0.0.1' && host !== '0.0.0.0') throw new Error('LISTEN_HOST must be 127.0.0.1 or 0.0.0.0.');
  return host;
}

export const BOOKSHOP_SCHEMA = 'DEMO_BOOKSHOP';
export const SAMPLE_SCHEMA = 'DEMO_SAMPLE';

/** The host name a container uses to reach a Db2 running on the same computer. */
export const LOCAL_DB_HOST = 'host.docker.internal';

/** Where the prisma-ibm-db2 package comes from; recordings store this. */
export const PACKAGE_SOURCE: 'tarball' | 'npm' = 'tarball';
