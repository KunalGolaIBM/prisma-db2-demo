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

/** What the shop in the frame talks to in Tour mode. It answers only what was recorded. */
export interface ShopGate {
  /** The shop page opened for this step: start again at its first recorded exchange. */
  begin(step: string): void;
  answer(request: ShopRequest): Promise<ShopAnswer>;
  /** The next recorded action the visitor can click (a read of the book list needs no click). */
  next(): ShopRequest | undefined;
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
  readonly #cursors = new Map<StepId, number>();
  #shopStep: StepId | undefined;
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
    this.#cursors.clear();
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
      if (this.#shopStep) this.#cursors.set(this.#shopStep, 0);
    },
    answer: async (request) => {
      const step = this.#shopStep;
      const exchange = step ? this.#rec(step)?.exchanges?.[this.#cursors.get(step) ?? 0] : undefined;
      if (!step || !exchange || exchange.request.method !== request.method || exchange.request.path !== request.path || !same(exchange.request.body, request.body)) {
        return { notRecorded: true };
      }
      this.#cursors.set(step, (this.#cursors.get(step) ?? 0) + 1);
      this.#replay(exchange.activity);
      return exchange.response;
    },
    next: () => {
      const step = this.#shopStep;
      const rest = step ? (this.#rec(step)?.exchanges ?? []).slice(this.#cursors.get(step) ?? 0) : [];
      return rest.find((e) => e.request.method !== 'GET')?.request;
    },
  };

  /** Shows the recorded backend events one after the other, with new ids so a second visit does not clash with the first. */
  #replay(events: ActivityEvent[]): void {
    const no = ++this.#replayNo;
    const fresh = events.map((e) => ({ ...e, id: this.#nextEventId++, ...(e.requestId ? { requestId: `${no}-${e.requestId}` } : {}) }));
    this.#replaying = this.#replaying.then(async () => {
      for (const e of fresh) {
        for (const fn of this.#listeners) fn(e);
        await this.#sleep(EVENT_GAP_MS);
      }
    });
  }
}
