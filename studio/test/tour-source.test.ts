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
  it('answers only the recorded exchanges, in order', async () => {
    const { source } = make();
    const { gate } = source;
    gate.begin('shop');
    expect(gate.next()).toEqual(buyOne);
    expect(await gate.answer(books)).toMatchObject({ status: 200 });
    expect(await gate.answer(buyOne)).toEqual({ status: 201, body: { orderId: 1, totalCents: 1299 } });
    expect(await gate.answer(books)).toMatchObject({ status: 200 });
    expect(gate.next()).toBeUndefined();
  });

  it('answers notRecorded for any other action and does not move on', async () => {
    const { source } = make();
    const { gate } = source;
    gate.begin('shop');
    await gate.answer(books);
    const other = { ...buyOne, body: { customerEmail: 'ada@example.com', lines: [{ bookId: 6, quantity: 3 }] } };
    expect(await gate.answer(other)).toEqual({ notRecorded: true });
    expect(await gate.answer({ method: 'GET', path: '/api/other' })).toEqual({ notRecorded: true });
    expect(gate.next()).toEqual(buyOne); // still the next one to click
    expect(await gate.answer(buyOne)).toMatchObject({ status: 201 });
    expect(await gate.answer(buyOne)).toEqual({ notRecorded: true }); // each is answered once
  });

  it('starts again at the first exchange when the shop page opens again, and keeps steps apart', async () => {
    const { source } = make();
    const { gate } = source;
    gate.begin('shop');
    await gate.answer(books);
    await gate.answer(buyOne);
    gate.begin('shop');
    expect(await gate.answer(books)).toMatchObject({ status: 200 });
    gate.begin('rollback');
    await gate.answer(books);
    expect(gate.next()?.body).toMatchObject({ lines: [{ bookId: 6, quantity: 3 }] });
    expect(await gate.answer(buyOne)).toEqual({ notRecorded: true });
    gate.begin('why'); // a step with nothing recorded
    expect(await gate.answer(books)).toEqual({ notRecorded: true });
  });

  it('replays the recorded activity of the matching exchange, and nothing for an unrecorded one', async () => {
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
    const ids = seen.map((e) => e.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    seen.length = 0;
    await source.gate.answer({ ...buyOne, path: '/api/nothing' });
    await source.whenReplayed();
    expect(seen).toEqual([]);
  });

  it('does not repeat event ids when an exchange is replayed after the page reopens', async () => {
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
});
