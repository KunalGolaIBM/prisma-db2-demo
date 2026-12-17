# Plan and task DAG

Status: draft, 2026-12-17. Approach C chosen by the owner; see the [design](superpowers/specs/2026-12-17-prisma-db2-demo-design.md). Steps in **bold** wait for the owner.

## Phases and gates

| Phase | What comes out | Gate to leave it |
|---|---|---|
| 0. Prove it | [`proof/`](../proof/README.md): from-zero run, screenshots, test suite result; [three answers](00-three-answers.md) | **Owner has seen the proof** |
| 1. Design | Approved design doc, after a builder check | **Owner approves the design** |
| 2. Plan | Step-by-step implementation plan (`docs/superpowers/plans/`), tests named per task | Plan reviewed |
| 3. Build | Example app, studio, recordings, tour build; tests written first | All tests green, live run on the container |
| 4. Verify | Playwright click-through of both modes, accessibility check, plain-language copy review, `demo-smoke` | No open faults |
| 5. Review | Code review; owner rehearses the 10-minute story | **Owner signs off** |
| 6. Release | **Publish `prisma-ibm-db2` to npm** (owner); re-record the tour with the npm install; **host the tour** (owner picks where) | Live link works from outside the Mac |
| 7. Reach out | **Submit to Prisma's extensions directory; talk to Prisma** (owner) | Listing approved by a Prisma maintainer |

## Task DAG

```mermaid
flowchart TD
  P0[T0 Proof and three answers - done] --> G1{{Owner reviews proof}}
  G1 --> D1[T1 Design: owner picks approach, builder check, final doc]
  D1 --> G2{{Owner approves design}}
  G2 --> PL[T2 Implementation plan]
  PL --> E1[T3 Example app: Express bookshop on Db2, tests]
  PL --> S1[T4 Studio shell: landing, step layout, presenter column, IBM look]
  PL --> C1[T5 Content: 12 steps, what to say, presenter tips, glossary of terms]
  E1 --> R1[T6 Step runner: fixed steps, streaming, schema DEMO_BOOKSHOP, clean-up]
  S1 --> R1
  R1 --> L1[T7 Live mode: connect to Db2 incl. local Docker/Podman, run steps, under the hood]
  L1 --> SV[T7b Split view: shop frontend beside live backend activity]
  SV --> REC
  L1 --> REC[T8 Record all steps on the container]
  S1 --> T1[T9 Tour mode: static build that replays recordings]
  REC --> T1
  C1 --> L1
  C1 --> T1
  E1 --> TUT[T10 Build-it-yourself tutorial]
  C1 --> TUT
  L1 --> CT[T11 Container image and demo-smoke check]
  T1 --> V1[T12 Verify: Playwright both modes, a11y, copy review]
  CT --> V1
  TUT --> V1
  V1 --> G3{{Owner rehearses and signs off}}
  G3 --> NPM{{Owner publishes prisma-ibm-db2 to npm}}
  NPM --> RR[T13 Re-record with npm install, rebuild tour]
  RR --> HOST{{Owner chooses hosting; publish tour}}
  HOST --> OUT{{Owner submits to Prisma directory and contacts Prisma}}
```

T3, T4 and T5 can run in parallel; T6 needs T3 and T4; T9 needs recordings (T8).

## Tasks

| ID | Task | Needs | Done when |
|---|---|---|---|
| T0 | Proof and three answers | none | Done 2026-12-17 |
| T1 | Final design | owner's pick | Builder check answered, owner approves |
| T2 | Implementation plan | T1 | Every task has files, tests and a check |
| T3 | `examples/express-bookshop` | T2 | Routes for books, orders, report; migration; tests pass on the container; rollback case covered |
| T4 | Studio shell | T2 | Landing, presenter guide column, step layout, status pills, glossary pop-ups; both modes with placeholder content; same look as the Db2 AI demo studio |
| T5 | Content files: steps, what to say, presenter tips, glossary | T2 | Every technical term has a one-line plain explanation; owner reviews the words |
| T6 | Step runner | T3, T4 | Runs only the listed steps; streams output; touches only `DEMO_BOOKSHOP`; clean-up works; unit tests |
| T7 | Live mode | T5, T6 | Connect form as in the studio (remote server, or Db2 in Docker/Podman on this computer), URL form, memory only; all steps run live; under the hood without secrets |
| T7b | Split view | T3, T7 | Shop on the left, request, Prisma call, SQL and result on the right, as the presenter clicks; works from recordings too |
| T8 | Recordings | T7, T7b | One JSON per step, with date, Db2 and package versions |
| T9 | Tour mode | T4, T5, T8 | Static build plays every step with no server and no Db2 |
| T10 | Tutorial | T3, T5 | A developer following it ends with the T3 app working |
| T11 | Container and smoke check | T7 | `linux/amd64` image, `127.0.0.1` only, `demo-smoke` passes |
| T12 | Verification | T9, T10, T11 | Playwright click-through of 12 steps in both modes, a11y check, no console errors |
| T13 | Re-record after npm publish | owner publishes | Tour shows `npm install prisma-ibm-db2` from the public registry |

## Risks

| Risk | What we do |
|---|---|
| New Prisma release candidate breaks the package or the demo | Pin versions; recordings name them; re-run T8 after any bump |
| Live Db2 unreachable during a presentation | Tour mode works offline from the same site |
| A password shows on screen | URL form only; test that no recording contains `PWD=` or a password |
| `ibm_db` on Apple Silicon containers | `linux/amd64` image as in the Haystack studio (slow but known to work) |
| Viewers think the tour is a fake | Each recording names its date, versions and Db2 server; Live mode on request; proof script anyone can run |

## Documentation to produce

- `README.md` of this folder (what, how to run both modes).
- Presenter guide (one page: the 10-minute script, what to click, what to say).
- Tutorial (Build it yourself).
- `LEARNING_GUIDE.md` in plain language, as in the Haystack studio.
- Design and plan docs here, kept current.
