import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertNoSecrets, loadRecordings, saveRecording, type Recording } from '../src/recordings.ts';
import type { StepId } from '../src/steps.ts';

const rec = (step: StepId, text = 'hello'): Recording => ({
  story: 'bookshop',
  step,
  recordedAt: '2026-12-17T00:00:00Z',
  db2Version: '12.1.0',
  packageSource: 'tarball',
  versions: { node: '24.0.0' },
  result: { id: step, ok: true, startedAt: '2026-12-17T00:00:00Z', durationMs: 5, output: [{ stream: 'stdout', text, at: 1 }] },
});

describe('assertNoSecrets', () => {
  it.each([
    ['the password', 's3cret-pass'],
    ['PWD=', 'PWD=x'],
    ['a db2 url password', 'db2://u:pw@h'],
    ['a home folder', '/Users/someone/x'],
    ['a linux home folder', '/home/someone/x'],
    ['a mac temp folder', '/var/folders/ab/cd/T/scratch'],
    ['a tmp folder', '/tmp/demo-123/app'],
  ])('throws for %s', (_n, text) => {
    expect(() => assertNoSecrets(rec('why', text), ['s3cret-pass'])).toThrow();
  });

  it('throws when the scratch path is in result.output text', () => {
    const r = rec('install', `installed in ${join(tmpdir(), 'x')}`);
    expect(() => assertNoSecrets(r, [])).toThrow();
  });

  it('passes for a masked url', () => {
    expect(() => assertNoSecrets(rec('why', 'db2://****:****@h'), ['s3cret-pass'])).not.toThrow();
  });
});

describe('saveRecording / loadRecordings', () => {
  it('round trips, sorted by step order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rec-'));
    await saveRecording(dir, rec('connect'), []);
    const file = await saveRecording(dir, rec('why'), []);
    expect(file.endsWith('00-why.json')).toBe(true);
    const all = await loadRecordings(dir);
    expect(all.map((r) => r.step)).toEqual(['why', 'connect']);
    expect(all[0]).toEqual(rec('why'));
  });

  it('refuses and writes no file when a secret is present', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rec-'));
    await expect(saveRecording(dir, rec('why', 'pw is s3cret-pass'), ['s3cret-pass'])).rejects.toThrow();
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
  });
});
