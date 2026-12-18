import { describe, expect, it } from 'vitest';
import { stepDone } from '../web/progress.ts';

const none = { viewed: false, leftForward: false, refused: false };

describe('stepDone (the green tick in the left navigation)', () => {
  it('steps with a command are done when the command finished', () => {
    expect(stepDone('install', true, 'done', none)).toBe(true);
    expect(stepDone('install', true, 'idle', { ...none, viewed: true, leftForward: true })).toBe(false);
  });

  it('Safe by default turns green on the first refused order, or when it was viewed and left', () => {
    expect(stepDone('rollback', false, 'idle', { ...none, viewed: true })).toBe(false);
    expect(stepDone('rollback', false, 'idle', { ...none, refused: true })).toBe(true);
    expect(stepDone('rollback', false, 'idle', { ...none, viewed: true, leftForward: true })).toBe(true);
  });

  it("What's next, the last step, turns green when it was viewed", () => {
    expect(stepDone('next', false, 'idle', none)).toBe(false);
    expect(stepDone('next', false, 'idle', { ...none, viewed: true })).toBe(true);
  });

  it('step 1 keeps its behaviour: no tick', () => {
    expect(stepDone('why', false, 'idle', { viewed: true, leftForward: true, refused: false })).toBe(false);
  });
});
