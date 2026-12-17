// Turns transcript.ansi (from run-proof.sh) into a terminal-looking HTML page, one panel per step.
import { readFileSync, writeFileSync } from 'node:fs';
const [, , input, output] = process.argv;
const raw = readFileSync(input, 'utf8').split('\n').filter((l) => !l.includes('agent skills are out of date')).join('\n');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const colors = { 32: 'g', 33: 'y', 36: 'c' };
function toHtml(text) {
  let out = '', open = false;
  for (const part of text.split(/(\x1b\[[0-9;]*m)/)) {
    const m = /^\x1b\[([0-9;]*)m$/.exec(part);
    if (!m) { out += esc(part); continue; }
    if (open) { out += '</span>'; open = false; }
    const codes = m[1].split(';').map(Number);
    const cls = [codes.includes(1) && 'b', ...codes.map((c) => colors[c]).filter(Boolean)].filter(Boolean);
    if (cls.length) { out += `<span class="${cls.join(' ')}">`; open = true; }
  }
  return out + (open ? '</span>' : '');
}
const steps = raw.split(/\n(?=\x1b\[1;36m━━ )/).filter((s) => s.trim());
const panels = steps.map((s, i) => {
  const [first, ...rest] = s.replace(/^\n+/, '').split('\n');
  const title = first.replace(/\x1b\[[0-9;]*m/g, '').replace('━━ ', '');
  return `<section class="panel" id="step-${i}"><header><i></i><i></i><i></i><span>${esc(title)}</span></header><pre>${toHtml(rest.join('\n').trimEnd())}</pre></section>`;
}).join('\n');
writeFileSync(output, `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Prisma ORM 8 on IBM Db2: run from zero</title><style>
body{margin:0;padding:32px;background:#e8ebef;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
h1{font-size:22px;margin:0 0 4px}p.sub{margin:0 0 24px;color:#4b5563;font-size:14px}
.panel{max-width:1040px;margin:0 0 24px;border-radius:10px;overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.18);background:#161b22}
.panel header{display:flex;align-items:center;gap:7px;padding:10px 14px;background:#2b313a;color:#d1d5db;font-size:13px;font-weight:600}
.panel header i{width:11px;height:11px;border-radius:50%;background:#ff5f57}.panel header i:nth-child(2){background:#febc2e}.panel header i:nth-child(3){background:#28c840;margin-right:8px}
pre{margin:0;padding:16px 18px;color:#e6edf3;font:13px/1.5 ui-monospace,"SF Mono",Menlo,monospace;white-space:pre-wrap;word-break:break-word}
.b{font-weight:700}.g{color:#3fb950}.y{color:#d29922}.c{color:#58a6ff}
</style></head><body><h1>Prisma ORM 8 on IBM Db2, run from zero</h1><p class="sub">Recorded ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC by proof/run-proof.sh on IBM Db2 12.1.6 (local container). Nothing edited.</p>
${panels}</body></html>`);
console.log('panels', steps.length);
