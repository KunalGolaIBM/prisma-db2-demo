import { initPopover, wrapTerms } from './glossary.ts';
import { LiveSource } from './live-source.ts';
import { stepDone } from './progress.ts';
import { mountSplitView, type SplitView } from './splitview.ts';
import { dbPillText, type ActivityEvent, type Content, type DataSource, type State, type StepContent, type StepId, type StepOutput, type StepResult } from './types.ts';

/** Which steps run something (the others only show words). Same as the server's list. */
const RUNS: Record<StepId, boolean> = {
  why: false, connect: true, install: true, init: true, model: true, migrate: true,
  backend: true, shop: true, rollback: false, change: true, existing: true, next: false,
};

/** One line for each file a step can show. */
const FILE_CAPTIONS: Record<string, string> = {
  'prisma.config.ts': "Tells Prisma which database to use and where the data model file is.",
  'src/prisma/contract.prisma': 'The data model: authors, books, customers, orders and order lines.',
  'src/prisma/contract-v2.prisma': 'The same data model with one new line: a star rating for each book.',
  'src/prisma/inferred.prisma': 'The data model Prisma wrote by reading the tables that were already in Db2.',
  'src/app.ts': "The backend's three jobs: list the books, place an order, report sales.",
  'src/orders.ts': 'Placing an order: check the stock and save everything in one transaction.',
  'src/prisma/db.ts': 'Connects the backend to Db2 through Prisma.',
};

/** What each kind of backend event means, in everyday words. */
const EVENT_WORDS: Record<ActivityEvent['kind'], string> = {
  request: 'The shop in the browser asked the backend for something.',
  prisma: 'The backend asked Prisma, in a line of code, to do the job.',
  sql: 'Prisma turned that into SQL and Db2 ran it.',
  result: 'The backend sent the answer back to the browser.',
  rollback: 'Db2 undid the whole order, so nothing was left half saved.',
  error: 'Something went wrong, and the backend said so.',
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

/** Sets text and turns web addresses into links. */
function setText(el: HTMLElement, text: string): void {
  el.replaceChildren();
  for (const part of text.split(/(https?:\/\/[^\s]+)/)) {
    if (/^https?:\/\//.test(part)) {
      const url = part.replace(/[.,;)]+$/, '');
      const a = h('a', '', url);
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      el.append(a, part.slice(url.length));
    } else if (part) el.append(part);
  }
}

/** The SQL statements in a step's output (CREATE, ALTER and so on), if any. */
export function extractSql(output: StepOutput[]): string {
  const text = output.map((o) => o.text).join('\n');
  return (text.match(/\b(?:CREATE|ALTER|DROP)\s+(?:TABLE|INDEX|SCHEMA|UNIQUE)[\s\S]*?;/gi) ?? []).join('\n\n');
}

export async function startDemo(source: DataSource): Promise<void> {
  const content: Content = await source.content();
  const { steps: story, glossary } = content;
  const steps = story.steps;
  let state: State = await source.state();
  let index = Math.max(0, Math.min(steps.length - 1, Number(/^#step-(\d+)$/.exec(location.hash)?.[1] ?? 1) - 1));

  const buffers = new Map<StepId, StepOutput[]>();
  const busy = new Set<StepId>();
  const results = new Map<StepId, StepResult>();
  const uis = new Map<StepId, RunUi>();
  let events: ActivityEvent[] = [];
  const seen = new Set<number>();
  const seenKeys = new Set<string>();
  let eventNo = 0;
  let log: { what: string; why: string; bad?: boolean }[] = [];
  let split: SplitView | undefined;
  let stopActivity: (() => void) | undefined;
  let connectPanel: HTMLElement | undefined;
  // For the green ticks of the steps that run nothing.
  const viewed = new Set<StepId>();
  const leftForward = new Set<StepId>();
  const refused = new Set<StepId>();

  initPopover(document, glossary);
  $('story-title').textContent = story.title;
  $('mode-badge').textContent = source.mode === 'live' ? 'Live mode' : 'Tour mode';
  if (source.mode === 'tour') {
    // Nothing was made in Db2, so there is nothing to clean up.
    $('cleanup-btn').hidden = true;
    $('cleanup-btn').nextElementSibling!.setAttribute('hidden', '');
  }

  const toast = (text: string) => {
    const t = $('toast');
    t.textContent = text;
    t.hidden = false;
    setTimeout(() => (t.hidden = true), 3500);
  };
  const addLog = (what: string, why: string, bad = false) => {
    log.push({ what, why, bad });
    drawHood();
  };
  const step = (): StepContent => steps[index]!;
  const shopUrl = (id: StepId) => source.shopFor?.(id) ?? source.shopBase;
  const statusOf = (id: StepId) => state.statuses[id] ?? 'idle';

  // ---- header, nav ----
  function drawPill(): void {
    const pill = $('db-pill');
    pill.textContent = dbPillText(state);
    pill.className = `pill ${state.connected ? 'pill-on' : 'pill-off'}`;
  }
  function drawNav(): void {
    const ol = $('stepnav');
    ol.replaceChildren();
    steps.forEach((s, i) => {
      const tick = stepDone(s.id, RUNS[s.id], statusOf(s.id), { viewed: viewed.has(s.id), leftForward: leftForward.has(s.id), refused: refused.has(s.id) });
      const li = h('li', `${i === index ? 'current' : ''} ${tick ? 'done' : ''}`.trim());
      const b = h('button');
      b.type = 'button';
      b.append(h('span', 'num', String(i + 1)), document.createTextNode(s.navLabel));
      if (i === index) b.setAttribute('aria-current', 'step');
      b.addEventListener('click', () => go(i));
      li.append(b);
      ol.append(li);
    });
  }
  async function refresh(): Promise<void> {
    state = await source.state();
    drawPill();
    drawNav();
    if (state.statuses.shop === 'done') ensureActivity();
  }

  // ---- activity from the shop ----
  function ensureActivity(): void {
    if (stopActivity) return;
    stopActivity = source.activity((incoming) => {
      // The shop starts counting again when it restarts, so an event is known by its request as well, and gets an id of its own here.
      const key = `${incoming.requestId ?? ''}:${incoming.id}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      const e = { ...incoming, id: ++eventNo };
      seen.add(e.id);
      if (e.kind === 'rollback') {
        refused.add('rollback');
        drawNav();
      }
      events.push(e);
      if (events.length > 300) events = events.slice(-300);
      split?.add(e);
      drawHood();
    });
  }
  function haltActivity(): void {
    stopActivity?.();
    stopActivity = undefined;
  }

  // ---- under the hood ----
  function drawHood(): void {
    const act = $('activity-list');
    const items: HTMLElement[] = [];
    for (const l of log.slice(-60)) {
      const d = h('div', `entry ${l.bad ? 'bad' : ''}`.trim());
      d.append(h('div', 'what', l.what), h('p', 'why', l.why));
      items.push(d);
    }
    for (const e of events.slice(-60)) {
      const d = h('div', `entry ${e.kind === 'error' || e.kind === 'rollback' ? 'bad' : ''}`.trim());
      d.append(h('div', 'what', e.title), h('p', 'why', EVENT_WORDS[e.kind]));
      items.push(d);
    }
    act.replaceChildren(...(items.length ? items : [h('p', 'small hood-muted', 'Nothing has happened yet.')]));

    const sql = events.filter((e) => e.kind === 'sql').slice(-80);
    $('sql-list').replaceChildren(
      ...(sql.length
        ? sql.map((e) => {
            const d = h('div', 'entry');
            d.append(h('div', 'what', e.title));
            const pre = h('pre');
            // Parameter values are never sent, and a connection address would be masked anyway.
            pre.textContent = (e.detail ?? '').replace(/:\/\/[^@\s/]+@/g, '://***@');
            d.append(pre, h('div', 'stat', `${e.durationMs ?? 0} ms${e.rows !== undefined ? ` · ${e.rows} rows` : ''}${e.simulated ? ' · simulated from a recorded run' : ''}`));
            return d;
          })
        : [h('p', 'small hood-muted', 'No SQL yet. Open the shop and click something.')]),
    );
  }

  // ---- evidence ----
  interface RunUi {
    term: HTMLElement;
    status: HTMLElement;
    button: HTMLButtonElement;
    result: HTMLElement;
  }

  function appendLine(term: HTMLElement, out: StepOutput): void {
    const line = h('div', out.stream, out.text);
    term.append(line);
    term.scrollTop = term.scrollHeight;
  }

  function needsEarlier(id: StepId): boolean {
    if (source.mode === 'tour') return false; // every step can be opened on its own
    const i = steps.findIndex((s) => s.id === id);
    return steps.slice(0, i).some((s) => RUNS[s.id] && statusOf(s.id) !== 'done');
  }

  function setStatus(ui: RunUi, id: StepId): void {
    const s = busy.has(id) ? 'running' : statusOf(id);
    ui.status.className = `status ${s}`;
    ui.status.textContent = { idle: 'Not run yet', running: 'Running…', done: 'Done', failed: 'Did not finish' }[s];
    ui.button.disabled = s === 'running' || needsEarlier(id) || !state.connected;
  }

  function renderResult(id: StepId, ui: RunUi, result: StepResult | undefined): void {
    ui.result.replaceChildren();
    split = undefined;
    if (!result) return;

    const sql = id === 'migrate' || id === 'change' ? extractSql(result.output) : '';
    if (sql) {
      const panel = h('div', 'panel');
      panel.append(h('h2', '', 'The Db2 SQL Prisma wrote'));
      const pre = h('pre', 'codebox');
      const code = h('code', '', sql);
      code.id = `sql-${id}`;
      pre.append(code);
      pre.tabIndex = 0;
      panel.append(pre);
      ui.result.append(panel);
    }

    const files = Object.entries(result.files ?? {});
    if (files.length) {
      const wrap = h('div', 'files');
      files.forEach(([name, text], i) => {
        const card = h('div', 'file');
        card.append(h('div', 'name', name));
        const cap = h('p', 'caption', FILE_CAPTIONS[name] ?? 'A file this step wrote.');
        cap.dataset['gloss'] = '';
        card.append(cap);
        const d = h('details');
        d.open = files.length <= 2 && i === 0;
        d.append(h('summary', '', 'Show the file'));
        const pre = h('pre', 'codebox');
        pre.append(h('code', '', text));
        pre.tabIndex = 0;
        d.append(pre);
        card.append(d);
        wrap.append(card);
      });
      ui.result.append(wrap);
      const inferred = result.files?.['src/prisma/inferred.prisma'];
      if (inferred !== undefined) {
        const n = (inferred.match(/^model\s/gm) ?? []).length;
        const p = h('p', 'success', `Prisma wrote an inferred data model with ${n} models.`);
        p.id = 'inferred-count';
        ui.result.prepend(p);
      }
    }

    const data = result.data as { schema?: string; tables?: { name: string; columns: number }[] } | undefined;
    if (data?.tables?.length) {
      const panel = h('div', 'panel');
      panel.append(h('h2', '', `Tables Db2 lists in schema ${data.schema ?? ''}`));
      const ul = h('ul', 'tables');
      for (const t of data.tables) {
        const li = h('li');
        li.append(document.createTextNode(t.name + ' '), h('span', 'cols', `(${t.columns} columns)`));
        ul.append(li);
      }
      panel.append(ul);
      ui.result.append(panel);
    }

    if (id === 'shop' || id === 'change') {
      const host = h('div');
      host.id = 'split-host';
      ui.result.append(host);
      split = mountSplitView(host, shopUrl(id));
      ensureActivity();
      if (source.mode === 'live') for (const e of events) split.add(e); // the tour shop of each step starts empty
    }
    glossify(ui.result);
  }

  async function run(id: StepId): Promise<void> {
    if (busy.has(id)) return;
    busy.add(id);
    buffers.set(id, []);
    uis.get(id)?.term.replaceChildren();
    if (id === 'change') haltActivity(); // the shop restarts, so its feed stops for a moment; it is opened again when the step ends
    if (uis.has(id)) setStatus(uis.get(id)!, id);
    const started = Date.now();
    let failed = '';
    try {
      for await (const out of source.runStep(id)) {
        buffers.get(id)!.push(out);
        const ui = uis.get(id);
        if (ui) appendLine(ui.term, out);
      }
    } catch (error) {
      failed = error instanceof Error ? error.message : String(error);
    }
    busy.delete(id);
    await refresh().catch(() => {});
    const s = steps.find((x) => x.id === id)!;
    if (failed || statusOf(id) === 'failed') {
      addLog(`${s.navLabel}: did not finish`, failed || 'The step stopped with an error. Read the output and run it again.', true);
    } else {
      addLog(`${s.navLabel}: done in ${Math.max(1, Math.round((Date.now() - started) / 1000))} s`, s.intro.split('. ')[0]!.replace(/\.$/, '') + '.');
      const r = await source.result(id);
      if (r) results.set(id, r);
    }
    if (failed) {
      const ui = uis.get(id);
      if (ui) {
        appendLine(ui.term, { stream: 'stderr', text: failed, at: 0 });
        buffers.get(id)!.push({ stream: 'stderr', text: failed, at: 0 });
      }
    }
    if (id === 'change' || state.statuses.shop === 'done') ensureActivity();
    const ui = uis.get(id);
    if (ui && steps[index]!.id === id) {
      setStatus(ui, id);
      renderResult(id, ui, results.get(id));
    }
  }

  function runPanel(s: StepContent): HTMLElement {
    const id = s.id;
    const panel = h('div', 'panel');
    const line = h('div', 'status-line');
    const button = h('button', 'btn btn-primary', s.liveButton ?? 'Run this step');
    button.type = 'button';
    const status = h('span', 'status');
    line.append(button, status);
    const term = h('div', 'terminal');
    term.setAttribute('role', 'log');
    term.setAttribute('aria-live', 'polite');
    term.setAttribute('aria-label', 'Step output');
    term.tabIndex = 0;
    const result = h('div');
    const ui: RunUi = { term, status, button, result };
    uis.set(id, ui);
    panel.append(line);

    if (!state.connected && id !== 'connect') {
      const msg = h('p', 'note', 'Connect to Db2 first (step 2). Then this step can run.');
      panel.append(msg);
    } else if (needsEarlier(id)) {
      const prep = h('button', 'btn btn-secondary', 'Prepare earlier steps');
      prep.type = 'button';
      const msg = h('p', 'small muted', 'Some earlier steps have not run yet. This runs them for you, in order. It can take a few minutes.');
      prep.addEventListener('click', async () => {
        prep.disabled = true;
        msg.textContent = 'Running the earlier steps…';
        try {
          await source.prepare(id);
          await refresh();
          renderStep();
        } catch (error) {
          prep.disabled = false;
          msg.textContent = error instanceof Error ? error.message : String(error);
          msg.className = 'error';
        }
      });
      line.append(prep);
      panel.append(msg);
    }
    panel.append(term, result);
    button.addEventListener('click', () => void run(id));
    setStatus(ui, id);

    for (const out of buffers.get(id) ?? []) appendLine(term, out);
    const present = async () => {
      const r = results.get(id) ?? (await source.result(id));
      if (!r) return;
      results.set(id, r);
      if (!buffers.get(id)?.length) for (const out of r.output) appendLine(term, out);
      if (uis.get(id) === ui) renderResult(id, ui, r);
    };
    const st = statusOf(id);
    if (st === 'running' && !busy.has(id)) void run(id); // the page was reloaded during the step: join it
    else if (st === 'done' && !busy.has(id)) void present();
    else if (st === 'idle' && source.show) {
      // Tour mode: the recorded run is there at once.
      void source.show(id).then(refresh).then(() => {
        if (uis.get(id) !== ui) return;
        setStatus(ui, id);
        return present();
      });
    }
    return panel;
  }

  // ---- connect step ----
  /** Tour mode: no form, only the server the tour was recorded on. */
  function recordedServerPanel(): HTMLElement {
    const panel = h('div', 'panel');
    const p = h('p', 'success', `The tour was recorded on ${state.displayUrl ?? 'a Db2 server'} (Db2 ${state.db2Version ?? ''}).`);
    p.id = 'connect-summary';
    panel.append(p);
    return panel;
  }

  function buildConnectPanel(s: StepContent): HTMLElement {
    const panel = h('div', 'panel');
    const summary = h('p', 'success');
    summary.id = 'connect-summary';
    summary.setAttribute('role', 'status');
    summary.hidden = true;
    const form = h('form', 'form-grid');
    form.id = 'connect-form';
    form.method = 'post';
    form.action = '#';
    form.autocomplete = 'off';
    const field = (label: string, name: string, type: string, attrs: Record<string, string> = {}, optional = false) => {
      const l = h('label', '', label);
      if (optional) l.append(' ', h('span', 'optional', 'optional'));
      const input = h('input');
      input.name = name;
      input.type = type;
      input.id = `f-${name}`;
      for (const [k, v] of Object.entries(attrs)) input.setAttribute(k, v);
      l.append(input);
      return { l, input };
    };

    const checkLabel = h('label', 'wide check');
    const check = h('input');
    check.type = 'checkbox';
    check.id = 'f-local';
    checkLabel.append(check, ' My Db2 is running in Docker or Podman on this computer');
    const help = h('p', 'wide form-help');
    help.id = 'local-help';
    help.hidden = true;
    help.append(
      'The studio reaches your computer through the name ',
      h('code', '', 'host.docker.internal'),
      '. This works for a Db2 started by the IBM Db2 VS Code extension, Colima or Podman. Keep the Db2 port published to your computer (often ',
      h('code', '', '50000'),
      '), and do not type the private container address (it often starts with ',
      h('code', '', '10.'),
      '). The password is sent only to this studio, on this computer.',
    );
    const host = field('Host', 'host', 'text', { required: '', placeholder: 'db2.example.com', autocomplete: 'off' });
    const port = field('Port', 'port', 'text', { required: '', inputmode: 'numeric', placeholder: '50000', autocomplete: 'off' });
    const db = field('Database', 'database', 'text', { required: '', placeholder: 'BLUDB', autocomplete: 'off' });
    const user = field('User', 'user', 'text', { required: '', autocomplete: 'off' });
    const pw = field('Password', 'password', 'password', { required: '', autocomplete: 'new-password' });
    const schema = field('Schema', 'schema', 'text', { placeholder: 'DEMO_BOOKSHOP', autocomplete: 'off' }, true);
    const submit = h('button', 'btn btn-primary wide', s.liveButton ?? 'Connect to Db2');
    submit.type = 'submit';
    submit.id = 'connect-btn';
    const err = h('div', 'error wide');
    err.id = 'connect-error';
    err.setAttribute('role', 'alert');
    err.hidden = true;
    form.append(checkLabel, help, host.l, port.l, db.l, user.l, pw.l, schema.l, submit);

    let typedHost = '';
    check.addEventListener('change', () => {
      help.hidden = !check.checked;
      if (check.checked) {
        typedHost = host.input.value;
        host.input.value = 'host.docker.internal';
        host.input.readOnly = true;
      } else {
        host.input.readOnly = false;
        host.input.value = typedHost;
      }
    });

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      err.hidden = true;
      submit.disabled = true;
      try {
        const result = await source.connect({
          host: host.input.value,
          port: port.input.value,
          database: db.input.value,
          user: user.input.value,
          password: pw.input.value,
          dbOnThisComputer: check.checked,
          ...(schema.input.value.trim() ? { schema: schema.input.value.trim() } : {}),
        });
        pw.input.value = ''; // the password is not kept in the page
        summary.textContent = `Connected to ${result.displayUrl} (Db2 ${result.serverVersion}).`;
        summary.hidden = false;
        addLog('Connected to Db2', `The studio reached ${result.displayUrl} and checked that it is Db2 12.1 or later.`);
        await refresh();
        for await (const out of source.runStep('connect')) buffers.set('connect', [...(buffers.get('connect') ?? []), out]);
        await refresh();
      } catch (error) {
        // The message comes from the studio in plain words; show it as text.
        err.textContent = error instanceof Error ? error.message : String(error);
        err.hidden = false;
        addLog('Could not connect to Db2', err.textContent, true);
      } finally {
        submit.disabled = false;
      }
    });
    panel.append(summary, form, err);
    return panel;
  }

  // ---- glossary ----
  function glossify(root: ParentNode): void {
    for (const el of root.querySelectorAll<HTMLElement>('[data-gloss]')) wrapTerms(el, glossary);
  }

  // ---- one step ----
  function renderStep(): void {
    const s = step();
    split = undefined;
    uis.clear();
    $('step-label').textContent = `STEP ${index + 1} OF ${steps.length} · ${s.navLabel}`;
    $('headline').textContent = s.headline;
    setText($('intro'), s.intro);
    $('say').textContent = s.whatToSay;
    $('tip').textContent = s.tip;
    const bar = $('progress-fill').parentElement!;
    bar.setAttribute('aria-valuenow', String(index + 1));
    bar.setAttribute('aria-valuetext', `Step ${index + 1} of ${steps.length}`);
    $('progress-fill').style.width = `${((index + 1) / steps.length) * 100}%`;

    const flow = $('flow');
    flow.replaceChildren();
    (s.flow ?? []).forEach((text, i) => {
      if (i > 0) flow.append(h('span', 'arrow', '→'));
      const box = h('div', 'box', text);
      box.dataset['gloss'] = '';
      flow.append(box);
    });
    flow.hidden = !s.flow;

    const note = $('tour-note');
    note.hidden = !(source.mode === 'tour' && s.tourNote);
    note.textContent = s.tourNote ?? '';

    const ev = $('evidence');
    ev.replaceChildren();
    const banner = source.banner?.(s.id);
    if (banner) {
      const b = h('p', 'tour-banner', banner);
      b.setAttribute('role', 'note');
      ev.append(b);
    }
    if (s.id === 'connect' && source.mode === 'tour') {
      ev.append(recordedServerPanel());
    } else if (s.id === 'connect') {
      connectPanel ??= buildConnectPanel(s);
      ev.append(connectPanel);
      if (state.connected) {
        const sum = connectPanel.querySelector<HTMLElement>('#connect-summary')!;
        if (sum.hidden) {
          sum.textContent = `Connected to ${state.displayUrl ?? 'Db2'} (Db2 ${state.db2Version ?? ''}).`;
          sum.hidden = false;
        }
      }
    } else if (RUNS[s.id]) {
      ev.append(runPanel(s));
    } else if (s.id === 'rollback') {
      ev.append(rollbackPanel(s));
    }
    $('back-btn').toggleAttribute('disabled', index === 0);
    $('next-btn').hidden = index === steps.length - 1;
    $('home-btn').hidden = index !== steps.length - 1;
    viewed.add(s.id);
    drawNav();
    glossify(document.getElementById('main')!);
    document.title = `${s.navLabel} · ${story.title}`;
  }

  function rollbackPanel(s: StepContent): HTMLElement {
    const panel = h('div', 'panel');
    if (source.mode === 'tour' || statusOf('shop') === 'done') {
      ensureActivity();
      const host = h('div');
      host.id = 'split-host';
      panel.append(h('p', 'small muted', `Try it: ${s.liveButton ?? ''}. The right side shows what Db2 did.`));
      panel.append(host);
      split = mountSplitView(host, shopUrl(s.id));
      if (source.mode === 'live') for (const e of events) split.add(e);
      return panel;
    }
    const msg = h('p', 'note', state.connected ? 'The shop is not open yet. Open it first, or let the studio run the earlier steps for you.' : 'Connect to Db2 first (step 2).');
    panel.append(msg);
    if (state.connected) {
      const prep = h('button', 'btn btn-secondary', 'Prepare earlier steps');
      prep.type = 'button';
      prep.addEventListener('click', async () => {
        prep.disabled = true;
        msg.textContent = 'Running the earlier steps and opening the shop… This can take a few minutes.';
        try {
          await source.prepare('rollback');
          await refresh();
          renderStep();
        } catch (error) {
          prep.disabled = false;
          msg.textContent = error instanceof Error ? error.message : String(error);
          msg.className = 'error';
        }
      });
      panel.append(prep);
    }
    return panel;
  }

  function go(i: number): void {
    if (i > index) leftForward.add(steps[index]!.id);
    index = Math.max(0, Math.min(steps.length - 1, i));
    history.replaceState(null, '', `#step-${index + 1}`);
    renderStep();
    $('main').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  // ---- wiring ----
  $('back-btn').addEventListener('click', () => go(index - 1));
  $('next-btn').addEventListener('click', () => go(index + 1));

  const hood = $('hood');
  const toggle = $('hood-toggle');
  toggle.addEventListener('click', () => {
    hood.hidden = !hood.hidden;
    toggle.setAttribute('aria-expanded', String(!hood.hidden));
    drawHood();
  });
  const tabs = [
    [$('tab-activity'), $('view-activity')],
    [$('tab-sql'), $('view-sql')],
  ] as const;
  for (const [tab] of tabs) {
    tab.addEventListener('click', () => {
      for (const [t, v] of tabs) {
        t.setAttribute('aria-selected', String(t === tab));
        t.tabIndex = t === tab ? 0 : -1;
        v.hidden = t !== tab;
      }
    });
  }

  const gDialog = $<HTMLDialogElement>('glossary-dialog');
  $('glossary-list').replaceChildren(
    ...Object.keys(glossary)
      .sort((a, b) => a.localeCompare(b))
      .flatMap((term) => {
        const dt = h('dt', '', term);
        const dd = h('dd', '', glossary[term]!.short);
        return [dt, dd];
      }),
  );
  $('glossary-btn').addEventListener('click', () => gDialog.showModal());

  const cDialog = $<HTMLDialogElement>('cleanup-dialog');
  $('cleanup-btn').addEventListener('click', () => cDialog.showModal());
  $('cleanup-no').addEventListener('click', () => cDialog.close());
  $('cleanup-yes').addEventListener('click', async () => {
    cDialog.close();
    haltActivity();
    try {
      await source.cleanup();
      events = [];
      seen.clear();
      seenKeys.clear();
      log = [];
      buffers.clear();
      results.clear();
      busy.clear();
      await refresh();
      go(0);
      drawHood();
      toast('Cleaned up. The demo can start again from the beginning.');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  });

  drawPill();
  drawHood();
  renderStep();
  if (state.statuses.shop === 'done') ensureActivity();
}

if (typeof document !== 'undefined' && document.getElementById('stepnav') && !document.querySelector('meta[name="studio-mode"][content="tour"]')) {
  startDemo(new LiveSource()).catch((error) => {
    const main = document.getElementById('main');
    if (main) main.prepend(Object.assign(h('p', 'error'), { textContent: `The studio could not start: ${error instanceof Error ? error.message : error}` }));
  });
}
