# Learn the Db2 + Prisma demo studio

This guide assumes you have never used Db2 or Prisma, and have never run a container. Read it once, start the demo, and click through. You do not need to write any code.

## The idea in one minute

Millions of developers build websites and services with **Node.js**. Most of them use a free tool called **Prisma** to talk to their database, so they write simple code instead of database commands. Until now they could pick PostgreSQL, MySQL, SQLite and a few others. They could not pick **Db2**, IBM's database.

Now they can. A new package called `prisma-ibm-db2` teaches Prisma to speak to Db2. This demo proves it with a small online bookshop, "Db2 Books" (it is made up). The bookshop is a real website on a real Db2. You click through twelve short steps, and for each one the page tells you what to say.

The point to remember: **a developer who already knows Prisma can now choose Db2, and nothing else about their work changes.**

## The words you will meet

Every underlined word in the demo opens a one-line explanation when you hover over it or tap it. The **Glossary** button lists them all. The ones that matter most:

| Word | In plain English |
|---|---|
| Db2 | IBM's database. It stores a company's records in tables. It runs on its own server, outside this demo. |
| Prisma | A popular free tool that lets developers work with a database using simple code. |
| Node.js | A free program that runs JavaScript and TypeScript on a server. |
| npm | The public online store where Node.js developers download free libraries. |
| package | A ready-made bundle of code someone else wrote, such as `prisma-ibm-db2`. |
| data model | A short file that lists what a business keeps (books, authors, orders) and how they connect. |
| migration | A planned, saved change to the database. It is reviewed before it is applied. |
| SQL | The standard language for asking a database to store or return information. |
| transaction | A group of changes that either all happen or none happen. |
| container | A sealed box holding a program and everything it needs. This demo runs in one. |
| backend / frontend | The backend runs on a server and talks to the database. The frontend is what people see in the browser. |

## Run it

You need Podman or Docker, and a Db2 12.1 or later to connect to. Db2 itself is not inside the demo. The commands are in the [README](README.md#run-it-live-mode-container). In short:

```bash
podman build --platform linux/amd64 -f studio/Dockerfile -t db2-prisma-demo .
podman run -d --name db2-prisma-demo --platform linux/amd64 \
  -p 127.0.0.1:8095:8095 --add-host=host.docker.internal:host-gateway db2-prisma-demo
```

Open <http://127.0.0.1:8095> and click **Present the demo**.

- **Step 1** has no button. It is the story.
- **Step 2** asks for your Db2 details: host, port, database name, user and password. If Db2 runs in Podman or Docker on the same computer, tick **My Db2 is running in Docker or Podman on this computer** and use the port you published.
- **Steps 3 to 12** each have one button. Press it, wait for **Done**, then press **Next step**.
- **Under the hood** (top right) shows what happened, in order, and every SQL statement Db2 ran.
- **Clean up this demo** (left) removes what the demo made in Db2. It asks first.

Prefer not to connect anything? **Tour mode** replays recordings of real runs and needs no Db2. See the README.

The first build is slow on an Apple Silicon Mac (many minutes), because the image is made for Intel-style processors and runs under emulation. That is normal.

## Try things that should fail safely

These are meant to go wrong. Each one should give you a plain message, never a crash and never your password.

1. **Wrong password.** In step 2, type a wrong password. The page says Db2 did not accept the user name or password, and it never shows the password you typed.
2. **Empty field.** Leave the host empty and press **Connect to Db2**. The page tells you something is missing and what to fill in.
3. **A private container address.** Use a host such as `10.88.0.6`. The page explains that this address is private to the container and points you to the "Db2 is on this computer" box.
4. **An unreachable port.** Use a port nothing listens on. The page says it could not reach Db2 and what to check.
5. **Order too many copies.** In step 9, in the shop on the page, click **Buy 3** on "The Last Copy" (one is in stock). The shop refuses, the right side shows the order being rolled back, and the stock number does not change.
6. **Press Run twice.** Double-click a step's button. The step runs once. Reload the page during a step: it shows the step's current state and the output so far.
7. **A page from another address.** Run `curl -i -H "Host: evil.example.com" http://127.0.0.1:8095/api/state`. The studio answers 403 and nothing else.
8. **Clean up, then look in Db2.** Press **Clean up this demo** and confirm. The `DEMO_BOOKSHOP` tables are gone, and nothing else was touched.

## Where to look in the project

| You want to see | Open |
|---|---|
| The words on every step | `studio/content/bookshop/steps.json` |
| The glossary | `studio/content/glossary.json` |
| What each step actually runs | `studio/src/steps.ts` |
| The bookshop's data model | `examples/express-bookshop/src/prisma/contract.prisma` |
| The bookshop's backend | `examples/express-bookshop/src/app.ts` and `orders.ts` |
| The shop page | `examples/express-bookshop/public/` |
| How a connection is made and checked | `studio/src/connection.ts` |
| The saved recordings for Tour mode | `studio/recordings/bookshop/` |
| The tests | `studio/test/`, `studio/e2e/`, `examples/express-bookshop/test/` |
| The 10-minute script | [docs/presenter-guide.md](docs/presenter-guide.md) |
| Build the app yourself | [docs/tutorial.md](docs/tutorial.md) |

## What this does not show

Speed or load, Db2 older than 12.1, Db2 for z/OS or Db2 for i, and Prisma releases after the pinned versions. Prisma ORM 8 is still a release candidate, so a new candidate can change things.
