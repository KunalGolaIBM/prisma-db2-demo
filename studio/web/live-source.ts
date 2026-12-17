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
} from './types.ts';

async function failure(res: Response): Promise<StudioError> {
  const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
  return new StudioError(body.code ?? 'error', body.message ?? `The studio answered ${res.status}.`);
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

async function post<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

/** Reads a Server-Sent Events response: yields each message as { event, data }. */
export async function* readEvents(res: Response): AsyncGenerator<{ event: string; data: string }> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    rest += decoder.decode(value, { stream: true });
    const parts = rest.split('\n\n');
    rest = parts.pop() ?? '';
    for (const part of parts) {
      let event = 'message';
      const data: string[] = [];
      for (const line of part.split('\n')) {
        if (line.startsWith('event: ')) event = line.slice(7);
        else if (line.startsWith('data: ')) data.push(line.slice(6));
      }
      if (data.length) yield { event, data: data.join('\n') };
    }
  }
}

/** The pages' data source in Live mode: the studio's HTTP API. */
export class LiveSource implements DataSource {
  readonly mode = 'live' as const;
  readonly shopBase = '/shop/';

  state(): Promise<State> {
    return getJson<State>('/api/state');
  }

  content(): Promise<Content> {
    return getJson<Content>('/api/content');
  }

  // The password is sent in the request body only. It is not kept anywhere in the page.
  connect(form: ConnectForm): Promise<ConnectResult> {
    return post<ConnectResult>('/api/connect', form);
  }

  async *runStep(id: StepId): AsyncGenerator<StepOutput> {
    await post(`/api/steps/${id}/run`);
    const res = await fetch(`/api/steps/${id}/output`);
    if (!res.ok || !res.body) throw await failure(res);
    for await (const message of readEvents(res)) {
      if (message.event === 'done') return;
      yield JSON.parse(message.data) as StepOutput;
    }
  }

  async result(id: StepId): Promise<StepResult | undefined> {
    const res = await fetch(`/api/steps/${id}/result`);
    return res.ok ? ((await res.json()) as StepResult) : undefined;
  }

  async prepare(id: StepId): Promise<void> {
    await post(`/api/steps/${id}/prepare`);
    // The server answers at once; wait until every earlier step that runs something is done.
    const order: StepId[] = ['why', 'connect', 'install', 'init', 'model', 'migrate', 'backend', 'shop', 'rollback', 'change', 'existing', 'next'];
    const mustRun = order.slice(0, order.indexOf(id)).filter((s) => !['why', 'rollback'].includes(s));
    for (;;) {
      const { statuses } = await this.state();
      if (mustRun.some((s) => statuses[s] === 'failed')) {
        throw new StudioError('step_failed', 'One of the earlier steps did not finish. Run it again.');
      }
      if (mustRun.every((s) => statuses[s] === 'done')) return;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  activity(onEvent: (e: ActivityEvent) => void): () => void {
    let source: EventSource | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const open = () => {
      if (stopped) return;
      source = new EventSource('/shop-activity');
      source.onmessage = (m) => onEvent(JSON.parse(m.data) as ActivityEvent);
      source.onerror = () => {
        source?.close();
        if (!stopped) timer = setTimeout(open, 2000);
      };
    };
    open();
    return () => {
      stopped = true;
      source?.close();
      if (timer) clearTimeout(timer);
    };
  }

  async cleanup(): Promise<void> {
    await post('/api/cleanup');
  }
}
