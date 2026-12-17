# Proof that Prisma ORM 8 works on IBM Db2

Two pieces of evidence, both recorded on 2026-12-17 on IBM Db2 12.1.6 (the local podman container `db2server`, reached on port 50001).

## 1. A new app, built from zero

[`run-proof.sh`](run-proof.sh) does what a new Prisma user would do, in an empty folder:

1. `npm init`
2. `npm install` the Db2 package, Prisma ORM 8 and IBM's `ibm_db` driver. The Db2 package comes from `prisma-ibm-db2-0.1.0.tgz`, made by `npm pack` from the package repository: the exact file `npm publish` would upload.
3. `prisma orm init --target prisma-ibm-db2`: Prisma's own setup command.
4. `prisma contract emit`: the data model becomes TypeScript types.
5. `prisma migration plan`: Prisma writes the Db2 SQL.
6. `prisma db migrate`: Prisma creates the tables in Db2.
7. `tsc`: the app type-checks.
8. `node src/app.ts`: create, read with relations, update, a failed transaction rolled back, a count ([`app.ts`](app.ts)).
9. A plain `ibm_db` query, without Prisma, shows the tables and rows in Db2.

Results:

- [`transcript.txt`](transcript.txt): the full output, as text.
- [`transcript.html`](transcript.html): the same, as terminal windows, one per step.
- [`screenshots/`](screenshots): one picture per step (`step-1.png` to `step-9.png`) and `full-run.png`.

Run it again (about two minutes; it drops and recreates schema `PRISMA_PROOF` only):

```bash
cd ~/Projects/ORM/prisma-db2-demo/proof
DATABASE_URL="db2://db2inst1:<password>@127.0.0.1:50001/TESTDB?CurrentSchema=PRISMA_PROOF" ./run-proof.sh
```

Then refresh the pictures: `node tools/render-transcript.mjs transcript.ansi transcript.html`, and screenshot each panel (see [`tools/shoot.cjs`](tools/shoot.cjs)). Use the URL form of `DATABASE_URL`: Prisma's command line masks its password, but prints the password of a `UID=…;PWD=…` string.

The tarball is not in this repository while the package is unpublished. To make it, or rebuild it after a change to the package: `pnpm --filter prisma-ibm-db2 build`, then `npm pack --pack-destination ~/Projects/ORM/prisma-db2-demo/proof` in `prisma-ibm-db2/packages/prisma-ibm-db2`.

## The test suite

The package's own automated tests, unit and live, run one file at a time against the same container:

- 2026-12-17, first run: **549 of 550 passed** (74 files, 30 of them live on Db2, 282 seconds). Full output: [`test-run.log`](test-run.log), [`test-results.json`](test-results.json).
- The one failure was my setup, not the package: that test (`connects with a db2:// DATABASE_URL`) reads `DATABASE_URL`, which I had left pointing at the real server, while its table was on the container. With both settings on the container, its file passes: **12 of 12**. So all 550 pass on the container.

To run it yourself (both settings must point at the same database):

```bash
cd ~/Projects/ORM/prisma-ibm-db2/packages/prisma-ibm-db2
DB2_DSN="DATABASE=TESTDB;HOSTNAME=127.0.0.1;PORT=50001;PROTOCOL=TCPIP;UID=db2inst1;PWD=<password>" DATABASE_URL="db2://db2inst1:<password>@127.0.0.1:50001/TESTDB" npx vitest run test --no-file-parallelism
```

## What this does not prove

Db2 11.5 (untested), Db2 for z/OS and Db2 for i (not supported), performance under load, and Prisma releases after `8.0.0-rc.28`. The container and the real test server are both Db2 12.1.6.
