import { contract, createDb, type Db } from './prisma/db.ts';

const authors = ['Mira Okafor', 'Jonas Lindqvist', 'Priya Raman'];

const books = [
  { isbn: '9780000000011', title: 'The Quiet Harbour', priceCents: 1299, stock: 12, author: 0, rating: 5 },
  { isbn: '9780000000028', title: 'Maps of Nowhere', priceCents: 1850, stock: 8, author: 0, rating: 4 },
  { isbn: '9780000000035', title: 'Winter Ledger', priceCents: 999, stock: 20, author: 1, rating: 3 },
  { isbn: '9780000000042', title: 'A Field Guide to Clouds', priceCents: 2200, stock: 5, author: 1, rating: 4 },
  { isbn: '9780000000059', title: 'Salt and Signal', priceCents: 1575, stock: 10, author: 2, rating: 5 },
  { isbn: '9780000000066', title: 'The Last Copy', priceCents: 1999, stock: 1, author: 2, rating: 3 },
];

/** True when the contract's Book model has a rating field (the contract of step 10). */
export function bookHasRating(c: unknown): boolean {
  const models = (c as { domain?: { namespaces?: Record<string, { models?: Record<string, { fields?: object }> }> } }).domain
    ?.namespaces;
  return Object.values(models ?? {}).some((ns) => ns.models?.['Book']?.fields && 'rating' in ns.models['Book'].fields);
}

const customers = [
  { email: 'ada@example.com', name: 'Ada Reyes' },
  { email: 'grace@example.com', name: 'Grace Tan' },
];

/** Fills the bookshop with sample data. Running it again restores the same rows. With the rating column, it also rates each book 3 to 5. */
export async function seed(db: Db, withRatings = bookHasRating(contract)): Promise<{ authors: number; books: number; customers: number }> {
  const authorIds: number[] = [];
  for (const name of authors) {
    const row = await db.orm.Author.upsert({ create: { name }, update: {}, conflictOn: { name } });
    authorIds.push(row.id);
  }
  for (const { author, rating, ...book } of books) {
    const authorId = authorIds[author]!;
    await db.orm.Book.upsert({
      create: { ...book, authorId },
      update: { title: book.title, priceCents: book.priceCents, stock: book.stock, authorId },
      conflictOn: { isbn: book.isbn },
    });
    // After the rating column is added (step 10), every book gets stars.
    if (withRatings) await db.orm.Book.where({ isbn: book.isbn }).updateAndCount({ rating } as never);
  }
  for (const customer of customers) {
    await db.orm.Customer.upsert({
      create: customer,
      update: { name: customer.name },
      conflictOn: { email: customer.email },
    });
  }
  return { authors: authors.length, books: books.length, customers: customers.length };
}

// `npm run seed` seeds the database named by DATABASE_URL.
if (import.meta.main) {
  const db = createDb(process.env['DATABASE_URL'] ?? '');
  console.log(await seed(db));
  await db.close();
}
