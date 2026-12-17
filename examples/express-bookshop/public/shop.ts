interface Book {
  id: number;
  title: string;
  author: string;
  priceCents: number;
  stock: number;
  rating?: number | null;
}

const apiBase = document.querySelector<HTMLMetaElement>('meta[name="api-base"]')?.content || '/api';

// In the studio's Tour mode (api-base "tour:") nothing is sent anywhere: the page around the shop answers
// only the exchanges that were recorded, and says so for anything else.
interface TourGate {
  begin(step: string): void;
  answer(request: { method: string; path: string; body?: unknown }): Promise<{ status: number; body: unknown } | { notRecorded: true }>;
  next(): { body?: unknown } | undefined;
}
const tour = apiBase === 'tour:' ? (window.parent as unknown as { tourGate: TourGate }).tourGate : undefined;

/** Asks the backend. Resolves to undefined in Tour mode when the request was not recorded. */
async function api(method: string, path: string, body?: unknown): Promise<{ status: number; body: any } | undefined> {
  if (tour) {
    const answer = await tour.answer({ method, path: `/api${path}`, ...(body === undefined ? {} : { body }) });
    return 'notRecorded' in answer ? undefined : (answer as { status: number; body: any });
  }
  const res = await fetch(`${apiBase}${path}`, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}

const notRecorded = () => say('Try this in Live mode. The tour only answers the click that was recorded.', true);

/** Tour mode: marks the one button whose click was recorded. */
function showNextClick(): void {
  const lines = (tour?.next()?.body as { lines?: { bookId: number; quantity: number }[] } | undefined)?.lines;
  const line = lines?.[0];
  if (!line) return;
  const button = booksEl.querySelector<HTMLButtonElement>(`button[data-action="${line.quantity === 1 ? 'buy' : 'buy-many'}-${line.bookId}"]`);
  if (!button) return;
  button.classList.add('click-here');
  button.append(el('span', ' Click here', 'click-label'));
}
const customerEmail = 'ada@example.com';
const booksEl = document.getElementById('books')!;
const bannerEl = document.getElementById('banner')!;

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function say(text: string, sorry = false): void {
  bannerEl.textContent = text;
  bannerEl.className = sorry ? 'sorry' : '';
  bannerEl.hidden = false;
}

function card(book: Book): HTMLElement {
  const article = el('article', '', 'book');
  article.dataset['bookId'] = String(book.id);
  article.append(el('h2', book.title), el('p', book.author), el('p', dollars(book.priceCents), 'price'));
  if (book.rating != null) {
    const stars = el('p', '★'.repeat(book.rating) + '☆'.repeat(5 - book.rating), 'stars');
    stars.setAttribute('aria-label', `Rated ${book.rating} out of 5`);
    article.append(stars);
  }
  article.append(el('p', `In stock: ${book.stock}`, 'stock'));
  const buttons = el('div', '', 'buttons');
  for (const [quantity, action] of [
    [1, 'buy'],
    [3, 'buy-many'],
  ] as const) {
    const button = el('button', `Buy ${quantity}`);
    button.dataset['action'] = `${action}-${book.id}`;
    button.addEventListener('click', () => void buy(book.id, quantity));
    buttons.append(button);
  }
  article.append(buttons);
  return article;
}

async function loadBooks(): Promise<void> {
  const res = await api('GET', '/books');
  if (!res) return notRecorded();
  booksEl.replaceChildren(...(res.body.books as Book[]).map(card));
  showNextClick();
}

async function buy(bookId: number, quantity: number): Promise<void> {
  const res = await api('POST', '/orders', { customerEmail, lines: [{ bookId, quantity }] });
  if (!res) return notRecorded();
  const body = res.body as {
    orderId?: number;
    totalCents?: number;
    available?: number;
    message?: string;
  };
  if (res.status === 201) {
    say(`Order ${body.orderId} placed: ${dollars(body.totalCents ?? 0)}`);
  } else if (res.status === 409) {
    const left = body.available ?? 0;
    say(
      left === 0
        ? 'Sorry, that book is sold out. Nothing was charged.'
        : `Sorry, only ${left} ${left === 1 ? 'copy' : 'copies'} left. Nothing was charged.`,
      true,
    );
  } else {
    say(body.message ?? 'Something went wrong. Nothing was charged.', true);
  }
  await loadBooks();
}

tour?.begin(new URLSearchParams(location.search).get('step') ?? '');
await loadBooks();
