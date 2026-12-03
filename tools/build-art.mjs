// 사무실 그림(office.svg), 직원 스프라이트 시트(staff.svg, 4×3), 좌표 장부(layout.json)를 한 번에 만든다.
// 세 산출물이 같은 상수에서 나오므로 좌석·동선·엘리베이터 좌표가 그림과 어긋나지 않는다.
// 사람은 그림 한 장 위에 얹을 뿐 가림 처리를 하지 않는다. 그래서 자리는 책상 '앞'에 두고
// (모니터 불빛을 등지고 앉는다), 걷는 길은 가구 뒤로 지나가지 않게 정한다.
// 마지막 검사에서 이 규칙이나 상태 카드 겹침이 깨지면 실패한다.
// 실행: node tools/build-art.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'assets');
mkdirSync(OUT, { recursive: true });

// ───────────────────────── 등각 좌표계 ─────────────────────────
const STAGE_W = 1000, STAGE_H = 640;
const OX = 500, OY = 146;      // 바닥 마름모 맨 위 꼭짓점
const HX = 36, HY = 18;        // 타일 반폭·반높이 (2:1 등각)
const N = 12;                  // 방 한 변 타일 수
const WALL = 120;              // 바깥 벽 높이
const PART = 30;               // 방 사이 낮은 칸막이 높이
const GLASS = 104;             // 대표실 유리벽 높이
const SLAB = 14;               // 바닥 슬래브 두께

const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;
const iso = (gx, gy) => [r1(OX + (gx - gy) * HX), r1(OY + (gx + gy) * HY)];
const up = (p, h) => [p[0], r1(p[1] - h)];
const add = (p, dx, dy) => [r1(p[0] + dx), r1(p[1] + dy)];
const pts = list => list.map(p => `${p[0]},${p[1]}`).join(' ');
const onLeft = (g, h) => up(iso(0, g), h);
const onRight = (g, h) => up(iso(g, 0), h);
const onGX = gx => (g, h) => up(iso(gx, g), h);
const onGY = gy => (g, h) => up(iso(g, gy), h);
const wallQuad = (on, a, b, h0, h1) => [on(a, h0), on(b, h0), on(b, h1), on(a, h1)];
const quad = (gx0, gy0, gx1, gy1) => [iso(gx0, gy0), iso(gx1, gy0), iso(gx1, gy1), iso(gx0, gy1)];
// 면 위 평면 좌표(가로 = 타일, 세로 = 높이 px)를 화면으로 옮기는 행렬
const M_FLOOR = `matrix(${HX} ${HY} ${-HX} ${HY} ${OX} ${OY})`;
const M_GY = g => `matrix(${HX} ${HY} 0 -1 ${r1(OX - g * HX)} ${r1(OY + g * HY)})`;   // gy=g 면: (gx, 높이)
const M_GX = g => `matrix(${-HX} ${HY} 0 -1 ${r1(OX + g * HX)} ${r1(OY + g * HY)})`;  // gx=g 면: (gy, 높이)

const T = iso(0, 0), R = iso(N, 0), B = iso(N, N), L = iso(0, N);

// ───────────────────────── 평면 배치 ─────────────────────────
// 뒤에서 앞으로 방 셋(각 4석)이 띠처럼 놓이고, 오른쪽 뒤 모서리가 유리 대표실(아래층에서는 회의실),
// 그 앞이 대기 공간(맨 위층 질문 줄), 맨 앞이 엘리베이터에서 이어지는 복도다.
const POD_SY = [1.8, 5.3, 8.8];           // 방마다 앉는 줄(gy)
const POD_BACK = [0, 3.5, 7.0];           // 방 뒤 경계: 1번 방은 바깥 벽, 나머지는 칸막이
const POD_LANE = [2.3, 5.8, 9.5];         // 앉은 사람 앞 걷는 선
const SEAT_GX = [0.9, 2.7, 4.5, 6.3];     // 줄 안의 자리(gx). 옆자리와 1.8칸 = 화면 세로 32px(카드 높이보다 크게)
const POD_X1 = 7.4;                       // 칸막이 오른쪽 끝
const POD_FLOOR_X1 = 7.7;                 // 방 바닥(짙은 나무)의 오른쪽 끝
const AISLE_GX = 8.0;                     // 방과 대표실 사이 세로 통로
const HALL_GY = 9.9;                      // 앞 복도 시작
const WALK_GY = 10.9;                     // 앞 복도 걷는 선
const RM = { x0: 8.6, x1: N, y1: 3.5 };   // 대표실(회의실)
const DOOR_A = 10.25, DOOR_B = 11.15, DOOR_MID = (DOOR_A + DOOR_B) / 2;
const EL_A = 10.2, EL_B = 11.6, EL_MID = 10.9, EL_H = 92;   // 왼쪽 벽 엘리베이터
const DESK_HALF = 0.68, DESK_DEPTH = 0.75, DESK_FRONT = 0.85, DESK_H = 17;
const MON_H = 26;                         // 책상 위 모니터 꼭대기 높이(책상 윗면 기준 +)

const desks = [];
POD_SY.forEach((sy, p) => {
  SEAT_GX.forEach((sx, i) => {
    const gy1 = sy - DESK_FRONT;
    desks.push({ id: `${p + 1}-${i + 1}`, room: `pod${p + 1}`, pod: p, i, sx, sy,
      gx0: sx - DESK_HALF, gx1: sx + DESK_HALF, gy0: gy1 - DESK_DEPTH, gy1 });
  });
});
// 채우는 순서: 가운데 방·가운데 자리부터, 방을 번갈아
// minimal: 층당 좌석 12개 고정(넘치면 '+N명 자리 없음' 명패) — 한 층의 동시 세션이 12를 자주 넘으면 방을 늘리거나 좌석을 동적으로 배치
const SEAT_ORDER = ['2-2', '1-3', '3-2', '2-3', '1-2', '3-3', '2-1', '1-4', '3-1', '2-4', '1-1', '3-4'];

// ───────────────────────── 색 ─────────────────────────
const C = {
  slabL: '#1a2030', slabR: '#141927', slabEdge: '#2d354a',
  wallL: '#252a36', wallR: '#2c3240', wallCap: '#454c5e', wallEnd: '#191d26', trim: '#171b23',
  slat: '#7a4a2b', slat2: '#6a4026', slatBack: '#2b1b11',
  part: '#4a2d1b', partEnd: '#33201a', partTop: '#a06b42',
  deskTop: '#93603a', deskEdge: '#b9824f', deskBody: '#20242d', deskSide: '#181b22', leg: '#121419',
  bezel: '#0d0f14',
  leaf1: '#2e7a46', leaf2: '#3f9a57', leaf3: '#62bf70', leafD: '#1e5232',
  potW: '#e6e0d4', potWD: '#bdb5a6', potD: '#2b303b', potDD: '#1c2029',
  glass: '#a9d4ff', rail: '#12161e',
  exec: '#5d3b24', execTop: '#74492c', execFront: '#3c2516', execSide: '#472c1a',
  warm: '#ffc27a', cool: '#7cc6ff',
};
const CUSHION = ['#3b4258', '#4a3a52', '#2f4a4a', '#4b3b2e'];

// ───────────────────────── 보조 도구 ─────────────────────────
const svg = [];
const raw = s => svg.push(s);
const P = (points, fill, extra = '') => raw(`<polygon points="${pts(points)}" fill="${fill}"${extra ? ' ' + extra : ''}/>`);
const glow = (x, y, rx, ry, color, op, blur = 'blur6') => raw(`<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(rx)}" ry="${r1(ry)}" fill="${color}" opacity="${op}" filter="url(#${blur})"/>`);
// 바닥 위 둥근 빛 웅덩이: 반지름 r 타일
const pool = (gx, gy, r, grad = 'pool-warm', op = 1) => {
  const [x, y] = iso(gx, gy);
  raw(`<ellipse cx="${x}" cy="${y}" rx="${r1(r * HX * 1.41)}" ry="${r1(r * HY * 1.41)}" fill="url(#${grad})" opacity="${op}"/>`);
};

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 가림 검사용 장부: 사람이 이 가구보다 뒤(바닥 격자 범위 foot 기준)에 있으면서 화면에서 겹치면 안 된다
const blockers = [];
function block(id, all, foot) {
  blockers.push({ id, hull: hull(all), foot });
}

// 직육면체: 바닥 격자 사각형 + 높이. 보이는 면은 윗면, +gx면, +gy면.
function cuboid(gx0, gy0, gx1, gy1, h, top, faceX, faceY, h0 = 0) {
  const b00 = up(iso(gx0, gy0), h0), b10 = up(iso(gx1, gy0), h0), b11 = up(iso(gx1, gy1), h0), b01 = up(iso(gx0, gy1), h0);
  if (faceX) P([b10, b11, up(b11, h), up(b10, h)], faceX);
  if (faceY) P([b01, b11, up(b11, h), up(b01, h)], faceY);
  if (top) P([up(b00, h), up(b10, h), up(b11, h), up(b01, h)], top);
  return {
    base: [iso(gx0, gy0), iso(gx1, gy0), iso(gx1, gy1), iso(gx0, gy1)],
    all: [b00, b10, b11, b01, up(b00, h), up(b10, h), up(b11, h), up(b01, h)],
  };
}

function woodPattern(id, tones, seam) {
  const w = 2.4;
  const rows = [[0.3, 1.5], [0.9, 2.1], [0.15, 1.35], [0.6, 1.8]];
  const parts = [`<rect width="${w}" height="1" fill="${tones[0]}"/>`];
  rows.forEach((joints, r) => {
    const y = r * 0.25;
    const cuts = [0, ...joints, w];
    for (let k = 0; k < cuts.length - 1; k++) {
      parts.push(`<rect x="${cuts[k]}" y="${y}" width="${r2(cuts[k + 1] - cuts[k])}" height="0.25" fill="${tones[(r * 3 + k * 2) % tones.length]}"/>`);
    }
    parts.push(`<rect x="0" y="${y}" width="${w}" height="0.02" fill="${seam}" opacity="0.8"/>`);
    for (const j of joints) parts.push(`<rect x="${j}" y="${y}" width="0.03" height="0.25" fill="${seam}" opacity="0.65"/>`);
  });
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${w}" height="1" patternTransform="${M_FLOOR}">${parts.join('')}</pattern>`;
}

// ───────────────────────── 1) 슬래브와 바닥 ─────────────────────────
P([L, B, add(B, 0, SLAB), add(L, 0, SLAB)], C.slabL);
P([B, R, add(R, 0, SLAB), add(B, 0, SLAB)], C.slabR);
raw(`<polyline points="${pts([L, B, R])}" fill="none" stroke="${C.slabEdge}" stroke-width="1.5"/>`);

P(quad(0, 0, N, N), 'url(#oak)');
P(quad(0, 0, POD_FLOOR_X1, HALL_GY), 'url(#walnut)');
P(quad(RM.x0, 0, RM.x1, RM.y1), 'url(#carpet)');
// 방과 복도 경계의 문턱
P(quad(0, HALL_GY - 0.04, POD_FLOOR_X1, HALL_GY + 0.04), '#3a2415', 'opacity="0.8"');
P(quad(POD_FLOOR_X1 - 0.04, 0, POD_FLOOR_X1 + 0.04, HALL_GY), '#3a2415', 'opacity="0.8"');
// 복도 깔개와 대기 공간 깔개(평평해서 사람을 가리지 않는다)
P(quad(1.5, 10.5, 11.4, 11.35), '#232a42', 'opacity="0.75"');
P(quad(1.6, 10.58, 11.3, 11.27), 'none', 'stroke="#c99a5b" stroke-opacity="0.35" stroke-width="1"');
raw(`<g transform="${M_FLOOR}"><ellipse cx="10.75" cy="6.9" rx="1.05" ry="2.55" fill="#2b2f4f"/><ellipse cx="10.75" cy="6.9" rx="0.86" ry="2.32" fill="#363b63"/><ellipse cx="10.75" cy="6.9" rx="0.5" ry="1.7" fill="#2b2f4f" opacity="0.6"/></g>`);
// 바닥 앞 모서리 빛
raw(`<polyline points="${pts([L, B, R])}" fill="none" stroke="#c48a55" stroke-opacity="0.45" stroke-width="1"/>`);

// 천장 조명이 만든 빛 웅덩이
for (const d of desks) pool(d.sx, d.sy - 0.35, 1.05, 'pool-warm', 0.85);
for (const gx of [2.2, 5.4, 8.6]) pool(gx, WALK_GY, 1.3, 'pool-warm', 0.6);
pool(AISLE_GX, 5.2, 1.2, 'pool-warm', 0.5);
pool(10.6, 6.6, 1.6, 'pool-warm', 0.55);
pool(10.3, 1.75, 1.7, 'pool-violet', 0.9);

// ───────────────────────── 2) 벽 ─────────────────────────
P([T, L, up(L, WALL), up(T, WALL)], C.wallL);
P([T, R, up(R, WALL), up(T, WALL)], C.wallR);

// 오른쪽 벽 창문: 밤의 도시
const BAYS = [[0.45, 2.6], [2.8, 4.95], [5.15, 7.3], [7.5, 8.35]];
const WIN_H0 = 14, WIN_H1 = 108;
for (const [a, b] of BAYS) P(wallQuad(onRight, a - 0.06, b + 0.06, WIN_H0 - 3, WIN_H1 + 3), '#0b0e14');
{
  const rnd = rng(11);
  const city = [];
  city.push(`<rect x="0.3" y="${WIN_H0}" width="8.2" height="${WIN_H1 - WIN_H0}" fill="url(#sky)"/>`);
  for (let k = 0; k < 34; k++) {
    city.push(`<rect x="${r2(0.4 + rnd() * 8)}" y="${r1(92 + rnd() * 15)}" width="0.025" height="0.9" fill="#d8e6ff" opacity="${r2(0.35 + rnd() * 0.5)}"/>`);
  }
  for (let u = 0.32; u < 8.45;) {               // 먼 건물
    const w = 0.16 + rnd() * 0.3, h = 44 + rnd() * 50;
    city.push(`<rect x="${r2(u)}" y="${WIN_H0}" width="${r2(w)}" height="${r1(h - WIN_H0)}" fill="#1a2a4c"/>`);
    for (let wy = WIN_H0 + 6; wy < h - 4; wy += 5) {
      for (let wu = u + 0.05; wu < u + w - 0.04; wu += 0.09) {
        if (rnd() < 0.16) city.push(`<rect x="${r2(wu)}" y="${r1(wy)}" width="0.03" height="1.6" fill="#8fc4ff" opacity="${r2(0.35 + rnd() * 0.3)}"/>`);
      }
    }
    u += w + 0.02;
  }
  city.push(`<rect x="0.3" y="${WIN_H0}" width="8.2" height="16" fill="#ff9f5a" opacity="0.09"/>`);
  for (let u = 0.3; u < 8.45;) {                // 가까운 건물
    const w = 0.24 + rnd() * 0.42, h = 26 + rnd() * 46;
    city.push(`<rect x="${r2(u)}" y="${WIN_H0}" width="${r2(w)}" height="${r1(h - WIN_H0)}" fill="#0e1830"/>`);
    for (let wy = WIN_H0 + 4; wy < h - 3; wy += 4.2) {
      for (let wu = u + 0.05; wu < u + w - 0.04; wu += 0.075) {
        const v = rnd();
        if (v < 0.2) city.push(`<rect x="${r2(wu)}" y="${r1(wy)}" width="0.035" height="2" fill="${v < 0.14 ? '#ffd27a' : '#a9dcff'}" opacity="${r2(0.55 + rnd() * 0.4)}"/>`);
      }
    }
    if (h > 62) city.push(`<rect x="${r2(u + w / 2 - 0.01)}" y="${r1(h)}" width="0.02" height="7" fill="#0e1830"/><rect x="${r2(u + w / 2 - 0.02)}" y="${r1(h + 6)}" width="0.04" height="2" fill="#ff5a4a"/>`);
    u += w + 0.03 + rnd() * 0.06;
  }
  raw(`<g transform="${M_GY(0)}" clip-path="url(#win-clip)">${city.join('')}</g>`);
}
for (const [a, b] of BAYS) {
  const mid = (a + b) / 2;
  if (b - a > 1.2) P(wallQuad(onRight, mid - 0.03, mid + 0.03, WIN_H0, WIN_H1), '#0b0e14');
  P(wallQuad(onRight, a, b, 63, 65.5), '#0b0e14');
  P([onRight(a + 0.18, WIN_H0), onRight(a + 0.55, WIN_H0), onRight(a + 1.05, WIN_H1), onRight(a + 0.68, WIN_H1)], '#ffffff', 'opacity="0.05"');
  P(wallQuad(onRight, a - 0.1, b + 0.1, WIN_H0 - 6, WIN_H0 - 3), '#3a4153');
}

// 대표실 안쪽 벽(오른쪽 벽 gx 8.6..12): 나무 판벽 + 화면 + 책장
P(wallQuad(onRight, RM.x0, N, 0, WALL), '#2a1c13');
raw(`<g transform="${M_GY(0)}">${Array.from({ length: Math.floor((N - RM.x0) / 0.14) }, (_, k) => `<rect x="${r2(RM.x0 + 0.04 + k * 0.14)}" y="4" width="0.075" height="${WALL - 10}" fill="${k % 2 ? C.slat2 : C.slat}" opacity="0.55"/>`).join('')}</g>`);
glow(...onRight(9.85, 64), 46, 30, '#6d8dff', 0.32);
P(wallQuad(onRight, 9.05, 10.65, 42, 86), C.bezel);
P(wallQuad(onRight, 9.11, 10.59, 45, 83), 'url(#tv)');
raw(`<g transform="${M_GY(0)}"><rect x="9.25" y="72" width="0.5" height="4" fill="#ffffff" opacity="0.75"/>${[0, 1, 2, 3, 4, 5].map(k => `<rect x="${r2(9.3 + k * 0.2)}" y="50" width="0.11" height="${[10, 15, 12, 19, 14, 22][k]}" fill="${k % 2 ? '#8be9c9' : '#7fb6ff'}" opacity="0.85"/>`).join('')}</g>`);
P(wallQuad(onRight, 10.85, 11.85, 0, 98), '#3e2717');
for (let s = 0; s < 4; s++) {
  const h0 = 6 + s * 23;
  P(wallQuad(onRight, 10.92, 11.78, h0, h0 + 19), '#22150d');
  const rnd = rng(40 + s);
  let g = 10.95;
  while (g < 11.7) {
    const w = 0.06 + rnd() * 0.05, hh = 11 + rnd() * 6;
    P(wallQuad(onRight, g, Math.min(g + w, 11.75), h0 + 1, h0 + 1 + hh), ['#b4574f', '#4f7cac', '#d2a24c', '#3f9a8a', '#d9d2c4', '#7b68b5'][Math.floor(rnd() * 6)]);
    g += w + 0.015;
  }
}

// 왼쪽 벽: 1번 방 현황판, 2번 방 나무 슬랫 벽, 3번 방 선반, 엘리베이터
glow(...onLeft(1.9, 74), 60, 36, '#3f8cff', 0.35, 'blur8');
P(wallQuad(onLeft, 0.85, 2.95, 46, 102), '#0a0c11');
P(wallQuad(onLeft, 0.92, 2.88, 50, 98), 'url(#dash)');
raw(`<g transform="${M_GX(0)}">`
  + `<rect x="1.02" y="90" width="0.55" height="3" fill="#e8f2ff" opacity="0.85"/>`
  + [0, 1, 2, 3, 4, 5, 6].map(k => `<rect x="${r2(1.05 + k * 0.16)}" y="54" width="0.09" height="${[12, 18, 14, 24, 20, 28, 22][k]}" fill="#5fb8ff" opacity="0.85"/>`).join('')
  + `<polyline points="1.05,70 1.35,76 1.65,73 1.95,82 2.25,79 2.55,87 2.78,85" fill="none" stroke="#7ff0c8" stroke-width="1.4" vector-effect="non-scaling-stroke"/>`
  + `<rect x="2.25" y="56" width="0.5" height="9" fill="#ffd27a" opacity="0.8"/></g>`);
P(wallQuad(onLeft, 3.75, 6.8, 4, 116), C.slatBack);
raw(`<g transform="${M_GX(0)}">${Array.from({ length: 25 }, (_, k) => `<rect x="${r2(3.8 + k * 0.12)}" y="6" width="0.07" height="108" fill="${k % 2 ? C.slat2 : C.slat}"/>`).join('')}</g>`);
glow(...onLeft(5.27, 8), 64, 10, C.warm, 0.35);
for (const h0 of [56, 84]) {
  P(wallQuad(onLeft, 7.3, 9.55, h0 - 3, h0), '#9c6a40');
  P(wallQuad(onLeft, 7.3, 9.55, h0 - 6, h0 - 3), '#000000', 'opacity="0.25"');
  const rnd = rng(h0);
  let g = 7.42;
  while (g < 8.4) {
    const w = 0.06 + rnd() * 0.05, hh = 10 + rnd() * 7;
    P(wallQuad(onLeft, g, g + w, h0, h0 + hh), ['#b4574f', '#4f7cac', '#d2a24c', '#3f9a8a', '#e3dccd'][Math.floor(rnd() * 5)]);
    g += w + 0.015;
  }
  const [px, py] = onLeft(8.95, h0);
  raw(`<path d="M${px - 6} ${py} L${px + 6} ${py} L${px + 4.5} ${py - 9} L${px - 4.5} ${py - 9}Z" fill="${C.potW}"/>`
    + `<ellipse cx="${px - 3}" cy="${py - 14}" rx="4" ry="6" fill="${C.leaf2}" transform="rotate(-25 ${px - 3} ${py - 14})"/>`
    + `<ellipse cx="${px + 3}" cy="${py - 15}" rx="4" ry="6.5" fill="${C.leaf3}" transform="rotate(20 ${px + 3} ${py - 15})"/>`
    + `<ellipse cx="${px}" cy="${py - 18}" rx="3" ry="6" fill="${C.leaf1}"/>`);
}
// 벽 조명
for (const g of [0.45, 3.35, 7.05]) glow(...onLeft(g, 96), 10, 22, C.warm, 0.4);

// 엘리베이터
P(wallQuad(onLeft, 9.95, 11.85, 0, 116), '#1b1f28');
P(wallQuad(onLeft, EL_A - 0.13, EL_B + 0.13, 0, EL_H + 7), '#3b3226');
P(wallQuad(onLeft, EL_A, EL_B, 0, EL_H), 'url(#el-door-img)');
raw(`<line x1="${onLeft(EL_MID, 0)[0]}" y1="${onLeft(EL_MID, 0)[1]}" x2="${onLeft(EL_MID, EL_H)[0]}" y2="${onLeft(EL_MID, EL_H)[1]}" stroke="#2b2318" stroke-width="1.4"/>`);
P(wallQuad(onLeft, EL_MID - 0.42, EL_MID + 0.42, EL_H + 11, EL_H + 22), '#0d0908');   // 층 표시창(숫자는 화면이 얹는다)
P(wallQuad(onLeft, EL_B + 0.3, EL_B + 0.55, 42, 62), '#2a2f3a');
for (const h of [48, 56]) {
  const [bx, by] = onLeft(EL_B + 0.425, h);
  raw(`<circle cx="${bx}" cy="${by}" r="5" fill="#ffb04a" opacity="0.35" filter="url(#blur3)"/><circle cx="${bx}" cy="${by}" r="2.2" fill="#ffc46e"/>`);
}
glow(...onLeft(EL_MID, EL_H + 34), 34, 12, C.warm, 0.4);

// 걸레받이, 벽 위 두께와 잘린 끝면, 위쪽이 어두워지는 그늘
P([T, L, up(L, 5), up(T, 5)], C.trim);
P([T, R, up(R, 5), up(T, 5)], C.trim);
P([T, L, up(L, WALL), up(T, WALL)], 'url(#wall-shade)');
P([T, R, up(R, WALL), up(T, WALL)], 'url(#wall-shade)');
P([up(L, WALL), up(T, WALL), up(iso(-0.25, -0.25), WALL), up(iso(-0.25, N), WALL)], C.wallCap);
P([up(T, WALL), up(R, WALL), up(iso(N, -0.25), WALL), up(iso(-0.25, -0.25), WALL)], C.wallCap);
P([L, iso(-0.25, N), up(iso(-0.25, N), WALL), up(L, WALL)], C.wallEnd);
P([R, iso(N, -0.25), up(iso(N, -0.25), WALL), up(R, WALL)], '#222733');

// ───────────────────────── 3) 가구 ─────────────────────────
function leafPath(x, y, len, wid, ang, fill) {
  return `<path d="M0 0 C${r1(wid)} ${r1(-len * 0.3)} ${r1(wid * 0.8)} ${r1(-len * 0.75)} 0 ${r1(-len)} C${r1(-wid * 0.8)} ${r1(-len * 0.75)} ${r1(-wid)} ${r1(-len * 0.3)} 0 0Z" fill="${fill}" transform="translate(${r1(x)} ${r1(y)}) rotate(${ang})"/>`;
}

function plant(id, gx, gy, s = 1, dark = false) {
  const [x, y] = iso(gx, gy);
  raw(`<ellipse cx="${x}" cy="${r1(y + 1)}" rx="${r1(15 * s)}" ry="${r1(6 * s)}" fill="#000" opacity="0.3"/>`);
  const pot = dark ? [C.potD, C.potDD] : [C.potW, C.potWD];
  raw(`<path d="M${r1(x - 10 * s)} ${r1(y - 18 * s)} L${r1(x + 10 * s)} ${r1(y - 18 * s)} L${r1(x + 8 * s)} ${r1(y)} L${r1(x - 8 * s)} ${r1(y)}Z" fill="${pot[0]}"/>`
    + `<path d="M${r1(x + 2 * s)} ${r1(y - 18 * s)} L${r1(x + 10 * s)} ${r1(y - 18 * s)} L${r1(x + 8 * s)} ${r1(y)} L${r1(x + 1.5 * s)} ${r1(y)}Z" fill="${pot[1]}"/>`
    + `<ellipse cx="${x}" cy="${r1(y - 18 * s)}" rx="${r1(10 * s)}" ry="${r1(3.4 * s)}" fill="#2a1d14"/>`);
  const leaves = [
    [-9, -20, 22, 7, -48, C.leafD], [9, -20, 22, 7, 50, C.leafD], [-4, -22, 30, 8, -20, C.leaf1],
    [5, -22, 30, 8, 22, C.leaf1], [0, -22, 34, 8, 2, C.leaf2], [-11, -24, 20, 6, -70, C.leaf2],
    [11, -24, 20, 6, 72, C.leaf3], [-3, -26, 22, 6, -8, C.leaf3],
  ];
  raw(leaves.map(([dx, dy, len, wid, ang, fill]) => leafPath(x + dx * s, y + dy * s, len * s, wid * s, ang, fill)).join(''));
  const box = [[x - 26 * s, y - 56 * s], [x + 26 * s, y - 56 * s], [x + 16 * s, y], [x - 16 * s, y]];
  block(id, box, [gx - 0.3, gy - 0.3, gx + 0.3, gy + 0.3]);
}

function floorLamp(id, gx, gy) {
  const [x, y] = iso(gx, gy);
  glow(x, y - 58, 26, 22, C.warm, 0.45, 'blur8');
  raw(`<ellipse cx="${x}" cy="${y}" rx="7" ry="3" fill="#000" opacity="0.35"/><ellipse cx="${x}" cy="${y - 1}" rx="5.5" ry="2.2" fill="#2a2f3a"/>`
    + `<rect x="${x - 0.8}" y="${y - 54}" width="1.6" height="53" fill="#2a2f3a"/>`
    + `<path d="M${x - 9} ${y - 50} L${x + 9} ${y - 50} L${x + 6} ${y - 66} L${x - 6} ${y - 66}Z" fill="#f3d9a8"/>`
    + `<path d="M${x - 9} ${y - 50} L${x + 9} ${y - 50} L${x + 8} ${y - 53} L${x - 8} ${y - 53}Z" fill="#ffe7b8"/>`);
  block(id, [[x - 10, y - 68], [x + 10, y - 68], [x + 7, y], [x - 7, y]], [gx - 0.15, gy - 0.15, gx + 0.15, gy + 0.15]);
}

function desk(d) {
  const { gx0, gx1, gy0, gy1, sx, sy, i, pod } = d;
  const k = pod * 4 + i;
  // 방석: 자리가 비었을 때 보인다
  const [cx, cy] = iso(sx, sy - 0.1);
  raw(`<ellipse cx="${cx}" cy="${r1(cy + 1)}" rx="16" ry="6.5" fill="#000" opacity="0.28"/><ellipse cx="${cx}" cy="${r1(cy - 1)}" rx="13.5" ry="5.6" fill="${CUSHION[k % CUSHION.length]}"/><ellipse cx="${r1(cx - 3)}" cy="${r1(cy - 2.6)}" rx="6" ry="2" fill="#ffffff" opacity="0.12"/>`);
  P(quad(gx0 - 0.04, gy0 + 0.05, gx1 + 0.12, gy1 + 0.14), '#000', 'opacity="0.28"');
  // 다리와 안쪽 가림판
  for (const [lx, ly] of [[gx0 + 0.05, gy1 - 0.06], [gx1 - 0.08, gy1 - 0.06], [gx1 - 0.08, gy0 + 0.06]]) {
    cuboid(lx, ly - 0.04, lx + 0.05, ly, DESK_H - 3, null, C.leg, C.leg);
  }
  cuboid(gx0 + 0.08, gy0 + 0.08, gx1 - 0.1, gy0 + 0.14, DESK_H - 3, null, C.deskSide, C.deskBody);
  // 상판
  cuboid(gx0, gy0, gx1, gy1, 3, C.deskTop, '#6f4528', '#7d4f2e', DESK_H - 3);
  P([up(iso(gx0, gy1), DESK_H), up(iso(gx1, gy1), DESK_H), up(iso(gx1, gy1 - 0.05), DESK_H), up(iso(gx0, gy1 - 0.05), DESK_H)], C.deskEdge, 'opacity="0.7"');
  // 모니터: 화면이 사람과 같은 쪽(앞)을 본다
  const mg = gy0 + 0.17;
  const on = onGY(mg);
  const mons = i % 2 === 0 ? [[sx - 0.53, sx - 0.03], [sx + 0.03, sx + 0.53]] : [[sx - 0.46, sx + 0.46]];
  for (const [a, b] of mons) {
    const mid = (a + b) / 2;
    const [gxc, gyc] = on(mid, DESK_H + 16);
    glow(gxc, gyc, (b - a) * 30, 15, '#4aa8ff', 0.38);
    P(wallQuad(on, mid - 0.035, mid + 0.035, DESK_H, DESK_H + 6), '#1a1d24');
    P(wallQuad(on, a, b, DESK_H + 5, DESK_H + MON_H), C.bezel);
    P(wallQuad(on, a + 0.035, b - 0.035, DESK_H + 6.5, DESK_H + MON_H - 1.5), 'url(#screen)');
    const rnd = rng(k * 7 + Math.round(a * 10));
    const lines = [];
    for (let row = 0; row < 5; row++) {
      const w = 0.08 + rnd() * (b - a - 0.24);
      const col = ['#e4f4ff', '#ffd27a', '#8be9c9', '#e4f4ff'][Math.floor(rnd() * 4)];
      lines.push(`<rect x="${r2(a + 0.08 + (row % 2) * 0.05)}" y="${r1(DESK_H + MON_H - 5.5 - row * 3.4)}" width="${r2(w)}" height="1.3" fill="${col}" opacity="0.6"/>`);
    }
    raw(`<g transform="${M_GY(mg)}">${lines.join('')}</g>`);
  }
  // 책상 위 소품
  const top = (gx, gy) => up(iso(gx, gy), DESK_H);
  P([top(sx - 0.28, gy1 - 0.3), top(sx + 0.28, gy1 - 0.3), top(sx + 0.28, gy1 - 0.12), top(sx - 0.28, gy1 - 0.12)], '#1b1f27');
  const prop = ['lamp', 'plant', 'mug', 'books'][k % 4];
  if (prop === 'lamp') {
    const [lx, ly] = top(gx1 - 0.16, gy0 + 0.3);
    glow(lx - 4, ly - 6, 22, 12, C.warm, 0.5);
    raw(`<ellipse cx="${lx}" cy="${ly}" rx="4" ry="1.6" fill="#2a2f3a"/><path d="M${lx} ${ly} L${lx - 3} ${ly - 13} L${lx - 9} ${ly - 15}" stroke="#2a2f3a" stroke-width="1.4" fill="none"/><path d="M${lx - 14} ${ly - 12} L${lx - 5} ${ly - 12} L${lx - 7} ${ly - 18} L${lx - 12} ${ly - 18}Z" fill="#f0c98a"/>`);
  } else if (prop === 'plant') {
    const [lx, ly] = top(gx0 + 0.16, gy0 + 0.32);
    raw(`<path d="M${lx - 4} ${ly} L${lx + 4} ${ly} L${lx + 3} ${ly - 6} L${lx - 3} ${ly - 6}Z" fill="${C.potW}"/>` + leafPath(lx - 2, ly - 5, 9, 3, -30, C.leaf2) + leafPath(lx + 2, ly - 5, 10, 3, 28, C.leaf3) + leafPath(lx, ly - 5, 11, 3, 0, C.leaf1));
  } else if (prop === 'mug') {
    const [lx, ly] = top(gx1 - 0.2, gy1 - 0.24);
    raw(`<rect x="${lx - 3}" y="${ly - 7}" width="6" height="7" rx="1" fill="#f1ede6"/><path d="M${lx + 3} ${ly - 5.5} q3 0.5 0 3.5" stroke="#f1ede6" stroke-width="1.2" fill="none"/><ellipse cx="${lx}" cy="${ly - 7}" rx="3" ry="1" fill="#6b4026"/>`);
  } else {
    const [lx, ly] = top(gx0 + 0.24, gy1 - 0.28);
    raw(`<rect x="${lx - 7}" y="${ly - 3}" width="13" height="3" fill="#4f7cac"/><rect x="${lx - 6}" y="${ly - 6}" width="12" height="3" fill="#b4574f"/><rect x="${lx - 7}" y="${ly - 9}" width="12" height="3" fill="#d2a24c"/>`);
  }
  const box = [iso(gx0, gy0), iso(gx1, gy0), iso(gx1, gy1), iso(gx0, gy1)];
  const all = [...box.map(p => up(p, DESK_H)), ...box, up(on(sx - 0.55, 0), DESK_H + MON_H + 2), up(on(sx + 0.55, 0), DESK_H + MON_H + 2)];
  block(`desk ${d.id}`, all, [gx0, gy0, gx1, gy1]);
}

function partition(gy) {
  const g0 = gy, g1 = gy + 0.14;
  P(quad(0, g1, POD_X1 + 0.1, g1 + 0.12), '#000', 'opacity="0.3"');
  const c = cuboid(0, g0, POD_X1, g1, PART, C.partTop, C.partEnd, C.part);
  raw(`<g transform="${M_GY(g1)}">${Array.from({ length: Math.floor(POD_X1 / 0.14) }, (_, k) => `<rect x="${r2(0.06 + k * 0.14)}" y="2" width="0.075" height="${PART - 5}" fill="${k % 2 ? C.slat2 : C.slat}"/>`).join('')}</g>`);
  glow(...iso(POD_X1 / 2, g1 + 0.1), 200, 8, C.warm, 0.18);
  block(`partition ${gy}`, c.all, [0, g0, POD_X1, g1]);
}

// 방 셋: 뒤 방부터. 같은 방 안에서는 깊이 순서대로.
POD_SY.forEach((sy, p) => {
  if (p > 0) partition(POD_BACK[p]);
  const items = desks.filter(d => d.pod === p).map(d => ({ depth: d.gx1 + d.gy1, draw: () => desk(d) }));
  items.push({ depth: 0.4 + sy - 0.3, draw: () => plant(`plant pod${p + 1}`, 0.38, sy - 0.32, 0.95, p === 1) });
  items.sort((a, b) => a.depth - b.depth).forEach(it => it.draw());
});
floorLamp('lamp aisle', AISLE_GX - 0.05, 0.4);

// 대표실: 뒤 유리벽(gx=8.6) → 안쪽 가구 → 앞 유리벽(gy=3.5). 유리는 테 없이 위아래 레일만 둔다.
function glassWall(on, a, b, id, foot, door) {
  P(wallQuad(on, a, b, 5, GLASS - 5), C.glass, 'opacity="0.1"');
  for (let s = a + 0.4; s < b - 0.6; s += 1.3) P([on(s, 5), on(s + 0.35, 5), on(s + 0.75, GLASS - 5), on(s + 0.4, GLASS - 5)], '#ffffff', 'opacity="0.05"');
  const bottom = wallQuad(on, a, b, 0, 5), top = wallQuad(on, a, b, GLASS - 5, GLASS);
  P(bottom, C.rail);
  P(top, C.rail);
  block(`${id} 아래 레일`, bottom, foot(a, b));
  block(`${id} 위 레일`, top, foot(a, b));
  if (door) {
    const [da, db] = door;
    P(wallQuad(on, da, db, 5, GLASS - 24), '#cfe6ff', 'opacity="0.08"');
    for (const g of [da, db]) {
      const post = wallQuad(on, g - 0.03, g + 0.03, 0, GLASS - 20);
      P(post, C.rail);
      block(`${id} 문틀 ${g}`, post, foot(g - 0.03, g + 0.03));
    }
    P(wallQuad(on, da, db, GLASS - 24, GLASS - 20), C.rail);
    const [hx, hy] = on(db - 0.12, 48);
    raw(`<rect x="${hx - 1}" y="${hy - 9}" width="2" height="18" rx="1" fill="#d9c49a"/>`);
    P(wallQuad(on, da - 0.12, db + 0.12, GLASS - 18, GLASS - 6), '#161b26');   // 문패(글자는 화면이 얹는다)
    P(wallQuad(on, da - 0.12, db + 0.12, GLASS - 7, GLASS - 6), '#d9b26a', 'opacity="0.6"');
  }
}
glassWall(onGX(RM.x0), 0, RM.y1, '대표실 뒤 유리', (a, b) => [RM.x0 - 0.02, a, RM.x0, b]);
floorLamp('lamp room', 9.0, 0.4);
{
  // 대표 의자(등받이가 뒤) → 대표 책상 → 손님 의자
  P(wallQuad(onGY(0.5), 10.12, 10.68, 12, 50), '#2b303b');
  P(wallQuad(onGY(0.5), 10.16, 10.64, 15, 47), '#353a47');
  cuboid(10.1, 0.5, 10.7, 1.0, 13, '#3a3f4d', '#252a34', '#2d323e');
  cuboid(9.5, 1.2, 11.3, 1.9, 21, C.execTop, C.execSide, C.execFront);
  P(wallQuad(onGY(1.9), 9.55, 11.25, 3, 19), '#4a2e1b');
  P(wallQuad(onGY(1.9), 9.62, 11.18, 17, 18), '#d6b06a', 'opacity="0.5"');
  const tp = (gx, gy) => up(iso(gx, gy), 21);
  P([tp(9.9, 1.35), tp(10.5, 1.35), tp(10.5, 1.45), tp(9.9, 1.45)], '#111318');
  P(wallQuad(onGY(1.4), 9.92, 10.48, 22, 44), '#15181f');
  const [lx, ly] = tp(11.0, 1.4);
  glow(lx, ly - 10, 22, 14, C.warm, 0.5);
  raw(`<ellipse cx="${lx}" cy="${ly}" rx="4" ry="1.6" fill="#2a2f3a"/><rect x="${lx - 0.7}" y="${ly - 14}" width="1.4" height="14" fill="#2a2f3a"/><path d="M${lx - 6} ${ly - 13} L${lx + 6} ${ly - 13} L${lx + 4} ${ly - 21} L${lx - 4} ${ly - 21}Z" fill="#f3d9a8"/>`);
  const [px, py] = tp(10.85, 1.7);
  raw(`<path d="M${px - 8} ${py} L${px + 2} ${py - 5} L${px + 10} ${py - 1} L${px} ${py + 4}Z" fill="#f4f1ea"/>`);
  for (const gx of [9.75, 10.75]) {
    cuboid(gx, 2.45, gx + 0.5, 2.95, 11, '#5a4a70', '#3b3050', '#463a5e');
    P(wallQuad(onGY(2.95), gx + 0.02, gx + 0.48, 9, 26), '#4d4064');
  }
  plant('plant room', 11.62, 0.42, 0.9, true);
}
glassWall(onGY(RM.y1), RM.x0, RM.x1, '대표실 앞 유리', (a, b) => [a, RM.y1 - 0.02, b, RM.y1], [DOOR_A, DOOR_B]);

const officeSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" width="${STAGE_W}" height="${STAGE_H}">
<title>밤의 등각 사무실</title>
<defs>
  <filter id="blur3" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>
  <filter id="blur6" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
  <filter id="blur8" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="9"/></filter>
  ${woodPattern('walnut', ['#74472a', '#6b4126', '#7b4d2e', '#653d23', '#77492b'], '#3f2513')}
  ${woodPattern('oak', ['#a1704a', '#966744', '#ab794f', '#8f603d', '#9d6d45'], '#5e3d24')}
  <pattern id="carpet" patternUnits="userSpaceOnUse" width="0.5" height="0.5" patternTransform="${M_FLOOR}"><rect width="0.5" height="0.5" fill="#262b40"/><rect width="0.5" height="0.02" fill="#31375a"/><rect width="0.02" height="0.5" fill="#31375a"/></pattern>
  <radialGradient id="pool-warm"><stop offset="0" stop-color="#ffc47e" stop-opacity="0.4"/><stop offset="0.6" stop-color="#ffb066" stop-opacity="0.13"/><stop offset="1" stop-color="#ffb066" stop-opacity="0"/></radialGradient>
  <radialGradient id="pool-violet"><stop offset="0" stop-color="#9b7bff" stop-opacity="0.4"/><stop offset="1" stop-color="#7a5cff" stop-opacity="0"/></radialGradient>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c4678"/><stop offset="0.45" stop-color="#16274d"/><stop offset="1" stop-color="#0a1430"/></linearGradient>
  <linearGradient id="wall-shade" gradientUnits="userSpaceOnUse" x1="0" y1="${OY - WALL}" x2="0" y2="${OY + N * HY}"><stop offset="0" stop-color="#000" stop-opacity="0.35"/><stop offset="0.6" stop-color="#000" stop-opacity="0"/></linearGradient>
  <linearGradient id="screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b82e0"/><stop offset="1" stop-color="#1b4fa8"/></linearGradient>
  <linearGradient id="dash" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#123566"/><stop offset="1" stop-color="#0b1f42"/></linearGradient>
  <linearGradient id="tv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a3f86"/><stop offset="1" stop-color="#16214f"/></linearGradient>
  <linearGradient id="el-door-img" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7d6649"/><stop offset="0.5" stop-color="#a88a62"/><stop offset="1" stop-color="#6e5a40"/></linearGradient>
  <clipPath id="win-clip">${BAYS.map(([a, b]) => `<rect x="${a}" y="${WIN_H0}" width="${r2(b - a)}" height="${WIN_H1 - WIN_H0}"/>`).join('')}</clipPath>
</defs>
${svg.join('\n')}
</svg>
`;
writeFileSync(join(OUT, 'office.svg'), officeSvg);

// ───────────────────────── staff.svg (4×3 스프라이트 시트) ─────────────────────────
// 칸 48×54. 발(앉은 자리) 기준선은 칸의 y=50. 1행 노트북 타자 4프레임, 2행 걷기 4프레임(첫 칸이 서기),
// 3행 만세·커피·졸음·쪼그림. 몸 색·머리 장식은 CSS 변수로 사람마다 바꾼다.
const CW = 48, CH = 54, FOOT = 50;
const INK = 'class="b-ink" fill="none" stroke-linecap="round" stroke-linejoin="round"';

function blobPath(cx, base, w, h) {
  const l = cx - w / 2, r = cx + w / 2, t = base - h;
  return `M${r2(l)} ${r2(base - h * 0.3)}`
    + `C${r2(l)} ${r2(t + h * 0.36)} ${r2(l + w * 0.15)} ${r2(t)} ${r2(cx)} ${r2(t)}`
    + `C${r2(r - w * 0.15)} ${r2(t)} ${r2(r)} ${r2(t + h * 0.36)} ${r2(r)} ${r2(base - h * 0.3)}`
    + `C${r2(r)} ${r2(base - h * 0.04)} ${r2(r - w * 0.14)} ${r2(base)} ${r2(cx)} ${r2(base)}`
    + `C${r2(l + w * 0.14)} ${r2(base)} ${r2(l)} ${r2(base - h * 0.04)} ${r2(l)} ${r2(base - h * 0.3)}Z`;
}
const nub = (x, y, rx, ry, rot = 0) => `<ellipse class="b-body" cx="${r2(x)}" cy="${r2(y)}" rx="${rx}" ry="${ry}" stroke="#000" stroke-opacity="0.22" stroke-width="0.7"${rot ? ` transform="rotate(${rot} ${r2(x)} ${r2(y)})"` : ''}/>`;

function eyes(cx, ey, kind) {
  const out = [];
  for (const side of [-1, 1]) {
    const x = cx + side * 5.4;
    if (kind === 'open' || kind === 'down' || kind === 'worry') {
      const py = kind === 'down' ? 1.3 : 0.4;
      out.push(`<ellipse cx="${r2(x)}" cy="${r2(ey)}" rx="3.3" ry="${kind === 'down' ? 3.6 : 4}" fill="#ffffff"/>`
        + `<ellipse cx="${r2(x - 0.5)}" cy="${r2(ey + py)}" rx="2.25" ry="2.9" fill="#1c1925"/>`
        + `<circle cx="${r2(x - 1.3)}" cy="${r2(ey + py - 1.2)}" r="0.95" fill="#ffffff"/>`);
      if (kind === 'worry') out.push(`<path d="M${r2(x - side * 3.4)} ${r2(ey - 5.2)} L${r2(x + side * 2.6)} ${r2(ey - 6.8)}" ${INK} stroke-width="1.4"/>`);
    } else if (kind === 'happy') {
      out.push(`<path d="M${r2(x - 3)} ${r2(ey + 1)} Q${r2(x)} ${r2(ey - 3.2)} ${r2(x + 3)} ${r2(ey + 1)}" ${INK} stroke-width="1.7"/>`);
    } else if (kind === 'closed') {
      out.push(`<path d="M${r2(x - 3)} ${r2(ey)} Q${r2(x)} ${r2(ey + 2.6)} ${r2(x + 3)} ${r2(ey)}" ${INK} stroke-width="1.6"/>`);
    } else if (kind === 'relaxed') {
      out.push(`<path d="M${r2(x - 3)} ${r2(ey + 0.6)} Q${r2(x)} ${r2(ey - 1.2)} ${r2(x + 3)} ${r2(ey + 0.6)}" ${INK} stroke-width="1.6"/>`
        + `<path d="M${r2(x - 2)} ${r2(ey + 1.6)} Q${r2(x)} ${r2(ey + 2.6)} ${r2(x + 2)} ${r2(ey + 1.6)}" ${INK} stroke-width="1"/>`);
    }
    out.push(`<ellipse cx="${r2(x + side * 3.4)}" cy="${r2(ey + 4.8)}" rx="2.6" ry="1.5" fill="#ff6f9c" opacity="0.45"/>`);
  }
  return out.join('');
}

function mouth(cx, my, kind) {
  switch (kind) {
    case 'smile': return `<path d="M${r2(cx - 2)} ${r2(my)} Q${r2(cx)} ${r2(my + 2.2)} ${r2(cx + 2)} ${r2(my)}" ${INK} stroke-width="1.3"/>`;
    case 'open': return `<path d="M${r2(cx - 3)} ${r2(my - 0.5)} Q${r2(cx)} ${r2(my + 5)} ${r2(cx + 3)} ${r2(my - 0.5)}Z" fill="#6b1d2c"/><path d="M${r2(cx - 1.6)} ${r2(my + 1.9)} Q${r2(cx)} ${r2(my + 3.6)} ${r2(cx + 1.6)} ${r2(my + 1.9)}Z" fill="#ff7f94"/>`;
    case 'o': return `<ellipse cx="${r2(cx)}" cy="${r2(my + 0.6)}" rx="1.3" ry="1.1" class="b-inkf"/>`;
    case 'wavy': return `<path d="M${r2(cx - 3)} ${r2(my + 0.8)} q1 -1.6 2 0 t2 0 t2 0" ${INK} stroke-width="1.2"/>`;
    default: return `<path d="M${r2(cx - 1.6)} ${r2(my + 0.4)} L${r2(cx + 1.6)} ${r2(my + 0.4)}" ${INK} stroke-width="1.2"/>`;
  }
}

// 머리 장식: 사람마다 하나만 보인다(CSS 변수 --acc-*). 안경·헤드폰은 추가로 겹칠 수 있다.
function accessories(cx, top, ey, w, h) {
  const l = cx - w / 2, r = cx + w / 2;
  return `<g class="acc-sprout"><path d="M${r2(cx + 0.5)} ${r2(top + 1.5)} Q${r2(cx + 0.6)} ${r2(top - 3)} ${r2(cx + 1.4)} ${r2(top - 5)}" stroke="#3a8a4a" stroke-width="1.4" fill="none" stroke-linecap="round"/>`
    + `<ellipse cx="${r2(cx - 2.2)}" cy="${r2(top - 5.6)}" rx="3.4" ry="1.8" fill="#5dcd6f" transform="rotate(-28 ${r2(cx - 2.2)} ${r2(top - 5.6)})"/>`
    + `<ellipse cx="${r2(cx + 4.4)}" cy="${r2(top - 6.6)}" rx="3.7" ry="1.9" fill="#48b55b" transform="rotate(22 ${r2(cx + 4.4)} ${r2(top - 6.6)})"/></g>`
    + `<path class="acc-curl" d="M${r2(cx - 1)} ${r2(top + 1.6)} C${r2(cx - 3.4)} ${r2(top - 3.6)} ${r2(cx + 3.8)} ${r2(top - 6.2)} ${r2(cx + 3.8)} ${r2(top - 2.6)} C${r2(cx + 3.8)} ${r2(top - 0.4)} ${r2(cx + 0.6)} ${r2(top - 0.8)} ${r2(cx + 1.2)} ${r2(top - 2.8)}" stroke-width="2.3" fill="none" stroke-linecap="round"/>`
    + `<path class="acc-spikes" d="M${r2(cx - 8)} ${r2(top + 3.4)} L${r2(cx - 5.6)} ${r2(top - 3.6)} L${r2(cx - 2.6)} ${r2(top + 0.8)} L${r2(cx)} ${r2(top - 5.6)} L${r2(cx + 2.8)} ${r2(top + 0.8)} L${r2(cx + 5.8)} ${r2(top - 3.4)} L${r2(cx + 8)} ${r2(top + 3.4)}Z"/>`
    + `<g class="acc-bow"><path class="b-tuft" d="M${r2(cx + 5)} ${r2(top + 2.6)} l-5 -4 v8z"/><path class="b-tuft" d="M${r2(cx + 5)} ${r2(top + 2.6)} l5 -4 v8z"/><circle cx="${r2(cx + 5)}" cy="${r2(top + 2.6)}" r="1.6" fill="#fff" opacity="0.7"/></g>`
    + `<g class="acc-glasses" fill="none" stroke="#1c1925" stroke-width="1.2"><circle cx="${r2(cx - 5.4)}" cy="${r2(ey)}" r="4.4"/><circle cx="${r2(cx + 5.4)}" cy="${r2(ey)}" r="4.4"/><path d="M${r2(cx - 1)} ${r2(ey - 0.3)} Q${r2(cx)} ${r2(ey - 1.4)} ${r2(cx + 1)} ${r2(ey - 0.3)}"/></g>`
    + `<g class="acc-phones"><path d="M${r2(l + 2.4)} ${r2(top + h * 0.5)} C${r2(l + 2.4)} ${r2(top - 3.4)} ${r2(r - 2.4)} ${r2(top - 3.4)} ${r2(r - 2.4)} ${r2(top + h * 0.5)}" stroke="#2a2e38" stroke-width="2.6" fill="none"/>`
    + `<ellipse cx="${r2(l + 1.8)}" cy="${r2(top + h * 0.52)}" rx="2.8" ry="4.2" fill="#353a47"/><ellipse cx="${r2(r - 1.8)}" cy="${r2(top + h * 0.52)}" rx="2.8" ry="4.2" fill="#353a47"/>`
    + `<ellipse class="b-tuft" cx="${r2(l + 1.4)}" cy="${r2(top + h * 0.52)}" rx="1.2" ry="2.4"/><ellipse class="b-tuft" cx="${r2(r - 1.4)}" cy="${r2(top + h * 0.52)}" rx="1.2" ry="2.4"/></g>`;
}

function frame(col, row, s) {
  const cx = 24 + (s.dx || 0), base = FOOT + (s.dy || 0);
  const { w, h } = s;
  const top = base - h;
  const ey = base - h * (s.eyeAt || 0.52);
  const o = [];
  o.push(`<ellipse cx="24" cy="${FOOT + 0.6}" rx="${r2(w * 0.46 * (s.shadow || 1))}" ry="${r2(3.3 * (s.shadow || 1))}" fill="#000" opacity="0.32"/>`);
  if (s.feet) {
    for (const [fx, fy] of s.feet) o.push(nub(cx + fx, FOOT - 1 + fy, 3.8, 2.3));
  }
  const body = blobPath(cx, base, w, h);
  o.push(`<path class="b-body" d="${body}"/>`, `<path d="${body}" fill="url(#b-shade)"/>`);
  o.push(`<ellipse cx="${r2(cx - w * 0.2)}" cy="${r2(top + h * 0.2)}" rx="${r2(w * 0.13)}" ry="${r2(h * 0.08)}" fill="#fff" opacity="0.5" transform="rotate(-24 ${r2(cx - w * 0.2)} ${r2(top + h * 0.2)})"/>`);
  if (s.screenLight) o.push(`<ellipse cx="${r2(cx)}" cy="${r2(base - 13.5)}" rx="13" ry="5" fill="#8fdcff" opacity="0.3"/>`);
  o.push(`<g class="b-sub"><rect x="${r2(cx + 3.5)}" y="${r2(base - h * 0.4)}" width="5" height="6.2" rx="1" fill="#fff"/><rect x="${r2(cx + 3.5)}" y="${r2(base - h * 0.4)}" width="5" height="1.8" rx="0.6" fill="#4f8ff7"/></g>`);
  o.push(eyes(cx - 0.8, ey, s.eyes), mouth(cx - 0.8, ey + 5.2, s.mouth));
  o.push(accessories(cx, top, ey, w, h));
  if (s.arms === 'side') {
    o.push(nub(cx - w / 2 + 0.6, base - h * 0.32 + (s.armDy || 0), 2.6, 3.6, 18), nub(cx + w / 2 - 0.6, base - h * 0.32 - (s.armDy || 0), 2.6, 3.6, -18));
  } else if (s.arms === 'up') {
    o.push(nub(cx - w / 2 - 0.5, top + 4, 2.7, 4.8, -26), nub(cx + w / 2 + 0.5, top + 4, 2.7, 4.8, 26));
  } else if (s.arms === 'front') {
    o.push(nub(cx - 6, base - 2.6, 3, 2.4), nub(cx + 6, base - 2.6, 3, 2.4));
  } else if (s.arms === 'low') {
    o.push(nub(cx - w / 2 + 1.5, base - 4, 2.6, 3.2, 30), nub(cx + w / 2 - 1.5, base - 4, 2.6, 3.2, -30));
  }
  if (s.laptop) {
    o.push(`<path d="M${cx - 11} ${base - 0.5} L${cx + 11} ${base - 0.5} L${cx + 10} ${base - 13} L${cx - 10} ${base - 13}Z" fill="#c9cfd9"/>`
      + `<path d="M${cx - 11} ${base - 0.5} L${cx + 11} ${base - 0.5} L${cx + 10.8} ${base - 2.2} L${cx - 10.8} ${base - 2.2}Z" fill="#98a1ae"/>`
      + `<circle cx="${cx}" cy="${base - 7}" r="1.7" fill="#f2fbff" opacity="0.9"/>`);
    const [lh, rh] = s.hands || [0, 0];
    o.push(nub(cx - 9.5, base - 13.4 + lh, 2.9, 2.3), nub(cx + 9.5, base - 13.4 + rh, 2.9, 2.3));
  }
  if (s.mug) {
    const mx = cx + 7.5, my = base - 13;
    o.push(`<rect x="${mx}" y="${my}" width="6.5" height="7.5" rx="1.2" fill="#f5f3ef" stroke="#c9c4ba" stroke-width="0.6"/><path d="M${mx + 6.5} ${my + 1.6} q3 0.6 0 4" stroke="#f5f3ef" stroke-width="1.3" fill="none"/><ellipse cx="${mx + 3.25}" cy="${my + 0.6}" rx="3" ry="0.9" fill="#7a4a2b"/>`);
    o.push(nub(mx + 0.4, my + 4.6, 2.8, 2.4), nub(cx - w / 2 + 1.5, base - 5, 2.6, 3.2, 30));
  }
  if (s.bubble) o.push(`<circle cx="${r2(cx + 2.4)}" cy="${r2(ey + 8.2)}" r="2.3" fill="#c8ecff" opacity="0.75" stroke="#fff" stroke-width="0.5"/>`);
  return `<g transform="translate(${col * CW} ${row * CH})">${o.join('')}</g>`;
}

const STAND_FEET = [[-5, 0], [5, 0]];
const sheet = [
  frame(0, 0, { w: 34, h: 29, eyes: 'down', mouth: 'flat', laptop: true, screenLight: true, hands: [0, 0], eyeAt: 0.56 }),
  frame(1, 0, { w: 34, h: 29, eyes: 'down', mouth: 'flat', laptop: true, screenLight: true, hands: [-2.2, 0], eyeAt: 0.56 }),
  frame(2, 0, { w: 34.8, h: 28.3, eyes: 'down', mouth: 'flat', laptop: true, screenLight: true, hands: [0, 0], eyeAt: 0.56 }),
  frame(3, 0, { w: 34, h: 29, eyes: 'down', mouth: 'flat', laptop: true, screenLight: true, hands: [0, -2.2], eyeAt: 0.56 }),
  frame(0, 1, { w: 30, h: 33, eyes: 'open', mouth: 'smile', arms: 'side', feet: STAND_FEET }),
  frame(1, 1, { w: 33, h: 30, eyes: 'open', mouth: 'smile', arms: 'side', armDy: 1.2, feet: [[-7, 0], [6, -1.2]] }),
  frame(2, 1, { w: 28.6, h: 35, dy: -3, shadow: 0.8, eyes: 'open', mouth: 'smile', arms: 'side', armDy: -1, feet: [[-4, -2.2], [4, -2.2]] }),
  frame(3, 1, { w: 31, h: 32, eyes: 'open', mouth: 'smile', arms: 'side', armDy: -1.2, feet: [[-6, -1.2], [7, 0]] }),
  frame(0, 2, { w: 30, h: 34, eyes: 'happy', mouth: 'open', arms: 'up' }),
  frame(1, 2, { w: 34, h: 28.5, eyes: 'relaxed', mouth: 'smile', mug: true }),
  frame(2, 2, { w: 36, h: 25.5, eyes: 'closed', mouth: 'o', arms: 'low', bubble: true, dx: -0.5 }),
  frame(3, 2, { w: 39, h: 22, eyes: 'worry', mouth: 'wavy', arms: 'front', eyeAt: 0.55 }),
];

// 효과 아이콘(16×16): 땀방울, 별, Z, 김, 물음표, 노트북, 완료
const FX = {
  drop: `<path d="M8 1.2C8 1.2 2.8 7.4 2.8 10.6a5.2 5.2 0 0 0 10.4 0C13.2 7.4 8 1.2 8 1.2Z" fill="url(#fx-drop-g)" stroke="#1f6bb0" stroke-width="0.7"/><ellipse cx="6.2" cy="10.2" rx="1.2" ry="2" fill="#fff" opacity="0.85"/>`,
  star: `<path d="M8 0.8l2.1 4.6 5 .5-3.8 3.4 1.1 4.9L8 11.7l-4.4 2.5 1.1-4.9L.9 5.9l5-.5Z" fill="#ffd23f" stroke="#d9971a" stroke-width="0.7" stroke-linejoin="round"/><path d="M6.4 5.6l1.6-3 .8 2Z" fill="#fff6c4"/>`,
  zed: `<path d="M3.4 3.4H12.6L3.4 12.6H12.6" fill="none" stroke="#eaf0ff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  steam: `<path d="M8 15C4.6 12.2 11.4 10.4 8 7.4S11.4 2.6 8 .8" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" opacity="0.85"/>`,
  ask: `<circle cx="8" cy="8" r="7.3" fill="#ff5c93"/><path d="M5.7 6C5.7 3.4 10.3 3.4 10.3 6 10.3 7.8 8 7.9 8 9.9" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/><circle cx="8" cy="12.4" r="1.2" fill="#fff"/>`,
  type: `<rect x="2.5" y="3" width="11" height="7.4" rx="1" fill="#8fd3ff" stroke="#d7dde8" stroke-width="1.2"/><path d="M1 11.6H15L13.8 13.4H2.2Z" fill="#d7dde8"/>`,
  check: `<circle cx="8" cy="8" r="7.3" fill="#2fd27a"/><path d="M4.6 8.3 7 10.6 11.5 5.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
};

const staffSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CW * 4} ${CH * 3}" width="${CW * 4 * 2}" height="${CH * 3 * 2}">
<title>직원 스프라이트 시트 4×3</title>
<style>
.b-body{fill:var(--body,#5cc66d)}.b-tuft{fill:var(--tuft,#2b2f3a)}.b-ink{stroke:var(--ink,#1c1925)}.b-inkf{fill:var(--ink,#1c1925)}
.acc-sprout{display:var(--acc-sprout,none)}.acc-curl{display:var(--acc-curl,none);stroke:var(--tuft,#2b2f3a)}
.acc-spikes{display:var(--acc-spikes,none);fill:var(--tuft,#2b2f3a)}.acc-bow{display:var(--acc-bow,none)}
.acc-glasses{display:var(--acc-glasses,none)}.acc-phones{display:var(--acc-phones,none)}.b-sub{display:var(--sub,none)}
</style>
<defs>
<radialGradient id="b-shade" cx="0.36" cy="0.3" r="0.82"><stop offset="0" stop-color="#fff" stop-opacity="0.26"/><stop offset="0.45" stop-color="#fff" stop-opacity="0"/><stop offset="0.8" stop-color="#000" stop-opacity="0.1"/><stop offset="1" stop-color="#000" stop-opacity="0.28"/></radialGradient>
<linearGradient id="fx-drop-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d4efff"/><stop offset="1" stop-color="#3d9bf0"/></linearGradient>
<linearGradient id="el-door" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7d6649"/><stop offset="0.5" stop-color="#a88a62"/><stop offset="1" stop-color="#6e5a40"/></linearGradient>
<g id="staff">${sheet.join('')}</g>
${Object.entries(FX).map(([id, body]) => `<symbol id="fx-${id}" viewBox="0 0 16 16">${body}</symbol>`).join('\n')}
</defs>
<use href="#staff" style="--acc-sprout:inline;--acc-glasses:inline"/>
</svg>
`;
writeFileSync(join(OUT, 'staff.svg'), staffSvg);

// ───────────────────────── layout.json ─────────────────────────
const E = iso(0.9, EL_MID);                 // 엘리베이터에서 한 걸음 나온 곳
const DOOR_IN = iso(0.12, EL_MID);          // 문 안쪽(여기서 나타나고 사라진다)

function deskPath(d) {
  const lane = POD_LANE[d.pod];
  if (d.pod === 2) return [iso(d.sx, WALK_GY), iso(d.sx, lane)];
  return [iso(AISLE_GX, WALK_GY), iso(AISLE_GX, lane), iso(d.sx, lane)];
}

// 맨 위층 질문 줄: 대표실 문 앞에서 대기 공간을 따라 내려오다 복도로 꺾인다.
// 오가는 사람은 줄 '뒤'의 길(gx 10.05, gy 10.0)로 다녀서 줄 선 사람에게 가려진다.
// minimal: 대표실 줄 9칸(넘치면 '+N명 더 기다림') — 대기 질문이 9건을 자주 넘으면 복도 쪽으로 줄을 더 잇기
const Q_GRID = [0, 1, 2, 3, 4, 5].map(k => [DOOR_MID, 4.4 + k * 0.95]).concat([[9.75, 10.6], [8.8, 10.6], [7.85, 10.6]]);
const Q_LANE_X = 10.05, Q_LANE_Y = 10.0, DOOR_OUT = [DOOR_MID, 4.1];
const queueSlots = Q_GRID.map(g => iso(...g));
const queueEntry = Q_GRID.map(([gx, gy], k) => (k < 6
  ? [iso(1.5, Q_LANE_Y), iso(Q_LANE_X, Q_LANE_Y), iso(Q_LANE_X, gy), iso(gx, gy)]
  : [iso(1.5, Q_LANE_Y), iso(gx, Q_LANE_Y), iso(gx, gy)]));
const queueExit = Q_GRID.map(([gx, gy], k) => (k < 6
  ? [iso(Q_LANE_X, gy), iso(Q_LANE_X, DOOR_OUT[1]), iso(...DOOR_OUT), iso(DOOR_MID, RM.y1)]
  : [iso(gx, Q_LANE_Y), iso(Q_LANE_X, Q_LANE_Y), iso(Q_LANE_X, DOOR_OUT[1]), iso(...DOOR_OUT), iso(DOOR_MID, RM.y1)]));

// 소등 구역: 바닥 사각형을 위로 세운 육각형(벽 높이까지). 뒤 구역부터 차례로 꺼지므로 겹쳐도 된다.
function prism(gx0, gy0, gx1, gy1, h) {
  return [iso(gx0, gy1), iso(gx1, gy1), iso(gx1, gy0), up(iso(gx1, gy0), h), up(iso(gx0, gy0), h), up(iso(gx0, gy1), h)];
}
const officeClip = [iso(-0.25, N), up(iso(-0.25, N), WALL), up(iso(-0.25, -0.25), WALL), up(iso(N, -0.25), WALL), iso(N, -0.25), R, B, L];

const layout = {
  stage: { w: STAGE_W, h: STAGE_H },
  sprite: { cellW: CW, cellH: CH, foot: FOOT },
  desks: desks.map(d => {
    const path = deskPath(d);
    return { id: d.id, room: d.room, g: [d.sx, d.sy], x: iso(d.sx, d.sy)[0], y: iso(d.sx, d.sy)[1], lane: path[path.length - 1], path };
  }),
  seatOrder: SEAT_ORDER,
  elevator: {
    exit: E,
    inside: DOOR_IN,
    opening: wallQuad(onLeft, EL_A, EL_B, 0, EL_H),
    leafL: wallQuad(onLeft, EL_A, EL_MID, 0, EL_H),
    leafR: wallQuad(onLeft, EL_MID, EL_B, 0, EL_H),
    slideL: [r1((EL_MID - EL_A) * HX), r1(-(EL_MID - EL_A) * HY)],
    slideR: [r1(-(EL_B - EL_MID) * HX), r1((EL_B - EL_MID) * HY)],
    indicator: onLeft(EL_MID, EL_H + 16.5),
  },
  queue: { slots: queueSlots, entry: queueEntry, exit: queueExit, door: iso(DOOR_MID, RM.y1), doorOut: iso(...DOOR_OUT) },
  roomSign: onGY(RM.y1)(DOOR_MID, GLASS - 12),
  overflowSign: iso(3.0, 11.75),
  officeClip,
  zones: [
    { id: 'pod1', polys: [prism(-0.25, -0.25, POD_FLOOR_X1, POD_BACK[1], WALL)] },
    { id: 'pod2', polys: [prism(-0.25, POD_BACK[1], POD_FLOOR_X1, POD_BACK[2], WALL)] },
    { id: 'pod3', polys: [prism(-0.25, POD_BACK[2], POD_FLOOR_X1, HALL_GY, WALL)] },
    { id: 'room', polys: [prism(RM.x0 - 0.02, -0.25, N, RM.y1, WALL)] },
    { id: 'hall', polys: [prism(POD_FLOOR_X1, -0.25, RM.x0, HALL_GY, WALL), prism(RM.x0, RM.y1, N, HALL_GY, 70), prism(-0.25, HALL_GY, N, N, WALL)] },
  ],
  slabBand: { y: 592, h: 48 },
};
writeFileSync(join(OUT, 'layout.json'), JSON.stringify(layout, null, 2));

// ───────────────────────── 검사: 가구 뒤로 지나가거나 카드끼리 겹치지 않는지 ─────────────────────────
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
function hits(poly, [x0, y0, x1, y1]) {
  const rect = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const axes = [[1, 0], [0, 1]];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    axes.push([-(b[1] - a[1]), b[0] - a[0]]);
  }
  for (const [ax, ay] of axes) {
    const proj = list => list.map(([x, y]) => x * ax + y * ay);
    const pa = proj(poly), pb = proj(rect);
    if (Math.max(...pa) <= Math.min(...pb) + 0.5 || Math.max(...pb) <= Math.min(...pa) + 0.5) return false;
  }
  return true;
}
const BODY = ([x, y]) => [x - 19, y - 46, x + 19, y - 2];
const toGrid = ([x, y]) => { const u = (x - OX) / HX, v = (y - OY) / HY; return [(u + v) / 2, (v - u) / 2]; };
const problems = [];
function checkPoint(label, p) {
  const [gx, gy] = toGrid(p);
  for (const b of blockers) {
    const [, , x1, y1] = b.foot;
    if (gx >= x1 - 0.01 || gy >= y1 - 0.01) continue;        // 가구보다 앞에 있으면 겹쳐도 된다
    if (hits(b.hull, BODY(p))) { problems.push(`${label}: '${b.id}' 뒤로 겹침 (${p.map(Math.round).join(',')})`); return; }
  }
}
function checkPath(label, list) {
  for (let i = 0; i < list.length - 1; i++) {
    const [a, b] = [list[i], list[i + 1]];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    for (let s = 0; s <= n; s++) checkPoint(label, [a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n]);
  }
}
for (const d of layout.desks) {
  checkPoint(`자리 ${d.id}`, [d.x, d.y]);
  checkPath(`자리 ${d.id} 동선`, [DOOR_IN, E, ...d.path, [d.x, d.y]]);
}
queueSlots.forEach((s, k) => {
  checkPoint(`줄 ${k + 1}칸`, s);
  checkPath(`줄 ${k + 1}칸 들어오기`, [DOOR_IN, E, ...queueEntry[k]]);
  checkPath(`줄 ${k + 1}칸 나가기`, [s, ...queueExit[k].slice(0, -1)]);
});
// 상태 카드(머리 위 약 112×30, 아래 끝이 발에서 42px 위)끼리
const CARD = ([x, y]) => [x - 56, y - 42 - 30, x + 56, y - 42];
const cardOverlap = [];
for (let i = 0; i < layout.desks.length; i++) {
  for (let j = i + 1; j < layout.desks.length; j++) {
    const a = CARD([layout.desks[i].x, layout.desks[i].y]), b = CARD([layout.desks[j].x, layout.desks[j].y]);
    const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    if (ox > 0 && oy > 0) cardOverlap.push(`${layout.desks[i].id}↔${layout.desks[j].id} ${Math.round(ox)}×${Math.round(oy)}`);
  }
}

console.log(`office.svg ${(officeSvg.length / 1024).toFixed(1)}KB · staff.svg ${(staffSvg.length / 1024).toFixed(1)}KB · layout.json 좌석 ${desks.length}개, 줄 칸 ${queueSlots.length}개`);
if (cardOverlap.length) console.log(`카드 겹침 ${cardOverlap.length}곳: ${cardOverlap.join(', ')}`);
if (problems.length) {
  console.error(`가림 규칙 위반 ${problems.length}건:\n  ${[...new Set(problems)].join('\n  ')}`);
  process.exitCode = 1;
}
