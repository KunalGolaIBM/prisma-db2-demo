import { startDemo } from './demo.ts';
import { initLanding } from './landing.ts';
import { TourSource, type ShopGate } from './tour-source.ts';

// The one script of the static tour: both pages start it. The shop frame reaches the recorded answers through `tourGate`.
const source = await TourSource.load(async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`The tour file ${url} is missing.`);
  return res.json();
});
(window as unknown as { tourGate: ShopGate }).tourGate = source.gate;

if (document.getElementById('stepnav')) await startDemo(source);
else await initLanding(source);
