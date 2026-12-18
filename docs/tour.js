// web/glossary.ts
var SKIP = "code, pre, button, a, textarea, script, style, select, .term, [data-no-glossary]";
var escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function wrapTerms(block, glossary) {
  const doc = block.ownerDocument;
  const terms = Object.keys(glossary).sort((a, b) => b.length - a.length);
  if (terms.length === 0) return [];
  const source2 = `(?<![\\w-])(${terms.map(escape).join("|")})(?![\\w-])`;
  const keyOf = new Map(terms.map((t) => [t.toLowerCase(), t]));
  const used = /* @__PURE__ */ new Set();
  for (const el of block.querySelectorAll("button.term")) {
    if (el.dataset["term"]) used.add(el.dataset["term"]);
  }
  const wrapped = [];
  const texts = [];
  const walker = doc.createTreeWalker(
    block,
    4
    /* NodeFilter.SHOW_TEXT */
  );
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n;
    if (text.parentElement?.closest(SKIP)) continue;
    texts.push(text);
  }
  for (let node2 of texts) {
    for (; ; ) {
      let found;
      const all = new RegExp(source2, "gi");
      for (let m = all.exec(node2.data); m; m = all.exec(node2.data)) {
        const term = keyOf.get(m[1].toLowerCase());
        if (term && !used.has(term)) {
          found = { index: m.index, length: m[0].length, term };
          break;
        }
      }
      if (!found) break;
      used.add(found.term);
      wrapped.push(found.term);
      const hit = node2.splitText(found.index);
      const rest = hit.splitText(found.length);
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "term";
      button.dataset["term"] = found.term;
      button.setAttribute("aria-describedby", "glossary-popover");
      button.textContent = hit.data;
      hit.replaceWith(button);
      node2 = rest;
    }
  }
  return wrapped;
}
function initPopover(doc, glossary) {
  let pop = doc.getElementById("glossary-popover");
  if (!pop) {
    pop = doc.createElement("div");
    pop.id = "glossary-popover";
    pop.setAttribute("role", "tooltip");
    pop.hidden = true;
    doc.body.append(pop);
  }
  const popover = pop;
  let pinned;
  const show = (button) => {
    const term = button.dataset["term"] ?? "";
    const entry = glossary[term];
    if (!entry) return;
    popover.replaceChildren();
    const title = doc.createElement("strong");
    title.textContent = term;
    const body = doc.createElement("span");
    body.textContent = entry.short;
    popover.append(title, body);
    popover.hidden = false;
    const r = button.getBoundingClientRect();
    const width = Math.min(320, doc.documentElement.clientWidth - 16);
    popover.style.width = `${width}px`;
    popover.style.left = `${Math.max(8, Math.min(r.left, doc.documentElement.clientWidth - width - 8))}px`;
    const below = r.bottom + 6;
    popover.style.top = `${below + popover.offsetHeight > doc.documentElement.clientHeight && r.top > popover.offsetHeight + 12 ? r.top - popover.offsetHeight - 6 : below}px`;
  };
  const hide = () => {
    popover.hidden = true;
    pinned = void 0;
  };
  const termOf = (e) => e.target?.closest?.("button.term");
  doc.addEventListener("mouseover", (e) => {
    const t = termOf(e);
    if (t) show(t);
  });
  doc.addEventListener("mouseout", (e) => {
    const t = termOf(e);
    if (t && pinned !== t && doc.activeElement !== t) popover.hidden = true;
  });
  doc.addEventListener("focusin", (e) => {
    const t = termOf(e);
    if (t) show(t);
  });
  doc.addEventListener("focusout", (e) => {
    const t = termOf(e);
    if (t && pinned !== t) popover.hidden = true;
  });
  doc.addEventListener("click", (e) => {
    const t = termOf(e);
    if (t) {
      if (pinned === t) hide();
      else {
        show(t);
        pinned = t;
      }
    } else if (!e.target?.closest?.("#glossary-popover")) hide();
  });
  doc.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
  return { hide };
}

// web/types.ts
var StudioError = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.code = code;
  }
};
function dbPillText(state) {
  if (state.mode === "tour") return `Recorded on Db2 ${state.db2Version ?? ""}`.trim();
  return state.connected ? `Db2 connected \xB7 ${state.db2Version ?? ""}`.trim() : "Db2 not connected";
}

// web/live-source.ts
async function failure(res) {
  const body = await res.json().catch(() => ({}));
  return new StudioError(body.code ?? "error", body.message ?? `The studio answered ${res.status}.`);
}
async function getJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw await failure(res);
  return await res.json();
}
async function post(path, body) {
  const res = await fetch(path, {
    method: "POST",
    ...body === void 0 ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
  });
  if (!res.ok) throw await failure(res);
  return await res.json();
}
async function* readEvents(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (; ; ) {
    const { value, done } = await reader.read();
    if (done) return;
    rest += decoder.decode(value, { stream: true });
    const parts = rest.split("\n\n");
    rest = parts.pop() ?? "";
    for (const part2 of parts) {
      let event = "message";
      const data = [];
      for (const line of part2.split("\n")) {
        if (line.startsWith("event: ")) event = line.slice(7);
        else if (line.startsWith("data: ")) data.push(line.slice(6));
      }
      if (data.length) yield { event, data: data.join("\n") };
    }
  }
}
var LiveSource = class {
  mode = "live";
  shopBase = "/shop/";
  state() {
    return getJson("/api/state");
  }
  content() {
    return getJson("/api/content");
  }
  // The password is sent in the request body only. It is not kept anywhere in the page.
  connect(form) {
    return post("/api/connect", form);
  }
  async *runStep(id) {
    await post(`/api/steps/${id}/run`);
    const res = await fetch(`/api/steps/${id}/output`);
    if (!res.ok || !res.body) throw await failure(res);
    for await (const message of readEvents(res)) {
      if (message.event === "done") return;
      yield JSON.parse(message.data);
    }
  }
  async result(id) {
    const res = await fetch(`/api/steps/${id}/result`);
    return res.ok ? await res.json() : void 0;
  }
  async prepare(id) {
    await post(`/api/steps/${id}/prepare`);
    const order = ["why", "connect", "install", "init", "model", "migrate", "backend", "shop", "rollback", "change", "existing", "next"];
    const mustRun = order.slice(0, order.indexOf(id)).filter((s) => !["why", "rollback"].includes(s));
    for (; ; ) {
      const { statuses } = await this.state();
      if (mustRun.some((s) => statuses[s] === "failed")) {
        throw new StudioError("step_failed", "One of the earlier steps did not finish. Run it again.");
      }
      if (mustRun.every((s) => statuses[s] === "done")) return;
      await new Promise((r) => setTimeout(r, 1e3));
    }
  }
  activity(onEvent) {
    let source2;
    let timer;
    let stopped = false;
    const open = () => {
      if (stopped) return;
      source2 = new EventSource("/shop-activity");
      source2.onmessage = (m) => onEvent(JSON.parse(m.data));
      source2.onerror = () => {
        source2?.close();
        if (!stopped) timer = setTimeout(open, 2e3);
      };
    };
    open();
    return () => {
      stopped = true;
      source2?.close();
      if (timer) clearTimeout(timer);
    };
  }
  async cleanup() {
    await post("/api/cleanup");
  }
};

// web/progress.ts
function stepDone(id, runs, status, seen) {
  if (runs) return status === "done";
  if (id === "rollback") return seen.refused || seen.leftForward;
  if (id === "next") return seen.viewed;
  return false;
}

// web/splitview.ts
function groupActivity(events) {
  const seen = /* @__PURE__ */ new Set();
  const groups = /* @__PURE__ */ new Map();
  for (const e of [...events].sort((a, b) => a.id - b.id)) {
    if (seen.has(e.id) || !e.requestId) continue;
    seen.add(e.id);
    let g = groups.get(e.requestId);
    if (!g) {
      g = { requestId: e.requestId, prisma: [], sql: [], firstId: e.id };
      groups.set(e.requestId, g);
    }
    if (e.simulated) g.simulated = true;
    if (e.kind === "request") g.request = e;
    else if (e.kind === "prisma") g.prisma.push(e);
    else if (e.kind === "sql") g.sql.push(e);
    else g.outcome = e;
  }
  return [...groups.values()].sort((a, b) => a.firstId - b.firstId);
}
function visibleGroups(groups, keep = 5) {
  const isRead = (g) => /^Browser asked: GET \/books\b/.test(g.request?.title ?? "");
  const interesting = groups.filter((g) => !isRead(g));
  return (interesting.length ? interesting : groups.slice(-1)).slice(-keep).reverse();
}
var SIMULATED = "Simulated in Tour mode from the SQL recorded in a real run. Use Live mode to run it on your own Db2.";
var NUMBERS = { 1: "\u2460", 2: "\u2461", 3: "\u2462", 4: "\u2463" };
function node(tag, className = "", text = "") {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}
function part(n, title, kind = "") {
  const box = node("div", `hop ${kind}`.trim());
  const head = node("div", "hop-title");
  head.append(node("span", "hop-num", NUMBERS[n]), document.createTextNode(` ${title}`));
  const body = node("div", "hop-body");
  box.append(head, body);
  return { box, body };
}
function renderGroup(g) {
  const card = node("article", "request");
  card.dataset["requestId"] = g.requestId;
  const outcomeKind = g.outcome?.kind ?? "pending";
  card.dataset["outcome"] = outcomeKind;
  const one = part(1, "Browser asked");
  one.body.append(node("code", "", (g.request?.title ?? "").replace(/^Browser asked:\s*/, "") || "a request"));
  const two = part(2, "Prisma code");
  if (g.prisma.length) for (const p of g.prisma) two.body.append(node("code", "", p.detail ?? p.title));
  else two.body.append(node("span", "muted", "No custom code: Prisma built the query itself."));
  const three = part(3, "SQL Db2 ran");
  if (g.sql.length === 0) three.body.append(node("span", "muted", "Waiting for Db2."));
  for (const s of g.sql) {
    const line = node("div", "sql-line");
    const code = node("code", "", s.detail ?? s.title);
    code.tabIndex = 0;
    line.append(code);
    if (s.durationMs !== void 0) line.append(node("span", "ms", `${s.durationMs} ms`));
    three.body.append(line);
  }
  const result = g.outcome;
  const four = part(4, result?.kind === "rollback" ? "Rolled back" : result?.kind === "error" ? "Error" : "Result", result?.kind ?? "");
  if (!result) four.body.append(node("span", "muted", "Waiting for the answer."));
  else {
    four.body.append(node("strong", "", result.title));
    if (result.detail) four.body.append(node("span", "", ` ${result.detail}`));
  }
  card.append(one.box, two.box, three.box, four.box);
  if (g.simulated) card.append(node("p", "muted simulated-note", SIMULATED));
  return card;
}
function mountSplitView(host, shopUrl, keep = 5) {
  host.replaceChildren();
  host.classList.add("split");
  const left = node("section", "split-left");
  left.setAttribute("aria-label", "The shop (frontend)");
  left.append(node("h3", "", "The shop (frontend)"));
  const frame = node("iframe", "shop-frame");
  frame.title = "The Db2 Books shop";
  frame.src = shopUrl;
  left.append(frame);
  const right = node("section", "split-right");
  right.setAttribute("aria-label", "Behind the scenes (backend)");
  right.append(node("h3", "", "Behind the scenes (backend)"));
  const empty = node("p", "muted", "Click a Buy button in the shop. What the backend does shows up here.");
  const list = node("div", "requests");
  list.setAttribute("aria-live", "polite");
  right.append(empty, list);
  host.append(left, right);
  let events = [];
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
    }
  };
}

// web/demo.ts
var RUNS = {
  why: false,
  connect: true,
  install: true,
  init: true,
  model: true,
  migrate: true,
  backend: true,
  shop: true,
  rollback: false,
  change: true,
  existing: true,
  next: false
};
var FILE_CAPTIONS = {
  "prisma.config.ts": "Tells Prisma which database to use and where the data model file is.",
  "src/prisma/contract.prisma": "The data model: authors, books, customers, orders and order lines.",
  "src/prisma/contract-v2.prisma": "The same data model with one new line: a star rating for each book.",
  "src/prisma/inferred.prisma": "The data model Prisma wrote by reading the tables that were already in Db2.",
  "src/app.ts": "The backend's three jobs: list the books, place an order, report sales.",
  "src/orders.ts": "Placing an order: check the stock and save everything in one transaction.",
  "src/prisma/db.ts": "Connects the backend to Db2 through Prisma."
};
var EVENT_WORDS = {
  request: "The shop in the browser asked the backend for something.",
  prisma: "The backend asked Prisma, in a line of code, to do the job.",
  sql: "Prisma turned that into SQL and Db2 ran it.",
  result: "The backend sent the answer back to the browser.",
  rollback: "Db2 undid the whole order, so nothing was left half saved.",
  error: "Something went wrong, and the backend said so."
};
var $ = (id) => document.getElementById(id);
function h(tag, className = "", text = "") {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}
function setText(el, text) {
  el.replaceChildren();
  for (const part2 of text.split(/(https?:\/\/[^\s]+)/)) {
    if (/^https?:\/\//.test(part2)) {
      const url = part2.replace(/[.,;)]+$/, "");
      const a = h("a", "", url);
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      el.append(a, part2.slice(url.length));
    } else if (part2) el.append(part2);
  }
}
function extractSql(output) {
  const text = output.map((o) => o.text).join("\n");
  return (text.match(/\b(?:CREATE|ALTER|DROP)\s+(?:TABLE|INDEX|SCHEMA|UNIQUE)[\s\S]*?;/gi) ?? []).join("\n\n");
}
async function startDemo(source2) {
  const content = await source2.content();
  const { steps: story, glossary } = content;
  const steps = story.steps;
  let state = await source2.state();
  let index = Math.max(0, Math.min(steps.length - 1, Number(/^#step-(\d+)$/.exec(location.hash)?.[1] ?? 1) - 1));
  const buffers = /* @__PURE__ */ new Map();
  const busy = /* @__PURE__ */ new Set();
  const results = /* @__PURE__ */ new Map();
  const uis = /* @__PURE__ */ new Map();
  let events = [];
  const seen = /* @__PURE__ */ new Set();
  const seenKeys = /* @__PURE__ */ new Set();
  let eventNo = 0;
  let log = [];
  let split;
  let stopActivity;
  let connectPanel;
  const viewed = /* @__PURE__ */ new Set();
  const leftForward = /* @__PURE__ */ new Set();
  const refused = /* @__PURE__ */ new Set();
  initPopover(document, glossary);
  $("story-title").textContent = story.title;
  $("mode-badge").textContent = source2.mode === "live" ? "Live mode" : "Tour mode";
  if (source2.mode === "tour") {
    $("cleanup-btn").hidden = true;
    $("cleanup-btn").nextElementSibling.setAttribute("hidden", "");
  }
  const toast = (text) => {
    const t = $("toast");
    t.textContent = text;
    t.hidden = false;
    setTimeout(() => t.hidden = true, 3500);
  };
  const addLog = (what, why, bad = false) => {
    log.push({ what, why, bad });
    drawHood();
  };
  const step = () => steps[index];
  const shopUrl = (id) => source2.shopFor?.(id) ?? source2.shopBase;
  const statusOf = (id) => state.statuses[id] ?? "idle";
  function drawPill() {
    const pill = $("db-pill");
    pill.textContent = dbPillText(state);
    pill.className = `pill ${state.connected ? "pill-on" : "pill-off"}`;
  }
  function drawNav() {
    const ol = $("stepnav");
    ol.replaceChildren();
    steps.forEach((s, i) => {
      const tick = stepDone(s.id, RUNS[s.id], statusOf(s.id), { viewed: viewed.has(s.id), leftForward: leftForward.has(s.id), refused: refused.has(s.id) });
      const li = h("li", `${i === index ? "current" : ""} ${tick ? "done" : ""}`.trim());
      const b = h("button");
      b.type = "button";
      b.append(h("span", "num", String(i + 1)), document.createTextNode(s.navLabel));
      if (i === index) b.setAttribute("aria-current", "step");
      b.addEventListener("click", () => go(i));
      li.append(b);
      ol.append(li);
    });
  }
  async function refresh() {
    state = await source2.state();
    drawPill();
    drawNav();
    if (state.statuses.shop === "done") ensureActivity();
  }
  function ensureActivity() {
    if (stopActivity) return;
    stopActivity = source2.activity((incoming) => {
      const key = `${incoming.requestId ?? ""}:${incoming.id}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      const e = { ...incoming, id: ++eventNo };
      seen.add(e.id);
      if (e.kind === "rollback") {
        refused.add("rollback");
        drawNav();
      }
      events.push(e);
      if (events.length > 300) events = events.slice(-300);
      split?.add(e);
      drawHood();
    });
  }
  function haltActivity() {
    stopActivity?.();
    stopActivity = void 0;
  }
  function drawHood() {
    const act = $("activity-list");
    const items = [];
    for (const l of log.slice(-60)) {
      const d = h("div", `entry ${l.bad ? "bad" : ""}`.trim());
      d.append(h("div", "what", l.what), h("p", "why", l.why));
      items.push(d);
    }
    for (const e of events.slice(-60)) {
      const d = h("div", `entry ${e.kind === "error" || e.kind === "rollback" ? "bad" : ""}`.trim());
      d.append(h("div", "what", e.title), h("p", "why", EVENT_WORDS[e.kind]));
      items.push(d);
    }
    act.replaceChildren(...items.length ? items : [h("p", "small hood-muted", "Nothing has happened yet.")]);
    const sql = events.filter((e) => e.kind === "sql").slice(-80);
    $("sql-list").replaceChildren(
      ...sql.length ? sql.map((e) => {
        const d = h("div", "entry");
        d.append(h("div", "what", e.title));
        const pre = h("pre");
        pre.textContent = (e.detail ?? "").replace(/:\/\/[^@\s/]+@/g, "://***@");
        d.append(pre, h("div", "stat", `${e.durationMs ?? 0} ms${e.rows !== void 0 ? ` \xB7 ${e.rows} rows` : ""}${e.simulated ? " \xB7 simulated from a recorded run" : ""}`));
        return d;
      }) : [h("p", "small hood-muted", "No SQL yet. Open the shop and click something.")]
    );
  }
  function appendLine(term, out) {
    const line = h("div", out.stream, out.text);
    term.append(line);
    term.scrollTop = term.scrollHeight;
  }
  function needsEarlier(id) {
    if (source2.mode === "tour") return false;
    const i = steps.findIndex((s) => s.id === id);
    return steps.slice(0, i).some((s) => RUNS[s.id] && statusOf(s.id) !== "done");
  }
  function setStatus(ui, id) {
    const s = busy.has(id) ? "running" : statusOf(id);
    ui.status.className = `status ${s}`;
    ui.status.textContent = { idle: "Not run yet", running: "Running\u2026", done: "Done", failed: "Did not finish" }[s];
    ui.button.disabled = s === "running" || needsEarlier(id) || !state.connected;
  }
  function renderResult(id, ui, result) {
    ui.result.replaceChildren();
    split = void 0;
    if (!result) return;
    const sql = id === "migrate" || id === "change" ? extractSql(result.output) : "";
    if (sql) {
      const panel = h("div", "panel");
      panel.append(h("h2", "", "The Db2 SQL Prisma wrote"));
      const pre = h("pre", "codebox");
      const code = h("code", "", sql);
      code.id = `sql-${id}`;
      pre.append(code);
      pre.tabIndex = 0;
      panel.append(pre);
      ui.result.append(panel);
    }
    const files = Object.entries(result.files ?? {});
    if (files.length) {
      const wrap = h("div", "files");
      files.forEach(([name, text], i) => {
        const card = h("div", "file");
        card.append(h("div", "name", name));
        const cap = h("p", "caption", FILE_CAPTIONS[name] ?? "A file this step wrote.");
        cap.dataset["gloss"] = "";
        card.append(cap);
        const d = h("details");
        d.open = files.length <= 2 && i === 0;
        d.append(h("summary", "", "Show the file"));
        const pre = h("pre", "codebox");
        pre.append(h("code", "", text));
        pre.tabIndex = 0;
        d.append(pre);
        card.append(d);
        wrap.append(card);
      });
      ui.result.append(wrap);
      const inferred = result.files?.["src/prisma/inferred.prisma"];
      if (inferred !== void 0) {
        const n = (inferred.match(/^model\s/gm) ?? []).length;
        const p = h("p", "success", `Prisma wrote an inferred data model with ${n} models.`);
        p.id = "inferred-count";
        ui.result.prepend(p);
      }
    }
    const data = result.data;
    if (data?.tables?.length) {
      const panel = h("div", "panel");
      panel.append(h("h2", "", `Tables Db2 lists in schema ${data.schema ?? ""}`));
      const ul = h("ul", "tables");
      for (const t of data.tables) {
        const li = h("li");
        li.append(document.createTextNode(t.name + " "), h("span", "cols", `(${t.columns} columns)`));
        ul.append(li);
      }
      panel.append(ul);
      ui.result.append(panel);
    }
    if (id === "shop" || id === "change") {
      const host = h("div");
      host.id = "split-host";
      ui.result.append(host);
      split = mountSplitView(host, shopUrl(id));
      ensureActivity();
      if (source2.mode === "live") for (const e of events) split.add(e);
    }
    glossify(ui.result);
  }
  async function run(id) {
    if (busy.has(id)) return;
    busy.add(id);
    buffers.set(id, []);
    uis.get(id)?.term.replaceChildren();
    if (id === "change") haltActivity();
    if (uis.has(id)) setStatus(uis.get(id), id);
    const started = Date.now();
    let failed = "";
    try {
      for await (const out of source2.runStep(id)) {
        buffers.get(id).push(out);
        const ui2 = uis.get(id);
        if (ui2) appendLine(ui2.term, out);
      }
    } catch (error) {
      failed = error instanceof Error ? error.message : String(error);
    }
    busy.delete(id);
    await refresh().catch(() => {
    });
    const s = steps.find((x) => x.id === id);
    if (failed || statusOf(id) === "failed") {
      addLog(`${s.navLabel}: did not finish`, failed || "The step stopped with an error. Read the output and run it again.", true);
    } else {
      addLog(`${s.navLabel}: done in ${Math.max(1, Math.round((Date.now() - started) / 1e3))} s`, s.intro.split(". ")[0].replace(/\.$/, "") + ".");
      const r = await source2.result(id);
      if (r) results.set(id, r);
    }
    if (failed) {
      const ui2 = uis.get(id);
      if (ui2) {
        appendLine(ui2.term, { stream: "stderr", text: failed, at: 0 });
        buffers.get(id).push({ stream: "stderr", text: failed, at: 0 });
      }
    }
    if (id === "change" || state.statuses.shop === "done") ensureActivity();
    const ui = uis.get(id);
    if (ui && steps[index].id === id) {
      setStatus(ui, id);
      renderResult(id, ui, results.get(id));
    }
  }
  function runPanel(s) {
    const id = s.id;
    const panel = h("div", "panel");
    const line = h("div", "status-line");
    const button = h("button", "btn btn-primary", s.liveButton ?? "Run this step");
    button.type = "button";
    const status = h("span", "status");
    line.append(button, status);
    const term = h("div", "terminal");
    term.setAttribute("role", "log");
    term.setAttribute("aria-live", "polite");
    term.setAttribute("aria-label", "Step output");
    term.tabIndex = 0;
    const result = h("div");
    const ui = { term, status, button, result };
    uis.set(id, ui);
    panel.append(line);
    if (!state.connected && id !== "connect") {
      const msg = h("p", "note", "Connect to Db2 first (step 2). Then this step can run.");
      panel.append(msg);
    } else if (needsEarlier(id)) {
      const prep = h("button", "btn btn-secondary", "Prepare earlier steps");
      prep.type = "button";
      const msg = h("p", "small muted", "Some earlier steps have not run yet. This runs them for you, in order. It can take a few minutes.");
      prep.addEventListener("click", async () => {
        prep.disabled = true;
        msg.textContent = "Running the earlier steps\u2026";
        try {
          await source2.prepare(id);
          await refresh();
          renderStep();
        } catch (error) {
          prep.disabled = false;
          msg.textContent = error instanceof Error ? error.message : String(error);
          msg.className = "error";
        }
      });
      line.append(prep);
      panel.append(msg);
    }
    panel.append(term, result);
    button.addEventListener("click", () => void run(id));
    setStatus(ui, id);
    for (const out of buffers.get(id) ?? []) appendLine(term, out);
    const present = async () => {
      const r = results.get(id) ?? await source2.result(id);
      if (!r) return;
      results.set(id, r);
      if (!buffers.get(id)?.length) for (const out of r.output) appendLine(term, out);
      if (uis.get(id) === ui) renderResult(id, ui, r);
    };
    const st = statusOf(id);
    if (st === "running" && !busy.has(id)) void run(id);
    else if (st === "done" && !busy.has(id)) void present();
    else if (st === "idle" && source2.show) {
      void source2.show(id).then(refresh).then(() => {
        if (uis.get(id) !== ui) return;
        setStatus(ui, id);
        return present();
      });
    }
    return panel;
  }
  function recordedServerPanel() {
    const panel = h("div", "panel");
    const p = h("p", "success", `The tour was recorded on ${state.displayUrl ?? "a Db2 server"} (Db2 ${state.db2Version ?? ""}).`);
    p.id = "connect-summary";
    panel.append(p);
    return panel;
  }
  function buildConnectPanel(s) {
    const panel = h("div", "panel");
    const summary = h("p", "success");
    summary.id = "connect-summary";
    summary.setAttribute("role", "status");
    summary.hidden = true;
    const form = h("form", "form-grid");
    form.id = "connect-form";
    form.method = "post";
    form.action = "#";
    form.autocomplete = "off";
    const field = (label, name, type, attrs = {}, optional = false) => {
      const l = h("label", "", label);
      if (optional) l.append(" ", h("span", "optional", "optional"));
      const input = h("input");
      input.name = name;
      input.type = type;
      input.id = `f-${name}`;
      for (const [k, v] of Object.entries(attrs)) input.setAttribute(k, v);
      l.append(input);
      return { l, input };
    };
    const checkLabel = h("label", "wide check");
    const check = h("input");
    check.type = "checkbox";
    check.id = "f-local";
    checkLabel.append(check, " My Db2 is running in Docker or Podman on this computer");
    const help = h("p", "wide form-help");
    help.id = "local-help";
    help.hidden = true;
    help.append(
      "The studio reaches your computer through the name ",
      h("code", "", "host.docker.internal"),
      ". This works for a Db2 started by the IBM Db2 VS Code extension, Colima or Podman. Keep the Db2 port published to your computer (often ",
      h("code", "", "50000"),
      "), and do not type the private container address (it often starts with ",
      h("code", "", "10."),
      "). The password is sent only to this studio, on this computer."
    );
    const host = field("Host", "host", "text", { required: "", placeholder: "db2.example.com", autocomplete: "off" });
    const port = field("Port", "port", "text", { required: "", inputmode: "numeric", placeholder: "50000", autocomplete: "off" });
    const db = field("Database", "database", "text", { required: "", placeholder: "BLUDB", autocomplete: "off" });
    const user = field("User", "user", "text", { required: "", autocomplete: "off" });
    const pw = field("Password", "password", "password", { required: "", autocomplete: "new-password" });
    const schema = field("Schema", "schema", "text", { placeholder: "DEMO_BOOKSHOP", autocomplete: "off" }, true);
    const submit = h("button", "btn btn-primary wide", s.liveButton ?? "Connect to Db2");
    submit.type = "submit";
    submit.id = "connect-btn";
    const err = h("div", "error wide");
    err.id = "connect-error";
    err.setAttribute("role", "alert");
    err.hidden = true;
    form.append(checkLabel, help, host.l, port.l, db.l, user.l, pw.l, schema.l, submit);
    let typedHost = "";
    check.addEventListener("change", () => {
      help.hidden = !check.checked;
      if (check.checked) {
        typedHost = host.input.value;
        host.input.value = "host.docker.internal";
        host.input.readOnly = true;
      } else {
        host.input.readOnly = false;
        host.input.value = typedHost;
      }
    });
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      err.hidden = true;
      submit.disabled = true;
      try {
        const result = await source2.connect({
          host: host.input.value,
          port: port.input.value,
          database: db.input.value,
          user: user.input.value,
          password: pw.input.value,
          dbOnThisComputer: check.checked,
          ...schema.input.value.trim() ? { schema: schema.input.value.trim() } : {}
        });
        pw.input.value = "";
        summary.textContent = `Connected to ${result.displayUrl} (Db2 ${result.serverVersion}).`;
        summary.hidden = false;
        addLog("Connected to Db2", `The studio reached ${result.displayUrl} and checked that it is Db2 12.1 or later.`);
        await refresh();
        for await (const out of source2.runStep("connect")) buffers.set("connect", [...buffers.get("connect") ?? [], out]);
        await refresh();
      } catch (error) {
        err.textContent = error instanceof Error ? error.message : String(error);
        err.hidden = false;
        addLog("Could not connect to Db2", err.textContent, true);
      } finally {
        submit.disabled = false;
      }
    });
    panel.append(summary, form, err);
    return panel;
  }
  function glossify(root) {
    for (const el of root.querySelectorAll("[data-gloss]")) wrapTerms(el, glossary);
  }
  function renderStep() {
    const s = step();
    split = void 0;
    uis.clear();
    $("step-label").textContent = `STEP ${index + 1} OF ${steps.length} \xB7 ${s.navLabel}`;
    $("headline").textContent = s.headline;
    setText($("intro"), s.intro);
    $("say").textContent = s.whatToSay;
    $("tip").textContent = s.tip;
    const bar = $("progress-fill").parentElement;
    bar.setAttribute("aria-valuenow", String(index + 1));
    bar.setAttribute("aria-valuetext", `Step ${index + 1} of ${steps.length}`);
    $("progress-fill").style.width = `${(index + 1) / steps.length * 100}%`;
    const flow = $("flow");
    flow.replaceChildren();
    (s.flow ?? []).forEach((text, i) => {
      if (i > 0) flow.append(h("span", "arrow", "\u2192"));
      const box = h("div", "box", text);
      box.dataset["gloss"] = "";
      flow.append(box);
    });
    flow.hidden = !s.flow;
    const note = $("tour-note");
    note.hidden = !(source2.mode === "tour" && s.tourNote);
    note.textContent = s.tourNote ?? "";
    const ev = $("evidence");
    ev.replaceChildren();
    const banner = source2.banner?.(s.id);
    if (banner) {
      const b = h("p", "tour-banner", banner);
      b.setAttribute("role", "note");
      ev.append(b);
    }
    if (s.id === "connect" && source2.mode === "tour") {
      ev.append(recordedServerPanel());
    } else if (s.id === "connect") {
      connectPanel ??= buildConnectPanel(s);
      ev.append(connectPanel);
      if (state.connected) {
        const sum = connectPanel.querySelector("#connect-summary");
        if (sum.hidden) {
          sum.textContent = `Connected to ${state.displayUrl ?? "Db2"} (Db2 ${state.db2Version ?? ""}).`;
          sum.hidden = false;
        }
      }
    } else if (RUNS[s.id]) {
      ev.append(runPanel(s));
    } else if (s.id === "rollback") {
      ev.append(rollbackPanel(s));
    }
    $("back-btn").toggleAttribute("disabled", index === 0);
    $("next-btn").hidden = index === steps.length - 1;
    $("home-btn").hidden = index !== steps.length - 1;
    viewed.add(s.id);
    drawNav();
    glossify(document.getElementById("main"));
    document.title = `${s.navLabel} \xB7 ${story.title}`;
  }
  function rollbackPanel(s) {
    const panel = h("div", "panel");
    if (source2.mode === "tour" || statusOf("shop") === "done") {
      ensureActivity();
      const host = h("div");
      host.id = "split-host";
      panel.append(h("p", "small muted", `Try it: ${s.liveButton ?? ""}. The right side shows what Db2 did.`));
      panel.append(host);
      split = mountSplitView(host, shopUrl(s.id));
      if (source2.mode === "live") for (const e of events) split.add(e);
      return panel;
    }
    const msg = h("p", "note", state.connected ? "The shop is not open yet. Open it first, or let the studio run the earlier steps for you." : "Connect to Db2 first (step 2).");
    panel.append(msg);
    if (state.connected) {
      const prep = h("button", "btn btn-secondary", "Prepare earlier steps");
      prep.type = "button";
      prep.addEventListener("click", async () => {
        prep.disabled = true;
        msg.textContent = "Running the earlier steps and opening the shop\u2026 This can take a few minutes.";
        try {
          await source2.prepare("rollback");
          await refresh();
          renderStep();
        } catch (error) {
          prep.disabled = false;
          msg.textContent = error instanceof Error ? error.message : String(error);
          msg.className = "error";
        }
      });
      panel.append(prep);
    }
    return panel;
  }
  function go(i) {
    if (i > index) leftForward.add(steps[index].id);
    index = Math.max(0, Math.min(steps.length - 1, i));
    history.replaceState(null, "", `#step-${index + 1}`);
    renderStep();
    $("main").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  $("back-btn").addEventListener("click", () => go(index - 1));
  $("next-btn").addEventListener("click", () => go(index + 1));
  const hood = $("hood");
  const toggle = $("hood-toggle");
  toggle.addEventListener("click", () => {
    hood.hidden = !hood.hidden;
    toggle.setAttribute("aria-expanded", String(!hood.hidden));
    drawHood();
  });
  const tabs = [
    [$("tab-activity"), $("view-activity")],
    [$("tab-sql"), $("view-sql")]
  ];
  for (const [tab] of tabs) {
    tab.addEventListener("click", () => {
      for (const [t, v] of tabs) {
        t.setAttribute("aria-selected", String(t === tab));
        t.tabIndex = t === tab ? 0 : -1;
        v.hidden = t !== tab;
      }
    });
  }
  const gDialog = $("glossary-dialog");
  $("glossary-list").replaceChildren(
    ...Object.keys(glossary).sort((a, b) => a.localeCompare(b)).flatMap((term) => {
      const dt = h("dt", "", term);
      const dd = h("dd", "", glossary[term].short);
      return [dt, dd];
    })
  );
  $("glossary-btn").addEventListener("click", () => gDialog.showModal());
  const cDialog = $("cleanup-dialog");
  $("cleanup-btn").addEventListener("click", () => cDialog.showModal());
  $("cleanup-no").addEventListener("click", () => cDialog.close());
  $("cleanup-yes").addEventListener("click", async () => {
    cDialog.close();
    haltActivity();
    try {
      await source2.cleanup();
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
      toast("Cleaned up. The demo can start again from the beginning.");
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error));
    }
  });
  drawPill();
  drawHood();
  renderStep();
  if (state.statuses.shop === "done") ensureActivity();
}
if (typeof document !== "undefined" && document.getElementById("stepnav") && !document.querySelector('meta[name="studio-mode"][content="tour"]')) {
  startDemo(new LiveSource()).catch((error) => {
    const main = document.getElementById("main");
    if (main) main.prepend(Object.assign(h("p", "error"), { textContent: `The studio could not start: ${error instanceof Error ? error.message : error}` }));
  });
}

// web/landing.ts
async function initLanding(source2) {
  const [state, content] = await Promise.all([source2.state(), source2.content()]);
  document.getElementById("mode-badge").textContent = state.mode === "live" ? "Live mode" : "Tour mode";
  const pill = document.getElementById("db-pill");
  pill.textContent = dbPillText(state);
  pill.className = `pill ${state.connected ? "pill-on" : "pill-off"}`;
  document.getElementById("story-title").textContent = content.steps.title;
}
var isTour = () => !!document.querySelector('meta[name="studio-mode"][content="tour"]');
if (typeof document !== "undefined" && document.getElementById("story-title") && !isTour()) {
  initLanding(new LiveSource()).catch(() => {
  });
}

// web/tour-source.ts
var STEP_ORDER = ["why", "connect", "install", "init", "model", "migrate", "backend", "shop", "rollback", "change", "existing", "next"];
var RUNS2 = new Set(STEP_ORDER.filter((s) => !["why", "rollback", "next"].includes(s)));
var MAX_REPLAY_MS = 4e3;
var EVENT_GAP_MS = 120;
var sleepFor = (ms) => new Promise((r) => setTimeout(r, ms));
var same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
var TourSource = class _TourSource {
  mode = "tour";
  shopBase = "shop/index.html";
  #content;
  #recordings;
  #sleep;
  #statuses = Object.fromEntries(STEP_ORDER.map((id) => [id, "idle"]));
  #listeners = /* @__PURE__ */ new Set();
  #shopStep;
  #shop;
  #nextEventId = 1;
  #replayNo = 0;
  #replaying = Promise.resolve();
  constructor(content, recordings, sleep = sleepFor) {
    this.#content = content;
    this.#recordings = new Map(recordings.map((r) => [r.step, r]));
    this.#sleep = sleep;
    this.#statuses.connect = "done";
  }
  /** Reads content and the 12 recordings from the folder `data/` of the static site. */
  static async load(getJson2) {
    const content = await getJson2("data/content.json");
    const recordings = await Promise.all(
      STEP_ORDER.map((id, i) => getJson2(`data/recordings/${String(i).padStart(2, "0")}-${id}.json`))
    );
    return new _TourSource(content, recordings);
  }
  #rec(id) {
    return this.#recordings.get(id);
  }
  /** "Recorded on 17 December 2026 on Db2 12.1.0.0, package from the release file" */
  banner(id) {
    const rec = this.#rec(id) ?? this.#rec("connect");
    if (!rec) return void 0;
    const date = new Date(rec.recordedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    return `Recorded on ${date} on Db2 ${rec.db2Version}, package from ${rec.packageSource === "npm" ? "npm" : "the release file"}`;
  }
  async state() {
    const connect = this.#rec("connect");
    const text = connect?.result.output.map((o) => o.text).join("\n") ?? "";
    const displayUrl = /Connected to (\S+)/.exec(text)?.[1];
    return {
      mode: "tour",
      connected: true,
      ...connect ? { db2Version: connect.db2Version } : {},
      ...displayUrl ? { displayUrl } : {},
      statuses: { ...this.#statuses },
      ...this.banner("connect") ? { recordedNote: this.banner("connect") } : {}
    };
  }
  async content() {
    return this.#content;
  }
  async connect(_form) {
    throw new StudioError("tour_mode", "Tour mode shows a recorded run and does not connect to Db2. Use Live mode to connect.");
  }
  /** Replays the recorded output with its original timing, squeezed to 4 seconds at most. */
  async *runStep(id) {
    const output = this.#rec(id)?.result.output ?? [];
    const length = output.at(-1)?.at ?? 0;
    const factor = length > MAX_REPLAY_MS ? MAX_REPLAY_MS / length : 1;
    let previous = 0;
    for (const line of output) {
      await this.#sleep(Math.floor((line.at - previous) * factor));
      previous = line.at;
      yield line;
    }
    this.#statuses[id] = "done";
  }
  async result(id) {
    return this.#statuses[id] === "done" ? this.#rec(id)?.result : void 0;
  }
  /** Tour mode: a step is viewable at once. Its recorded output is there without a replay. */
  async show(id) {
    if (RUNS2.has(id)) this.#statuses[id] = "done";
  }
  async prepare(id) {
    for (const earlier of STEP_ORDER.slice(0, STEP_ORDER.indexOf(id))) {
      if (RUNS2.has(earlier)) this.#statuses[earlier] = "done";
    }
  }
  activity(onEvent) {
    this.#listeners.add(onEvent);
    return () => void this.#listeners.delete(onEvent);
  }
  async cleanup() {
    for (const id of STEP_ORDER) this.#statuses[id] = id === "connect" ? "done" : "idle";
  }
  /** Where the frame for a step loads from. */
  shopFor(id) {
    return `${this.shopBase}?step=${id}`;
  }
  /** Resolves when the backend events of every answered exchange have been shown. */
  whenReplayed() {
    return this.#replaying;
  }
  gate = {
    begin: (step) => {
      this.#shopStep = STEP_ORDER.find((s) => s === step);
      this.#shop = this.#shopStep ? this.#startShop(this.#shopStep) : void 0;
    },
    answer: async (request) => {
      const shop = this.#shop;
      if (!shop) return { notRecorded: true };
      const exact = shop.exact ? shop.recorded[shop.cursor] : void 0;
      if (exact && exact.request.method === request.method && exact.request.path === request.path && same(exact.request.body, request.body)) {
        shop.cursor++;
        const lines = request.body?.lines;
        if (exact.response.status === 201 && lines) this.#order(shop, lines[0], exact.response.body.orderId);
        this.#replay(exact.activity);
        return exact.response;
      }
      return this.#simulate(shop, request);
    },
    next: () => {
      const shop = this.#shop;
      return shop?.exact ? shop.recorded.slice(shop.cursor).find((e) => e.request.method !== "GET")?.request : void 0;
    }
  };
  /** The shop of one step: the stock as recorded, and the recorded exchanges still to be replayed as they were. */
  #startShop(step) {
    const recorded = this.#rec(step)?.exchanges ?? [];
    const list = recorded.find((e) => e.request.method === "GET" && e.response.status === 200);
    if (!list) return void 0;
    const done = this.#rec("shop")?.exchanges?.find((e) => e.response.status === 201)?.response.body;
    return {
      books: structuredClone(list.response.body.books),
      recorded,
      cursor: 0,
      exact: true,
      list,
      // The first order of the shop step has the recorded number; later steps start after it.
      nextOrderId: (done?.orderId ?? 1) + (step === "shop" ? 0 : 1)
    };
  }
  #order(shop, line, orderId) {
    const book = shop.books.find((b) => b.id === line.bookId);
    if (book) book.stock -= line.quantity;
    shop.nextOrderId = orderId + 1;
  }
  /** The shop's rules, for a click that was not recorded: the stock comes from the recording, the SQL is the recorded SQL. */
  #simulate(shop, request) {
    if (request.method === "GET" && request.path === "/api/books") {
      this.#replay(shop.list.activity, true);
      return { status: 200, body: { books: structuredClone(shop.books) } };
    }
    const line = request.body?.lines?.[0];
    const book = shop.books.find((b) => b.id === line?.bookId);
    if (request.method !== "POST" || request.path !== "/api/orders" || !line || !book) return { notRecorded: true };
    shop.exact = false;
    const refused = line.quantity > book.stock;
    const template = this.#rec(refused ? "rollback" : "shop")?.exchanges?.find((e) => e.response.status === (refused ? 409 : 201));
    if (!template) return { notRecorded: true };
    const prisma = `lines: [{ book: "${book.title}", quantity: ${line.quantity} }]`;
    if (refused) {
      this.#replay(template.activity, true, (e) => ({
        ...e.kind === "prisma" ? { detail: e.detail?.replace("lines: 1", prisma) } : {},
        ...e.kind === "rollback" ? { detail: `Book ${book.id} has ${book.stock} left` } : {}
      }));
      return { status: 409, body: { ...template.response.body, ..."bookId" in template.response.body ? { bookId: book.id } : {}, available: book.stock } };
    }
    const orderId = shop.nextOrderId;
    this.#order(shop, line, orderId);
    this.#replay(template.activity, true, (e) => ({
      ...e.kind === "prisma" ? { detail: e.detail?.replace("lines: 1", prisma) } : {},
      ...e.kind === "result" ? { detail: `Order ${orderId} saved. "${book.title}" has ${book.stock} left.` } : {}
    }));
    return { status: 201, body: { orderId, totalCents: book.priceCents * line.quantity } };
  }
  /** Shows the recorded backend events one after the other, with new ids so a second visit does not clash with the first. */
  #replay(events, simulated = false, patch = () => ({})) {
    const no = ++this.#replayNo;
    const fresh = events.map((e) => ({
      ...e,
      ...patch(e),
      id: this.#nextEventId++,
      ...e.requestId ? { requestId: `${no}-${e.requestId}` } : {},
      ...simulated ? { simulated: true } : {}
    }));
    this.#replaying = this.#replaying.then(async () => {
      for (const e of fresh) {
        for (const fn of this.#listeners) fn(e);
        await this.#sleep(EVENT_GAP_MS);
      }
    });
  }
};

// web/tour.ts
var source = await TourSource.load(async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`The tour file ${url} is missing.`);
  return res.json();
});
window.tourGate = source.gate;
if (document.getElementById("stepnav")) await startDemo(source);
else await initLanding(source);
