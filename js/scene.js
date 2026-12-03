// 층 하나를 그리는 부분: 사무실 그림 위에 사람·엘리베이터 문·상태 카드·이동 궤적·소등을 얹는다.
// 사람의 동선(출근·퇴근·질문하러 가기)은 사람마다 순서대로 이어 붙인 약속 사슬로 처리해,
// 자료에서 일어난 변화를 빠짐없이, 일어난 순서대로 보여 준다.
import { deskPose, queuePose } from './model.js';
import { sleep, play } from './motion.js';

const WALK_SPEED = 92;            // 논리 px/초
const SVGNS = 'http://www.w3.org/2000/svg';
const ACCESSORIES = ['sprout', 'curl', 'spikes', 'bow', 'glasses', 'phones'];
const tr = (x, y) => `translate(${x}px, ${y}px)`;
const pts = list => list.map(p => p.join(',')).join(' ');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fxIcon = (id, cls = '') => `<svg class="fx-i ${cls}" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="#fx-${id}"/></svg>`;

function fxFor(pose, sweat) {
  let html = '';
  if (sweat >= 1) html += fxIcon('drop', 'd1');
  if (sweat >= 2) html += fxIcon('drop', 'd2');
  if (pose === 'cheer') html += fxIcon('star', 's1') + fxIcon('star', 's2') + fxIcon('star', 's3');
  if (pose === 'coffee') html += fxIcon('steam', 'v1') + fxIcon('steam', 'v2');
  if (pose === 'doze') html += fxIcon('zed', 'z1') + fxIcon('zed', 'z2');
  return html;
}

/** 자리 몸짓 → 상태 카드의 색과 낱말 */
export function cardTone(pose) {
  if (pose.pose === 'typing') return pose.sweat >= 2 ? ['stuck', '막힘'] : pose.sweat ? ['long', '오래 걸림'] : ['work', '작업 중'];
  if (pose.pose === 'cheer') return ['done', '결과 보고'];
  if (pose.pose === 'coffee') return ['idle', '대기'];
  if (pose.pose === 'doze') return ['doze', '졸음'];
  return ['unknown', '알 수 없음'];
}

/** 머리 위 상태 카드 안쪽: 번호 · 상태 / 이름 / (선택 시) 맡은 일 */
export function cardHtml({ no, tone, word, main, more, sub }) {
  const mark = tone === 'done' ? fxIcon('check', 'st-ok') : '<i class="st-dot"></i>';
  return `<span class="st-head"><b class="st-no">${esc(no)}</b>${mark}<span class="st-word">${esc(word)}</span>${sub ? '<span class="st-sub">하위</span>' : ''}</span>`
    + `<span class="st-main">${esc(main)}</span>${more ? `<span class="st-more">${esc(more)}</span>` : ''}`;
}

// ───────────────────────── 사람 ─────────────────────────
class Person {
  constructor(id, onSelect) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'person';
    el.dataset.id = id;
    el.innerHTML = '<span class="ring" aria-hidden="true"></span>'
      + '<svg class="spr" viewBox="0 0 48 54" width="48" height="54" aria-hidden="true" focusable="false"><use href="#staff"/></svg>'
      + '<span class="fx" aria-hidden="true"></span>'
      + '<span class="st" aria-hidden="true" hidden></span>'
      + '<span class="qtag" aria-hidden="true" hidden></span><span class="say" aria-hidden="true" hidden></span>';
    el.addEventListener('click', () => onSelect(id));
    this.el = el;
    this.fx = el.querySelector('.fx');
    this.sayEl = el.querySelector('.say');
    this.cardEl = el.querySelector('.st');
    this.qtagEl = el.querySelector('.qtag');
    this.pose = null;
    this.sweat = 0;
    this.pos = [0, 0];
    this.sayToken = 0;
    this.cardKey = '';
  }
  setLook(look) {
    const s = this.el.style;
    s.setProperty('--body', look.body);
    s.setProperty('--tuft', look.tuft);
    s.setProperty('--team', look.team);
    if (look.ink) s.setProperty('--ink', look.ink); else s.removeProperty('--ink');
    for (const acc of ACCESSORIES) {
      if (look.acc.includes(acc)) s.setProperty(`--acc-${acc}`, 'inline'); else s.removeProperty(`--acc-${acc}`);
    }
    if (look.sub) s.setProperty('--sub', 'inline'); else s.removeProperty('--sub');
    this.el.classList.toggle('is-sub', !!look.sub);
  }
  setPos(x, y) {
    this.pos = [x, y];
    this.el.style.transform = tr(x, y);
    this.el.style.zIndex = String(Math.round(y));
  }
  setPose(pose, sweat = 0) {
    if (this.pose === pose && this.sweat === sweat) return;
    if (this.pose) this.el.classList.remove(`p-${this.pose}`);
    this.el.classList.remove('sw-1', 'sw-2');
    this.pose = pose;
    this.sweat = sweat;
    this.el.classList.add(`p-${pose}`);
    if (sweat) this.el.classList.add(`sw-${sweat}`);
    this.fx.innerHTML = fxFor(pose, sweat);
  }
  setFlip(flip) { this.el.classList.toggle('flip', flip); }
  setLabel(aria) { this.el.setAttribute('aria-label', aria); }
  /** 앉아 있을 때만 보이는 상태 카드(서기·걷기 몸짓에서는 CSS가 숨긴다) */
  setCard(card) {
    const key = card ? JSON.stringify(card) : '';
    if (key === this.cardKey) return;
    this.cardKey = key;
    this.cardEl.hidden = !card;
    this.cardEl.dataset.tone = card ? card.tone : '';
    this.cardEl.innerHTML = card ? cardHtml(card) : '';
  }
  setQueueTag(no, text, level) {
    this.qtagEl.hidden = !text;
    this.qtagEl.innerHTML = text ? `<b class="qt-no">${esc(no)}</b>${level ? fxIcon('drop', 'q') : ''}<span>${esc(text)}</span>` : '';
    this.qtagEl.dataset.level = String(level || 0);
  }
  setSelected(on) { this.el.classList.toggle('is-selected', on); }
  show() { this.el.hidden = false; }
  hide() { this.el.hidden = true; }
  fade(from, to, ms) { return play(this.el, [{ opacity: from }, { opacity: to }], { duration: ms }); }
  // minimal: 말풍선은 말하는 사람의 깊이 순서를 따라 앞줄 사람에게 가려질 수 있음 — 가려짐이 실제로 문제 되면 말풍선을 최상위 층으로 분리
  say(text, ms = 1600) {
    const token = ++this.sayToken;
    this.sayEl.textContent = text;
    this.sayEl.hidden = false;
    this.el.classList.add('is-saying');
    sleep(ms).then(() => {
      if (this.sayToken !== token) return;
      this.sayEl.hidden = true;
      this.el.classList.remove('is-saying');
    });
  }
  async walk(points) {
    this.setPose('walk', 0);
    for (const [x, y] of points) {
      const [x0, y0] = this.pos;
      if (Math.abs(x - x0) < 0.5 && Math.abs(y - y0) < 0.5) continue;
      if (Math.abs(x - x0) > 0.5) this.setFlip(x > x0);
      this.el.style.zIndex = String(Math.round(Math.max(y0, y)));
      const ms = (Math.hypot(x - x0, y - y0) / WALK_SPEED) * 1000;
      await play(this.el, [{ transform: tr(x0, y0) }, { transform: tr(x, y) }], { duration: ms });
      this.setPos(x, y);
    }
  }
  remove() { this.el.remove(); }
}

// ───────────────────────── 엘리베이터 문 ─────────────────────────
class Doors {
  constructor(svg, layout) {
    const e = layout.elevator;
    svg.innerHTML = `<polygon class="el-inside" points="${pts(e.opening)}"/>`
      + `<g clip-path="url(#el-clip)"><polygon class="el-leaf" points="${pts(e.leafL)}"/><polygon class="el-leaf" points="${pts(e.leafR)}"/></g>`;
    [this.leafL, this.leafR] = svg.querySelectorAll('.el-leaf');
    this.slideL = e.slideL;
    this.slideR = e.slideR;
    this.users = 0;
    this.isOpen = false;
  }
  async open() {
    this.users++;
    if (this.isOpen) return;
    this.isOpen = true;
    await Promise.all([
      play(this.leafL, [{ transform: tr(0, 0) }, { transform: tr(...this.slideL) }], { duration: 360, easing: 'ease-out' }),
      play(this.leafR, [{ transform: tr(0, 0) }, { transform: tr(...this.slideR) }], { duration: 360, easing: 'ease-out' }),
    ]);
  }
  release() {
    this.users = Math.max(0, this.users - 1);
    if (this.users > 0) return;
    sleep(700).then(() => {
      if (this.users > 0 || !this.isOpen) return;
      this.isOpen = false;
      play(this.leafL, [{ transform: tr(...this.slideL) }, { transform: tr(0, 0) }], { duration: 360, easing: 'ease-in' });
      play(this.leafR, [{ transform: tr(...this.slideR) }, { transform: tr(0, 0) }], { duration: 360, easing: 'ease-in' });
    });
  }
}

// 사람마다 동작을 순서대로 잇는다
function enqueue(actor, step, onIdle) {
  actor.pending++;
  actor.chain = actor.chain
    .then(step)
    .catch(err => console.error('[사무실] 동선 오류', err))
    .finally(() => {
      actor.pending--;
      if (actor.pending === 0) onIdle(actor);
    });
}

// ───────────────────────── 책상 층(로비·일 묶음) ─────────────────────────
class DeskScene {
  constructor(view, layout, kind, floorKey) {
    this.view = view;
    this.layout = layout;
    this.kind = kind;
    this.floorKey = floorKey;
    this.desks = layout.desks;
    this.deskIndex = new Map(this.desks.map((d, i) => [d.id, i]));
    this.seatOrder = layout.seatOrder.map(id => this.deskIndex.get(id));
    this.seats = new Array(this.desks.length).fill(null);
    this.actors = new Map();
    this.initialized = false;
    this.overflow = 0;
    this.ctx = null;
  }

  members(snap) {
    const all = [...snap.sessions.values()];
    const list = this.kind === 'lobby' ? all : all.filter(s => s.floor === this.floorKey);
    // 상위 세션을 먼저 앉혀야 하위 작업자가 옆자리에 앉는다
    return list.sort((a, b) => (a.parent ? 1 : 0) - (b.parent ? 1 : 0));
  }

  pickSeat(session) {
    const free = this.seatOrder.filter(i => this.seats[i] === null);
    if (!free.length) return null;
    const parent = session.parent && this.actors.get(session.parent);
    if (parent && parent.seat != null) {
      // 같은 방, 같은 줄의 가까운 자리부터
      const pd = this.desks[parent.seat];
      const dist = i => {
        const d = this.desks[i];
        return (d.room === pd.room ? 0 : 100) + Math.hypot(d.g[0] - pd.g[0], d.g[1] - pd.g[1]);
      };
      free.sort((a, b) => dist(a) - dist(b));
    }
    return free[0];
  }

  update(snap, ctx) {
    this.ctx = ctx;
    const animate = this.initialized;
    const members = this.members(snap);
    const ids = new Set(members.map(m => m.id));
    const asking = new Set(snap.questions.map(q => q.session));

    for (const a of this.actors.values()) {
      if (!ids.has(a.id) && !a.leaving) {
        a.leaving = true;
        if (animate) enqueue(a, () => this.leave(a), x => this.idle(x));
        else this.drop(a);
      }
    }

    let overflow = 0;
    for (const s of members) {
      let a = this.actors.get(s.id);
      const pose = deskPose(s, snap.updatedAt);
      const wantAway = asking.has(s.id);
      if (!a) {
        const seat = this.pickSeat(s);
        if (seat == null) { overflow++; continue; }
        a = this.createActor(s, seat);
        a.desired = pose;
        a.wantAway = wantAway;
        if (!animate) {
          if (wantAway) { a.mode = 'away'; a.p.hide(); } else this.sitNow(a);
        } else {
          a.mode = 'hidden';
          a.p.hide();
          enqueue(a, () => this.arrive(a, '출근합니다!'), x => this.idle(x));
          if (wantAway) enqueue(a, () => this.goUp(a), x => this.idle(x));
        }
      } else {
        a.desired = pose;
        if (wantAway !== a.wantAway) {
          a.wantAway = wantAway;
          enqueue(a, () => (wantAway ? this.goUp(a) : this.comeBack(a)), x => this.idle(x));
        }
        if (a.pending === 0 && a.mode === 'seated') this.applyPose(a);
      }
      a.session = s;
      this.label(a);
    }
    this.overflow = overflow;
    this.view.setOverflow(overflow ? `+${overflow}명 자리 없음` : '');
    this.renderPlates();
    this.initialized = true;
  }

  createActor(session, seat) {
    const p = new Person(session.id, id => this.ctx.onSelect(id));
    p.setLook(this.ctx.lookOf(session));
    this.view.actorsEl.appendChild(p.el);
    const a = { id: session.id, session, p, seat, mode: 'hidden', pending: 0, chain: Promise.resolve(), leaving: false, wantAway: false, desired: null };
    this.seats[seat] = session.id;
    this.actors.set(session.id, a);
    return a;
  }

  label(a) {
    const s = a.session;
    const where = this.kind === 'lobby' ? `, ${this.ctx.floorLabel(s.floor)}` : '';
    const state = a.wantAway ? '대표실 앞에서 질문 대기' : a.desired.label;
    const sub = s.parent ? ' (하위 작업자)' : '';
    const no = this.ctx.numberOf(s.id);
    a.p.setLabel(`${no}번 ${s.name}${sub}, ${state}${where}${s.task ? `, 맡은 일: ${s.task}` : ''}`);
    const [tone, word] = cardTone(a.desired);
    a.p.setCard({ no, tone, word, main: s.name, more: s.task, sub: !!s.parent });
    a.p.setSelected(this.ctx.selectedId === s.id);
  }

  applyPose(a) {
    const d = a.desired;
    a.p.setPose(d.pose, d.sweat);
  }

  idle(a) {
    if (a.mode === 'seated') this.applyPose(a);
    this.renderPlates();
  }

  desk(a) { return this.desks[a.seat]; }

  sitNow(a) {
    const d = this.desk(a);
    a.mode = 'seated';
    a.p.show();
    a.p.setFlip(false);
    a.p.setPos(d.x, d.y);
    this.applyPose(a);
  }

  async standUp(a) {
    a.mode = 'walking';
    a.p.setPose('stand', 0);
    await sleep(260);
  }

  /** 궤적을 바닥에 그리고 그 길을 따라 걷는다 */
  async route(a, points) {
    const trail = this.view.trail([a.p.pos, ...points]);
    await a.p.walk(points);
    trail.done();
  }

  async enterFromElevator(a) {
    const e = this.layout.elevator;
    a.mode = 'walking';
    a.p.setPose('walk', 0);
    a.p.setPos(...e.inside);
    a.p.el.style.opacity = '0';
    a.p.show();
    await this.view.doors.open();
    a.p.fade(0, 1, 280);
    await a.p.walk([e.exit]);
    this.view.doors.release();
  }

  async exitToElevator(a) {
    const e = this.layout.elevator;
    await a.p.walk([e.exit]);
    await this.view.doors.open();
    a.p.fade(1, 0, 300);
    await a.p.walk([e.inside]);
    this.view.doors.release();
    a.p.hide();
    a.p.el.style.opacity = '';
  }

  async walkIn(a, line, pause) {
    const d = this.desk(a);
    const trail = this.view.trail([this.layout.elevator.exit, ...d.path, [d.x, d.y]]);
    await this.enterFromElevator(a);
    a.p.say(line, 1900);
    a.p.setPose('stand', 0);
    await sleep(pause);
    await a.p.walk([...d.path, [d.x, d.y]]);
    trail.done();
    this.sitNow(a);
    this.renderPlates();
  }

  async walkOut(a, line, pause) {
    const d = this.desk(a);
    await this.standUp(a);
    a.p.say(line, 1900);
    await sleep(pause);
    const back = [...d.path].reverse();
    const trail = this.view.trail([[d.x, d.y], ...back, this.layout.elevator.exit]);
    await a.p.walk(back);
    await this.exitToElevator(a);
    trail.done();
  }

  arrive(a, line) { return this.walkIn(a, line, 750); }

  async leave(a) {
    if (a.mode !== 'seated') {
      this.drop(a);
      return;
    }
    await this.walkOut(a, '퇴근합니다!', 750);
    this.drop(a);
  }

  drop(a) {
    a.p.remove();
    if (this.seats[a.seat] === a.id) this.seats[a.seat] = null;
    this.actors.delete(a.id);
    if (this.ctx && this.ctx.selectedId === a.id) a.p.setSelected(false);
    this.renderPlates();
  }

  async goUp(a) {
    if (a.mode !== 'seated') return;
    await this.walkOut(a, '대표실에 물어보고 올게요', 700);
    a.mode = 'away';
    this.renderPlates();
  }

  async comeBack(a) {
    if (a.mode !== 'away') return;
    await this.walkIn(a, '다녀왔습니다!', 500);
  }

  /** 질문하러 자리를 비운 사람: 빈 자리 위에 같은 모양의 카드를 남긴다 */
  renderPlates() {
    const html = [];
    this.desks.forEach((d, i) => {
      const id = this.seats[i];
      const a = id && this.actors.get(id);
      if (!a || a.mode !== 'away') return;
      const s = a.session;
      const card = cardHtml({ no: this.ctx.numberOf(s.id), tone: 'ask', word: '질문하러 감', main: s.name, sub: !!s.parent });
      html.push(`<span class="st st-away" data-tone="ask" style="transform:${tr(d.x, d.y - 42)} translate(-50%,-100%)">${card}</span>`);
    });
    this.view.platesEl.innerHTML = html.join('');
  }

  select(id) {
    for (const a of this.actors.values()) a.p.setSelected(a.id === id);
  }
}

// ───────────────────────── 대표실 층: 질문 줄 ─────────────────────────
class CeoScene {
  constructor(view, layout) {
    this.view = view;
    this.layout = layout;
    this.q = layout.queue;
    this.actors = new Map();
    this.initialized = false;
    this.ctx = null;
  }

  update(snap, ctx) {
    this.ctx = ctx;
    const animate = this.initialized;
    const qs = snap.questions.filter(q => snap.sessions.has(q.session));
    const live = new Set(qs.map(q => q.session));

    for (const a of this.actors.values()) {
      if (!live.has(a.id) && !a.leaving) {
        a.leaving = true;
        if (animate) enqueue(a, () => this.exit(a), x => this.idle(x));
        else this.drop(a);
      }
    }

    let slot = 0;
    let overflow = 0;
    for (const q of qs) {
      const session = snap.sessions.get(q.session);
      const pose = queuePose(q, snap.updatedAt);
      let a = this.actors.get(q.session);
      if (a && a.leaving) continue;
      if (slot >= this.q.slots.length) { overflow++; continue; }
      const mySlot = slot++;
      if (!a) {
        a = this.createActor(session);
        a.target = mySlot;
        a.desired = pose;
        if (!animate) {
          a.mode = 'queued';
          a.slot = mySlot;
          a.p.setPos(...this.q.slots[mySlot]);
        } else {
          a.p.hide();
          enqueue(a, () => this.arrive(a), x => this.idle(x));
        }
      } else if (a.target !== mySlot) {
        a.target = mySlot;
        enqueue(a, () => this.shuffle(a), x => this.idle(x));
      }
      a.desired = pose;
      a.question = q;
      a.session = session;
      if (a.pending === 0 && a.mode === 'queued') this.applyPose(a);
      const from = ctx.floorLabel(session.floor);
      a.p.setLabel(`${ctx.numberOf(session.id)}번 ${session.name}, ${from}에서 온 질문, ${pose.label}: ${q.text || '내용 없음'}`);
      a.p.setSelected(ctx.selectedId === session.id);
    }
    this.view.setOverflow(overflow ? `+${overflow}명 더 기다림` : '');
    this.initialized = true;
  }

  createActor(session) {
    const p = new Person(session.id, id => this.ctx.onSelect(id));
    p.setLook(this.ctx.lookOf(session));
    this.view.actorsEl.appendChild(p.el);
    const a = { id: session.id, session, p, mode: 'hidden', pending: 0, chain: Promise.resolve(), leaving: false, target: 0, slot: null, desired: null, question: null };
    this.actors.set(session.id, a);
    return a;
  }

  applyPose(a) {
    const d = a.desired;
    a.p.setPose(d.pose, d.sweat);
    a.p.setFlip(false);
    a.p.setQueueTag(this.ctx.numberOf(a.id), d.short, d.sweat);
  }

  idle(a) {
    if (a.mode === 'queued') this.applyPose(a);
  }

  async route(a, points) {
    const trail = this.view.trail([a.p.pos, ...points]);
    await a.p.walk(points);
    trail.done();
  }

  async arrive(a) {
    const e = this.layout.elevator;
    const k = a.target;
    a.mode = 'walking';
    a.p.setQueueTag('', '', 0);
    a.p.setPose('walk', 0);
    a.p.setPos(...e.inside);
    a.p.el.style.opacity = '0';
    a.p.show();
    const trail = this.view.trail([e.exit, ...this.q.entry[k]]);
    await this.view.doors.open();
    a.p.fade(0, 1, 280);
    await a.p.walk([e.exit]);
    this.view.doors.release();
    await a.p.walk(this.q.entry[k]);
    trail.done();
    a.slot = k;
    if (a.target !== k) await this.shuffle(a);
    a.mode = 'queued';
    this.applyPose(a);
  }

  /** 줄을 따라 앞(또는 뒤) 칸으로 옮긴다 */
  async shuffle(a) {
    if (a.mode !== 'queued' && a.mode !== 'walking') return;
    if (a.slot == null || a.slot === a.target) return;
    a.mode = 'walking';
    a.p.setQueueTag('', '', 0);
    const step = a.target < a.slot ? -1 : 1;
    const path = [];
    for (let k = a.slot + step; k !== a.target + step; k += step) path.push(this.q.slots[k]);
    await this.route(a, path);
    a.slot = a.target;
    a.mode = 'queued';
    this.applyPose(a);
  }

  async exit(a) {
    if (a.mode !== 'queued') { this.drop(a); return; }
    a.mode = 'walking';
    a.p.setQueueTag('', '', 0);
    const path = this.q.exit[a.slot];
    const trail = this.view.trail([a.p.pos, ...path]);
    await a.p.walk(path.slice(0, -1));
    a.p.fade(1, 0, 320);
    await a.p.walk(path.slice(-1));
    trail.done();
    this.drop(a);
  }

  drop(a) {
    a.p.remove();
    this.actors.delete(a.id);
  }

  select(id) {
    for (const a of this.actors.values()) a.p.setSelected(a.id === id);
  }
}

// 대표실 앞 바닥 표시: 줄 칸과 문까지 이어지는 점선
function queueGuide(q) {
  const line = [q.door, q.doorOut, ...q.slots];
  return `<polyline class="guide-line" points="${pts(line)}"/>`
    + q.slots.map(([x, y], i) => `<ellipse class="guide-spot" cx="${x}" cy="${y - 1}" rx="15" ry="7.5"/><text class="guide-no" x="${x + 19}" y="${y + 3}">${i + 1}</text>`).join('');
}

// ───────────────────────── 층 화면 ─────────────────────────
let maskSeq = 0;

export class FloorView {
  constructor(layout, { key, kind, floorId }) {
    this.key = key;
    this.kind = kind;
    const maskId = `night-mask-${++maskSeq}`;
    const zones = layout.zones.map((z, i) => z.polys.map(p => `<polygon class="zone" style="--i:${i}" points="${pts(p)}"/>`).join('')).join('');
    const el = document.createElement('div');
    el.className = `floor floor-${kind}`;
    el.dataset.key = key;
    el.innerHTML = `
      <img class="office-img" src="assets/office.svg" alt="" width="1000" height="640" draggable="false">
      <svg class="floorfx" viewBox="0 0 1000 640" aria-hidden="true">${kind === 'ceo' ? queueGuide(layout.queue) : ''}<g class="trails"></g></svg>
      <svg class="doors" viewBox="0 0 1000 640" aria-hidden="true"></svg>
      <div class="plates" aria-hidden="true"></div>
      <div class="actors"></div>
      <svg class="night" viewBox="0 0 1000 640" aria-hidden="true"><mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="640">${zones}</mask>`
      + `<rect class="night-shade" width="1000" height="640" mask="url(#${maskId})" clip-path="url(#office-clip)"/></svg>
      <div class="signs" aria-hidden="true">
        <span class="room-sign" style="transform:${tr(...layout.roomSign)} matrix(1,0.5,0,1,0,0) translate(-50%,-50%)"></span>
        <span class="el-number" style="transform:${tr(...layout.elevator.indicator)} matrix(1,-0.5,0,1,0,0) translate(-50%,-50%)"></span>
        <span class="overflow" hidden style="transform:${tr(...layout.overflowSign)} translate(-50%,-100%)"></span>
      </div>
      <div class="slab" style="top:${layout.slabBand.y}px;height:${layout.slabBand.h}px">
        <span class="slab-no"></span><span class="slab-name"></span><span class="slab-counts"></span>
      </div>`;
    this.el = el;
    this.actorsEl = el.querySelector('.actors');
    this.platesEl = el.querySelector('.plates');
    this.trailsEl = el.querySelector('.trails');
    this.overflowEl = el.querySelector('.overflow');
    this.doors = new Doors(el.querySelector('.doors'), layout);
    this.scene = kind === 'ceo' ? new CeoScene(this, layout) : new DeskScene(this, layout, kind, floorId);
    this.night = null;
  }

  setInfo({ number, name, roomLabel }) {
    this.el.querySelector('.slab-no').textContent = `${number}F`;
    this.el.querySelector('.slab-name').textContent = name;
    this.el.querySelector('.room-sign').textContent = roomLabel;
    this.el.querySelector('.el-number').textContent = String(number);
    this.el.style.setProperty('--floor-no', number);
  }

  setCounts(html) { this.el.querySelector('.slab-counts').innerHTML = html; }

  setOverflow(text) {
    this.overflowEl.hidden = !text;
    this.overflowEl.textContent = text;
  }

  /** 걷는 길을 바닥에 빛으로 그린다. done()을 부르면 흐려지며 사라진다 */
  trail(points) {
    const clean = points.filter((p, i) => i === 0 || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.5);
    if (clean.length < 2) return { done() {} };
    const g = document.createElementNS(SVGNS, 'g');
    g.setAttribute('class', 'trail');
    const p = pts(clean);
    const [ex, ey] = clean[clean.length - 1];
    g.innerHTML = `<polyline class="trail-glow" points="${p}"/><polyline class="trail-core" points="${p}"/><ellipse class="trail-end" cx="${ex}" cy="${ey}" rx="9" ry="4.5"/>`;
    this.trailsEl.appendChild(g);
    return {
      done: () => play(g, [{ opacity: 1 }, { opacity: 0 }], { duration: 450, commit: false }).then(() => g.remove()),
    };
  }

  /** 하루 마감: 방마다 차례로 불이 꺼진다. 처음부터 마감 상태면 바로 어둡게 */
  setNight(on, { instant = false, delay = 0 } = {}) {
    if (this.night === on) return;
    this.night = on;
    this.el.style.setProperty('--night-delay', `${delay}s`);
    this.el.classList.toggle('lights-instant', instant);
    this.el.classList.toggle('is-night', on);
  }

  update(snap, ctx) { this.scene.update(snap, ctx); }
  select(id) { this.scene.select(id); }
}
