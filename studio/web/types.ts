/** Shapes shared by the pages. They match the studio's HTTP API. */

export type StepId =
  | 'why' | 'connect' | 'install' | 'init' | 'model' | 'migrate'
  | 'backend' | 'shop' | 'rollback' | 'change' | 'existing' | 'next';

export type StepStatus = 'idle' | 'running' | 'done' | 'failed';

export interface StepOutput {
  stream: 'stdout' | 'stderr' | 'note';
  text: string;
  at: number;
}

export interface StepResult {
  id: StepId;
  ok: boolean;
  startedAt: string;
  durationMs: number;
  output: StepOutput[];
  files?: Record<string, string>;
  data?: unknown;
}

export interface State {
  mode: 'live' | 'tour';
  connected: boolean;
  db2Version?: string;
  displayUrl?: string;
  schema?: string;
  statuses: Record<StepId, StepStatus>;
  /** Tour mode: when and where the recordings were made. */
  recordedNote?: string;
}

export interface ConnectForm {
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
  dbOnThisComputer: boolean;
  schema?: string;
}

export interface ConnectResult {
  displayUrl: string;
  serverVersion: string;
  schema: string;
}

/** A refusal with words the visitor can read. */
export class StudioError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface StepContent {
  id: StepId;
  navLabel: string;
  headline: string;
  intro: string;
  flow?: [string, string, string];
  whatToSay: string;
  tip: string;
  liveButton?: string;
  tourNote?: string;
}

export interface StoryContent {
  title: string;
  company: string;
  steps: StepContent[];
  connect: { errors: Record<string, string> };
}

export type Glossary = Record<string, { short: string }>;

export interface Content {
  steps: StoryContent;
  glossary: Glossary;
}

export type ActivityKind = 'request' | 'prisma' | 'sql' | 'result' | 'rollback' | 'error';

export interface ActivityEvent {
  id: number;
  at: string;
  requestId?: string;
  kind: ActivityKind;
  title: string;
  detail?: string;
  durationMs?: number;
  rows?: number;
  /** Tour mode: built from a recorded run, not run on Db2 now. */
  simulated?: boolean;
}

/** Where the pages get their data: the live studio server, or (later) recordings. */
export interface DataSource {
  mode: 'live' | 'tour';
  state(): Promise<State>;
  content(): Promise<Content>;
  connect(form: ConnectForm): Promise<ConnectResult>;
  /** Runs a step and yields its output lines as they arrive. */
  runStep(id: StepId): AsyncIterable<StepOutput>;
  /** What a finished step produced (files, data), or undefined. */
  result(id: StepId): Promise<StepResult | undefined>;
  /** Runs every earlier step that is not done yet. */
  prepare(id: StepId): Promise<void>;
  /** Address of the shop, for the frame. */
  shopBase: string;
  /** Tour mode: the shop address for one step (its recorded clicks start again). */
  shopFor?(id: StepId): string;
  /** Tour mode: "Recorded on <date> on Db2 <version>, package from <npm | the release file>". */
  banner?(id: StepId): string | undefined;
  /** Tour mode: shows a step's recorded run at once, without the replay. */
  show?(id: StepId): Promise<void>;
  /** Calls back for every backend event; returns a function that stops it. */
  activity(onEvent: (e: ActivityEvent) => void): () => void;
  cleanup(): Promise<void>;
}

/** The header pill: the Db2 the visitor connected to (Live mode), or the server the tour was recorded on. */
export function dbPillText(state: State): string {
  if (state.mode === 'tour') return `Recorded on Db2 ${state.db2Version ?? ''}`.trim();
  return state.connected ? `Db2 connected · ${state.db2Version ?? ''}`.trim() : 'Db2 not connected';
}
