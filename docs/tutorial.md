# Build it yourself

This is the demo's story as a tutorial for a developer. You start with an empty folder and end with a small Express.js bookshop on IBM Db2, using Prisma ORM 8. It follows the same 12 steps as the demo studio. The finished project is [`examples/express-bookshop`](../examples/express-bookshop).

**Where the package comes from.** `prisma-ibm-db2` is the package that teaches Prisma to use Db2. Once it is published, `npm install prisma-ibm-db2` fetches it from npm. Until then it comes from the release file `prisma-ibm-db2-0.1.0.tgz`. The commands below use the release file; when the package is on npm, replace `./prisma-ibm-db2-0.1.0.tgz` with `prisma-ibm-db2`.

You need: Node.js 24 or later, and a Db2 12.1 or later that your user may create tables in. Prisma ORM 8 is a release candidate, so the versions below are pinned on purpose.

## 1. Why it matters

Prisma's command line is one of the most downloaded Node.js tools, and until now a developer could not pick Db2 with it. With `prisma-ibm-db2` they can. Nothing else about their work changes: the same data model file, the same migration commands, the same typed queries.

## 2. Connect to Db2

Prisma reads one connection string. Use the `db2://` form:

```
db2://USER:PASSWORD@HOST:PORT/DATABASE?CurrentSchema=SCHEMA
```

Use this form, not `UID=...;PWD=...`: Prisma hides the password in its output for `db2://` only. Make an empty folder and keep the string in a `.env` file that you never commit:

```bash
mkdir db2-books && cd db2-books
cat > .env <<'ENV'
DATABASE_URL="db2://db2inst1:password@localhost:50000/TESTDB?CurrentSchema=DEMO_BOOKSHOP"
ENV
printf '.env\nnode_modules/\n' > .gitignore
```

Replace the user, password, host, port and database with yours. The schema `DEMO_BOOKSHOP` is created the first time Prisma creates a table in it, if your user is allowed to. Otherwise name a schema you already own.

## 3. Install

Put the release file in this folder (`prisma-ibm-db2-0.1.0.tgz`), then:

```bash
npm init -y
npm pkg set type=module
npm install ./prisma-ibm-db2-0.1.0.tgz \
  @prisma/orm-framework@8.0.0-rc.28 \
  @prisma/orm-family-sql@8.0.0-rc.28 \
  @prisma/orm-toolchain@8.0.0-rc.28 \
  ibm_db dotenv express
npm install -D prisma@8.0.0-rc.43 typescript@5.9.3 @types/node @types/express
npm ls --depth=0
```

`ibm_db` is IBM's Db2 driver for Node.js. Its install downloads IBM's client library and builds a small helper, so this step needs internet, a C++ compiler, and on Linux an x86-64 processor.

## 4. Set up

Prisma's own setup command knows Db2:

```bash
npx prisma orm init --target prisma-ibm-db2 --authoring psl --skip-install --yes
```

It writes `prisma.config.ts` and a starter data model at `src/prisma/contract.prisma`. Open `prisma.config.ts`: it points Prisma at the data model and at `DATABASE_URL`.

## 5. Describe the data

Replace `src/prisma/contract.prisma` with the bookshop's data model. Each `model` becomes a table, and each `@relation` links two of them.

```prisma
// use prisma-8

model Author {
  id    Int    @id @default(autoincrement())
  name  String @unique
  books Book[]
}

model Book {
  id         Int         @id @default(autoincrement())
  isbn       String      @unique
  title      String
  priceCents Int
  stock      Int
  author     Author      @relation(fields: [authorId], references: [id])
  authorId   Int
  lines      OrderLine[]
}

model Customer {
  id     Int     @id @default(autoincrement())
  email  String  @unique
  name   String
  orders Order[]
}

model Order {
  id         Int         @id @default(autoincrement())
  customer   Customer    @relation(fields: [customerId], references: [id])
  customerId Int
  createdAt  DateTime    @default(now())
  totalCents Int
  lines      OrderLine[]
}

model OrderLine {
  id         Int   @id @default(autoincrement())
  order      Order @relation(fields: [orderId], references: [id], onDelete: Cascade)
  orderId    Int
  book       Book  @relation(fields: [bookId], references: [id])
  bookId     Int
  quantity   Int
  priceCents Int
}
```

Keep the first line (`// use prisma-8`) exactly as `init` wrote it, if it wrote one. Now turn the data model into typed code:

```bash
npx prisma contract emit
```

This writes `contract.json` and `contract.d.ts` next to the data model. TypeScript now knows every table and column.

## 6. Create the tables

Prisma compares the data model with Db2, writes the SQL, and only then applies it:

```bash
npx prisma migration plan --name init     # writes the Db2 SQL into ./migrations; read it
npx prisma db migrate --yes               # runs it in Db2
```

Check in any Db2 tool that the five tables exist in schema `DEMO_BOOKSHOP`, plus Prisma's own `prisma_` bookkeeping tables.

## 7. The backend

Create `src/prisma/db.ts`, the one place that makes the Prisma client:

```ts
import db2, { contractFromJson } from 'prisma-ibm-db2/runtime';
import type { Contract } from './contract.d.ts';
import contractJson from './contract.json' with { type: 'json' };

export const contract = contractFromJson<Contract>(contractJson);

export function createDb(url: string) {
  return db2({ contract, connectionString: url });
}

export type Db = ReturnType<typeof createDb>;
```

Create `src/orders.ts`. Placing an order is one transaction: lower the stock only if enough is left, then save the order and its lines. If anything fails, nothing is saved.

```ts
import type { Db } from './prisma/db.ts';

export class OutOfStockError extends Error {
  readonly bookId: number;
  readonly available: number;

  constructor(bookId: number, available: number) {
    super(`Only ${available} copies of book ${bookId} left`);
    this.bookId = bookId;
    this.available = available;
  }
}

export class InvalidOrderError extends Error {}

export async function placeOrder(
  db: Db,
  input: { customerEmail: string; lines: { bookId: number; quantity: number }[] },
) {
  if (input.lines.length === 0) throw new InvalidOrderError('The order has no books.');
  return db.transaction(async (tx) => {
    const customer = await tx.orm.Customer.where({ email: input.customerEmail }).first();
    if (!customer) throw new InvalidOrderError(`No customer with email ${input.customerEmail}.`);

    let totalCents = 0;
    const priced: { bookId: number; quantity: number; priceCents: number }[] = [];
    for (const { bookId, quantity } of input.lines) {
      const book = await tx.orm.Book.where({ id: bookId }).first();
      if (!book) throw new InvalidOrderError(`No book with id ${bookId}.`);
      if (book.stock < quantity) throw new OutOfStockError(bookId, book.stock);
      // Only matches if nobody changed the stock since we read it.
      const changed = await tx.orm.Book.where({ id: bookId, stock: book.stock }).updateAndCount({
        stock: book.stock - quantity,
      });
      if (changed !== 1) throw new OutOfStockError(bookId, book.stock);
      priced.push({ bookId, quantity, priceCents: book.priceCents });
      totalCents += book.priceCents * quantity;
    }

    const order = await tx.orm.Order.create({ customerId: customer.id, totalCents });
    for (const line of priced) await tx.orm.OrderLine.create({ orderId: order.id, ...line });
    return { orderId: order.id, totalCents };
  });
}
```

Create `src/server.ts`, the Express API: list the books, place an order, and a sales report.

```ts
import 'dotenv/config';
import express from 'express';
import { createDb } from './prisma/db.ts';
import { InvalidOrderError, OutOfStockError, placeOrder } from './orders.ts';

const db = createDb(process.env['DATABASE_URL'] ?? '');
const app = express();
app.use(express.json());

app.get('/api/books', async (_req, res) => {
  const books = await db.orm.Book.include('author').orderBy((b) => b.title.asc()).all();
  res.json({
    books: books.map((b) => ({ id: b.id, title: b.title, author: b.author?.name, priceCents: b.priceCents, stock: b.stock })),
  });
});

app.post('/api/orders', async (req, res) => {
  try {
    res.status(201).json(await placeOrder(db, req.body));
  } catch (error) {
    if (error instanceof OutOfStockError) {
      res.status(409).json({ error: 'out_of_stock', bookId: error.bookId, available: error.available });
    } else if (error instanceof InvalidOrderError) {
      res.status(400).json({ error: 'invalid_order', message: error.message });
    } else {
      throw error;
    }
  }
});

app.get('/api/report/sales', async (_req, res) => {
  const totals = await db.orm.Order.aggregate((agg) => ({ orders: agg.count(), revenue: agg.sum('totalCents') }));
  res.json({ orders: Number(totals.orders), revenueCents: Number(totals.revenue ?? 0) });
});

app.listen(8096, '127.0.0.1', () => console.log('Db2 Books API: http://127.0.0.1:8096'));
```

Create `src/seed.ts` to put a few books in the shop:

```ts
import 'dotenv/config';
import { createDb } from './prisma/db.ts';

const db = createDb(process.env['DATABASE_URL'] ?? '');
const mira = await db.orm.Author.upsert({ create: { name: 'Mira Okafor' }, update: {}, conflictOn: { name: 'Mira Okafor' } });
const books = [
  { isbn: '9780000000011', title: 'The Quiet Harbour', priceCents: 1299, stock: 12 },
  { isbn: '9780000000028', title: 'Maps of Nowhere', priceCents: 1850, stock: 8 },
  { isbn: '9780000000066', title: 'The Last Copy', priceCents: 1999, stock: 1 },
];
for (const book of books) {
  await db.orm.Book.upsert({
    create: { ...book, authorId: mira.id },
    update: { title: book.title, priceCents: book.priceCents, stock: book.stock },
    conflictOn: { isbn: book.isbn },
  });
}
await db.orm.Customer.upsert({
  create: { email: 'ada@example.com', name: 'Ada Reyes' },
  update: {},
  conflictOn: { email: 'ada@example.com' },
});
await db.close();
console.log('Seeded.');
```

Add two scripts to `package.json` (`"seed": "node src/seed.ts"` and `"start": "node src/server.ts"`) and check the types (Node.js runs `.ts` files directly, so keep to plain type annotations):

```bash
npm pkg set scripts.seed="node src/seed.ts" scripts.start="node src/server.ts"
npx tsc --noEmit --allowImportingTsExtensions
```

## 8. Try the shop

```bash
npm run seed
npm start
```

In a second terminal, ask for the books and place an order:

```bash
curl -s http://127.0.0.1:8096/api/books
curl -s -X POST http://127.0.0.1:8096/api/orders -H 'content-type: application/json' \
  -d '{"customerEmail":"ada@example.com","lines":[{"bookId":1,"quantity":1}]}'
curl -s http://127.0.0.1:8096/api/report/sales
```

The order answers `201` with its id and total. The books list now shows one copy less of book 1.

## 9. Safe by default

Order more copies than exist. "The Last Copy" has one in stock, so ask for three:

```bash
curl -s -i -X POST http://127.0.0.1:8096/api/orders -H 'content-type: application/json' \
  -d '{"customerEmail":"ada@example.com","lines":[{"bookId":3,"quantity":3}]}'
curl -s http://127.0.0.1:8096/api/books
```

You get `409 out_of_stock`, and the stock of book 3 is still 1. The transaction was rolled back, so no half-finished order exists.

## 10. Change the business

Add a star rating. In `src/prisma/contract.prisma`, add one line to `Book`:

```prisma
  rating     Int?
```

Then plan, read, and apply the change. Nothing changes in Db2 until `db migrate`:

```bash
npx prisma contract emit
npx prisma migration plan --name add-rating   # read the ALTER TABLE it wrote
npx prisma db migrate --yes
```

Restart `npm start` and `GET /api/books` can now read `rating` from each book.

## 11. Already run Db2?

If you already have a Db2 database, Prisma can write the data model from it. Point `DATABASE_URL` at the schema you want to read (here a schema called `MYSCHEMA`) and run:

```bash
DATABASE_URL="db2://USER:PASSWORD@HOST:PORT/DATABASE?CurrentSchema=MYSCHEMA" \
  npx prisma contract infer --output src/prisma/inferred.prisma
```

This only reads. Open `src/prisma/inferred.prisma`: it is a data model for the tables it found.

## 12. The finished bookshop

What you built is the small core of [`examples/express-bookshop`](../examples/express-bookshop). The finished project adds:

- the shop page the demo shows (`public/`),
- a live feed of what the backend does for each request (`src/activity.ts`, a Prisma middleware that reports every statement),
- a retry on the stock check so two orders for the last copy cannot both succeed (`src/orders.ts`),
- a seed with six books and tests (`test/`).

Run the finished project from the repository root:

```bash
npm ci
cp examples/express-bookshop/.env.example examples/express-bookshop/.env   # then edit DATABASE_URL
npm run emit -w examples/express-bookshop
npm run plan -w examples/express-bookshop -- --name init
npm run migrate -w examples/express-bookshop -- --yes
npm run seed -w examples/express-bookshop
npm start -w examples/express-bookshop                                       # http://127.0.0.1:8096
```

To remove what you made, drop the five tables and Prisma's `prisma_` tables in schema `DEMO_BOOKSHOP` (or drop the schema), in any Db2 tool.
