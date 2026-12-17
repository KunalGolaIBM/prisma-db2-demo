#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5e0de87c199ed39a5af14d1e027c7182db4ca526aaf8072bb54ee59399ad3f2b/contract';
import endContract from '../../snapshots/5e0de87c199ed39a5af14d1e027c7182db4ca526aaf8072bb54ee59399ad3f2b/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  primaryKey,
  sql,
  unique,
} from 'prisma-ibm-db2/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        table: 'Author',
        columns: [
          col('id', 'INTEGER', {
            notNull: true,
            default: fn(sql`autoincrement()`),
            codecRef: { codecId: 'db2/integer@1' },
          }),
          col('name', 'VARCHAR(191)', {
            notNull: true,
            codecRef: { codecId: 'db2/varchar@1', typeParams: { length: 191 } },
          }),
        ],
        constraints: [primaryKey(['id']), unique(['name'], { name: 'Author_name_key' })],
      }),
      this.createTable({
        table: 'Book',
        columns: [
          col('authorId', 'INTEGER', { notNull: true, codecRef: { codecId: 'db2/integer@1' } }),
          col('id', 'INTEGER', {
            notNull: true,
            default: fn(sql`autoincrement()`),
            codecRef: { codecId: 'db2/integer@1' },
          }),
          col('isbn', 'VARCHAR(191)', {
            notNull: true,
            codecRef: { codecId: 'db2/varchar@1', typeParams: { length: 191 } },
          }),
          col('priceCents', 'INTEGER', { notNull: true, codecRef: { codecId: 'db2/integer@1' } }),
          col('stock', 'INTEGER', { notNull: true, codecRef: { codecId: 'db2/integer@1' } }),
          col('title', 'VARCHAR(191)', {
            notNull: true,
            codecRef: { codecId: 'db2/varchar@1', typeParams: { length: 191 } },
          }),
        ],
        constraints: [primaryKey(['id']), unique(['isbn'], { name: 'Book_isbn_key' })],
      }),
      this.createTable({
        table: 'Customer',
        columns: [
          col('email', 'VARCHAR(191)', {
            notNull: true,
            codecRef: { codecId: 'db2/varchar@1', typeParams: { length: 191 } },
          }),
          col('id', 'INTEGER', {
            notNull: true,
            default: fn(sql`autoincrement()`),
            codecRef: { codecId: 'db2/integer@1' },
          }),
          col('name', 'VARCHAR(191)', {
            notNull: true,
            codecRef: { codecId: 'db2/varchar@1', typeParams: { length: 191 } },
          }),
        ],
        constraints: [primaryKey(['id']), unique(['email'], { name: 'Customer_email_key' })],
      }),
      this.createTable({
        table: 'Order',
        columns: [
          col('createdAt', 'TIMESTAMP(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'db2/datetime@1' },
          }),
          col('customerId', 'INTEGER', { notNull: true, codecRef: { codecId: 'db2/integer@1' } }),
          col('id', 'INTEGER', {
            notNull: true,
            default: fn(sql`autoincrement()`),
            codecRef: { codecId: 'db2/integer@1' },
          }),
          col('totalCents', 'INTEGER', { notNull: true, codecRef: { codecId: 'db2/integer@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        table: 'OrderLine',
        columns: [
          col('bookId', 'INTEGER', { notNull: true, codecRef: { codecId: 'db2/integer@1' } }),
          col('id', 'INTEGER', {
            notNull: true,
            default: fn(sql`autoincrement()`),
            codecRef: { codecId: 'db2/integer@1' },
          }),
          col('orderId', 'INTEGER', { notNull: true, codecRef: { codecId: 'db2/integer@1' } }),
          col('priceCents', 'INTEGER', { notNull: true, codecRef: { codecId: 'db2/integer@1' } }),
          col('quantity', 'INTEGER', { notNull: true, codecRef: { codecId: 'db2/integer@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        table: 'Book',
        index: 'Book_authorId_idx_e47547ed',
        columns: ['authorId'],
      }),
      this.createIndex({
        table: 'Order',
        index: 'Order_customerId_idx_b2a8a46c',
        columns: ['customerId'],
      }),
      this.createIndex({
        table: 'OrderLine',
        index: 'OrderLine_bookId_idx_3eec38a3',
        columns: ['bookId'],
      }),
      this.createIndex({
        table: 'OrderLine',
        index: 'OrderLine_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.addForeignKey({
        table: 'Book',
        name: 'Book_authorId_fkey',
        columns: ['authorId'],
        refTable: 'Author',
        refColumns: ['id'],
      }),
      this.addForeignKey({
        table: 'Order',
        name: 'Order_customerId_fkey',
        columns: ['customerId'],
        refTable: 'Customer',
        refColumns: ['id'],
      }),
      this.addForeignKey({
        table: 'OrderLine',
        name: 'OrderLine_bookId_fkey',
        columns: ['bookId'],
        refTable: 'Book',
        refColumns: ['id'],
      }),
      this.addForeignKey({
        table: 'OrderLine',
        name: 'OrderLine_orderId_fkey',
        columns: ['orderId'],
        refTable: 'Order',
        refColumns: ['id'],
        onDelete: 'cascade',
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
