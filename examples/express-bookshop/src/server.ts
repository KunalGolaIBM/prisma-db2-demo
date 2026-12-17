import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { transformSync } from 'esbuild';
import { ActivityBus, activityMiddleware } from './activity.ts';
import { createApp } from './app.ts';
import { createDb } from './prisma/db.ts';

const publicDir = join(import.meta.dirname, '..', 'public');

// shop.ts is turned into browser JavaScript once, when the server starts.
const shopScript = transformSync(readFileSync(join(publicDir, 'shop.ts'), 'utf8'), {
  loader: 'ts',
  format: 'esm',
}).code;

const bus = new ActivityBus();
const db = createDb(process.env['DATABASE_URL'] ?? '', { middleware: [activityMiddleware(bus)] });
const app = createApp({ db, bus });

app.get('/shop.js', (_req, res) => {
  res.type('js').send(shopScript);
});
app.use(express.static(publicDir, { index: 'index.html' }));

const port = Number(process.env['PORT'] ?? 8096);
const server = app.listen(port, '127.0.0.1', () => {
  console.log(`Db2 Books is open at http://127.0.0.1:${port}`);
});

process.on('SIGTERM', () => {
  server.close();
  void db.close().then(() => process.exit(0));
});
