import type { Recording } from '../src/recordings.ts';
import {
  StudioError,
  type ActivityEvent,
  type ConnectForm,
  type ConnectResult,
  type Content,
  type DataSource,
  type State,
  type StepId,
  type StepOutput,
  type StepResult,
  type StepStatus,
} from './types.ts';

export type TourRecording = Recording;

export interface ShopRequest {
  method: string;
  path: string;
  body?: unknown;
}
export type ShopAnswer = { status: number; body: unknown } | { notRecorded: true };

/** What the shop in the frame talks to in Tour mode: the recorded answers, then a small simulation of the shop's rules. */
export interface ShopGate {
  /** The shop page opened for this step: start again at its first recorded exchange. */
  begin(step: string): void;
  answer(request: ShopRequest): Promise<ShopAnswer>;
  /** The next recorded action the visitor can click (a read of the book list needs no click). */
  next(): ShopRequest | undefined;
}

interface Book {
  id: number;
  title: string;
  priceCents: number;
  stock: number;
}
interface OrderBody {
  lines?: { bookId: number; quantity: number }[];
}
interface ShopState {
  books: Book[];
  recorded: NonNullable<TourRecording['exchanges']>;
  cursor: number;
  /** True until the visitor places an order that was not recorded. */
  exact: boolean;
  list: NonNullable<TourRecording['exchanges']>[number];
  nextOrderId: number;
}

const STEP_ORDER: StepId[] = ['why', 'connect', 'install', 'init', 'model', 'migrate', 'backend', 'shop', 'rollback', 'change', 'existing', 'next'];
/** Steps that run something. The others only show words. */
const RUNS = new Set<StepId>(STEP_ORDER.filter((s) => !['why', 'rollback', 'next'].includes(s)));
/** A replayed step never takes longer than this. */
const MAX_REPLAY_MS = 4000;
/** Pause between the replayed backend events of one exchange. */
const EVENT_GAP_MS = 120;

const sleepFor = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The pages' data source in Tour mode: recordings only. No server, no Db2. */
export class TourSource implements DataSource {
  readonly mode = 'tour' as const;
  readonly shopBase = 'shop/index.html';
  readonly #content: Content;
  readonly #recordings: Map<StepId, TourRecording>;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #statuses = Object.fromEntries(STEP_ORDER.map((id) => [id, 'idle'])) as Record<StepId, StepStatus>;
  readonly #listeners = new Set<(e: ActivityEvent) => void>();
  #shopStep: StepId | undefined;
  #shop: ShopState | undefined;
  #nextEventId = 1;
  #replayNo = 0;
  #replaying: Promise<void> = Promise.resolve();

  constructor(content: Content, recordings: TourRecording[], sleep: (ms: number) => Promise<void> = sleepFor) {
    this.#content = content;
    this.#recordings = new Map(recordings.map((r) => [r.step, r]));
    this.#sleep = sleep;
    this.#statuses.connect = 'done';
  }

  /** Reads content and the 12 recordings from the folder `data/` of the static site. */
  static async load(getJson: (url: string) => Promise<unknown>): Promise<TourSource> {
    const content = (await getJson('data/content.json')) as Content;
    const recordings = await Promise.all(
      STEP_ORDER.map((id, i) => getJson(`data/recordings/${String(i).padStart(2, '0')}-${id}.json`) as Promise<TourRecording>),
    );
    return new TourSource(content, recordings);
  }

  #rec(id: StepId): TourRecording | undefined {
    return this.#recordings.get(id);
  }

  /** "Recorded on 17 December 2026 on Db2 12.1.0.0, package from the release file" */
  banner(id: StepId): string | undefined {
    const rec = this.#rec(id) ?? this.#rec('connect');
    if (!rec) return undefined;
    const date = new Date(rec.recordedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    return `Recorded on ${date} on Db2 ${rec.db2Version}, package from ${rec.packageSource === 'npm' ? 'npm' : 'the release file'}`;
  }

  async state(): Promise<State> {
    const connect = this.#rec('connect');
    const text = connect?.result.output.map((o) => o.text).join('\n') ?? '';
    const displayUrl = /Connected to (\S+)/.exec(text)?.[1];
    return {
      mode: 'tour',
      connected: true,
      ...(connect ? { db2Version: connect.db2Version } : {}),
      ...(displayUrl ? { displayUrl } : {}),
      statuses: { ...this.#statuses },
      ...(this.banner('connect') ? { recordedNote: this.banner('connect')! } : {}),
    };
  }

  async content(): Promise<Content> {
    return this.#content;
  }

  async connect(_form: ConnectForm): Promise<ConnectResult> {
    throw new StudioError('tour_mode', 'Tour mode shows a recorded run and does not connect to Db2. Use Live mode to connect.');
  }

  /** Replays the recorded output with its original timing, squeezed to 4 seconds at most. */
  async *runStep(id: StepId): AsyncGenerator<StepOutput> {
    const output = this.#rec(id)?.result.output ?? [];
    const length = output.at(-1)?.at ?? 0;
    const factor = length > MAX_REPLAY_MS ? MAX_REPLAY_MS / length : 1;
    let previous = 0;
    for (const line of output) {
      await this.#sleep(Math.floor((line.at - previous) * factor));
      previous = line.at;
      yield line;
    }
    this.#statuses[id] = 'done';
  }

  async result(id: StepId): Promise<StepResult | undefined> {
    return this.#statuses[id] === 'done' ? this.#rec(id)?.result : undefined;
  }

  /** Tour mode: a step is viewable at once. Its recorded output is there without a replay. */
  async show(id: StepId): Promise<void> {
    if (RUNS.has(id)) this.#statuses[id] = 'done';
  }

  async prepare(id: StepId): Promise<void> {
    for (const earlier of STEP_ORDER.slice(0, STEP_ORDER.indexOf(id))) {
      if (RUNS.has(earlier)) this.#statuses[earlier] = 'done';
    }
  }

  activity(onEvent: (e: ActivityEvent) => void): () => void {
    this.#listeners.add(onEvent);
    return () => void this.#listeners.delete(onEvent);
  }

  async cleanup(): Promise<void> {
    for (const id of STEP_ORDER) this.#statuses[id] = id === 'connect' ? 'done' : 'idle';
  }

  /** Where the frame for a step loads from. */
  shopFor(id: StepId): string {
    return `${this.shopBase}?step=${id}`;
  }

  /** Resolves when the backend events of every answered exchange have been shown. */
  whenReplayed(): Promise<void> {
    return this.#replaying;
  }

  readonly gate: ShopGate = {
    begin: (step) => {
      this.#shopStep = STEP_ORDER.find((s) => s === step);
      this.#shop = this.#shopStep ? this.#startShop(this.#shopStep) : undefined;
    },
    answer: async (request) => {
      const shop = this.#shop;
      if (!shop) return { notRecorded: true };
      const exact = shop.exact ? shop.recorded[shop.cursor] : undefined;
      if (exact && exact.request.method === request.method && exact.request.path === request.path && same(exact.request.body, request.body)) {
        shop.cursor++;
        const lines = (request.body as OrderBody | undefined)?.lines;
        if (exact.response.status === 201 && lines) this.#order(shop, lines[0]!, (exact.response.body as { orderId: number }).orderId);
        this.#replay(exact.activity);
        return exact.response;
      }
      return this.#simulate(shop, request);
    },
    next: () => {
      const shop = this.#shop;
      return shop?.exact ? shop.recorded.slice(shop.cursor).find((e) => e.request.method !== 'GET')?.request : undefined;
    },
  };

  /** The shop of one step: the stock as recorded, and the recorded exchanges still to be replayed as they were. */
  #startShop(step: StepId): ShopState | undefined {
    const recorded = this.#rec(step)?.exchanges ?? [];
    const list = recorded.find((e) => e.request.method === 'GET' && e.response.status === 200);
    if (!list) return undefined;
    const done = this.#rec('shop')?.exchanges?.find((e) => e.response.status === 201)?.response.body as { orderId: number } | undefined;
    return {
      books: structuredClone((list.response.body as { books: Book[] }).books),
      recorded,
      cursor: 0,
      exact: true,
      list,
      // The first order of the shop step has the recorded number; later steps start after it.
      nextOrderId: (done?.orderId ?? 1) + (step === 'shop' ? 0 : 1),
    };
  }

  #order(shop: ShopState, line: { bookId: number; quantity: number }, orderId: number): void {
    const book = shop.books.find((b) => b.id === line.bookId);
    if (book) book.stock -= line.quantity;
    shop.nextOrderId = orderId + 1;
  }

  /** The shop's rules, for a click that was not recorded: the stock comes from the recording, the SQL is the recorded SQL. */
  #simulate(shop: ShopState, request: ShopRequest): ShopAnswer {
    if (request.method === 'GET' && request.path === '/api/books') {
      this.#replay(shop.list.activity, true);
      return { status: 200, body: { books: structuredClone(shop.books) } };
    }
    const line = (request.body as OrderBody | undefined)?.lines?.[0];
    const book = shop.books.find((b) => b.id === line?.bookId);
    if (request.method !== 'POST' || request.path !== '/api/orders' || !line || !book) return { notRecorded: true };
    shop.exact = false;
    const refused = line.quantity > book.stock;
    const template = this.#rec(refused ? 'rollback' : 'shop')?.exchanges?.find((e) => e.response.status === (refused ? 409 : 201));
    if (!template) return { notRecorded: true };
    const prisma = `lines: [{ book: "${book.title}", quantity: ${line.quantity} }]`;
    if (refused) {
      this.#replay(template.activity, true, (e) => ({
        ...(e.kind === 'prisma' ? { detail: e.detail?.replace('lines: 1', prisma) } : {}),
        ...(e.kind === 'rollback' ? { detail: `Book ${book.id} has ${book.stock} left` } : {}),
      }));
      return { status: 409, body: { ...(template.response.body as object), ...('bookId' in (template.response.body as object) ? { bookId: book.id } : {}), available: book.stock } };
    }
    const orderId = shop.nextOrderId;
    this.#order(shop, line, orderId);
    this.#replay(template.activity, true, (e) => ({
      ...(e.kind === 'prisma' ? { detail: e.detail?.replace('lines: 1', prisma) } : {}),
      ...(e.kind === 'result' ? { detail: `Order ${orderId} saved. "${book.title}" has ${book.stock} left.` } : {}),
    }));
    return { status: 201, body: { orderId, totalCents: book.priceCents * line.quantity } };
  }

  /** Shows the recorded backend events one after the other, with new ids so a second visit does not clash with the first. */
  #replay(events: ActivityEvent[], simulated = false, patch: (e: ActivityEvent) => Partial<ActivityEvent> = () => ({})): void {
    const no = ++this.#replayNo;
    const fresh = events.map((e) => ({
      ...e,
      ...patch(e),
      id: this.#nextEventId++,
      ...(e.requestId ? { requestId: `${no}-${e.requestId}` } : {}),
      ...(simulated ? { simulated: true } : {}),
    }));
    this.#replaying = this.#replaying.then(async () => {
      for (const e of fresh) {
        for (const fn of this.#listeners) fn(e);
        await this.#sleep(EVENT_GAP_MS);
      }
    });
  }
}
