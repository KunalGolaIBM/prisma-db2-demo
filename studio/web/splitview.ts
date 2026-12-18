import type { ActivityEvent } from './types.ts';

/** Everything the backend reported for one browser request. */
export interface RequestGroup {
  requestId: string;
  /** ① The browser's request. */
  request?: ActivityEvent;
  /** ② The Prisma code that ran. */
  prisma: ActivityEvent[];
  /** ③ The SQL Db2 ran. */
  sql: ActivityEvent[];
  /** ④ The result: answered, rolled back, or an error. */
  outcome?: ActivityEvent;
  /** Tour mode: built from recorded SQL, not run now. */
  simulated?: boolean;
  firstId: number;
}

/** Groups activity events by request, oldest request first. Repeated events (same id) count once; events without a request are left out. */
export function groupActivity(events: ActivityEvent[]): RequestGroup[] {
  const seen = new Set<number>();
  const groups = new Map<string, RequestGroup>();
  for (const e of [...events].sort((a, b) => a.id - b.id)) {
    if (seen.has(e.id) || !e.requestId) continue;
    seen.add(e.id);
    let g = groups.get(e.requestId);
    if (!g) {
      g = { requestId: e.requestId, prisma: [], sql: [], firstId: e.id };
      groups.set(e.requestId, g);
    }
    if (e.simulated) g.simulated = true;
    if (e.kind === 'request') g.request = e;
    else if (e.kind === 'prisma') g.prisma.push(e);
    else if (e.kind === 'sql') g.sql.push(e);
    else g.outcome = e; // result, rollback or error: the last one wins
  }
  return [...groups.values()].sort((a, b) => a.firstId - b.firstId);
}

/**
 * What the right side shows: the newest requests first. Plain reads of the book list (the shop makes one on every page load)
 * are left out as soon as something more interesting, such as an order, has happened.
 */
export function visibleGroups(groups: RequestGroup[], keep = 5): RequestGroup[] {
  const isRead = (g: RequestGroup) => /^Browser asked: GET \/books\b/.test(g.request?.title ?? '');
  const interesting = groups.filter((g) => !isRead(g));
  return (interesting.length ? interesting : groups.slice(-1)).slice(-keep).reverse();
}

export const SIMULATED = 'Simulated in Tour mode from the SQL recorded in a real run. Use Live mode to run it on your own Db2.';

const NUMBERS = { 1: '①', 2: '②', 3: '③', 4: '④' } as const;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function part(n: 1 | 2 | 3 | 4, title: string, kind = ''): { box: HTMLElement; body: HTMLElement } {
  const box = node('div', `hop ${kind}`.trim());
  const head = node('div', 'hop-title');
  head.append(node('span', 'hop-num', NUMBERS[n]), document.createTextNode(` ${title}`));
  const body = node('div', 'hop-body');
  box.append(head, body);
  return { box, body };
}

export function renderGroup(g: RequestGroup): HTMLElement {
  const card = node('article', 'request');
  card.dataset['requestId'] = g.requestId;
  const outcomeKind = g.outcome?.kind ?? 'pending';
  card.dataset['outcome'] = outcomeKind;

  const one = part(1, 'Browser asked');
  one.body.append(node('code', '', (g.request?.title ?? '').replace(/^Browser asked:\s*/, '') || 'a request'));

  const two = part(2, 'Prisma code');
  if (g.prisma.length) for (const p of g.prisma) two.body.append(node('code', '', p.detail ?? p.title));
  else two.body.append(node('span', 'muted', 'No custom code: Prisma built the query itself.'));

  const three = part(3, 'SQL Db2 ran');
  if (g.sql.length === 0) three.body.append(node('span', 'muted', 'Waiting for Db2.'));
  for (const s of g.sql) {
    const line = node('div', 'sql-line');
    const code = node('code', '', s.detail ?? s.title);
    code.tabIndex = 0; // a long statement scrolls, so the keyboard must reach it
    line.append(code);
    if (s.durationMs !== undefined) line.append(node('span', 'ms', `${s.durationMs} ms`));
    three.body.append(line);
  }

  const result = g.outcome;
  const four = part(4, result?.kind === 'rollback' ? 'Rolled back' : result?.kind === 'error' ? 'Error' : 'Result', result?.kind ?? '');
  if (!result) four.body.append(node('span', 'muted', 'Waiting for the answer.'));
  else {
    four.body.append(node('strong', '', result.title));
    if (result.detail) four.body.append(node('span', '', ` ${result.detail}`));
  }

  card.append(one.box, two.box, three.box, four.box);
  if (g.simulated) card.append(node('p', 'muted simulated-note', SIMULATED));
  return card;
}

export interface SplitView {
  /** Feed one backend event; the right side redraws. */
  add(event: ActivityEvent): void;
  clear(): void;
  frame: HTMLIFrameElement;
}

/** The shop on the left, what the backend did on the right. */
export function mountSplitView(host: HTMLElement, shopUrl: string, keep = 5): SplitView {
  host.replaceChildren();
  host.classList.add('split');

  const left = node('section', 'split-left');
  left.setAttribute('aria-label', 'The shop (frontend)');
  left.append(node('h3', '', 'The shop (frontend)'));
  const frame = node('iframe', 'shop-frame');
  frame.title = 'The Db2 Books shop';
  frame.src = shopUrl;
  left.append(frame);

  const right = node('section', 'split-right');
  right.setAttribute('aria-label', 'Behind the scenes (backend)');
  right.append(node('h3', '', 'Behind the scenes (backend)'));
  const empty = node('p', 'muted', 'Click a Buy button in the shop. What the backend does shows up here.');
  const list = node('div', 'requests');
  list.setAttribute('aria-live', 'polite');
  right.append(empty, list);
  host.append(left, right);

  let events: ActivityEvent[] = [];
  const draw = () => {
    const latest = visibleGroups(groupActivity(events), keep);
    list.replaceChildren(...latest.map(renderGroup));
    empty.hidden = latest.length > 0;
  };
  return {
    frame,
    add(event) {
      events.push(event);
      if (events.length > 400) events = events.slice(-300);
      draw();
    },
    clear() {
      events = [];
      draw();
    },
  };
}
