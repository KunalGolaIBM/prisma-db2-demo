interface Book {
  id: number;
  title: string;
  author: string;
  priceCents: number;
  stock: number;
  rating?: number | null;
}

const apiBase = document.querySelector<HTMLMetaElement>('meta[name="api-base"]')?.content || '/api';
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
  const res = await fetch(`${apiBase}/books`);
  const { books } = (await res.json()) as { books: Book[] };
  booksEl.replaceChildren(...books.map(card));
}

async function buy(bookId: number, quantity: number): Promise<void> {
  const res = await fetch(`${apiBase}/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customerEmail, lines: [{ bookId, quantity }] }),
  });
  const body = (await res.json()) as {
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

await loadBooks();
