// 실제 화면을 가상 시간으로 한 프레임씩 진행시키며 찍는다(결정적 재생).
//   node capture/record.cjs <출력 폴더>
// - /state.json은 fixture.cjs의 고정 자료로 바꿔 끼운다. 자료 시각 T는 가상 시계 기준이다.
// - Playwright 시계가 Date·타이머·requestAnimationFrame·performance를 대신하고,
//   CSS·Web Animations는 문서 애니메이션 시간축을 멈춘 뒤 프레임마다 1/fps초씩 직접 진행시킨다.
// - demo-steps.json의 시각에 층 버튼을 마우스로 누르고, 버튼·화면 좌표를 take.json에 남긴다.
// 실시간 화면 전송(screencast)은 사건마다 최대 0.6초 끊겨 쓰지 않는다(2026-10-21 측정).
const fs = require('node:fs');
const path = require('node:path');
const PW = process.env.PLAYWRIGHT_PATH || 'C:/Users/Administrator/AppData/Roaming/npm/node_modules/@playwright/test';
const { chromium } = require(PW);
const { snapshotAt } = require('./fixture.cjs');
const steps = require('./demo-steps.json');

const outDir = path.resolve(process.argv[2] || 'capture/take');
const endSec = Number(process.env.END_SEC || steps.endSec);
const FPS = steps.fps || 30;
const DT = 1000 / FPS;
fs.rmSync(path.join(outDir, 'frames'), { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'frames'), { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: steps.viewport,
    deviceScaleFactor: steps.deviceScaleFactor,
    reducedMotion: 'no-preference',
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
  });
  const page = await context.newPage();

  // 가상 시계: 준비 구간에는 실제 시간을 따르고, pauseAt 이후에는 이 값만 움직인다
  let stepping = false;
  let vnow = 0;
  let vzero = 0;
  const wall0 = Date.now();
  const T = () => (stepping ? (vnow - vzero) / 1000 : -60 + (Date.now() - wall0) / 1000);
  const polls = [];
  let inflight = 0;
  await context.route('**/state.json*', route => {
    const t = T();
    polls.push(+t.toFixed(3));
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Cache-Control': 'no-store' }, body: JSON.stringify(snapshotAt(t)) });
  });
  page.on('request', r => { if (r.url().includes('state.json')) inflight++; });
  page.on('requestfinished', r => { if (r.url().includes('state.json')) inflight--; });
  page.on('requestfailed', r => { if (r.url().includes('state.json')) inflight--; });
  if (steps.cssZoom && steps.cssZoom !== 1) {
    // 첫 배치부터 확대된 상태로 그리도록 스타일시트 끝에 붙인다
    await context.route('**/css/office.css', async route => {
      const res = await route.fetch();
      route.fulfill({ response: res, body: `${await res.text()}\nhtml { zoom: ${steps.cssZoom}; }\n` });
    });
  }

  await page.clock.install({ time: Date.parse('2026-10-21T17:30:00+09:00') });
  await page.goto(steps.app);
  await page.waitForSelector('#app:not(.is-stale)', { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(steps.viewport.width * 0.45, steps.viewport.height * 0.6);

  const cdp = await context.newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 });

  const v = await page.evaluate(() => Date.now());
  vnow = Math.ceil(v / 1000) * 1000 + 1000;
  vzero = vnow + steps.prerollSec * 1000;
  await page.clock.pauseAt(vnow);
  stepping = true;

  async function settle() {
    // 자료 요청이 끝나고 그 결과가 화면에 반영될 때까지 기다린다(가상 시간은 흐르지 않음)
    for (let i = 0; i < 200 && inflight > 0; i++) await new Promise(r => setTimeout(r, 5));
    await page.evaluate(() => new Promise(r => queueMicrotask(r)));
  }
  async function tick() {
    await page.clock.runFor(DT);
    vnow += DT;
    await settle();
    await page.evaluate(dt => {
      for (const a of document.getAnimations()) {
        if (a.playState === 'running') a.currentTime = (a.currentTime ?? 0) + dt;
      }
    }, DT);
    await settle();
  }

  // 예비 구간: 찍지 않고 흘려보내며 화면을 안정시킨다
  while (T() < -1e-6) await tick();

  const rect = sel => page.$eval(sel, el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const boxes = { viewport: await rect('#viewport'), led: await rect('#led'), shaft: await rect('#shaft'), buttons: {} };
  for (const s of steps.steps.filter(x => x.selector)) boxes.buttons[s.id] = await rect(s.selector);

  const log = [];
  const pending = [...steps.steps];
  const total = Math.round(endSec * FPS);
  const started = Date.now();
  for (let k = 0; k < total; k++) {
    const t = k / FPS;
    while (pending.length && pending[0].at <= t + 1e-6) {
      const s = pending.shift();
      let at = null;
      if (s.action === 'click') {
        const b = boxes.buttons[s.id];
        at = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
        await page.mouse.move(at.x, at.y);
        await page.mouse.click(at.x, at.y);
        await settle();
      }
      log.push({ id: s.id, action: s.action, at: s.at, frame: k, point: at });
    }
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
    fs.writeFileSync(path.join(outDir, 'frames', `${String(k).padStart(6, '0')}.jpg`), Buffer.from(data, 'base64'));
    await tick();
    if (k % 150 === 0) console.log(`frame ${k}/${total} T=${t.toFixed(2)} (${((Date.now() - started) / 1000).toFixed(0)}s)`);
  }

  fs.writeFileSync(path.join(outDir, 'take.json'), JSON.stringify({
    recordedAt: new Date().toISOString(), fps: FPS, frames: total, viewport: steps.viewport, cssZoom: steps.cssZoom || 1,
    fixtureBase: new Date(vzero).toISOString(), boxes, steps: log, polls,
  }, null, 1));
  console.log(`done: ${total} frames in ${((Date.now() - started) / 1000).toFixed(0)}s`);
  await browser.close();
})().catch(err => { console.error(err); process.exit(1); });
