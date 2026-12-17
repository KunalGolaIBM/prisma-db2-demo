// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { wrapTerms } from '../web/glossary.ts';
import type { Glossary } from '../web/types.ts';

const glossary: Glossary = {
  Prisma: { short: 'A tool.' },
  SQL: { short: 'A language.' },
  'data model': { short: 'A description.' },
  migration: { short: 'A change.' },
};

function block(html: string): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el;
}
const terms = (el: Element) => [...el.querySelectorAll('button.term')].map((b) => b.textContent);

describe('wrapTerms', () => {
  it('wraps only the first occurrence of each term in a block', () => {
    const el = block('<p>Prisma writes SQL. Prisma runs the SQL again.</p>');
    wrapTerms(el, glossary);
    expect(terms(el)).toEqual(['Prisma', 'SQL']);
    expect(el.textContent).toBe('Prisma writes SQL. Prisma runs the SQL again.');
  });

  it('gives each button its term, a type and a description link', () => {
    const el = block('<p>One migration.</p>');
    wrapTerms(el, glossary);
    const b = el.querySelector('button.term')!;
    expect(b.getAttribute('type')).toBe('button');
    expect(b.getAttribute('aria-describedby')).toBe('glossary-popover');
    expect((b as HTMLElement).dataset['term']).toBe('migration');
  });

  it('matches whole words, any case, and prefers the longest term', () => {
    const el = block('<p>Migration notes for the data model. A Prismatic view.</p>');
    wrapTerms(el, glossary);
    expect(terms(el)).toEqual(['Migration', 'data model']);
  });

  it('leaves code, pre, links and buttons alone', () => {
    const el = block('<code>Prisma</code><pre>SQL</pre><a href="#">migration</a><button>data model</button><p>Prisma</p>');
    wrapTerms(el, glossary);
    expect(terms(el)).toEqual(['Prisma']);
    expect(el.querySelector('code')!.querySelector('button')).toBeNull();
    expect(el.querySelector('pre')!.querySelector('button')).toBeNull();
  });

  it('does not wrap twice when run again', () => {
    const el = block('<p>Prisma and SQL and Prisma.</p>');
    wrapTerms(el, glossary);
    const again = wrapTerms(el, glossary);
    expect(again).toEqual([]);
    expect(terms(el)).toEqual(['Prisma', 'SQL']);
    expect(el.querySelectorAll('button.term button.term')).toHaveLength(0);
  });

  it('counts a term that is already wrapped as used', () => {
    const el = block('<p><button class="term" data-term="Prisma">Prisma</button> and Prisma</p>');
    wrapTerms(el, glossary);
    expect(terms(el)).toEqual(['Prisma']);
  });

  it('treats each block on its own', () => {
    const a = block('<p>Prisma</p>');
    const b = block('<p>Prisma</p>');
    wrapTerms(a, glossary);
    wrapTerms(b, glossary);
    expect(terms(a)).toEqual(['Prisma']);
    expect(terms(b)).toEqual(['Prisma']);
  });

  it('puts the text of one node together again around the button', () => {
    const el = block('<p>Use SQL, then more SQL.</p>');
    wrapTerms(el, glossary);
    expect(el.innerHTML).toBe('<p>Use <button type="button" class="term" data-term="SQL" aria-describedby="glossary-popover">SQL</button>, then more SQL.</p>');
  });
});
