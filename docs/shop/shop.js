const apiBase = document.querySelector('meta[name="api-base"]')?.content || "/api";
const tour = apiBase === "tour:" ? window.parent.tourGate : void 0;
async function api(method, path, body) {
  if (tour) {
    const answer = await tour.answer({ method, path: `/api${path}`, ...body === void 0 ? {} : { body } });
    return "notRecorded" in answer ? void 0 : answer;
  }
  const res = await fetch(`${apiBase}${path}`, {
    method,
    ...body === void 0 ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
  });
  return { status: res.status, body: await res.json() };
}
const notRecorded = () => say("The tour cannot answer this. Use Live mode.", true);
function showNextClick() {
  const lines = tour?.next()?.body?.lines;
  const line = lines?.[0];
  if (!line) return;
  const button = booksEl.querySelector(`button[data-action="${line.quantity === 1 ? "buy" : "buy-many"}-${line.bookId}"]`);
  if (!button) return;
  button.classList.add("click-here");
  button.append(el("span", " Click here", "click-label"));
}
const customerEmail = "ada@example.com";
const booksEl = document.getElementById("books");
const bannerEl = document.getElementById("banner");
const dollars = (cents) => `$${(cents / 100).toFixed(2)}`;
function el(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
function say(text, sorry = false) {
  bannerEl.textContent = text;
  bannerEl.className = sorry ? "sorry" : "";
  bannerEl.hidden = false;
}
function card(book) {
  const article = el("article", "", "book");
  article.dataset["bookId"] = String(book.id);
  article.append(el("h2", book.title), el("p", book.author), el("p", dollars(book.priceCents), "price"));
  if (book.rating != null) {
    const stars = el("p", "\u2605".repeat(book.rating) + "\u2606".repeat(5 - book.rating), "stars");
    stars.setAttribute("aria-label", `Rated ${book.rating} out of 5`);
    article.append(stars);
  }
  article.append(el("p", `In stock: ${book.stock}`, "stock"));
  const buttons = el("div", "", "buttons");
  for (const [quantity, action] of [
    [1, "buy"],
    [3, "buy-many"]
  ]) {
    const button = el("button", `Buy ${quantity}`);
    button.dataset["action"] = `${action}-${book.id}`;
    button.addEventListener("click", () => void buy(book.id, quantity));
    buttons.append(button);
  }
  article.append(buttons);
  return article;
}
async function loadBooks() {
  const res = await api("GET", "/books");
  if (!res) return notRecorded();
  booksEl.replaceChildren(...res.body.books.map(card));
  showNextClick();
}
async function buy(bookId, quantity) {
  const res = await api("POST", "/orders", { customerEmail, lines: [{ bookId, quantity }] });
  if (!res) return notRecorded();
  const body = res.body;
  if (res.status === 201) {
    say(`Order ${body.orderId} placed: ${dollars(body.totalCents ?? 0)}`);
  } else if (res.status === 409) {
    const left = body.available ?? 0;
    say(
      left === 0 ? "Sorry, that book is sold out. Nothing was charged." : `Sorry, only ${left} ${left === 1 ? "copy" : "copies"} left. Nothing was charged.`,
      true
    );
  } else {
    say(body.message ?? "Something went wrong. Nothing was charged.", true);
  }
  await loadBooks();
}
tour?.begin(new URLSearchParams(location.search).get("step") ?? "");
await loadBooks();
