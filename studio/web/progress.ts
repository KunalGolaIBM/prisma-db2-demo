import type { StepId, StepStatus } from './types.ts';

export interface Seen {
  viewed: boolean;
  /** The visitor went on to a later step. */
  leftForward: boolean;
  /** An order was refused and rolled back. */
  refused: boolean;
}

/** Does the step get its green tick in the left navigation? */
export function stepDone(id: StepId, runs: boolean, status: StepStatus, seen: Seen): boolean {
  if (runs) return status === 'done';
  if (id === 'rollback') return seen.refused || seen.leftForward;
  if (id === 'next') return seen.viewed;
  return false;
}
