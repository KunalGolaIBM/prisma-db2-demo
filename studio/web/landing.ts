import { LiveSource } from './live-source.ts';
import { dbPillText, type DataSource } from './types.ts';

/** The landing page only needs the header pills and the story title. */
export async function initLanding(source: DataSource): Promise<void> {
  const [state, content] = await Promise.all([source.state(), source.content()]);
  document.getElementById('mode-badge')!.textContent = state.mode === 'live' ? 'Live mode' : 'Tour mode';
  const pill = document.getElementById('db-pill')!;
  pill.textContent = dbPillText(state);
  pill.className = `pill ${state.connected ? 'pill-on' : 'pill-off'}`;
  document.getElementById('story-title')!.textContent = content.steps.title;
}

// The static tour page starts this with its own data source (tour.ts).
const isTour = () => !!document.querySelector('meta[name="studio-mode"][content="tour"]');

if (typeof document !== 'undefined' && document.getElementById('story-title') && !isTour()) {
  initLanding(new LiveSource()).catch(() => {});
}
