import { build, transformSync } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { assertNoSecrets, loadRecordings } from './src/recordings.ts';
import { STEP_IDS } from './src/steps.ts';

const here = import.meta.dirname;
const web = join(here, 'web');
const shopDir = join(here, '..', 'examples', 'express-bookshop', 'public');

const fileName = (step: string) => `${String(STEP_IDS.indexOf(step as never)).padStart(2, '0')}-${step}.json`;

/** The pages use addresses that start with "/" in Live mode. The tour must work under any folder, so they become relative. */
function toStatic(html: string): string {
  return html
    .replace('<link rel="icon"', '<meta name="studio-mode" content="tour">\n<link rel="icon"')
    .replace('href="/studio.css"', 'href="studio.css"')
    .replace(/src="\/dist\/(?:demo|landing)\.js"/, 'src="tour.js"')
    .replace(/href="\/demo"/g, 'href="demo.html"')
    .replace(/href="\/"/g, 'href="index.html"');
}

/**
 * Builds the static Tour site into `outDir` from the recordings in `recordingsDir`.
 * Throws, and writes nothing, when a step has no recording or a recording holds a secret.
 */
export async function buildTour(recordingsDir: string, outDir: string, options: { keepOthers?: boolean } = {}): Promise<void> {
  if (!existsSync(recordingsDir)) throw new Error(`There is no recordings folder at ${recordingsDir}. Record the steps in Live mode first.`);
  const recordings = await loadRecordings(recordingsDir);
  if (recordings.length === 0) throw new Error(`The recordings folder ${recordingsDir} has no recordings. Record the steps in Live mode first.`);
  const missing = STEP_IDS.filter((id) => !recordings.some((r) => r.step === id));
  if (missing.length > 0) {
    throw new Error(`Missing recording for step ${missing.map((m) => `"${m}"`).join(', ')} (expected ${missing.map(fileName).join(', ')} in ${recordingsDir}).`);
  }
  for (const rec of recordings) assertNoSecrets(rec, []);

  if (options.keepOthers) {
    // A folder that also holds other files (the repository's docs): replace only what the tour made.
    for (const name of ['index.html', 'demo.html', 'tour.js', 'studio.css', 'data', 'shop']) rmSync(join(outDir, name), { recursive: true, force: true });
  } else rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, 'data', 'recordings'), { recursive: true });
  mkdirSync(join(outDir, 'shop'), { recursive: true });

  await build({ entryPoints: [join(web, 'tour.ts')], bundle: true, format: 'esm', target: 'es2022', outfile: join(outDir, 'tour.js') });
  writeFileSync(join(outDir, 'index.html'), toStatic(readFileSync(join(web, 'landing.html'), 'utf8')));
  writeFileSync(join(outDir, 'demo.html'), toStatic(readFileSync(join(web, 'demo.html'), 'utf8')));
  cpSync(join(web, 'studio.css'), join(outDir, 'studio.css'));

  const readJson = (...path: string[]) => JSON.parse(readFileSync(join(here, 'content', ...path), 'utf8'));
  writeFileSync(join(outDir, 'data', 'content.json'), JSON.stringify({ steps: readJson('bookshop', 'steps.json'), glossary: readJson('glossary.json') }));
  for (const rec of recordings) writeFileSync(join(outDir, 'data', 'recordings', fileName(rec.step)), JSON.stringify(rec, null, 2) + '\n');

  // The shop is the same files as in Live mode; its address for the backend says "answer from the recordings".
  writeFileSync(join(outDir, 'shop', 'index.html'), readFileSync(join(shopDir, 'index.html'), 'utf8').replace('name="api-base" content="/api"', 'name="api-base" content="tour:"'));
  cpSync(join(shopDir, 'shop.css'), join(outDir, 'shop', 'shop.css'));
  if (options.keepOthers) writeFileSync(join(outDir, '.nojekyll'), ''); // GitHub Pages: serve the files as they are
  writeFileSync(join(outDir, 'shop', 'shop.js'), transformSync(readFileSync(join(shopDir, 'shop.ts'), 'utf8'), { loader: 'ts', format: 'esm' }).code);
}

if (import.meta.main) {
  const paths = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const recordingsDir = resolve(paths[0] ?? join(here, 'recordings', 'bookshop'));
  const outDir = resolve(paths[1] ?? join(here, 'dist-tour'));
  try {
    await buildTour(recordingsDir, outDir, { keepOthers: process.argv.includes('--keep-others') });
    console.log(`The tour is ready in ${outDir}`);
  } catch (error) {
    console.error(`The tour was not built. ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
