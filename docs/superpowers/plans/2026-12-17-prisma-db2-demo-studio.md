# Prisma + Db2 Demo Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the "Db2 Books" demo studio: a real Express.js + Prisma ORM 8 + IBM Db2 bookshop, and a guided website that presents it in everyday English, live on a laptop (Live mode) or from recordings on a static host (Tour mode), with the shop and its backend activity side by side.

**Architecture:** Two npm workspaces. `examples/express-bookshop` is an ordinary Prisma 8 app on Db2 (Express API, a small shop frontend, and a Prisma middleware that reports every statement to an activity stream). `studio` is a Node.js/Express server plus plain HTML/CSS/TS pages: it connects to the presenter's Db2, runs a fixed list of steps against a scratch copy of the bookshop, streams their output to the page, and saves each step as a JSON recording; a static build of the same pages replays those recordings.

**Tech Stack:** Node 24, TypeScript 5.9, Express 5, Prisma ORM 8 (`@prisma/orm-*` 8.0.0-rc.28, CLI 8.0.0-rc.43), `prisma-ibm-db2` 0.1.0, `ibm_db` ^4.1.1, Vitest, Supertest, Playwright, esbuild (front-end bundles), Docker/Podman (`linux/amd64`).

**Spec:** [docs/superpowers/specs/2026-12-17-prisma-db2-demo-design.md](../specs/2026-12-17-prisma-db2-demo-design.md). Read it first; this plan does not repeat its reasons.

## Global Constraints

- Node `>=24`; ESM everywhere (`"type": "module"`); TypeScript `strict`.
- Prisma packages at exact versions: `@prisma/orm-framework`, `@prisma/orm-family-sql`, `@prisma/orm-toolchain` `8.0.0-rc.28`; `prisma` `8.0.0-rc.43`.
- `prisma-ibm-db2` comes from `vendor/prisma-ibm-db2-0.1.0.tgz` (git-ignored, made with `npm pack` from the package repo) until it is on npm; one constant, `PACKAGE_SOURCE` in `studio/src/config.ts`, says which, and recordings store it.
- Db2 LUW 12.1 or later. Older servers are refused with a plain message.
- Connection strings are `db2://user:password@host:port/DATABASE?CurrentSchema=SCHEMA` only (Prisma masks this form). Never `UID=…;PWD=…` in anything shown or saved.
- Passwords live in process memory only. Never in a file, log, recording, URL query string or error message.
- The demo creates, changes or drops only schema `DEMO_BOOKSHOP` (or a presenter-named existing schema, where it touches only the five bookshop tables and Prisma's `prisma_*` tables) and `DEMO_SAMPLE`.
- The studio listens on `127.0.0.1` only. Ports: studio `8095`, bookshop `8096` (inside the container both stay on loopback; the studio proxies the shop).
- The local-Db2 checkbox sets the host to `host.docker.internal` (the run command adds `--add-host=host.docker.internal:host-gateway`).
- Live tests read `DEMO_DB2_URL` (e.g. the local container on port 50001) and skip without it; they run one file at a time (`--no-file-parallelism`). Never point them at the shared real server.
- Words on screen: everyday English; every term in `studio/content/glossary.json` is underlined where it appears and explained on hover/tap.
- Look: same as the Db2 AI demo studio (`~/Projects/db2_haystack_local/db2_haystack/app/static/framework-demo.css`): IBM Plex Sans, IBM blue `#0f62fe`, greys `#f4f4f4`/`#e0e0e0`, white cards with 8px radius.
- Commits under the `ibmoss` identity (`git ibmoss` once per clone).

## Review Focus

1. **Bad connection details** (wrong password, unreachable host, a private container address such as `10.88.0.6`, empty field): a plain message that says what to check, the private-address hint pointing to the "Db2 on this computer" box, and the password never echoed. Test: Task 6.
2. **Db2 older than 12.1**: refused before any step runs, with the version named. Test: Task 6.
3. **Two orders for the last copy at the same moment**: exactly one succeeds, the other gets `409 out_of_stock`, stock never goes below 0. Test: Task 3.
4. **Presenter double-clicks Run or reloads during a step**: the step runs once; the reloaded page shows its current status and the rest of its output. Test: Task 7.
5. **A recording that contains a password, a `PWD=` string or a home folder path**: saving refuses it and the tour build fails. Test: Task 8.

---

## File structure

```
package.json                      npm workspaces: examples/express-bookshop, studio
vendor/                           packed prisma-ibm-db2 (git-ignored)
examples/express-bookshop/
  package.json  prisma.config.ts  tsconfig.json  .env.example
  src/prisma/contract.prisma      Author, Book, Customer, Order, OrderLine
  src/prisma/contract-v2.prisma   + Book.rating (step 10)
  src/prisma/db.ts                createDb(url, bus?)
  src/activity.ts                 ActivityBus, activityMiddleware()
  src/app.ts                      createApp({ db, bus })
  src/orders.ts                   placeOrder()
  src/seed.ts                     seed(db)
  src/server.ts                   starts the API + shop on PORT
  public/index.html shop.ts shop.css
  test/*.test.ts                  unit + *.live.test.ts
studio/
  package.json  tsconfig.json  Dockerfile  build-tour.ts
  src/config.ts                   ports, schema names, PACKAGE_SOURCE
  src/connection.ts               connection form -> Db2Connection
  src/redact.ts                   redact(), assertNoSecrets()
  src/steps.ts                    STEP_IDS, step definitions
  src/runner.ts                   StepRunner
  src/recordings.ts               Recording type, save/load
  src/server.ts                   HTTP API, SSE, shop proxy, static pages
  content/bookshop/steps.json     words of the 12 steps
  content/glossary.json           term -> plain explanation
  recordings/bookshop/*.json
  web/landing.html demo.html studio.css
  web/demo.ts glossary.ts splitview.ts live-source.ts tour-source.ts
  test/*.test.ts  e2e/*.spec.ts
.claude/skills/demo-smoke/SKILL.md
LEARNING_GUIDE.md  docs/presenter-guide.md  docs/tutorial.md
```

---

### Task 1: Bookshop data model, client and seed

**Files:**
- Create: root `package.json`, `.gitignore` additions (`vendor/`, `node_modules/`, `.env`), `examples/express-bookshop/{package.json,prisma.config.ts,tsconfig.json,.env.example}`, `src/prisma/contract.prisma`, `src/prisma/db.ts`, `src/seed.ts`, `migrations/` (planned by Prisma)
- Test: `examples/express-bookshop/test/seed.live.test.ts`

**Interfaces:**
- Produces: `createDb(url: string, options?: { middleware?: SqlMiddleware[] }): Db` in `src/prisma/db.ts` (wraps `db2({ contract, connectionString: url, middleware })`; `Db` is its return type); `seed(db: Db): Promise<{ authors: number; books: number; customers: number }>` (idempotent: upserts by `Book.isbn`, `Customer.email`, `Author.name`).

Contract (exact fields; relations as usual):
- `Author { id Int @id @default(autoincrement()); name String @unique; books Book[] }`
- `Book { id Int @id @default(autoincrement()); isbn String @unique; title String; priceCents Int; stock Int; authorId Int; author Author; lines OrderLine[] }`
- `Customer { id …; email String @unique; name String; orders Order[] }`
- `Order { id …; customerId Int; customer Customer; createdAt DateTime @default(now()); totalCents Int; lines OrderLine[] }`
- `OrderLine { id …; orderId Int; order Order @relation(onDelete: Cascade); bookId Int; book Book; quantity Int; priceCents Int }`

Seed data: 3 fictional authors, 6 fictional books (one with `stock: 1` titled "The Last Copy"), 2 customers (`ada@example.com`, `grace@example.com`).

- [ ] **Step 1:** Copy the tarball: `npm pack` in `prisma-ibm-db2/packages/prisma-ibm-db2` with `--pack-destination vendor/`. Write the package files; dependency `"prisma-ibm-db2": "file:../../vendor/prisma-ibm-db2-0.1.0.tgz"`; scripts `emit`, `plan`, `migrate`, `seed`, `start`, `test`, `test:live` (as in `prisma-ibm-db2/examples/basic`).
- [ ] **Step 2: Write the failing test** `seed.live.test.ts`: on `DEMO_DB2_URL` with `CurrentSchema=DEMO_BOOKSHOP_T1`, after `prisma db migrate`, `seed(db)` returns `{ authors: 3, books: 6, customers: 2 }`; running it twice leaves 6 books; "The Last Copy" has `stock` 1. `afterAll` drops the schema.
- [ ] **Step 3:** Run `npm run test:live -w examples/express-bookshop` — FAIL (no `seed`).
- [ ] **Step 4:** `npm run emit && npm run plan -- --name init`, then implement `createDb` and `seed`.
- [ ] **Step 5:** Run the live test — PASS. `npx tsc --noEmit` — no errors.
- [ ] **Step 6: Commit** `feat(bookshop): data model, client and seed`

### Task 2: Activity middleware

**Files:**
- Create: `examples/express-bookshop/src/activity.ts`
- Test: `test/activity.test.ts`, `test/activity.live.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type ActivityKind = 'request' | 'prisma' | 'sql' | 'result' | 'rollback' | 'error';
  interface ActivityEvent { id: number; at: string; requestId?: string; kind: ActivityKind; title: string; detail?: string; durationMs?: number; rows?: number }
  class ActivityBus { emit(e: Omit<ActivityEvent, 'id' | 'at'>): ActivityEvent; subscribe(fn: (e: ActivityEvent) => void): () => void; recent(limit?: number): ActivityEvent[] }  // keeps last 200
  function activityMiddleware(bus: ActivityBus): SqlMiddleware  // from '@prisma/orm-family-sql/runtime'
  const requestScope: AsyncLocalStorage<{ requestId: string }>
  ```
- The middleware follows Prisma's "Authoring custom middleware" query logger: `beforeEncode` stores `plan.sql`; `activityEnded` with `result.kind === 'statement'` emits `{ kind: 'sql', title: <first SQL keyword + table, e.g. "INSERT into Order">, detail: sql, durationMs: Math.round(result.latencyMs), rows }`, tagged with `requestScope.getStore()?.requestId`. Parameter values are never put in `detail`.

- [ ] **Step 1: Write the failing tests.** Unit: `ActivityBus` numbers events from 1, `recent()` returns at most 200 newest-last, `subscribe` returns an unsubscribe that stops delivery. Live: a `createDb(url, { middleware: [activityMiddleware(bus)] })` running `Book.where({ isbn }).first()` inside `requestScope.run({ requestId: 'r1' }, …)` emits one `sql` event with `requestId 'r1'`, `detail` starting with `SELECT`, `rows` 1, and no ISBN value in `detail`.
- [ ] **Step 2:** Run both — FAIL.
- [ ] **Step 3:** Implement `src/activity.ts`.
- [ ] **Step 4:** Run both — PASS.
- [ ] **Step 5: Commit** `feat(bookshop): activity middleware`

### Task 3: Bookshop API

**Files:**
- Create: `src/app.ts`, `src/orders.ts`
- Test: `test/api.live.test.ts` (Supertest)

**Interfaces:**
- Consumes: `createDb`, `seed`, `ActivityBus`, `requestScope`.
- Produces: `createApp(deps: { db: Db; bus: ActivityBus }): express.Express`; `placeOrder(db: Db, input: { customerEmail: string; lines: { bookId: number; quantity: number }[] }): Promise<{ orderId: number; totalCents: number }>`, throwing `OutOfStockError { bookId: number; available: number }`.
- Routes (JSON): `GET /api/books` → `{ books: { id, title, author, priceCents, stock, rating? }[] }` ordered by title; `POST /api/orders` → `201 { orderId, totalCents }`, `409 { error: 'out_of_stock', bookId, available }`, `400 { error: 'invalid_order', message }`; `GET /api/report/sales` → `{ orders, copiesSold, revenueCents, topBook }`; `GET /api/activity` → Server-Sent Events, one `data:` line per `ActivityEvent`, starting with `bus.recent(50)`.
- Every request runs inside `requestScope.run({ requestId })` and emits `request` (e.g. "Browser asked: POST /orders") and `result` or `error` events; the order route also emits a `prisma` event with the call as text (`db.orm.Order.create(…)`), and `rollback` when stock is short.
- `placeOrder` runs in `db.transaction`: for each line, decrement stock with a guarded update (`UPDATE … SET stock = stock - q WHERE id = ? AND stock >= q`, via the ORM or `db.sql`), throw `OutOfStockError` if 0 rows changed, then create the order and lines.

- [ ] **Step 1: Write the failing tests:** books list has 6 entries with author names; ordering 2 copies of a book with stock 5 returns 201 and stock becomes 3; ordering 2 copies of "The Last Copy" returns 409 `{ available: 1 }` and its stock stays 1 and no `Order` row was added; **two concurrent orders for "The Last Copy" (quantity 1 each, `Promise.all`) → exactly one 201 and one 409, final stock 0**; quantity 0 or unknown book → 400; the sales report after one 2-copy order shows `copiesSold: 2`; the SSE stream delivers a `request` event then at least one `sql` event for a books request.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement `placeOrder` and `createApp`.
- [ ] **Step 4:** Run — PASS.
- [ ] **Step 5: Commit** `feat(bookshop): API with orders, stock guard and sales report`

### Task 4: Shop frontend and server

**Files:**
- Create: `src/server.ts`, `public/index.html`, `public/shop.ts`, `public/shop.css`
- Test: `test/shop.e2e.spec.ts` (Playwright, live)

**Interfaces:**
- Consumes: `createApp`.
- Produces: `npm start` serves the shop at `/` and the API at `/api` on `127.0.0.1:${PORT ?? 8096}`. The shop reads its API base from `<meta name="api-base">` (default `/api`), so the studio can point it at a proxy or at the tour source. Each button has a stable `data-action` (`buy-<bookId>`, `buy-many-<bookId>`) used by the tour.
- UI: header "Db2 Books", a grid of book cards (title, author, price, "In stock: n", star rating when present), **Buy 1** and **Buy 3** buttons, a result banner ("Order 12 placed: $35.00" / "Sorry, only 1 copy left. Nothing was charged.").

- [ ] **Step 1: Write the failing e2e test:** open `/`, see 6 cards; click Buy 1 on a book with stock 5 → banner "Order … placed" and the card shows "In stock: 4"; click Buy 3 on "The Last Copy" → the "only 1 copy left" banner and stock still 1.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** Run — PASS.
- [ ] **Step 5: Commit** `feat(bookshop): shop page and server`

### Task 5: Change the business (rating)

**Files:**
- Create: `src/prisma/contract-v2.prisma` (= v1 + `Book.rating Int?`)
- Modify: `public/shop.ts` (stars when `rating` is present)
- Test: `test/rating.live.test.ts`

- [ ] **Step 1: Write the failing test:** in a fresh schema at v1 with seed data, point the config at v2, run `prisma contract emit` and `prisma migration plan --name add-rating`; the planned SQL contains `ALTER TABLE "Book" ADD COLUMN "rating" INTEGER`; after `prisma db migrate` the 6 books keep their rows and `GET /api/books` includes `rating: null`.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Add `contract-v2.prisma`; make `prisma.config.ts` read `CONTRACT` env (default v1). **Step 4:** Run — PASS.
- [ ] **Step 5: Commit** `feat(bookshop): v2 contract with book ratings`

### Task 6: Studio connection

**Files:**
- Create: `studio/package.json`, `studio/tsconfig.json`, `studio/src/config.ts`, `studio/src/connection.ts`, `studio/src/redact.ts`
- Test: `studio/test/connection.test.ts`, `studio/test/connection.live.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface ConnectForm { host: string; port: string; database: string; user: string; password: string; dbOnThisComputer: boolean; schema?: string }
  interface Db2Connection { url: string; displayUrl: string; serverVersion: string; schema: string; canCreateSchema: boolean }
  function toDb2Url(form: ConnectForm): string           // host.docker.internal when dbOnThisComputer
  async function connect(form: ConnectForm): Promise<Db2Connection>   // throws ConnectError
  class ConnectError extends Error { code: 'missing_field' | 'unreachable' | 'private_address' | 'login_failed' | 'too_old' | 'no_schema_rights' }
  function redact(text: string, secrets: string[]): string  // replaces secrets, PWD=…, and db2://user:pass@ passwords with ****
  ```
- `connect` checks `SERVICE_LEVEL` from `SYSIBMADM.ENV_INST_INFO` (needs 12.1+), and whether the user can `CREATE SCHEMA` (try create+drop `DEMO_PROBE`). Messages (exact copy lives in `content/bookshop/steps.json` under `connect.errors`, keyed by `code`).

- [ ] **Step 1: Write the failing tests:** `toDb2Url` encodes special characters in user and password and sets `CurrentSchema=DEMO_BOOKSHOP` by default; the box sets host `host.docker.internal`; empty host → `missing_field`; host `10.88.0.6` with a refused connection → `private_address`; `redact('…PWD=s3cret;…', ['s3cret'])` contains neither `s3cret` nor `PWD=s3cret`; **every `ConnectError.message` for a wrong password (live) does not contain the password**; a mocked `SERVICE_LEVEL` of `DB2 v11.5.9.0` → `too_old` whose message names 11.5 and 12.1; live: `connect` to `DEMO_DB2_URL` returns version `12.1.x`.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** Run — PASS.
- [ ] **Step 5: Commit** `feat(studio): Db2 connection with plain error codes`

### Task 7: Steps and step runner

**Files:**
- Create: `studio/src/steps.ts`, `studio/src/runner.ts`, `studio/content/sample-tables.sql` (about 10 tables modelled on IBM's `SAMPLE`: DEPARTMENT, EMPLOYEE, PROJECT, ACT, PROJACT, EMPPROJACT, SALES, CUSTOMER, PRODUCT, PURCHASEORDER, with keys and a few rows)
- Test: `studio/test/runner.test.ts`, `studio/test/steps.live.test.ts`

**Interfaces:**
- Consumes: `Db2Connection`, `redact`.
- Produces:
  ```ts
  const STEP_IDS = ['why','connect','install','init','model','migrate','backend','shop','rollback','change','existing','next'] as const
  type StepId = typeof STEP_IDS[number]
  interface StepOutput { stream: 'stdout' | 'stderr' | 'note'; text: string; at: number }
  interface StepResult { id: StepId; ok: boolean; startedAt: string; durationMs: number; output: StepOutput[]; files?: Record<string, string>; data?: unknown }
  type StepStatus = 'idle' | 'running' | 'done' | 'failed'
  class StepRunner {
    constructor(opts: { workspace: string; connection: () => Db2Connection | undefined })
    status(): Record<StepId, StepStatus>
    run(id: StepId): Promise<StepResult>          // same promise if already running; refuses if a needed earlier step is not done
    prepareUpTo(id: StepId): Promise<void>         // runs missing earlier steps in order
    subscribe(fn: (id: StepId, out: StepOutput) => void): () => void
    output(id: StepId): StepOutput[]               // for a reloaded page
    cleanup(): Promise<void>                       // drops DEMO_BOOKSHOP (or only the bookshop + prisma_* tables in a named schema), DEMO_SAMPLE, the workspace app folder
  }
  ```
- Steps run commands with `spawn(cmd, args, { cwd, env, shell: false })`; `DATABASE_URL` only in `env`. What each step runs (in `workspace/app`, a copy of `examples/express-bookshop` without `node_modules`, `migrations`, generated contract files): `install` → `npm install --prefer-offline` + `npm ls --depth=0`; `init` → `npx prisma orm init --target prisma-ibm-db2 --authoring psl --skip-install --yes`, then copy the bookshop's contract and code over the starter (files returned in `files`); `model` → `prisma contract emit` (`files`: the contract); `migrate` → `prisma migration plan --name init`, `prisma db migrate --yes`, seed, and a catalog query of the tables (`data`); `backend` → returns the route files (`files`); `shop` → starts `npm start` on 8096 (kept running), waits for `/api/books`; `rollback` → no command (the presenter acts in the shop); `change` → `CONTRACT=v2` emit, plan, migrate, restart the shop; `existing` → ensure `DEMO_SAMPLE` (load IBM's sample tables with the DDL in `studio/content/sample-tables.sql` if empty, or the presenter's chosen schema), then `prisma contract infer` against it, returning the inferred contract in `files`; `why` / `connect` / `next` → no command.
- Every output line passes through `redact` with the current password before it is stored or sent.
- Order: a step needs all earlier steps that have a command to be `done` (`connect` needs a connection).

- [ ] **Step 1: Write the failing unit tests** (with a fake command executor injected through the constructor option `exec`): calling `run('install')` twice at once starts the command once and both callers get the same result; `run('migrate')` before `init` rejects with "Run the earlier steps first"; `prepareUpTo('migrate')` runs install, init, model in order; output containing the password is stored redacted; `output(id)` after the run returns all lines; `cleanup()` with a named schema drops only the bookshop and `prisma_*` tables (assert the SQL it would run).
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** Run — PASS.
- [ ] **Step 5: Write the live test** `steps.live.test.ts`: `prepareUpTo('change')` then `run('change')` on `DEMO_DB2_URL`; `GET http://127.0.0.1:8096/api/books` returns 6 books with `rating`; `cleanup()` leaves no `DEMO_BOOKSHOP` tables. Run it — PASS.
- [ ] **Step 6: Commit** `feat(studio): fixed steps and step runner`

### Task 8: Recordings

**Files:**
- Create: `studio/src/recordings.ts`
- Test: `studio/test/recordings.test.ts`

**Interfaces:**
- Consumes: `StepResult`, `ActivityEvent` (type-only import from the bookshop).
- Produces:
  ```ts
  interface ShopExchange { action: string; request: { method: string; path: string; body?: unknown }; response: { status: number; body: unknown }; activity: ActivityEvent[] }
  interface Recording { story: 'bookshop'; step: StepId; recordedAt: string; db2Version: string; packageSource: 'tarball' | 'npm'; versions: Record<string, string>; result: StepResult; exchanges?: ShopExchange[] }
  function assertNoSecrets(rec: Recording, secrets: string[]): void   // throws on a secret, /PWD=/i, /db2:\/\/[^:]+:[^*@][^@]*@/, or /\/Users\/|\/home\//
  async function saveRecording(dir: string, rec: Recording, secrets: string[]): Promise<string>  // <dir>/<NN>-<step>.json
  async function loadRecordings(dir: string): Promise<Recording[]>  // sorted by STEP_IDS order
  ```
- In Live mode the studio's shop proxy captures each shop request/response and the activity events with the same `requestId` into `exchanges` of the current step (`shop` or `rollback`).

- [ ] **Step 1: Write the failing tests:** round trip save/load; `assertNoSecrets` throws for each of: the password, `PWD=x`, `db2://u:pw@h`, `/Users/someone/x`; passes for `db2://****:****@h`; `loadRecordings` returns `why` before `connect`.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** Run — PASS.
- [ ] **Step 5: Commit** `feat(studio): recordings with secret checks`

### Task 9: Words: steps, presenter notes, glossary

**Files:**
- Create: `studio/content/bookshop/steps.json`, `studio/content/glossary.json`
- Test: `studio/test/content.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface StepContent { id: StepId; navLabel: string; headline: string; intro: string; flow?: [string, string, string]; whatToSay: string; tip: string; liveButton?: string; tourNote?: string }
  interface StoryContent { title: string; company: string; steps: StepContent[]; connect: { errors: Record<ConnectError['code'], string> } }
  type Glossary = Record<string, { short: string }>   // short: one sentence, ≤ 25 words
  ```
- Words follow the spec's step table (section 5) and its "What to say" gist; step `why` quotes Prisma's database list and the 27 million weekly downloads (week 9–15 Dec 2026) with the source links from `docs/00-three-answers.md`.
- Glossary must include: Prisma, ORM, npm, package, Node.js, TypeScript, Express, API, backend, frontend, data model, contract, migration, SQL, table, schema, transaction, roll back, container, Docker, Podman, middleware, query.

- [ ] **Step 1: Write the failing test:** 12 steps in `STEP_IDS` order; every field present and non-empty; every `whatToSay` ≤ 45 words; every glossary entry ≤ 25 words; every required term present; every `ConnectError` code has a message; no step text contains a word from a short jargon deny-list (`idempotent`, `DDL`, `ORM client`, `runtime`) unless it is a glossary term.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Write the content. **Step 4:** Run — PASS.
- [ ] **Step 5: Commit** `feat(studio): step words, presenter notes and glossary`. Show the owner `steps.json` rendered as a list for a wording review (not blocking).

### Task 10: Studio server and pages (Live mode)

**Files:**
- Create: `studio/src/server.ts`, `studio/web/{landing.html,demo.html,studio.css,demo.ts,glossary.ts,splitview.ts,live-source.ts}`
- Test: `studio/test/server.test.ts` (Supertest), `studio/e2e/live.spec.ts` (Playwright, live)

**Interfaces:**
- Consumes: `connect`, `StepRunner`, `saveRecording`, content files.
- Produces HTTP: `GET /` landing; `GET /demo` demo page; `GET /api/state` → `{ mode: 'live', connected: boolean, db2Version?, statuses }`; `POST /api/connect` (`ConnectForm`) → `200 { displayUrl, serverVersion }` or `400 { code, message }`; `POST /api/steps/:id/run`, `POST /api/steps/:id/prepare`; `GET /api/steps/:id/output` (SSE: existing lines, then live ones, then `event: done`); `POST /api/cleanup`; `POST /api/record` (save all done steps); `/shop/*` → proxy to `127.0.0.1:8096` (captures exchanges for Task 8); `GET /shop-activity` → proxy of the bookshop's `/api/activity`.
- Front end: `interface DataSource { state(): Promise<State>; runStep(id): AsyncIterable<StepOutput>; shopBase: string; activity(onEvent): () => void }` with `LiveSource` here and `TourSource` in Task 11. `demo.ts` renders the layout in the spec's section 5 sketch from `steps.json`: presenter guide column (12 steps, current highlighted, Glossary and "Clean up this demo" buttons), headline, intro, flow boxes, the step's evidence panel (terminal, files, SQL, tables), What to say, Presenter tip, Back/Next, header pills ("Db2 connected · 12.1.6" / "Db2 not connected", mode badge) and the "Under the hood" drawer (Activity and Db2 SQL tabs). `glossary.ts` wraps the first occurrence of each glossary term per block in `<button class="term" aria-describedby>` with a popover. `splitview.ts` shows the shop in an `<iframe src="/shop/">` on the left and, on the right, the activity events grouped by `requestId` as ① Browser asked → ② Prisma code → ③ SQL Db2 ran → ④ Result (or "Rolled back").
- The connect step's form copies the studio's: fields, the "My Db2 is running in Docker or Podman on this computer" box with its help text (mentions the IBM Db2 VS Code extension, Colima, Podman, the published port), and errors from `connect.errors`.

- [ ] **Step 1: Write the failing server tests:** `/api/state` before connect has `connected: false`; `/api/connect` with a missing host → 400 `missing_field`; `/api/steps/migrate/run` before earlier steps → 409 with "Run the earlier steps first"; the server refuses to listen on anything but `127.0.0.1` (bind address from `config.ts`, asserted).
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement server and pages. **Step 4:** Run — PASS.
- [ ] **Step 5: Write the live e2e test:** connect with the box ticked off and the container's host/port; click through all 12 steps (Run where shown); on step 8 click Buy 1 in the shop frame and see ①–④ on the right within 5 s; on step 9 click Buy 3 on "The Last Copy" and see "Rolled back"; step 10 shows `ALTER TABLE` and stars in the shop; step 11 shows an inferred model with 10+ models; hovering "migration" shows its glossary sentence; no console errors. Run — PASS.
- [ ] **Step 6: Commit** `feat(studio): live mode pages, split view and glossary`

### Task 11: Tour mode

**Files:**
- Create: `studio/web/tour-source.ts`, `studio/build-tour.ts`
- Test: `studio/test/tour-source.test.ts`, `studio/e2e/tour.spec.ts`

**Interfaces:**
- Consumes: `loadRecordings`, `assertNoSecrets`, `DataSource`.
- Produces: `npm run build:tour -w studio` → `studio/dist-tour/` (landing, demo, CSS, JS, content, recordings, the shop's static files) that works from any static web host (it needs no server code). `TourSource` replays a step's `result.output` with its original timing capped at 4 s per step; the shop in the frame gets `<meta name="api-base" content="tour:">`, and `shop.ts` in tour mode answers only the recorded `exchanges` in order: the next recorded action's button is highlighted ("Click here"), other actions show "Try this in Live mode" and send nothing. A banner on every evidence panel: "Recorded on <date> on Db2 <version>, package from <npm | the release file>".
- `build-tour.ts` runs `assertNoSecrets` on every recording (secrets: none known, so the pattern checks) and exits non-zero on a failure or a missing step.

- [ ] **Step 1: Write the failing tests:** `TourSource.runStep('install')` yields the recorded lines in order; a shop action that is not the next recorded one returns `{ notRecorded: true }`; `build-tour` fails on a recording containing `PWD=x` and on a missing `migrate` recording.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** Run — PASS.
- [ ] **Step 5: Write the e2e test** (serve `dist-tour` with a plain static server): all 12 steps render with the recorded banner; step 8 highlights one button and clicking it shows ①–④; another button shows "Try this in Live mode"; no network request leaves the static server. Run — PASS.
- [ ] **Step 6: Commit** `feat(studio): tour mode built from recordings`

### Task 12: Container, smoke check and documents

**Files:**
- Create: `studio/Dockerfile`, `.dockerignore`, `.claude/skills/demo-smoke/SKILL.md`, `LEARNING_GUIDE.md`, `docs/presenter-guide.md`, `docs/tutorial.md`; Modify: `README.md`
- Test: `studio/e2e/smoke.spec.ts`

- [ ] **Step 1:** Dockerfile: `FROM --platform=linux/amd64 node:24-bookworm-slim`; copy both workspaces and `vendor/`; `npm ci`; warm the npm cache for the scratch app (`npm install` once in a throwaway copy of the bookshop, then delete it) so step 3 works offline; run as a non-root user; `CMD ["node","studio/dist/server.js"]`; `EXPOSE 8095`.
- [ ] **Step 2:** Smoke test: `GET /` 200 with "Db2" in the title, `/demo` renders the connect form, `/api/state` has `connected: false`. `demo-smoke` skill: build, run with `-p 127.0.0.1:8095:8095 --add-host=host.docker.internal:host-gateway`, health check, `podman port` shows `127.0.0.1`, Playwright click-through without credentials, ends with "this does not prove the Db2 steps" (as the studio's skill).
- [ ] **Step 3:** Run the smoke test against the container — PASS. Then, in the container, with the box ticked, connect to the local Db2 and run step 3 with `npm_config_offline=true` set for the step: it must succeed, which proves the install needs no internet — PASS.
- [ ] **Step 4:** Documents: `LEARNING_GUIDE.md` (like the studio's: the idea in one minute, terms, run it, try things that should fail safely); `docs/presenter-guide.md` (the 10-minute script: per step, what to click and what to say); `docs/tutorial.md` (Build it yourself: the same steps as commands, ending with the bookshop code); README (what, both modes, run commands).
- [ ] **Step 5: Commit** `feat: container, smoke check and guides`

### Task 13: Record, verify, publish the tour build

**Files:**
- Create: `studio/recordings/bookshop/*.json`
- Test: all suites

- [ ] **Step 1:** In Live mode on the local container (schema `DEMO_BOOKSHOP`), run all 12 steps, do the shop actions of steps 8 and 9, then `POST /api/record`. Check the 12 files exist.
- [ ] **Step 2:** `npm run build:tour -w studio` — PASS (no secrets).
- [ ] **Step 3:** Full verification: `npm test` (unit), live tests one file at a time on `DEMO_DB2_URL`, `live.spec.ts`, `tour.spec.ts`, smoke; an accessibility check of `/demo` with `@axe-core/playwright` (no serious or critical issues); read every screen once for jargon. All PASS.
- [ ] **Step 4:** Commit and push to `main` of `KunalGolaIBM/prisma-db2-demo`. Hosting the tour (GitHub Pages or elsewhere) and switching `PACKAGE_SOURCE` to npm wait for the owner (publish `prisma-ibm-db2`, then re-run steps 1–3).
