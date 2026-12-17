import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ActivityEvent } from '../../examples/express-bookshop/src/activity.ts';
import { STEP_IDS, type StepId, type StepResult } from './steps.ts';

export interface ShopExchange {
  action: string;
  request: { method: string; path: string; body?: unknown };
  response: { status: number; body: unknown };
  activity: ActivityEvent[];
}

export interface Recording {
  story: 'bookshop';
  step: StepId;
  recordedAt: string;
  db2Version: string;
  packageSource: 'tarball' | 'npm';
  versions: Record<string, string>;
  result: StepResult;
  exchanges?: ShopExchange[];
}

const PATTERNS: [RegExp, string][] = [
  [/PWD=/i, 'a PWD= string'],
  [/db2:\/\/[^:]+:[^*@][^@]*@/, 'a db2:// password'],
  [/\/Users\/|\/home\//, 'a home folder path'],
  [/\/var\/folders\/|\/tmp\//, 'a scratch folder path'],
];

/** Throws when the recording holds a secret, a PWD= string, a db2:// password or a local folder path. */
export function assertNoSecrets(rec: Recording, secrets: string[]): void {
  const text = JSON.stringify(rec);
  for (const secret of secrets.filter((s) => s.length > 0)) {
    for (const v of [secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)]) {
      if (text.includes(v)) throw new Error(`Recording for step "${rec.step}" contains a secret; not saved.`);
    }
  }
  for (const [re, what] of PATTERNS) {
    if (re.test(text)) throw new Error(`Recording for step "${rec.step}" contains ${what}; not saved.`);
  }
}

const fileName = (step: StepId) => `${String(STEP_IDS.indexOf(step)).padStart(2, '0')}-${step}.json`;

/** Saves `<dir>/<NN>-<step>.json`. Checks first; writes nothing when the check fails. */
export async function saveRecording(dir: string, rec: Recording, secrets: string[]): Promise<string> {
  assertNoSecrets(rec, secrets);
  await mkdir(dir, { recursive: true });
  const file = join(dir, fileName(rec.step));
  await writeFile(file, JSON.stringify(rec, null, 2) + '\n');
  return file;
}

/** Loads every recording in `dir`, in step order. */
export async function loadRecordings(dir: string): Promise<Recording[]> {
  const names = (await readdir(dir)).filter((n) => /^\d\d-.+\.json$/.test(n));
  const all = await Promise.all(names.map(async (n) => JSON.parse(await readFile(join(dir, n), 'utf8')) as Recording));
  return all.sort((a, b) => STEP_IDS.indexOf(a.step) - STEP_IDS.indexOf(b.step));
}
