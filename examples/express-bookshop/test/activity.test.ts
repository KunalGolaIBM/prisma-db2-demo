import { describe, expect, it } from 'vitest';
import { ActivityBus, type ActivityEvent } from '../src/activity.ts';

describe('ActivityBus', () => {
  it('numbers events from 1', () => {
    const bus = new ActivityBus();
    expect(bus.emit({ kind: 'request', title: 'a' }).id).toBe(1);
    expect(bus.emit({ kind: 'request', title: 'b' }).id).toBe(2);
  });

  it('keeps the newest 200, newest last', () => {
    const bus = new ActivityBus();
    for (let i = 0; i < 250; i++) bus.emit({ kind: 'sql', title: `e${i}` });
    const recent = bus.recent();
    expect(recent).toHaveLength(200);
    expect(recent[0]!.id).toBe(51);
    expect(recent.at(-1)!.id).toBe(250);
    expect(bus.recent(3).map((e) => e.id)).toEqual([248, 249, 250]);
  });

  it('stops delivering after unsubscribe', () => {
    const bus = new ActivityBus();
    const seen: ActivityEvent[] = [];
    const off = bus.subscribe((e) => seen.push(e));
    bus.emit({ kind: 'request', title: 'one' });
    off();
    bus.emit({ kind: 'request', title: 'two' });
    expect(seen.map((e) => e.title)).toEqual(['one']);
  });
});
