// Drops everything in schema PRISMA_PROOF so the proof can run again from zero.
import 'dotenv/config';
import ibm from 'ibm_db';
const u = new URL(process.env.DATABASE_URL);
const c = ibm.openSync(`DATABASE=${u.pathname.slice(1)};HOSTNAME=${u.hostname};PORT=${u.port};PROTOCOL=TCPIP;UID=${decodeURIComponent(u.username)};PWD=${decodeURIComponent(u.password)}`);
const tabs = c.querySync("select tabname from syscat.tables where tabschema='PRISMA_PROOF'") ;
for (let i = 0; i < 3; i++) for (const t of tabs) { try { c.querySync(`drop table PRISMA_PROOF."${t.TABNAME}"`); } catch {} }
try { c.querySync('drop schema PRISMA_PROOF restrict'); } catch {}
c.closeSync();
console.log('cleaned', tabs.map((t) => t.TABNAME));
