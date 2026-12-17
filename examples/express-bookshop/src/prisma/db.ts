import db2, { contractFromJson } from 'prisma-ibm-db2/runtime';
import type { SqlMiddleware } from '@prisma/orm-family-sql/runtime';
import type { Contract } from './contract.d.ts';

// CONTRACT=v2 runs the bookshop on the contract with book ratings (run `CONTRACT=v2 npm run emit` first).
const file = process.env['CONTRACT'] === 'v2' ? './contract-v2.json' : './contract.json';
const { default: contractJson } = await import(file, { with: { type: 'json' } });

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
