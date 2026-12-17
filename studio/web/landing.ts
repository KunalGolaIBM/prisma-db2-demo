import { LiveSource } from './live-source.ts';
import type { DataSource } from './types.ts';

/** The landing page only needs the header pills and the story title. */
export async function initLanding(source: DataSource): Promise<void> {
  const [state, content] = await Promise.all([source.state(), source.content()]);
  document.getElementById('mode-badge')!.textContent = state.mode === 'live' ? 'Live mode' : 'Tour mode';
  const pill = document.getElementById('db-pill')!;
  pill.textContent = state.connected ? `Db2 connected · ${state.db2Version ?? ''}`.trim() : 'Db2 not connected';
  pill.className = `pill ${state.connected ? 'pill-on' : 'pill-off'}`;
  document.getElementById('story-title')!.textContent = content.steps.title;
}

if (typeof document !== 'undefined' && document.getElementById('story-title')) {
  initLanding(new LiveSource()).catch(() => {});
}
