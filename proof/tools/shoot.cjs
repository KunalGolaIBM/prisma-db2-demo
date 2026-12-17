// Screenshots each panel of transcript.html into screenshots/.
const { chromium } = require('playwright');
(async () => {
  const [, , html, dir] = process.argv;
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1104, height: 900 }, deviceScaleFactor: 2 });
  await p.goto('file://' + html);
  const n = await p.locator('section.panel').count();
  for (let i = 0; i < n; i++) await p.locator(`#step-${i}`).screenshot({ path: `${dir}/step-${String(i).padStart(2, '0')}.png` });
  await p.screenshot({ path: `${dir}/full-run.png`, fullPage: true });
  await b.close();
  console.log('shots', n);
})();
