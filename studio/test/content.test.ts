import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Replace with `import type { StepId } from '../src/steps.js'` once it exists.
const STEP_IDS = ['why', 'connect', 'install', 'init', 'model', 'migrate', 'backend', 'shop', 'rollback', 'change', 'existing', 'next'] as const;
const ERROR_CODES = ['missing_field', 'unreachable', 'private_address', 'login_failed', 'too_old', 'no_schema_rights'] as const;
const REQUIRED_TERMS = ['Prisma', 'ORM', 'npm', 'package', 'Node.js', 'TypeScript', 'Express', 'API', 'backend', 'frontend', 'data model', 'contract', 'migration', 'SQL', 'table', 'schema', 'transaction', 'roll back', 'container', 'Docker', 'Podman', 'middleware', 'query'];
const DENY = ['idempotent', 'DDL', 'ORM client', 'runtime'];

const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const story = read('../content/bookshop/steps.json');
const glossary: Record<string, { short: string }> = read('../content/glossary.json');
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

describe('story content', () => {
  it('has the 12 steps in order', () => {
    expect(story.steps.map((s: { id: string }) => s.id)).toEqual([...STEP_IDS]);
  });
  it('has a title and company', () => {
    expect(story.title).toBeTruthy();
    expect(story.company).toBe('Db2 Books');
  });
  it('fills every required field on every step', () => {
    for (const s of story.steps) {
      for (const k of ['navLabel', 'headline', 'intro', 'whatToSay', 'tip']) {
        expect(typeof s[k], `${s.id}.${k}`).toBe('string');
        expect(s[k].trim().length, `${s.id}.${k}`).toBeGreaterThan(0);
      }
      if (s.flow !== undefined) {
        expect(s.flow).toHaveLength(3);
        s.flow.forEach((f: string) => expect(f.trim()).not.toBe(''));
      }
      for (const k of ['liveButton', 'tourNote']) if (s[k] !== undefined) expect(s[k].trim()).not.toBe('');
    }
  });
  it('keeps every whatToSay at 45 words or fewer', () => {
    for (const s of story.steps) expect(words(s.whatToSay), s.id).toBeLessThanOrEqual(45);
  });
  it('has Tour notes where Tour differs', () => {
    for (const id of ['connect', 'shop', 'rollback']) {
      expect(story.steps.find((s: { id: string }) => s.id === id).tourNote, id).toBeTruthy();
    }
  });
  it('has a message for every connect error code', () => {
    expect(Object.keys(story.connect.errors).sort()).toEqual([...ERROR_CODES].sort());
    for (const c of ERROR_CODES) expect(story.connect.errors[c].trim().length).toBeGreaterThan(10);
    expect(story.connect.errors.private_address).toContain('My Db2 is running in Docker or Podman on this computer');
    expect(story.connect.errors.too_old).toMatch(/11\.5/);
    expect(story.connect.errors.too_old).toMatch(/12\.1/);
    expect(story.connect.errors.no_schema_rights).toMatch(/empty schema/);
  });
  it('avoids jargon that is not in the glossary', () => {
    const text = JSON.stringify(story);
    for (const w of DENY) {
      if (!Object.keys(glossary).some((t) => t.toLowerCase() === w.toLowerCase())) {
        expect(text.toLowerCase(), w).not.toContain(w.toLowerCase());
      }
    }
  });
  it('states no password in the words', () => {
    expect(JSON.stringify(story)).not.toMatch(/PWD=/);
  });
});

describe('glossary', () => {
  it('has every required term', () => {
    for (const t of REQUIRED_TERMS) expect(glossary[t], t).toBeDefined();
  });
  it('keeps every explanation to one sentence of 25 words or fewer', () => {
    for (const [t, g] of Object.entries(glossary)) {
      expect(words(g.short), t).toBeGreaterThan(2);
      expect(words(g.short), t).toBeLessThanOrEqual(25);
      expect((g.short.match(/[.!?](\s|$)/g) ?? []).length, t).toBe(1);
    }
  });
});
