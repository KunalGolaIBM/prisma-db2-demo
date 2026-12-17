import type { Db } from './prisma/db.ts';

export interface OrderInput {
  customerEmail: string;
  lines: { bookId: number; quantity: number }[];
}

/** Not enough copies of one book. */
export class OutOfStockError extends Error {
  readonly bookId: number;
  readonly available: number;

  constructor(bookId: number, available: number) {
    super(`Only ${available} copies of book ${bookId} left`);
    this.name = 'OutOfStockError';
    this.bookId = bookId;
    this.available = available;
  }
}

/** The order itself is wrong: no lines, a bad quantity, an unknown book or customer. */
export class InvalidOrderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidOrderError';
  }
}

/**
 * Places an order in one transaction. Each book's stock is lowered only if enough is left,
 * by an UPDATE that matches only the stock just read, so two orders for the last copy cannot
 * both succeed. If any line fails, nothing is saved.
 */
export async function placeOrder(
  db: Db,
  input: OrderInput,
): Promise<{ orderId: number; totalCents: number }> {
  if (input.lines.length === 0) throw new InvalidOrderError('The order has no books.');
  for (const line of input.lines) {
    if (!Number.isInteger(line.bookId) || !Number.isInteger(line.quantity) || line.quantity < 1) {
      throw new InvalidOrderError('Each line needs a book and a quantity of at least 1.');
    }
  }

  return db.transaction(async (tx) => {
    const customer = await tx.orm.Customer.where({ email: input.customerEmail }).first();
    if (!customer) throw new InvalidOrderError(`No customer with email ${input.customerEmail}.`);

    let totalCents = 0;
    const priced: { bookId: number; quantity: number; priceCents: number }[] = [];
    for (const { bookId, quantity } of input.lines) {
      // Guarded update: UPDATE "Book" SET stock = new WHERE id = ? AND stock = <the stock just read>.
      // If another order changed the stock first, no row matches; read again and retry.
      let book = await tx.orm.Book.where({ id: bookId }).first();
      for (let attempt = 0; ; attempt++) {
        if (!book) throw new InvalidOrderError(`No book with id ${bookId}.`);
        if (book.stock < quantity || attempt === 5) throw new OutOfStockError(bookId, book.stock);
        const changed = await tx.orm.Book.where({ id: bookId, stock: book.stock }).updateAndCount({
          stock: book.stock - quantity,
        });
        if (changed === 1) break;
        book = await tx.orm.Book.where({ id: bookId }).first();
      }
      priced.push({ bookId, quantity, priceCents: book.priceCents });
      totalCents += book.priceCents * quantity;
    }

    const created = await tx.orm.Order.create({ customerId: customer.id, totalCents });
    for (const line of priced) await tx.orm.OrderLine.create({ orderId: created.id, ...line });
    return { orderId: created.id, totalCents };
  });
}
