import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STEP_IDS } from '../src/steps.ts';
import { TourSource, type TourRecording } from '../web/tour-source.ts';
import type { ActivityEvent, Content, StepOutput } from '../web/types.ts';

const dir = join(import.meta.dirname, 'fixtures', 'recordings');
const recordings = STEP_IDS.map(
  (id, i) => JSON.parse(readFileSync(join(dir, `${String(i).padStart(2, '0')}-${id}.json`), 'utf8')) as TourRecording,
);
const content = { steps: { title: 'Db2 Books', company: 'Db2 Books', steps: [], connect: { errors: {} } }, glossary: {} } as Content;

/** A source whose pauses are written down instead of waited for. */
function make() {
  const pauses: number[] = [];
  const source = new TourSource(content, recordings, async (ms) => void pauses.push(ms));
  return { source, pauses };
}
const lines = async (it: AsyncIterable<StepOutput>) => {
  const all: StepOutput[] = [];
  for await (const o of it) all.push(o);
  return all;
};
const books = { method: 'GET', path: '/api/books' };
const buyOne = { method: 'POST', path: '/api/orders', body: { customerEmail: 'ada@example.com', lines: [{ bookId: 1, quantity: 1 }] } };

describe('TourSource steps', () => {
  it('replays the recorded lines of a step in order and marks it done', async () => {
    const { source } = make();
    expect((await source.state()).statuses.install).toBe('idle');
    const got = await lines(source.runStep('install'));
    expect(got).toEqual(recordings[2]!.result.output);
    expect((await source.state()).statuses.install).toBe('done');
    expect((await source.result('install'))?.output).toEqual(got);
  });

  it('caps the whole replay at 4 seconds and keeps the proportions', async () => {
    const { source, pauses } = make();
    await lines(source.runStep('install')); // recorded over 30 s
    const total = pauses.reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(4000);
    expect(total).toBeGreaterThan(3900);
    expect(pauses[1]).toBeLessThan(pauses[2]!); // the short gap stays shorter than the long one
  });

  it('keeps the original timing when the step was short', async () => {
    const { source, pauses } = make();
    await lines(source.runStep('init')); // recorded over 0.6 s
    expect(pauses.reduce((a, b) => a + b, 0)).toBe(600);
  });

  it('says where and when it was recorded, and shows the recorded server as connected', async () => {
    const { source } = make();
    const state = await source.state();
    expect(state).toMatchObject({ mode: 'tour', connected: true, db2Version: '12.1.0.0' });
    expect(state.displayUrl).toContain('127.0.0.1:50001');
    expect(state.displayUrl).not.toMatch(/pass/);
    expect(state.statuses.connect).toBe('done');
    expect(source.banner('install')).toBe('Recorded on 17 December 2026 on Db2 12.1.0.0, package from the release file');
    await expect(source.connect({} as never)).rejects.toThrow(/Tour mode/);
  });

  it('prepare marks the earlier steps done without replaying them', async () => {
    const { source, pauses } = make();
    await source.prepare('backend');
    const { statuses } = await source.state();
    expect([statuses.install, statuses.init, statuses.model, statuses.migrate]).toEqual(['done', 'done', 'done', 'done']);
    expect(statuses.backend).toBe('idle');
    expect(pauses).toEqual([]);
  });
});

describe('TourSource shop', () => {
  it('replays the recorded exchanges exactly when the recorded click comes first', async () => {
    const { source } = make();
    const { gate } = source;
    gate.begin('shop');
    expect(gate.next()).toEqual(buyOne);
    expect(await gate.answer(books)).toMatchObject({ status: 200 });
    expect(await gate.answer(buyOne)).toEqual({ status: 201, body: { orderId: 1, totalCents: 1299 } });
    expect(await gate.answer(books)).toMatchObject({ status: 200 });
    expect(gate.next()).toBeUndefined();
  });

  it('answers any other order from the shop rules: stock goes down, the next order id follows the recording', async () => {
    const { source } = make();
    const { gate } = source;
    gate.begin('shop');
    await gate.answer(books);
    const buy = (bookId: number, quantity: number) => ({ ...buyOne, body: { customerEmail: 'ada@example.com', lines: [{ bookId, quantity }] } });
    expect(await gate.answer(buy(1, 3))).toEqual({ status: 201, body: { orderId: 1, totalCents: 3897 } });
    expect(await gate.answer(buy(1, 2))).toEqual({ status: 201, body: { orderId: 2, totalCents: 2598 } });
    const list = (await gate.answer(books)) as { body: { books: { id: number; stock: number }[] } };
    expect(list.body.books.find((b) => b.id === 1)!.stock).toBe(7);
    expect(gate.next()).toBeUndefined(); // the suggestion is gone once the visitor clicked something
  });

  it('refuses an order for more than the stock with 409 and leaves the stock unchanged', async () => {
    const { source } = make();
    const { gate } = source;
    gate.begin('shop');
    await gate.answer(books);
    const answer = await gate.answer({ ...buyOne, body: { customerEmail: 'ada@example.com', lines: [{ bookId: 6, quantity: 3 }] } });
    expect(answer).toMatchObject({ status: 409, body: { available: 1 } });
    const list = (await gate.answer(books)) as { body: { books: { id: number; stock: number }[] } };
    expect(list.body.books.find((b) => b.id === 6)!.stock).toBe(1);
  });

  it('keeps the stars of step 10 and answers nothing for a request the shop does not have', async () => {
    const { source } = make();
    const { gate } = source;
    gate.begin('change');
    const list = (await gate.answer(books)) as { body: { books: { rating?: number }[] } };
    expect(list.body.books.every((b) => typeof b.rating === 'number')).toBe(true);
    expect(await gate.answer({ method: 'GET', path: '/api/other' })).toEqual({ notRecorded: true });
    gate.begin('why'); // a step with nothing recorded
    expect(await gate.answer(books)).toEqual({ notRecorded: true });
  });

  it('starts again from the recorded stock when the shop page opens again, and keeps steps apart', async () => {
    const { source } = make();
    const { gate } = source;
    gate.begin('shop');
    await gate.answer(books);
    await gate.answer(buyOne);
    gate.begin('shop');
    const list = (await gate.answer(books)) as { body: { books: { id: number; stock: number }[] } };
    expect(list.body.books.find((b) => b.id === 1)!.stock).toBe(12);
    expect(gate.next()).toEqual(buyOne);
    gate.begin('rollback');
    await gate.answer(books);
    expect(gate.next()?.body).toMatchObject({ lines: [{ bookId: 6, quantity: 3 }] });
  });

  it('replays the recorded activity of an exact exchange, unlabelled', async () => {
    const { source } = make();
    const seen: ActivityEvent[] = [];
    source.activity((e) => seen.push(e));
    source.gate.begin('shop');
    await source.gate.answer(books);
    await source.whenReplayed();
    seen.length = 0;
    await source.gate.answer(buyOne);
    await source.whenReplayed();
    expect(seen.map((e) => e.kind)).toEqual(['request', 'prisma', 'sql', 'sql', 'result']);
    expect(seen[0]!.title).toBe('Browser asked: POST /orders');
    expect(new Set(seen.map((e) => e.requestId)).size).toBe(1);
    expect(seen.some((e) => e.simulated)).toBe(false);
  });

  it('builds the four boxes of a simulated order from the recorded SQL, labelled as simulated', async () => {
    const { source } = make();
    const seen: ActivityEvent[] = [];
    source.activity((e) => seen.push(e));
    source.gate.begin('shop');
    await source.gate.answer(books);
    await source.whenReplayed();
    seen.length = 0;
    await source.gate.answer({ ...buyOne, body: { customerEmail: 'ada@example.com', lines: [{ bookId: 6, quantity: 1 }] } });
    await source.whenReplayed();
    expect(seen.map((e) => e.kind)).toEqual(['request', 'prisma', 'sql', 'sql', 'result']);
    expect(seen.every((e) => e.simulated)).toBe(true);
    expect(seen.find((e) => e.kind === 'prisma')!.detail).toContain('The Last Copy');
    expect(seen.find((e) => e.kind === 'prisma')!.detail).toContain('quantity: 1');
    expect(seen.find((e) => e.kind === 'result')!.detail).toContain('Order 1');
    expect(seen.filter((e) => e.kind === 'sql').map((e) => e.detail)).toEqual(recordings[7]!.exchanges![1]!.activity.filter((e) => e.kind === 'sql').map((e) => e.detail));
  });

  it('shows the rollback of a simulated refusal with the stock it found', async () => {
    const { source } = make();
    const seen: ActivityEvent[] = [];
    source.activity((e) => seen.push(e));
    source.gate.begin('shop');
    await source.gate.answer(books);
    await source.whenReplayed();
    seen.length = 0;
    await source.gate.answer({ ...buyOne, body: { customerEmail: 'ada@example.com', lines: [{ bookId: 6, quantity: 3 }] } });
    await source.whenReplayed();
    const last = seen.at(-1)!;
    expect(last.kind).toBe('rollback');
    expect(last.simulated).toBe(true);
    expect(last.detail).toBe('Book 6 has 1 left');
  });

  it('does not repeat event ids when exchanges are replayed after the page reopens', async () => {
    const { source } = make();
    const ids: number[] = [];
    source.activity((e) => ids.push(e.id));
    for (let i = 0; i < 2; i++) {
      source.gate.begin('shop');
      await source.gate.answer(books);
    }
    await source.whenReplayed();
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('show() marks a step done at once, without replaying it', async () => {
    const { source, pauses } = make();
    await source.show('install');
    expect((await source.state()).statuses.install).toBe('done');
    expect((await source.result('install'))?.output).toEqual(recordings[2]!.result.output);
    expect(pauses).toEqual([]);
  });
});
