# Demo smoke check

Run this before every presentation. It proves the studio starts and its pages load. It does not prove the Db2 steps (see the end).

Everything runs in the `db2-prisma-demo` image under **Podman**. Use `docker` instead of `podman` if that is what you have. The studio is published on port **8095** of this computer. Run each command from the repository root. Stop at the first failure and write down which step failed and why.

You need the packed `prisma-ibm-db2` file at `vendor/prisma-ibm-db2-0.1.0.tgz` (the README says how to make it). It is not in git.

1. **Build.** This is slow on an Apple Silicon Mac, because the image is `linux/amd64` and runs under emulation. The first build can take many minutes.

   ```bash
   podman build --platform linux/amd64 -f studio/Dockerfile -t db2-prisma-demo .
   ```

2. **Unit tests.** They need no Db2 and no container.

   ```bash
   npm test -w studio
   ```

3. **Run.** Tell the user first that a running demo container will be replaced.

   ```bash
   podman rm -f db2-prisma-demo        # fine if it says "no such container"
   podman run -d --name db2-prisma-demo --platform linux/amd64 \
     -p 127.0.0.1:8095:8095 \
     --add-host=host.docker.internal:host-gateway \
     db2-prisma-demo
   ```

   To reach a Db2 that runs in another container on the same Podman network by name, add `--network podman --add-host=NAME:IP`. Both parts of the command above matter. `127.0.0.1:` keeps the studio private to this computer. The `--add-host` line lets the "Db2 on this computer" box work.

4. **Health.** Wait up to 90 seconds for status 200.

   ```bash
   curl -fsS http://127.0.0.1:8095/api/state
   ```

   It must say `"connected":false`.

5. **Port check.** `podman port db2-prisma-demo` must show `127.0.0.1:8095`. Any other address (such as `0.0.0.0`) is a failure: stop the container and run it again with the command above.

6. **Click-through without credentials.** Run the smoke test, which opens the landing page and the demo page in a browser and fills in nothing.

   ```bash
   SMOKE_CONTAINER=db2-prisma-demo npx playwright test --config studio/playwright.config.ts studio/e2e/smoke.spec.ts
   ```

   It checks that the landing page title has "Db2", that `/demo` shows the connect form after the first step, that the page says "Db2 not connected", that a page for another host name is refused, and that the published port is on `127.0.0.1`. If a browser is already installed, set `CHROMIUM_PATH` to it.

   By hand: open http://127.0.0.1:8095, click **Present the demo**, click **Next step**, and look at the connect form. Open the browser console: there should be no errors.

7. **Leave the container running** if you are about to present. To stop it: `podman stop db2-prisma-demo`.

## What this does not prove

A healthy container and pages that load prove the studio starts. They do **not** prove the Db2 steps: connecting, installing, creating tables, running the shop, the refused order, the change, or reading an existing database. Those need a real Db2 12.1 or later and the real run:

- Connect to your Db2 in the page (use the "Db2 on this computer" box for a Db2 in Podman or Docker) and run all 12 steps once before the audience arrives, then press **Clean up this demo**.
- If you present from Tour mode instead, none of this applies: it needs no container and no Db2.

Never type real credentials during this check, and never write a password into any file.
