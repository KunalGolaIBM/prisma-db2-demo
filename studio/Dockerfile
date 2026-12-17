# Build from the repository root:  podman build --platform linux/amd64 -f studio/Dockerfile -t db2-prisma-demo .
# Db2 is NOT inside this image: the studio connects to any Db2 12.1 you point it at.
# IBM's Db2 driver (ibm_db) is only made for x86-64 Linux, so the image is linux/amd64 (emulated on Apple Silicon).
FROM --platform=linux/amd64 node:24-bookworm-slim

ENV NODE_ENV=development \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false \
    LISTEN_HOST=0.0.0.0

# ibm_db may need to compile a small helper when it installs.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates python3 make g++ libxml2 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN useradd --create-home --uid 10001 demo && chown demo /app
USER demo

# Both workspaces and the packed prisma-ibm-db2 file (until the package is on npm).
COPY --chown=demo package.json package-lock.json ./
COPY --chown=demo examples/express-bookshop/package.json examples/express-bookshop/
COPY --chown=demo studio/package.json studio/
COPY --chown=demo vendor vendor
RUN npm ci

# ibm_db downloads IBM's client driver and compiles a small helper while it installs. That needs internet, and a lot
# of memory under emulation. So make a ready-built copy of it as a file, and let the demo's install step use that.
RUN mkdir /home/demo/ibm_db \
 && cp -r node_modules/ibm_db /home/demo/ibm_db/package \
 && rm -rf /home/demo/ibm_db/package/binding.gyp /home/demo/ibm_db/package/build/Release/obj.target /home/demo/ibm_db/package/build.zip \
 && node -e "const fs=require('fs');const f='/home/demo/ibm_db/package/package.json';const p=JSON.parse(fs.readFileSync(f,'utf8'));p.scripts={};p.gypfile=false;fs.writeFileSync(f,JSON.stringify(p,null,2))" \
 && tar czf /home/demo/ibm_db-prebuilt.tgz -C /home/demo/ibm_db package \
 && rm -rf /home/demo/ibm_db
ENV DEMO_IBM_DB_PACKAGE=/home/demo/ibm_db-prebuilt.tgz \
    NPM_CONFIG_LOGLEVEL=error

COPY --chown=demo examples examples
COPY --chown=demo studio studio

# The page scripts, then a copy of npm's cache so the install step works without internet.
RUN npm run build:web -w studio \
 && node studio/warm-cache.ts

EXPOSE 8095

# Listens on 0.0.0.0 inside the container; the run command publishes the port to 127.0.0.1 on the host only.
CMD ["node", "studio/src/server.ts"]
