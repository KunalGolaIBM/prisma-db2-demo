# Prisma + IBM Db2 demo studio

A guided website that shows people who do not read code that **IBM Db2 now works with Prisma ORM 8**, one of the most used database tools for Node.js. It also teaches a developer to build a small Express.js backend on Db2.

The story is "Db2 Books", a small online bookshop. Twelve short steps: why it matters, connect to Db2, install, set up, describe the data, create the tables, the backend, try the shop, a safe refusal, a change to the business, reading an existing database, and what is next. Every result comes from a real run on Db2.

New to all of this? Read the [learning guide](LEARNING_GUIDE.md). Presenting it? Read the [presenter guide](docs/presenter-guide.md). Want to build the app yourself? Follow the [tutorial](docs/tutorial.md).

## Two modes

| | Live mode | Tour mode |
|---|---|---|
| What it does | Connects to your Db2 and really runs every step | Replays recordings of real runs |
| Needs | A container tool (Podman or Docker) and a Db2 12.1 or later | Only a web server for static files |
| Where it runs | On a laptop | Anywhere (a link) |
| Best for | Showing a sceptic it is real | Sharing a link, no Db2 needed |

## Run it: Live mode (container)

You need Podman or Docker, and the packed package file `vendor/prisma-ibm-db2-0.1.0.tgz`. It is not in git. Make it with `npm pack` in the `prisma-ibm-db2` package repository and copy it into `vendor/`. After the package is published on npm, it comes from npm and the file is not needed.

```bash
podman build --platform linux/amd64 -f studio/Dockerfile -t db2-prisma-demo .
podman run -d --name db2-prisma-demo --platform linux/amd64 \
  -p 127.0.0.1:8095:8095 \
  --add-host=host.docker.internal:host-gateway \
  db2-prisma-demo
```

Open <http://127.0.0.1:8095>, click **Present the demo**, and connect to your Db2 in step 2. If your Db2 runs in Podman or Docker on the same computer, tick the box "My Db2 is running in Docker or Podman on this computer".

The image is `linux/amd64` because IBM's Db2 driver is only made for x86-64 Linux. The image carries a ready-built copy of that driver and a warm npm cache, so step 3 (install) works with no internet. On an Apple Silicon Mac it runs under emulation, so the first build takes many minutes (and the Podman machine needs about 4 GB of memory free). Use `docker` instead of `podman` if you prefer. Stop it with `podman stop db2-prisma-demo`.

Run the [smoke check](scripts/demo-smoke.md) before you present.

## Run it: Tour mode (static files)

```bash
npm ci
npm run build:tour -w studio     # writes studio/dist-tour/
npx --yes serve studio/dist-tour # or any static web host
```

The tour build fails if a recording contains a password or is missing a step. It needs no server code and no Db2.

## Run it without a container

Needs Node 24 or later, and the packed file in `vendor/`.

```bash
npm ci
npm run build:web -w studio
node studio/src/server.ts       # http://127.0.0.1:8095
```

## What is in this folder

```
examples/express-bookshop/   The real app: Express + Prisma + Db2, with a small shop page and its tests
studio/                      The demo website and its local server
  Dockerfile                 The container image
  content/                   The words of every step, and the glossary (data files, no code)
  recordings/                One recording per step, made in Live mode (used by Tour mode)
  src/ web/                  Server and page code
  test/ e2e/                 Unit tests, and browser click-throughs (including the smoke test)
scripts/demo-smoke.md        The check to run before presenting
docs/presenter-guide.md      The 10-minute script
docs/tutorial.md             Build it yourself, step by step
docs/specs/ docs/plans/      The design and the build plan
proof/                       The from-zero proof that Prisma on Db2 works
vendor/                      The packed prisma-ibm-db2 file (not in git)
LEARNING_GUIDE.md            Plain-language guide for beginners
```

## Safety notes

- The studio only answers on this computer. In the container the port is published to `127.0.0.1` only. Pages for any other host name get a 403.
- The Db2 password stays in the studio's memory. It is never written to a file, a log, a recording or a web address. Recordings are checked for secrets before they are saved or built.
- The demo creates, changes and drops only the schema `DEMO_BOOKSHOP` (or a schema you name, where it touches only the five bookshop tables and Prisma's own `prisma_` tables) and `DEMO_SAMPLE`.
- **Clean up this demo** removes them. It asks first.
- The steps are a fixed list. There is no free-form command box.
- Prisma ORM 8 is a release candidate. The versions are pinned, and recordings name them.

## Status

Tour recorded on 17 December 2026 on Db2 12.1.6, with the package from the release file until it is published on npm. Built and tested on Db2 12.1 in a local container. The package `prisma-ibm-db2` is not on npm yet; until it is, the demo installs it from the release file and says so on screen. Hosting the tour and publishing the package are the owner's steps.

This is an internal IBM demo, shared under the Apache 2.0 licence. The earlier planning notes are in [docs/00-three-answers.md](docs/00-three-answers.md) and [docs/01-plan-and-task-dag.md](docs/01-plan-and-task-dag.md).
