// Run while the container image is built. It does one `npm install` of the bookshop in a throwaway folder, so
// npm's cache holds every package step 3 needs and the step works with no internet. Install scripts are skipped here,
// because there is nothing to build: the container's ibm_db is already built. The folder is deleted afterwards.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writePackageJson } from './src/steps.ts';

const repoRoot = join(import.meta.dirname, '..');
const appDir = join(mkdtempSync(join(tmpdir(), 'db2-warm-')), 'app');
mkdirSync(appDir, { recursive: true });

try {
  // Same file the "install" step writes, so the cache holds the same packages.
  writePackageJson({
    appDir,
    bookshopDir: join(repoRoot, 'examples', 'express-bookshop'),
    tarball: join(repoRoot, 'vendor', 'prisma-ibm-db2-0.1.0.tgz'),
  } as Parameters<typeof writePackageJson>[0]);
  const result = spawnSync('npm', ['install', '--prefer-offline', '--ignore-scripts'], { cwd: appDir, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`npm install stopped with an error (exit code ${result.status}, signal ${result.signal}).`);
} finally {
  rmSync(join(appDir, '..'), { recursive: true, force: true });
}
