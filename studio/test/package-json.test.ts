import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StepContext } from '../src/steps.ts';
import { writePackageJson } from '../src/steps.ts';

const bookshopDir = join(import.meta.dirname, '..', '..', 'examples', 'express-bookshop');
let appDir = '';
let saved: string | undefined;

beforeEach(() => {
  appDir = mkdtempSync(join(tmpdir(), 'db2-pkg-'));
  saved = process.env['DEMO_IBM_DB_PACKAGE'];
});
afterEach(() => {
  rmSync(appDir, { recursive: true, force: true });
  if (saved === undefined) delete process.env['DEMO_IBM_DB_PACKAGE'];
  else process.env['DEMO_IBM_DB_PACKAGE'] = saved;
});

const written = () => {
  writePackageJson({ appDir, bookshopDir, tarball: '/x/prisma-ibm-db2-0.1.0.tgz' } as StepContext);
  return JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf8'));
};

describe('the scratch app package.json', () => {
  it('points prisma-ibm-db2 at the release file and drops the test tools', () => {
    delete process.env['DEMO_IBM_DB_PACKAGE'];
    const pkg = written();
    expect(pkg.dependencies['prisma-ibm-db2']).toBe('file:/x/prisma-ibm-db2-0.1.0.tgz');
    expect(pkg.dependencies['ibm_db']).toMatch(/^\^4/);
    expect(pkg.devDependencies['vitest']).toBeUndefined();
  });

  it('uses a ready-built ibm_db file when DEMO_IBM_DB_PACKAGE names one (the container does)', () => {
    process.env['DEMO_IBM_DB_PACKAGE'] = '/home/demo/ibm_db-prebuilt.tgz';
    expect(written().dependencies['ibm_db']).toBe('file:/home/demo/ibm_db-prebuilt.tgz');
  });
});
