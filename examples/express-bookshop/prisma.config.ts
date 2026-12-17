import 'dotenv/config';
import { definePrismaConfig } from 'prisma/config';
import { defineConfig as ormConfig } from 'prisma-ibm-db2/config';

export default definePrismaConfig({
  orm: ormConfig({
    // CONTRACT=v2 points the tools at the contract with book ratings.
    contract:
      process.env['CONTRACT'] === 'v2' ? './src/prisma/contract-v2.prisma' : './src/prisma/contract.prisma',
    db: { connection: process.env['DATABASE_URL'] ?? '' },
  }),
});
