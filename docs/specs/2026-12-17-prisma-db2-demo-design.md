# Prisma + IBM Db2 demo studio: design

Status: **approved by the owner on 2026-12-17** (internal use; no IBM review needed for now, per the owner). The owner chose approach C (one site, Tour and Live modes) and added: connect to Db2 like the Db2 AI demo studio, everyday English with every technical term explained beside it, and the backend and frontend shown side by side in the page. Nothing is built yet.

## 1. Why

The owner needs people who do not read code (sellers, business partners, product managers, managers, senior leadership) to see that IBM Db2 now works with Prisma, one of the most used database tools for Node.js, and to be able to **pitch it themselves**: "choose Db2, because it now works with Prisma". A seller should be able to open the demo and present it with no knowledge of Prisma or Db2, because the page tells them what is happening and what to say. The same site teaches a developer to build a small Node.js / Express.js backend on Db2 with Prisma.

The story it tells, in this order:

1. **It is real.** A developer opens a terminal, installs the package from npm, writes a few files, and it works with Prisma ORM 8.
2. **What it can do.** Tables from a data model, safe changes to the database, typed queries, relations, transactions, reports, and reading an existing Db2 database.
3. **Why it matters for Db2.** Prisma's command line has about 27 million npm downloads a week; Prisma supports neither Oracle nor Db2 today ([answers](../00-three-answers.md#3-is-oracle-supported-in-prisma)). Db2 becomes the first enterprise database on Prisma 8 that Prisma does not ship itself.

## 2. Goals, non-goals, anti-goals

Goals

- A seller can present the whole story in **about 10 minutes** by clicking through, without typing code and without prior knowledge.
- **Everyday English.** Every technical term on screen (Prisma, ORM, npm, package, Node.js, TypeScript, Express, API, backend, frontend, data model, migration, SQL, transaction, schema, container) is underlined and explained in one plain sentence when hovered or tapped, and listed in a glossary.
- **Backend and frontend side by side.** The visitor sees the small shop website working on one side and, on the other, what the backend and Db2 do at the same moment.
- Every result comes from a **real run** on Db2. Recordings carry their date, Db2 version and package versions.
- Works **hosted** (a link, no Db2 needed, Tour mode) and **live** on a laptop (connected to the visitor's own Db2, Live mode).
- A developer can follow the same steps on their own machine and end with the same working Express.js app.

Non-goals

- Drizzle (later, its own demo in the same studio).
- Teaching Db2 administration or Prisma 7.
- Performance or load numbers.

Anti-goals (a failure even if it runs)

- Anything a sharp viewer could catch as faked: a terminal "typing" text with no real run behind it.
- A public page that runs commands, or that holds a Db2 password.
- A step a seller cannot explain using only what the page tells them.

## 3. Reference: the Db2 AI demo studio

From `~/Projects/db2_haystack_local/db2_haystack` (Haystack, LangChain and CrewAI walkthroughs). We copy its patterns and look:

- Landing page to choose a demo; each demo is a short numbered story with a fictional company.
- Left column **Presenter guide**: the steps, with the current one highlighted, and a clean-up button.
- Each step: a large plain headline, one paragraph, a small picture of the flow (three boxes with arrows), **What to say** (the line to speak), and a **Presenter tip**.
- Status pills in the header: "Db2 not connected" / "Db2 connected".
- **Under the hood** button: the activity in order, explained in everyday words, and a tab with every SQL statement Db2 ran (no credentials).
- **Connect to Db2** step: host, port, database, user, password; a checkbox **"My Db2 is running in Docker or Podman on this computer"** (for example one started by the IBM Db2 VS Code extension, Colima or Podman) fills in `host.docker.internal` and explains the published port, and the error message recognises a private container address such as `10.88.0.6` and points to the checkbox.
- Credentials in memory only, never written or logged; the app touches only its own `DEMO_` objects; clean-up button; port bound to `127.0.0.1`; one container image; a `demo-smoke` check before presenting; `LEARNING_GUIDE.md` for beginners; "try things that should fail safely".

## 4. Approach (chosen: C)

One site, two modes, same pages:

- **Live mode**, run on a laptop from the container: connects to the visitor's Db2 and really runs every step.
- **Tour mode**, hosted as plain files: replays recordings that Live mode saved, labelled "Recorded on <date> on Db2 <version>". Needs no server and no Db2.

Considered and not chosen: A (recorded website only: cannot show a live run to a sceptic) and B (live studio only: always needs Db2, cannot be a public link).

## 5. What the visitor sees

### Layout of every step

```
┌ IBM  Db2 + Prisma demo studio      [Tour mode]  [Db2: connected]  [Under the hood] ┐
│ PRESENTER GUIDE │  STEP 6 OF 12 · TRY THE SHOP                                     │
│ 1 Why it matters│  Place an order and watch Db2 save it.                            │
│ 2 Connect Db2   │  ┌ The shop (frontend) ───────┐  ┌ Behind the scenes (backend) ─┐ │
│ 3 Install       │  │ Db2 Books                   │  │ ① Browser asks the API:      │ │
│ ...             │  │ [The Pragmatic Coder] $35   │  │   POST /orders               │ │
│ 12 What's next  │  │ [Buy]                       │  │ ② Prisma code that ran       │ │
│                 │  │ ✓ Order 1042 placed          │  │   db.orm.Order.create(...)   │ │
│ [Glossary]      │  └─────────────────────────────┘  │ ③ SQL Db2 ran                │ │
│ [Clean up demo] │                                   │   INSERT INTO "Order" ...    │ │
│                 │                                   │ ④ Row now in Db2 ✓           │ │
│                 │                                   └──────────────────────────────┘ │
│                 │  WHAT TO SAY  The shop is an ordinary website. Prisma turned the   │
│                 │  order into Db2 SQL for the developer: no database code written.  │
│                 │  [Back]                                              [Next step]   │
└──────────────────────────────────────────────────────────────────────────────────┘
```

Underlined words (Prisma, API, SQL, …) open a one-line explanation in place. The glossary button lists them all.

### The story: "Db2 Books", a small online bookshop (fictional)

| # | Step (presenter guide) | On screen | What to say (gist) |
|---|---|---|---|
| 1 | Why it matters | Prisma's reach (27 million weekly downloads), the databases Prisma supports with Oracle and Db2 missing, then Db2 joining | "Millions of Node.js developers use Prisma. Until now they could not choose Db2. Oracle still can't be chosen." |
| 2 | Connect to Db2 | Connection form as in the studio, with the local Docker / Podman checkbox; Tour mode shows the recorded server instead | "Any Db2 12.1 works: in the cloud, on a server, or on this laptop." |
| 3 | Install | Terminal panel: `npm install prisma-ibm-db2 …`, the list of what was installed | "One command, from the public npm registry, like any other library." |
| 4 | Set up | Terminal: `prisma orm init --target prisma-ibm-db2`; the files it wrote, each with a one-line meaning | "Prisma's own setup tool already knows Db2." |
| 5 | Describe the data | The data model (Author, Book, Customer, Order, OrderLine) beside a drawing of the tables and how they link | "The developer describes the business in a few lines." |
| 6 | Create the tables | The Db2 SQL Prisma wrote, then "applied"; the new tables as Db2 lists them | "No hand-written database code; Prisma writes Db2's own SQL." |
| 7 | The backend | The Express code, one short route per card (list books, place an order, sales report), each with a plain caption | "A complete backend in one screen." |
| 8 | Try the shop | **Split view.** Left: the shop website. Right: request, Prisma call, SQL, saved row, live as you click | "It works end to end; this is what an app on Db2 looks like." |
| 9 | Safe by default | In the shop, order more copies than in stock: the order is refused and the right side shows the transaction rolled back; stock unchanged | "Db2 never keeps half an order." |
| 10 | Change the business | Add a star rating to books: Prisma plans the change (`ALTER TABLE`), applies it, the shop shows ratings | "Changes are planned, reviewed and applied safely." |
| 11 | Already run Db2? | `prisma contract infer` reads IBM's `SAMPLE` database (25 tables) into a data model | "Companies with Db2 today can start with the data they have." |
| 12 | What's next | Summary of what Db2 gained, links (npm, GitHub, Prisma directory), the ask | "Developers can now pick Db2 in Prisma. Tell your customers." |

**Under the hood** (any step): Activity (each action explained in everyday words, as in the studio) and Db2 SQL (every statement with timing; never a password).

**Build it yourself**: the same steps as a written tutorial with copyable commands, ending in the complete `examples/express-bookshop` project.

Landing page: one sentence and two buttons, **Present the demo** and **Build it yourself**, plus the mode badge. Room for a future Drizzle card.

## 6. How it is built (my calls)

- Folder `prisma-db2-demo/` (this one):
  - `examples/express-bookshop/`: the real Express.js + Prisma + Db2 backend and its small shop frontend (plain HTML, CSS and TypeScript). Its own tests. It is the tutorial's final code and what Live mode runs.
  - `studio/`: the demo website and its local server (Node.js + Express, as the bookshop, so one language). Front end in plain HTML, CSS and TypeScript, styled like the Haystack studio (IBM Plex, IBM blue, light greys).
  - `studio/content/`: the words of every step, presenter notes and glossary as data files, so wording can change without code, and another story can be added later (like the studio's industry packs).
  - `studio/recordings/`: one JSON file per step from Live mode: terminal output, files written, SQL statements, shop requests and responses, timestamps, versions.
  - `proof/`: the from-zero proof (done).
- **Live mode** runs a fixed list of steps through a step runner in the container: never a free-form shell. Each step runs in a scratch workspace, streams its output to the page, and is saved as a recording. Steps 8 to 10 start the real bookshop server inside the container; the studio shows the shop in a frame on the left and the backend's activity (request, Prisma call, SQL, result) on the right, sent from the bookshop's server to the page as it happens.
- **Tour mode** is a static build of the same pages: the terminal panels and the backend side replay recordings, and the shop on the left is the same frontend answering from recorded responses. A visible label says so.
- **Connecting to Db2**: same form, checkbox and error help as the studio. The app builds a `db2://` URL internally (Prisma hides its password in output) and keeps it in memory only. The local checkbox uses `host.docker.internal`, with `--add-host=host.docker.internal:host-gateway` in the run command, as the studio does. Db2 12.1 required (the package is tested on 12.1).
- **Package source**: until `prisma-ibm-db2` is on npm, Live mode installs the packed tarball baked into the image; after publishing, from npm. The recording says which.
- **Safety**: only schema `DEMO_BOOKSHOP` is created, changed or dropped; clean-up button asks first; port `127.0.0.1` only; no login, single presenter; no password in any recording (a test checks).
- **Container**: one `linux/amd64` image (Node 24, `ibm_db`), like the studio; Db2 is outside it.
- **Checks**: tests written first for the bookshop, step runner and recordings; Playwright click-through of all 12 steps in both modes; accessibility check; plain-language review of all words; `demo-smoke` checklist as in the studio; one full live run on the local container before each release.

## 7. Constraints

- Prisma ORM 8 is a release candidate; we pin `@prisma/orm-*` `8.0.0-rc.28` and the CLI `8.0.0-rc.43`. A new candidate can break the demo; recordings name the versions.
- The package is not on npm yet. Publishing is the owner's step. The hosted tour shows "install from npm" only after that; until then it says "from the release file".
- Hosting the tour (where, public or IBM-internal) is the owner's decision; nothing is pushed or published without asking.
- The real test server is shared: schema GOLA stays read-only and one live run at a time. Recordings are made on the local container unless the owner asks otherwise.

## 8. Left to the builder

Exact visual details within the studio's look, recording file format, how output streams to the page (server-sent events are the obvious choice), the shop's book list and prices.

## 8a. Calls made after the builder check (mine, to confirm)

An independent reviewer read this design as a builder would. These are my answers to what it asked; correct any of them.

1. **Step 11 needs an existing Db2 database to read.** IBM's `SAMPLE` is only on the shared real server. Live mode asks which existing schema to read (read-only) and suggests one; if the presenter has none, it offers to load IBM's sample tables into schema `DEMO_SAMPLE` first. Recordings use `DEMO_SAMPLE` on the local container, never the real server.
2. **The shop in Tour mode follows a guided path.** Only the recorded actions can be clicked (highlighted: "click here"). Other buttons say "Try this in Live mode". No made-up response is ever shown.
3. **Slow steps.** The image carries an offline npm cache, so step 3's `npm install` is a real install that finishes in seconds and works without internet at a customer site. The screen says "installed from the copy inside this demo" until the package is on npm, then "from npm".
4. **Order of steps.** Steps run in order. If a presenter jumps ahead in Live mode, the page offers "Prepare the earlier steps" and runs them first.
5. **Db2 rights.** Best: a user who can create a schema; the demo then creates and later drops `DEMO_BOOKSHOP`. Otherwise the presenter names an existing empty schema they may use, and clean-up drops only the demo's own tables in it.

## 9. Still open (owner)

1. **Public claims and IBM branding.** Step 1 says Prisma supports neither Oracle nor Db2, that Db2 is the first enterprise database on Prisma 8 that Prisma does not ship itself, and quotes 27 million weekly downloads. Sellers will repeat it. On a public link, do these claims and the IBM logo need an IBM review first? If so, the hosted tour waits for it; Live mode on a laptop does not.
2. Where the tour will be hosted, and whether public or IBM-internal. Not needed to start building.
3. Story: a bookshop is my call (easy for anyone to follow, and content files let us add a bank or retail story later). Say if leadership would rather see a bank or retailer.
