import { AsyncLocalStorage } from 'node:async_hooks';
import type { SqlMiddleware } from '@prisma/orm-family-sql/runtime';

export type ActivityKind = 'request' | 'prisma' | 'sql' | 'result' | 'rollback' | 'error';

export interface ActivityEvent {
  id: number;
  at: string;
  requestId?: string;
  kind: ActivityKind;
  title: string;
  detail?: string;
  durationMs?: number;
  rows?: number;
}

const KEEP = 200;

/** Collects what the backend does, so a page can show it as it happens. */
export class ActivityBus {
  #events: ActivityEvent[] = [];
  #listeners = new Set<(e: ActivityEvent) => void>();
  #nextId = 1;

  emit(e: Omit<ActivityEvent, 'id' | 'at'>): ActivityEvent {
    const event: ActivityEvent = { id: this.#nextId++, at: new Date().toISOString(), ...e };
    this.#events.push(event);
    if (this.#events.length > KEEP) this.#events.shift();
    for (const fn of this.#listeners) fn(event);
    return event;
  }

  subscribe(fn: (e: ActivityEvent) => void): () => void {
    this.#listeners.add(fn);
    return () => {
      this.#listeners.delete(fn);
    };
  }

  recent(limit = KEEP): ActivityEvent[] {
    return this.#events.slice(-limit);
  }
}

/** The request a database call belongs to. */
export const requestScope = new AsyncLocalStorage<{ requestId: string }>();

const statementSql = Symbol('activity.sql');

/** "INSERT into Order", "SELECT from Book": the first keyword and the table. */
function titleOf(sql: string): string {
  const keyword = sql.trim().split(/\s+/)[0]?.toUpperCase() ?? 'SQL';
  const table = /\b(?:FROM|INTO|UPDATE)\s+(?:"[^"]+"\.)?"?([A-Za-z_][\w]*)"?/i.exec(sql)?.[1];
  if (!table) return keyword;
  return `${keyword} ${keyword === 'INSERT' ? 'into' : keyword === 'UPDATE' ? 'of' : 'from'} ${table}`;
}

/** Reports every statement Db2 runs. Parameter values are never included. */
export function activityMiddleware(bus: ActivityBus): SqlMiddleware {
  return {
    name: 'activity',
    familyId: 'sql',

    async beforeEncode(plan, ctx) {
      ctx.state(statementSql)['sql'] = plan.sql;
    },

    async activityEnded(_activity, result, ctx) {
      if (result.kind !== 'statement') return;
      const sql = String(ctx.state(statementSql)['sql'] ?? '');
      const rows =
        result.returns === 'rows' ? result.rowCount : result.returns === 'stats' ? (result.stats?.affectedRows ?? 0) : 0;
      const requestId = requestScope.getStore()?.requestId;
      bus.emit({
        ...(requestId ? { requestId } : {}),
        kind: 'sql',
        title: titleOf(sql),
        detail: sql,
        durationMs: Math.round(result.latencyMs),
        rows,
      });
    },
  };
}
