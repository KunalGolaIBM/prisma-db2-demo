# Prisma + IBM Db2 demo

A demo site, still being planned, that shows people who do not read code that IBM Db2 works with Prisma ORM 8, and teaches developers to build a small Express.js backend on Db2.

Status on 2026-12-17: **proof done, design approved by the owner, build plan next.**

| Read this | For |
|---|---|
| [docs/00-three-answers.md](docs/00-three-answers.md) | Does it work? Does Prisma need a change? Is Oracle in Prisma? (with sources) |
| [proof/README.md](proof/README.md) | The from-zero run on Db2, screenshots, and the test suite result |
| [Design](docs/superpowers/specs/2026-12-17-prisma-db2-demo-design.md) | What the site shows and how, approaches |
| [docs/01-plan-and-task-dag.md](docs/01-plan-and-task-dag.md) | Phases, gates, task DAG, risks |

The package itself, `prisma-ibm-db2`, is in a separate repository that is still private and not yet on npm. Until it is published, its packed file (`prisma-ibm-db2-0.1.0.tgz`) is not part of this repository; [proof/README.md](proof/README.md) says how to make it.

This is an internal IBM demo, shared under the Apache 2.0 licence.
