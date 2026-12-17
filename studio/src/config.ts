/** Where the studio and the bookshop listen, and which Db2 schemas the demo may touch. */
export const STUDIO_PORT = 8095;
export const SHOP_PORT = 8096;
export const LISTEN_HOST = '127.0.0.1';

export const BOOKSHOP_SCHEMA = 'DEMO_BOOKSHOP';
export const SAMPLE_SCHEMA = 'DEMO_SAMPLE';

/** The host name a container uses to reach a Db2 running on the same computer. */
export const LOCAL_DB_HOST = 'host.docker.internal';

/** Where the prisma-ibm-db2 package comes from; recordings store this. */
export const PACKAGE_SOURCE: 'tarball' | 'npm' = 'tarball';
