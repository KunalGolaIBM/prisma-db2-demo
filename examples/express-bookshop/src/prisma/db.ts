import db2, { contractFromJson } from 'prisma-ibm-db2/runtime';
import type { SqlMiddleware } from '@prisma/orm-family-sql/runtime';
import type { Contract } from './contract.d.ts';
import contractJson from './contract.json' with { type: 'json' };

export const contract = contractFromJson<Contract>(contractJson);

/** The bookshop's Prisma client for one Db2 connection string. */
export function createDb(url: string, options: { middleware?: SqlMiddleware[] } = {}) {
  return db2({
    contract,
    connectionString: url,
    ...(options.middleware ? { middleware: options.middleware } : {}),
  });
}

export type Db = ReturnType<typeof createDb>;
