import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTour } from '../build-tour.ts';

const fixtures = join(import.meta.dirname, 'fixtures', 'recordings');
let work: string;
let recordings: string;
let out: string;

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'build-tour-'));
  recordings = join(work, 'recordings');
  out = join(work, 'site');
  cpSync(fixtures, recordings, { recursive: true });
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

describe('buildTour', () => {
  it('writes a static site: pages, script, styles, content, recordings and the shop', async () => {
    await buildTour(recordings, out);
    for (const file of ['index.html', 'demo.html', 'studio.css', 'tour.js', 'data/content.json', 'shop/index.html', 'shop/shop.js', 'shop/shop.css']) {
      expect(existsSync(join(out, file)), file).toBe(true);
    }
    expect(readdirSync(join(out, 'data', 'recordings'))).toHaveLength(12);
    expect(JSON.parse(readFileSync(join(out, 'data', 'content.json'), 'utf8')).glossary).toBeTypeOf('object');
    const shop = readFileSync(join(out, 'shop', 'index.html'), 'utf8');
    expect(shop).toContain('name="api-base" content="tour:"');
  });

  it('marks the pages as Tour mode and uses only relative addresses (it must work under any folder)', async () => {
    await buildTour(recordings, out);
    for (const page of ['index.html', 'demo.html']) {
      const html = readFileSync(join(out, page), 'utf8');
      expect(html).toContain('<meta name="studio-mode" content="tour">');
      expect(html).toContain('src="tour.js"');
      expect(html).not.toMatch(/(?:href|src)="\//);
    }
    expect(readFileSync(join(out, 'index.html'), 'utf8')).toContain('href="demo.html"');
  });

  it('can build into a folder that already holds other files, and leaves them alone', async () => {
    mkdirSync(out);
    writeFileSync(join(out, 'tutorial.md'), 'keep me');
    await buildTour(recordings, out, { keepOthers: true });
    expect(readFileSync(join(out, 'tutorial.md'), 'utf8')).toBe('keep me');
    expect(existsSync(join(out, '.nojekyll'))).toBe(true);
    expect(existsSync(join(out, 'demo.html'))).toBe(true);
    await buildTour(recordings, out, { keepOthers: true }); // again: no error, still there
    expect(existsSync(join(out, 'tutorial.md'))).toBe(true);
  });

  it('fails, naming the step, when a recording is missing', async () => {
    rmSync(join(recordings, '05-migrate.json'));
    await expect(buildTour(recordings, out)).rejects.toThrow(/migrate/);
    expect(existsSync(out)).toBe(false);
  });

  it('fails when a recording holds a PWD= string', async () => {
    const file = join(recordings, '02-install.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('added 143 packages in 9s', 'PWD=x'));
    await expect(buildTour(recordings, out)).rejects.toThrow(/PWD=/);
    expect(existsSync(out)).toBe(false);
  });

  it('fails clearly when the folder is missing or has no recordings', async () => {
    await expect(buildTour(join(work, 'nothing'), out)).rejects.toThrow(/recordings/i);
  });

  it('exits non-zero with a plain message from the command line', () => {
    rmSync(join(recordings, '05-migrate.json'));
    const run = spawnSync('node', [join(import.meta.dirname, '..', 'build-tour.ts'), recordings, out], { encoding: 'utf8' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('migrate');
  });
});
