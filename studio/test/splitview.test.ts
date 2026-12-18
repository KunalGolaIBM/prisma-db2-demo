// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { groupActivity, renderGroup, visibleGroups } from '../web/splitview.ts';
import type { ActivityEvent } from '../web/types.ts';

let id = 0;
const ev = (requestId: string | undefined, kind: ActivityEvent['kind'], title: string, extra: Partial<ActivityEvent> = {}): ActivityEvent => ({
  id: ++id,
  at: '2026-12-17T10:00:00Z',
  ...(requestId ? { requestId } : {}),
  kind,
  title,
  ...extra,
});

describe('groupActivity', () => {
  it('groups one order into its four parts', () => {
    const events = [
      ev('a', 'request', 'Browser asked: POST /orders'),
      ev('a', 'prisma', 'Prisma call', { detail: 'db.orm.Order.create()' }),
      ev('a', 'sql', 'INSERT into Order', { durationMs: 4 }),
      ev('a', 'sql', 'UPDATE of Book', { durationMs: 3 }),
      ev('a', 'result', 'Answered 201'),
    ];
    const [g] = groupActivity(events);
    expect(g!.request!.title).toContain('POST /orders');
    expect(g!.prisma).toHaveLength(1);
    expect(g!.sql.map((s) => s.title)).toEqual(['INSERT into Order', 'UPDATE of Book']);
    expect(g!.outcome!.kind).toBe('result');
  });

  it('keeps requests apart and in the order they first appeared', () => {
    const groups = groupActivity([
      ev('a', 'request', 'Browser asked: GET /books'),
      ev('b', 'request', 'Browser asked: POST /orders'),
      ev('a', 'sql', 'SELECT from Book'),
      ev('b', 'rollback', 'Not enough stock'),
    ]);
    expect(groups.map((g) => g.requestId)).toEqual(['a', 'b']);
    expect(groups[0]!.sql).toHaveLength(1);
    expect(groups[1]!.outcome!.kind).toBe('rollback');
  });

  it('shows a rollback or an error as the outcome', () => {
    const [g] = groupActivity([ev('x', 'request', 'r'), ev('x', 'error', 'boom')]);
    expect(g!.outcome!.kind).toBe('error');
  });

  it('counts an event that arrives twice only once', () => {
    const e = ev('a', 'sql', 'SELECT from Book');
    const [g] = groupActivity([e, { ...e }]);
    expect(g!.sql).toHaveLength(1);
  });

  it('puts events that arrive out of order in id order and ignores events with no request', () => {
    const late = ev('a', 'result', 'Answered 200');
    const early = ev('a', 'request', 'Browser asked: GET /books');
    const lone = ev(undefined, 'sql', 'SELECT 1');
    const [g, ...rest] = groupActivity([late, lone, early]);
    expect(rest).toHaveLength(0);
    expect(g!.firstId).toBe(late.id);
    expect(g!.request).toBe(early);
    expect(g!.outcome).toBe(late);
  });

  it('has no outcome while a request is still running', () => {
    const [g] = groupActivity([ev('a', 'request', 'r')]);
    expect(g!.outcome).toBeUndefined();
  });
});

describe('visibleGroups', () => {
  const build = (...titles: string[]) =>
    groupActivity(titles.map((t, i) => ev(`r${i}`, 'request', `Browser asked: ${t}`)));

  it('hides plain book-list reads once an order has happened, newest first', () => {
    const shown = visibleGroups(build('GET /books', 'POST /orders', 'GET /books', 'POST /orders'));
    expect(shown.map((g) => g.request!.title)).toEqual(['Browser asked: POST /orders', 'Browser asked: POST /orders']);
    expect(shown[0]!.requestId).toBe('r3');
  });

  it('shows the latest read when nothing else has happened', () => {
    const shown = visibleGroups(build('GET /books', 'GET /books'));
    expect(shown.map((g) => g.requestId)).toEqual(['r1']);
  });

  it('keeps only the newest few', () => {
    expect(visibleGroups(build(...Array(8).fill('POST /orders')), 3)).toHaveLength(3);
  });
});

describe('simulated requests', () => {
  it('say so in the request card', () => {
    const [g] = groupActivity([ev('s', 'request', 'Browser asked: POST /orders', { simulated: true }), ev('s', 'result', 'Answered 201', { simulated: true })]);
    expect(renderGroup(g!).textContent).toContain('Simulated in Tour mode from the SQL recorded in a real run. Use Live mode to run it on your own Db2.');
    const [r] = groupActivity([ev('r', 'request', 'Browser asked: POST /orders'), ev('r', 'result', 'Answered 201')]);
    expect(renderGroup(r!).textContent).not.toContain('Simulated');
  });
});
