#!/usr/bin/env bash
# Builds a brand-new Node.js app from nothing, the way a Prisma user would, and runs it on IBM Db2.
# Usage: DATABASE_URL="db2://user:pass@host:port/DB?CurrentSchema=PRISMA_PROOF" ./run-proof.sh
# Needs: Node 24+, a packed prisma-ibm-db2 tarball next to this script, a Db2 12.1 database.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
app="$here/fresh-app"
step() { printf '\n\033[1;36m━━ %s\033[0m\n' "$1"; }
run()  { printf '\033[1;32m$\033[0m %s\n' "$*"; "$@"; }

rm -rf "$app" && mkdir -p "$app" && cd "$app"
step "1. A brand-new, empty Node.js project"
run npm init -y >/dev/null; npm pkg set type=module; echo '(package.json created)'

step "2. Install the Db2 package for Prisma, Prisma ORM 8, and IBM's Node.js driver"
run npm install --silent "$here/prisma-ibm-db2-0.1.0.tgz" @prisma/orm-framework@8.0.0-rc.28 @prisma/orm-family-sql@8.0.0-rc.28 @prisma/orm-toolchain@8.0.0-rc.28 ibm_db dotenv
run npm install --silent -D prisma@8.0.0-rc.43 typescript @types/node
run npm ls --depth=0

step "3. Prisma's own setup command, pointed at Db2"
run npx prisma orm init --target prisma-ibm-db2 --authoring psl --skip-install --yes
cp "$here/app.ts" src/app.ts; cp "$here/cleanup.mjs" cleanup.mjs
printf 'DATABASE_URL="%s"\n' "$DATABASE_URL" > .env
node cleanup.mjs >/dev/null
echo; echo '--- src/prisma/contract.prisma (the data model, written once) ---'; cat src/prisma/contract.prisma

step "4. Turn the data model into TypeScript types"
run npx prisma contract emit

step "5. Plan the database change (Prisma writes the Db2 SQL)"
run npx prisma migration plan --name init

step "6. Apply it to IBM Db2"
run npx prisma db migrate --yes

step "7. Type-check the app (TypeScript knows every table and column)"
run npx tsc --noEmit --allowImportingTsExtensions -p . && echo 'no type errors'

step "8. Run the app: create, read with relations, update, roll back, count"
run node src/app.ts

step "9. Ask Db2 directly, without Prisma, what is now stored"
node --input-type=module -e "
import 'dotenv/config'; import ibm from 'ibm_db';
const u=new URL(process.env.DATABASE_URL);
const c=ibm.openSync('DATABASE='+u.pathname.slice(1)+';HOSTNAME='+u.hostname+';PORT='+u.port+';PROTOCOL=TCPIP;UID='+decodeURIComponent(u.username)+';PWD='+decodeURIComponent(u.password));
console.log('server:', c.querySync('select service_level from sysibmadm.env_inst_info')[0].SERVICE_LEVEL);
console.table(c.querySync('select tabname as table, create_time from syscat.tables where tabschema = \'PRISMA_PROOF\' order by tabname'));
console.table(c.querySync('select p.\"id\", p.\"title\", p.\"content\", u.\"name\" as author from PRISMA_PROOF.\"Post\" p join PRISMA_PROOF.\"User\" u on u.\"id\" = p.\"authorId\" order by p.\"id\"'));
c.closeSync();"
step "Done"
