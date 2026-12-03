// AI 사무실: 상태 JSON을 1초마다 읽어 층별 사무실에 반영한다.
import { normalizeState, createFreshness, deskPose, queuePose, hashString, formatMinutes, minutesBetween, STALE_MS } from './model.js';
import { pauseAll, resumeAll, prefersReduced } from './motion.js';
import { createLed } from './led.js';
import { FloorView, fxIcon } from './scene.js';

const POLL_MS = 1000;
const FLOOR_H = 640;
const params = new URLSearchParams(location.search);
const STATE_URL = params.get('state') || 'state.json';

const TEAM = ['#4f8ff7', '#ef5a7a', '#2fb6a6', '#f0a63a', '#9b7bff', '#5cc66d', '#ff8a5c', '#5aa9e6'];
// 직원(동글이) 외모: 세션 id 해시로 고정
const BODY = ['#ef5a4f', '#2fb6a6', '#5cc66d', '#f3c847', '#8f63f2', '#2d303b', '#eef0f5', '#f58fb4', '#4f8ff7', '#f49a3d', '#7fd8c1', '#b39ddb'];
const DARK_BODY = new Set(['#2d303b']);
const TUFT = ['#2b2f3a', '#f2f4f8', '#ff8a3d', '#6b3f22', '#ffd84a', '#3b5bd9'];
const TOP_ACC = ['sprout', 'curl', 'spikes', 'bow', null, null];
const FACE_ACC = [null, null, null, 'glasses', 'phones'];

const $ = sel => document.querySelector(sel);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ui = {
  app: $('#app'),
  clock: $('#clock'),
  producer: $('#producer'),
  fresh: $('#fresh'),
  freshText: $('#fresh .fresh-text'),
  viewport: $('#viewport'),
  building: $('#building'),
  stack: $('#stack'),
  shaft: $('#shaft'),
  veilTitle: $('#veil .veil-title'),
  veilText: $('#veil .veil-text'),
  buttons: $('#floorButtons'),
  ledName: $('#ledName'),
  questions: $('#questionList'),
  questionCount: $('#questionCount'),
  who: $('#who'),
  live: $('#liveNote'),
};

let layout = null;
let led = null;
let specs = [];                   // 위층 → 아래층
const views = new Map();          // key → FloorView
let currentKey = 'lobby';
let shownIndex = 0;               // 표시창이 가리키는 층 위치(위에서부터)
let travelRaf = 0;
let latest = null;
let applied = null;
let selectedId = null;
let lastDay = null;
let wasStale = null;
let pendingHashKey = null;       // 주소의 #f= 층: 그 층이 생길 때까지 기다린다
const numbers = new Map();        // 세션 id → 사원 번호(처음 본 순서, 이 화면을 연 동안 고정)
const freshness = createFreshness(STALE_MS);

// ───────────────────────── 준비 ─────────────────────────
async function boot() {
  const [layoutRes, staffRes] = await Promise.all([fetch('assets/layout.json'), fetch('assets/staff.svg')]);
  layout = await layoutRes.json();
  const staffText = await staffRes.text();
  const pts = list => list.map(p => p.join(',')).join(' ');
  const defs = document.getElementById('spriteDefs');
  defs.innerHTML = staffText.replace(/<\?xml[^>]*>/, '');
  const svg = defs.querySelector('svg');
  svg.querySelector('defs').insertAdjacentHTML('beforeend',
    `<clipPath id="el-clip"><polygon points="${pts(layout.elevator.opening)}"/></clipPath>`
    + `<clipPath id="office-clip"><polygon points="${pts(layout.officeClip)}"/></clipPath>`);
  svg.querySelector(':scope > use')?.remove();

  led = createLed($('#led'));
  const fromHash = decodeURIComponent((location.hash.match(/f=([^&]+)/) || [])[1] || '');
  if (fromHash) pendingHashKey = fromHash;

  ensureFloors(null);
  layoutStage();
  new ResizeObserver(layoutStage).observe(ui.shaft);
  addEventListener('resize', layoutStage);
  document.addEventListener('keydown', onKey);
  ui.buttons.addEventListener('click', e => {
    const btn = e.target.closest('[data-key]');
    if (btn) goToFloor(btn.dataset.key);
  });
  ui.questions.addEventListener('click', e => {
    const btn = e.target.closest('[data-id]');
    if (!btn) return;
    goToFloor('ceo');
    select(btn.dataset.id);
  });
  ui.who.addEventListener('click', e => {
    const btn = e.target.closest('[data-go]');
    if (btn) goToFloor(btn.dataset.go);
  });

  setInterval(refreshFreshness, 250);
  refreshFreshness();
  poll();
}

// ───────────────────────── 자료 읽기 ─────────────────────────
async function poll() {
  try {
    const res = await fetch(STATE_URL, { cache: 'no-store' });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { const j = await res.json(); if (j && j.error) msg = `${msg} — ${j.error}`; } catch { /* 본문 없음 */ }
      throw new Error(msg);
    }
    const raw = await res.json();
    const snap = normalizeState(raw);
    snap.producer = raw.producer && typeof raw.producer === 'object' ? raw.producer : null;
    freshness.observe(snap.updatedAt, Date.now());
    if (!latest || snap.updatedAt !== latest.updatedAt) latest = snap;
  } catch (err) {
    const reason = err instanceof SyntaxError ? `상태 JSON 형식이 깨졌습니다 (${err.message}).`
      : err instanceof TypeError ? '서버에 연결하지 못했습니다. node server.mjs가 실행 중인지 확인하세요.'
      : err.message;
    freshness.fail(reason, Date.now());
  }
  refreshFreshness();
  // 신선한 자료만 움직임으로 옮긴다. 아직 아무것도 그리지 않았다면 오래된 자료라도 정지 화면으로 보여 준다.
  if (latest && latest !== applied && (!freshness.isStale(Date.now()) || !applied)) apply(latest);
  setTimeout(poll, POLL_MS);
}

function refreshFreshness() {
  const now = Date.now();
  const stale = freshness.isStale(now);
  if (stale !== wasStale) {
    wasStale = stale;
    ui.app.classList.toggle('is-stale', stale);
    if (stale) pauseAll(); else resumeAll();
    ui.live.textContent = stale ? '확인 중: 상태 자료가 멈춰 화면을 정지했습니다.' : '상태 자료가 다시 들어와 화면을 재개했습니다.';
  }
  const age = freshness.ageMs(now);
  const sec = Math.floor(age / 1000);
  let text;
  if (!freshness.hasData) {
    text = freshness.failReason ? '확인 중 · 상태 자료를 읽지 못함' : '확인 중 · 상태 자료를 기다리는 중';
  } else if (stale) {
    text = `확인 중 · 마지막 갱신 ${formatAge(sec)}`;
  } else {
    text = `실시간 · ${sec < 2 ? '방금' : `${sec}초 전`} 갱신`;
  }
  ui.freshText.textContent = text;
  ui.fresh.dataset.state = stale ? 'stale' : 'live';

  if (stale) {
    ui.veilTitle.textContent = '확인 중';
    if (freshness.failReason) {
      ui.veilText.textContent = `상태 자료를 읽지 못해 화면을 멈췄습니다. ${freshness.failReason}`;
    } else if (!freshness.hasData) {
      ui.veilText.textContent = '상태 자료를 기다리고 있습니다.';
    } else {
      ui.veilText.textContent = `상태 자료가 ${STALE_MS / 1000}초 넘게 갱신되지 않아 움직임을 멈췄습니다. 마지막 갱신 ${formatAge(sec)}.`;
    }
  }
}

function formatAge(sec) {
  if (!Number.isFinite(sec)) return '기록 없음';
  if (sec < 60) return `${sec}초 전`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}분 전`;
  return `${Math.floor(m / 60)}시간 ${m % 60}분 전`;
}

// ───────────────────────── 층 구성 ─────────────────────────
function teamIndex(floorId, snap = latest) {
  const floors = snap ? snap.floors : [];
  const i = floors.findIndex(f => f.id === floorId);
  return i < 0 ? 0 : i;
}
const teamOf = floorId => TEAM[teamIndex(floorId) % TEAM.length];

function floorLabel(floorId) {
  const spec = specs.find(s => s.floorId === floorId);
  return spec ? `${spec.number}층 ${spec.name}` : '소속 없음';
}

function numberOf(id) {
  if (!numbers.has(id)) numbers.set(id, numbers.size + 1);
  return String(numbers.get(id)).padStart(2, '0');
}

const luma = hex => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

function lookOf(session) {
  const h = hashString(session.id);
  const body = BODY[h % BODY.length];
  // 머리 장식이 몸 색에 묻히지 않게 밝기 차이가 나는 색을 고른다
  let t = (h >>> 4) % TUFT.length;
  while (Math.abs(luma(TUFT[t]) - luma(body)) < 0.28) t = (t + 1) % TUFT.length;
  return {
    body,
    tuft: TUFT[t],
    ink: DARK_BODY.has(body) ? '#f2f4f8' : null,
    acc: [TOP_ACC[(h >>> 8) % TOP_ACC.length], FACE_ACC[(h >>> 12) % FACE_ACC.length]].filter(Boolean),
    team: session.floor ? teamOf(session.floor) : '#6b7489',
    sub: !!session.parent,
  };
}

function lookStyle(look) {
  const vars = [`--body:${look.body}`, `--tuft:${look.tuft}`, ...look.acc.map(a => `--acc-${a}:inline`)];
  if (look.ink) vars.push(`--ink:${look.ink}`);
  if (look.sub) vars.push('--sub:inline');
  return vars.join(';');
}

function buildSpecs(snap) {
  const groups = snap ? snap.floors : [];
  const list = [{ key: 'lobby', kind: 'lobby', number: 1, name: '로비', sub: '전체', roomLabel: '회의실' }];
  groups.forEach((f, i) => list.push({ key: `g:${f.id}`, floorId: f.id, kind: 'group', number: i + 2, name: f.name, sub: '', roomLabel: '회의실' }));
  list.push({ key: 'ceo', kind: 'ceo', number: groups.length + 2, name: '대표실', sub: '질문 대기', roomLabel: '대표실' });
  return list.reverse();
}

function ensureFloors(snap) {
  const next = buildSpecs(snap);
  const sig = next.map(s => `${s.key}:${s.number}:${s.name}`).join('|');
  if (sig === ensureFloors.sig) return;
  ensureFloors.sig = sig;
  specs = next;

  const keys = new Set(specs.map(s => s.key));
  for (const [key, view] of views) {
    if (!keys.has(key)) { view.el.remove(); views.delete(key); }
  }
  specs.forEach((spec, i) => {
    let view = views.get(spec.key);
    if (!view) {
      view = new FloorView(layout, { key: spec.key, kind: spec.kind, floorId: spec.floorId });
      views.set(spec.key, view);
    }
    view.setInfo(spec);
    view.el.style.top = `${i * FLOOR_H}px`;
    ui.stack.appendChild(view.el);
  });
  ui.stack.style.height = `${specs.length * FLOOR_H}px`;
  if (pendingHashKey && keys.has(pendingHashKey)) { currentKey = pendingHashKey; pendingHashKey = null; }
  else if (snap && pendingHashKey) pendingHashKey = null;
  if (!keys.has(currentKey)) currentKey = 'lobby';
  renderButtons();
  goToFloor(currentKey, { instant: true });
}

// ───────────────────────── 반영 ─────────────────────────
function apply(snap) {
  ensureFloors(snap);
  for (const s of snap.sessions.values()) numberOf(s.id);
  const ctx = {
    selectedId,
    onSelect: select,
    lookOf,
    teamOf,
    floorLabel,
    numberOf,
  };
  for (const view of views.values()) view.update(snap, ctx);

  if (snap.day !== lastDay) {
    const instant = lastDay === null;
    specs.forEach((spec, i) => views.get(spec.key).setNight(snap.day === 'closed', { instant, delay: i * 0.45 }));
    ui.app.classList.toggle('is-night', snap.day === 'closed');
    lastDay = snap.day;
  }

  for (const spec of specs) views.get(spec.key).setCounts(countsHtml(spec, snap));
  renderButtons(snap);
  renderQuestions(snap);
  renderWho(snap);
  const t = new Date(snap.updatedAt);
  ui.clock.textContent = t.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  ui.clock.dateTime = t.toISOString();
  const p = snap.producer;
  ui.producer.hidden = !(p && p.name === 'demo');
  if (p && p.name === 'demo') ui.producer.textContent = `시연 자료 · 생산자 시계 ${p.speed || 1}배속`;
  applied = snap;
}

function sessionsOf(spec, snap) {
  const all = [...snap.sessions.values()];
  if (spec.kind === 'lobby') return all;
  if (spec.kind === 'ceo') return snap.questions.map(q => snap.sessions.get(q.session)).filter(Boolean);
  return all.filter(s => s.floor === spec.floorId);
}

function tally(spec, snap) {
  const c = { total: 0, work: 0, sweat: 0, done: 0, idle: 0, ask: 0, longWait: 0 };
  if (spec.kind === 'ceo') {
    c.ask = snap.questions.length;
    c.total = c.ask;
    c.longWait = snap.questions.filter(q => queuePose(q, snap.updatedAt).sweat >= 2).length;
    return c;
  }
  const asking = new Set(snap.questions.map(q => q.session));
  for (const s of sessionsOf(spec, snap)) {
    c.total++;
    if (asking.has(s.id)) { c.ask++; continue; }
    const p = deskPose(s, snap.updatedAt);
    if (p.pose === 'typing') { if (p.sweat) c.sweat++; else c.work++; } else if (p.pose === 'cheer') c.done++;
    else c.idle++;
  }
  return c;
}

function chip(cls, icon, label, n) {
  return n ? `<span class="chip ${cls}">${icon}${label} ${n}</span>` : '';
}

function countsHtml(spec, snap) {
  const c = tally(spec, snap);
  if (spec.kind === 'ceo') {
    if (!c.ask) return '<span class="chip c-empty">기다리는 질문 없음</span>';
    return chip('c-ask', fxIcon('ask', 'ci'), '질문 대기', c.ask) + chip('c-warn', fxIcon('drop', 'ci'), '10분 넘음', c.longWait);
  }
  if (!c.total) return '<span class="chip c-empty">비어 있음</span>';
  return chip('c-work', '<i class="cd"></i>', '작업', c.work)
    + chip('c-warn', fxIcon('drop', 'ci'), '땀', c.sweat)
    + chip('c-done', fxIcon('check', 'ci'), '보고', c.done)
    + chip('c-idle', '<i class="cd"></i>', '대기', c.idle)
    + chip('c-ask', fxIcon('ask', 'ci'), '질문', c.ask);
}

// ───────────────────────── 엘리베이터 ─────────────────────────
function renderButtons(snap = applied) {
  ui.buttons.innerHTML = specs.map(spec => {
    const c = snap ? tally(spec, snap) : null;
    let meta = '';
    let badges = '';
    if (c) {
      if (spec.kind === 'ceo') {
        meta = c.ask ? `질문 ${c.ask}건` : '질문 없음';
        if (c.ask) badges += `<span class="badge b-ask">${c.ask}</span>`;
      } else {
        meta = c.total ? `${c.total}명` : '비어 있음';
        if (c.ask) badges += `<span class="badge b-ask" title="질문하러 간 사람">?${c.ask}</span>`;
        if (c.sweat) badges += `<span class="badge b-warn" title="오래 걸리거나 막힌 사람">땀${c.sweat}</span>`;
      }
    }
    const current = spec.key === currentKey;
    const aria = `${spec.number}층 ${spec.name}${meta ? `, ${meta}` : ''}${c && c.sweat ? `, 땀 흘리는 사람 ${c.sweat}명` : ''}`;
    return `<button type="button" class="lift-btn" data-key="${esc(spec.key)}" aria-current="${current}" aria-label="${esc(aria)}">
      <span class="disc">${spec.number}</span>
      <span class="lb-text"><span class="lb-name">${esc(spec.name)}</span><span class="lb-meta">${esc(spec.sub ? `${spec.sub} · ${meta}` : meta)}</span></span>
      <span class="lb-badges">${badges}</span>
    </button>`;
  }).join('');
}

function goToFloor(key, { instant = false } = {}) {
  const target = specs.findIndex(s => s.key === key);
  if (target < 0) return;
  const from = shownIndex;
  currentKey = key;
  history.replaceState(null, '', `#f=${encodeURIComponent(key)}`);
  for (const btn of ui.buttons.querySelectorAll('[data-key]')) btn.setAttribute('aria-current', String(btn.dataset.key === key));
  ui.ledName.textContent = specs[target].name;

  const distance = Math.abs(target - from);
  const ms = instant || prefersReduced() ? 0 : Math.min(450 + distance * 380, 2000);
  ui.stack.style.transition = ms ? `transform ${ms}ms cubic-bezier(.65,0,.35,1)` : 'none';
  ui.stack.style.transform = `translateY(${-target * FLOOR_H}px)`;
  cancelAnimationFrame(travelRaf);
  if (!ms) {
    shownIndex = target;
    led.show(specs[target].number, null);
    return;
  }
  const dir = target < from ? 'up' : 'down';
  const started = performance.now();
  const step = () => {
    const m = new DOMMatrixReadOnly(getComputedStyle(ui.stack).transform);
    const pos = Math.min(specs.length - 1, Math.max(0, Math.round(-m.m42 / FLOOR_H)));
    shownIndex = pos;
    const done = performance.now() - started >= ms;
    led.show(specs[done ? target : pos].number, done ? null : dir);
    if (done) shownIndex = target;
    else travelRaf = requestAnimationFrame(step);
  };
  travelRaf = requestAnimationFrame(step);
}

function onKey(e) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const idx = specs.findIndex(s => s.key === currentKey);
  let next = null;
  if (e.key === 'ArrowUp' || e.key === 'PageUp') next = idx - 1;
  else if (e.key === 'ArrowDown' || e.key === 'PageDown') next = idx + 1;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = specs.length - 1;
  else if (/^[1-9]$/.test(e.key)) next = specs.findIndex(s => s.number === Number(e.key));
  else if (e.key === 'Escape') { select(null); return; }
  if (next == null || next < 0 || next >= specs.length) return;
  e.preventDefault();
  goToFloor(specs[next].key);
}

// ───────────────────────── 화면 크기 ─────────────────────────
function layoutStage() {
  const width = ui.shaft.clientWidth;
  if (!width) return;
  const narrow = width < 640;
  const crop = narrow ? 90 : 0;       // 좁은 화면: 방 바깥 여백을 잘라 사람을 조금이라도 크게
  const visW = 1000 - crop * 2;
  let s = width / visW;
  if (!narrow) {
    const top = ui.shaft.getBoundingClientRect().top;
    const availH = Math.max(320, innerHeight - top - 24);
    s = Math.min(s, availH / FLOOR_H);
  }
  ui.viewport.style.width = `${Math.floor(visW * s)}px`;
  ui.viewport.style.height = `${Math.floor(FLOOR_H * s)}px`;
  ui.building.style.transform = `translate(${-crop * s}px, 0) scale(${s})`;
  ui.building.style.setProperty('--crop', `${crop}px`);
  ui.app.classList.toggle('is-narrow', narrow);
}

// ───────────────────────── 패널: 질문 줄 · 선택한 사람 ─────────────────────────
function renderQuestions(snap) {
  const qs = snap.questions;
  ui.questionCount.textContent = qs.length ? `${qs.length}건` : '';
  if (!qs.length) {
    ui.questions.innerHTML = '<li class="empty">기다리는 질문이 없습니다.</li>';
    return;
  }
  ui.questions.innerHTML = qs.map((q, i) => {
    const s = snap.sessions.get(q.session);
    const p = queuePose(q, snap.updatedAt);
    return `<li><button type="button" class="q-item" data-id="${esc(q.session)}" data-level="${p.sweat}" aria-label="${i + 1}번째, ${esc(s.name)}, ${esc(p.label)}: ${esc(q.text || '내용 없음')}">
      <span class="ticket" aria-hidden="true">${i + 1}</span>
      <span class="q-head"><b><span class="q-no">${numberOf(s.id)}</span>${esc(s.name)}</b><span class="q-wait">${p.sweat ? fxIcon('drop', 'ci') : ''}${esc(p.label)}</span></span>
      <span class="q-from">${esc(floorLabel(s.floor))}</span>
      <span class="q-text">${esc(q.text || '내용 없이 대기 중')}</span>
    </button></li>`;
  }).join('');
}

function select(id) {
  selectedId = id;
  for (const view of views.values()) view.select(id);
  if (applied) renderWho(applied);
}

function renderWho(snap) {
  if (!selectedId) {
    ui.who.innerHTML = '<p class="who-empty">사람을 누르면 맡은 일과 상태를 여기에서 보여 줍니다.</p>';
    return;
  }
  const s = snap.sessions.get(selectedId);
  if (!s) {
    ui.who.innerHTML = '<p class="who-empty">선택한 사람은 퇴근했습니다.</p>';
    return;
  }
  const q = snap.questions.find(x => x.session === s.id);
  const pose = deskPose(s, snap.updatedAt);
  const look = lookOf(s);
  const parent = s.parent ? snap.sessions.get(s.parent) : null;
  const subs = [...snap.sessions.values()].filter(x => x.parent === s.id);
  const state = q ? `대표실 앞 질문 대기 · ${queuePose(q, snap.updatedAt).label}` : pose.label;
  const spec = q ? specs.find(x => x.key === 'ceo') : specs.find(x => x.floorId === s.floor);
  const portrait = `<svg class="portrait" viewBox="0 6 48 46" aria-hidden="true" style="${lookStyle(look)}"><use href="#staff" transform="translate(0 -54)"/></svg>`;
  ui.who.innerHTML = `
    <div class="who-head">${portrait}<div><p class="who-name"><span class="who-no">${numberOf(s.id)}</span>${esc(s.name)}${s.parent ? '<span class="who-sub">하위 작업자</span>' : ''}</p>
      <p class="who-floor">${esc(floorLabel(s.floor))}</p></div></div>
    <dl class="who-facts">
      <div><dt>상태</dt><dd data-tone="${q ? 'ask' : pose.tone}">${esc(state)}</dd></div>
      <div><dt>맡은 일</dt><dd>${esc(s.task || '기록 없음')}</dd></div>
      ${q ? `<div><dt>질문</dt><dd class="who-q">${esc(q.text || '내용 없음')}</dd></div>` : ''}
      ${parent ? `<div><dt>상위</dt><dd>${esc(parent.name)}</dd></div>` : ''}
      ${subs.length ? `<div><dt>하위 작업자</dt><dd>${subs.map(x => esc(x.name)).join(', ')}</dd></div>` : ''}
      ${Number.isFinite(s.since) ? `<div><dt>이 상태로</dt><dd>${esc(formatMinutes(minutesBetween(s.since, snap.updatedAt)))}</dd></div>` : ''}
    </dl>
    ${spec && spec.key !== currentKey ? `<button type="button" class="who-go" data-go="${esc(spec.key)}">${spec.number}층으로 이동</button>` : ''}`;
}

boot().catch(err => {
  console.error(err);
  ui.veilTitle.textContent = '화면을 준비하지 못했습니다';
  ui.veilText.textContent = `assets/layout.json 또는 assets/staff.svg를 읽지 못했습니다. node tools/build-art.mjs로 그림을 만든 뒤 서버로 여세요. (${err.message})`;
  ui.app.classList.add('is-stale');
});
