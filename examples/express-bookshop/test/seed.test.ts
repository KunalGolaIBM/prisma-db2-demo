import { describe, expect, it } from 'vitest';
import type { Db } from '../src/prisma/db.ts';
import { bookHasRating, seed } from '../src/seed.ts';

/** A fake client that records what seed() asks for. */
function fakeDb() {
  const updates: { where: unknown; data: unknown }[] = [];
  let id = 0;
  const upsert = async () => ({ id: ++id });
  const orm = {
    Author: { upsert },
    Customer: { upsert },
    Book: {
      upsert,
      where: (where: unknown) => ({
        updateAndCount: async (data: unknown) => {
          updates.push({ where, data });
          return 1;
        },
      }),
    },
  };
  return { db: { orm } as unknown as Db, updates };
}

describe('seed ratings', () => {
  it('finds the rating column in a contract', () => {
    const contract = (fields: object) => ({ domain: { namespaces: { __unbound__: { models: { Book: { fields } } } } } });
    expect(bookHasRating(contract({ id: {}, rating: {} }))).toBe(true);
    expect(bookHasRating(contract({ id: {} }))).toBe(false);
  });

  it('gives every book a rating from 3 to 5 when the contract has the column', async () => {
    const { db, updates } = fakeDb();
    await seed(db, true);
    expect(updates).toHaveLength(6);
    for (const { data } of updates) {
      const rating = (data as { rating: number }).rating;
      expect(rating).toBeGreaterThanOrEqual(3);
      expect(rating).toBeLessThanOrEqual(5);
    }
  });

  it('sets no rating when the contract has none', async () => {
    const { db, updates } = fakeDb();
    await seed(db, false);
    expect(updates).toHaveLength(0);
  });
});
