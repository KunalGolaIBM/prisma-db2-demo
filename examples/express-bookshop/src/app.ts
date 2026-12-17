import { randomUUID } from 'node:crypto';
import express from 'express';
import { requestScope, type ActivityBus } from './activity.ts';
import { InvalidOrderError, OutOfStockError, placeOrder } from './orders.ts';
import type { Db } from './prisma/db.ts';

/** The bookshop's JSON API under /api. */
export function createApp({ db, bus }: { db: Db; bus: ActivityBus }): express.Express {
  const app = express();
  const api = express.Router();
  app.use(express.json());

  // Live feed of backend activity. It is not itself reported.
  api.get('/activity', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.flushHeaders();
    const send = (e: unknown) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    for (const e of bus.recent(50)) send(e);
    const stop = bus.subscribe(send);
    req.on('close', stop);
  });

  // Every other request: give it an id and report what the browser asked and how it ended.
  api.use((req, res, next) => {
    const requestId = randomUUID();
    requestScope.run({ requestId }, () => {
      bus.emit({ requestId, kind: 'request', title: `Browser asked: ${req.method} ${req.path}` });
      res.on('finish', () => {
        if (res.statusCode < 400) {
          bus.emit({ requestId, kind: 'result', title: `Answered ${res.statusCode}` });
        }
      });
      next();
    });
  });

  api.get('/books', async (_req, res) => {
    const books = await db.orm.Book.include('author')
      .orderBy((b) => b.title.asc())
      .all();
    res.json({
      books: books.map((b) => ({
        id: b.id,
        title: b.title,
        author: b.author?.name ?? '',
        priceCents: b.priceCents,
        stock: b.stock,
        ...('rating' in b ? { rating: b['rating'] } : {}),
      })),
    });
  });

  api.post('/orders', async (req, res) => {
    const requestId = requestScope.getStore()?.requestId;
    const input = req.body as Parameters<typeof placeOrder>[1];
    bus.emit({
      ...(requestId ? { requestId } : {}),
      kind: 'prisma',
      title: 'Prisma call',
      detail: `db.orm.Order.create({ customer: "${input?.customerEmail}", lines: ${input?.lines?.length ?? 0} })`,
    });
    try {
      res.status(201).json(await placeOrder(db, input ?? { customerEmail: '', lines: [] }));
    } catch (error) {
      if (error instanceof OutOfStockError) {
        bus.emit({
          ...(requestId ? { requestId } : {}),
          kind: 'rollback',
          title: 'Not enough stock: the whole order was rolled back',
          detail: `Book ${error.bookId} has ${error.available} left`,
        });
        res.status(409).json({ error: 'out_of_stock', bookId: error.bookId, available: error.available });
      } else if (error instanceof InvalidOrderError) {
        bus.emit({ ...(requestId ? { requestId } : {}), kind: 'error', title: error.message });
        res.status(400).json({ error: 'invalid_order', message: error.message });
      } else {
        throw error;
      }
    }
  });

  api.get('/report/sales', async (_req, res) => {
    const totals = await db.orm.Order.aggregate((agg) => ({ orders: agg.count(), revenue: agg.sum('totalCents') }));
    const lines = await db.orm.OrderLine.select('bookId', 'quantity').all();
    const sold = new Map<number, number>();
    for (const l of lines) sold.set(l.bookId, (sold.get(l.bookId) ?? 0) + l.quantity);
    const top = [...sold.entries()].sort((a, b) => b[1] - a[1])[0];
    const topBook = top ? ((await db.orm.Book.where({ id: top[0] }).first())?.title ?? null) : null;
    res.json({
      orders: Number(totals.orders),
      copiesSold: [...sold.values()].reduce((a, b) => a + b, 0),
      revenueCents: Number(totals.revenue ?? 0),
      topBook,
    });
  });

  // Anything unexpected becomes a plain 500 and an error event.
  api.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = error instanceof Error ? error.message : String(error);
    bus.emit({ requestId: requestScope.getStore()?.requestId as string, kind: 'error', title: message });
    res.status(500).json({ error: 'server_error', message });
  });

  app.use('/api', api);
  return app;
}
