// 자료에 묶인 모든 움직임(걷기·문 열림·말풍선 대기)을 한 곳에서 멈추고 다시 움직인다.
// '확인 중'이 되면 pauseAll()로 전부 정지 — 화면이 자료보다 앞서 움직이지 않게 한다.

const reduceQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
export const prefersReduced = () => reduceQuery.matches;

let paused = false;
const anims = new Set();
const timers = new Set();
let last = performance.now();

function tick(now) {
  const dt = Math.min(now - last, 250);
  last = now;
  if (!paused) {
    for (const t of [...timers]) {
      t.left -= dt;
      if (t.left <= 0) {
        timers.delete(t);
        t.resolve();
      }
    }
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

/** 멈춤 중에는 흐르지 않는 대기 */
export function sleep(ms) {
  if (prefersReduced()) ms = Math.min(ms, 400);
  if (ms <= 0) return Promise.resolve();
  return new Promise(resolve => timers.add({ left: ms, resolve }));
}

/** Web Animations 래퍼: 멈춤 상태를 따르고, 끝나면 최종 값을 인라인 스타일로 확정한다 */
export function play(el, keyframes, { duration, easing = 'linear', commit = true } = {}) {
  const anim = el.animate(keyframes, { duration: prefersReduced() ? 0 : Math.max(0, duration), easing, fill: 'forwards' });
  anims.add(anim);
  if (paused) anim.pause();
  return anim.finished
    .then(() => {
      if (commit && el.isConnected) {
        try { anim.commitStyles(); } catch { /* 화면 밖 요소 */ }
      }
      anim.cancel();
    })
    .catch(() => {})
    .finally(() => anims.delete(anim));
}

export function pauseAll() {
  paused = true;
  for (const a of anims) a.pause();
}

export function resumeAll() {
  paused = false;
  last = performance.now();
  for (const a of anims) if (a.playState === 'paused') a.play();
}

export const isPaused = () => paused;
