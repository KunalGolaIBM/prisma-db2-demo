import type { Glossary } from './types.ts';

/** Text inside these is never turned into a glossary term. */
const SKIP = 'code, pre, button, a, textarea, script, style, select, .term, [data-no-glossary]';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Turns the first occurrence of each glossary term inside `block` into
 * <button class="term" aria-describedby="glossary-popover">. Text in code, pre, links and
 * buttons is left alone, and a term that is already wrapped is not wrapped again.
 * Returns the terms that were newly wrapped.
 */
export function wrapTerms(block: Element, glossary: Glossary): string[] {
  const doc = block.ownerDocument;
  // Longest first, so "data model" wins over any shorter term inside it.
  const terms = Object.keys(glossary).sort((a, b) => b.length - a.length);
  if (terms.length === 0) return [];
  const source = `(?<![\\w-])(${terms.map(escape).join('|')})(?![\\w-])`;
  const keyOf = new Map(terms.map((t) => [t.toLowerCase(), t]));

  const used = new Set<string>();
  for (const el of block.querySelectorAll<HTMLElement>('button.term')) {
    if (el.dataset['term']) used.add(el.dataset['term']);
  }
  const wrapped: string[] = [];

  const texts: Text[] = [];
  const walker = doc.createTreeWalker(block, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n as Text;
    if (text.parentElement?.closest(SKIP)) continue;
    texts.push(text);
  }

  for (let node of texts) {
    // A text node can hold several first occurrences, so keep splitting what is left.
    for (;;) {
      // Find the first match whose term is not yet used.
      let found: { index: number; length: number; term: string } | undefined;
      const all = new RegExp(source, 'gi');
      for (let m = all.exec(node.data); m; m = all.exec(node.data)) {
        const term = keyOf.get(m[1]!.toLowerCase());
        if (term && !used.has(term)) {
          found = { index: m.index, length: m[0].length, term };
          break;
        }
      }
      if (!found) break;
      used.add(found.term);
      wrapped.push(found.term);
      const hit = node.splitText(found.index);
      const rest = hit.splitText(found.length);
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'term';
      button.dataset['term'] = found.term;
      button.setAttribute('aria-describedby', 'glossary-popover');
      button.textContent = hit.data;
      hit.replaceWith(button);
      node = rest;
    }
  }
  return wrapped;
}

/** One popover shared by all terms: shows on hover, keyboard focus and click. */
export function initPopover(doc: Document, glossary: Glossary): { hide(): void } {
  let pop = doc.getElementById('glossary-popover');
  if (!pop) {
    pop = doc.createElement('div');
    pop.id = 'glossary-popover';
    pop.setAttribute('role', 'tooltip');
    pop.hidden = true;
    doc.body.append(pop);
  }
  const popover = pop;
  let pinned: Element | undefined;

  const show = (button: HTMLElement) => {
    const term = button.dataset['term'] ?? '';
    const entry = glossary[term];
    if (!entry) return;
    popover.replaceChildren();
    const title = doc.createElement('strong');
    title.textContent = term;
    const body = doc.createElement('span');
    body.textContent = entry.short;
    popover.append(title, body);
    popover.hidden = false;
    const r = button.getBoundingClientRect();
    const width = Math.min(320, doc.documentElement.clientWidth - 16);
    popover.style.width = `${width}px`;
    popover.style.left = `${Math.max(8, Math.min(r.left, doc.documentElement.clientWidth - width - 8))}px`;
    const below = r.bottom + 6;
    popover.style.top = `${below + popover.offsetHeight > doc.documentElement.clientHeight && r.top > popover.offsetHeight + 12 ? r.top - popover.offsetHeight - 6 : below}px`;
  };
  const hide = () => {
    popover.hidden = true;
    pinned = undefined;
  };
  const termOf = (e: Event) => (e.target as Element | null)?.closest?.('button.term') as HTMLElement | null;

  doc.addEventListener('mouseover', (e) => {
    const t = termOf(e);
    if (t) show(t);
  });
  doc.addEventListener('mouseout', (e) => {
    const t = termOf(e);
    if (t && pinned !== t && doc.activeElement !== t) popover.hidden = true;
  });
  doc.addEventListener('focusin', (e) => {
    const t = termOf(e);
    if (t) show(t);
  });
  doc.addEventListener('focusout', (e) => {
    const t = termOf(e);
    if (t && pinned !== t) popover.hidden = true;
  });
  doc.addEventListener('click', (e) => {
    const t = termOf(e);
    if (t) {
      if (pinned === t) hide();
      else {
        show(t);
        pinned = t;
      }
    } else if (!(e.target as Element | null)?.closest?.('#glossary-popover')) hide();
  });
  doc.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  return { hide };
}
