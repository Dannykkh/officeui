// 판정 규칙 회귀 시험: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeState, deskPose, queuePose, createFreshness, formatMinutes, LONG_TASK_MIN, DOZE_AFTER_MIN, QUEUE_SWEAT_MIN, QUEUE_SQUAT_MIN, STALE_MS } from '../js/model.js';

const MIN = 60000;
const NOW = Date.parse('2026-10-21T10:00:00Z');
const at = min => new Date(NOW - min * MIN).toISOString();
const sess = (status, minAgo) => ({ id: 'x', name: 'x', status, since: NOW - minAgo * MIN });

test('작업 중: 40분 전까지는 타자, 40분부터 땀', () => {
  assert.deepEqual([deskPose(sess('working', LONG_TASK_MIN - 0.1), NOW).pose, deskPose(sess('working', LONG_TASK_MIN - 0.1), NOW).sweat], ['typing', 0]);
  const long = deskPose(sess('working', LONG_TASK_MIN), NOW);
  assert.equal(long.pose, 'typing');
  assert.equal(long.sweat, 1);
  assert.match(long.label, /오래 걸림/);
});

test('막힘은 시간과 관계없이 땀 2단계', () => {
  const p = deskPose(sess('stuck', 1), NOW);
  assert.equal(p.pose, 'typing');
  assert.equal(p.sweat, 2);
});

test('결과 보고는 만세, 대기는 커피였다가 10분부터 졸음', () => {
  assert.equal(deskPose(sess('done', 0), NOW).pose, 'cheer');
  assert.equal(deskPose(sess('idle', DOZE_AFTER_MIN - 0.1), NOW).pose, 'coffee');
  assert.equal(deskPose(sess('idle', DOZE_AFTER_MIN), NOW).pose, 'doze');
});

test('모르는 상태는 지어내지 않고 unknown으로 둔다', () => {
  const p = deskPose(sess('thinking', 3), NOW);
  assert.equal(p.pose, 'unknown');
  assert.match(p.label, /thinking/);
});

test('질문 줄: 3분부터 땀, 10분부터 쪼그려 앉기', () => {
  const q = min => queuePose({ askedAt: NOW - min * MIN }, NOW);
  assert.deepEqual([q(QUEUE_SWEAT_MIN - 0.1).pose, q(QUEUE_SWEAT_MIN - 0.1).sweat], ['stand', 0]);
  assert.deepEqual([q(QUEUE_SWEAT_MIN).pose, q(QUEUE_SWEAT_MIN).sweat], ['stand', 1]);
  assert.deepEqual([q(QUEUE_SQUAT_MIN).pose, q(QUEUE_SQUAT_MIN).sweat], ['squat', 2]);
  assert.equal(q(0.2).label, '방금 도착');
  assert.equal(q(14).short, '14분');
});

test('경과 시간은 생산자 시계 기준이라 자료가 멈추면 판정도 멈춘다', () => {
  const s = sess('working', 39);
  // 화면 시계가 한참 흘러도 같은 updatedAt이면 같은 판정
  assert.equal(deskPose(s, NOW).sweat, 0);
  assert.equal(deskPose(s, NOW).sweat, deskPose(s, NOW).sweat);
});

test('신선도: updatedAt이 바뀐 뒤 5초까지는 실시간, 넘으면 확인 중', () => {
  const f = createFreshness(STALE_MS);
  const wall = 1_000_000;
  f.observe(NOW, wall);                       // 첫 표본(생산자 시계와 화면 시계가 달라도 됨)
  f.observe(NOW + 1000, wall + 1000);         // 값이 바뀐 것을 화면이 본 시각 = wall+1000
  assert.equal(f.isStale(wall + 1000 + STALE_MS), false);
  assert.equal(f.isStale(wall + 1000 + STALE_MS + 1), true);
  f.observe(NOW + 1000, wall + 9000);         // 같은 값이 계속 오면 여전히 멈춤
  assert.equal(f.isStale(wall + 9000), true);
  f.observe(NOW + 2000, wall + 9500);         // 새 값이 오면 즉시 재개
  assert.equal(f.isStale(wall + 9500), false);
});

test('신선도: 처음 받은 자료가 이미 오래됐으면 처음부터 확인 중', () => {
  const f = createFreshness(STALE_MS);
  f.observe(NOW - 2 * MIN, NOW);
  assert.equal(f.isStale(NOW), true);
  assert.equal(Math.round(f.ageMs(NOW) / 1000), 120);
});

test('신선도: 읽기 실패는 바로 확인 중, 자료를 받기 전에도 확인 중', () => {
  const f = createFreshness(STALE_MS);
  assert.equal(f.isStale(NOW), true);
  f.observe(NOW, NOW);
  assert.equal(f.isStale(NOW), false);
  f.fail('HTTP 404', NOW);
  assert.equal(f.isStale(NOW), true);
  assert.equal(f.failReason, 'HTTP 404');
});

test('정규화: updatedAt이 없으면 거부, 하위 작업자는 상위의 층을 따른다, 선언 안 된 층도 만든다', () => {
  assert.throws(() => normalizeState({ sessions: [] }), /updatedAt/);
  const st = normalizeState({
    updatedAt: at(0),
    floors: [{ id: 'pay', name: '결제' }],
    sessions: [
      { id: 'p', name: '상위', floor: 'pay', status: 'working', since: at(5) },
      { id: 'c', name: '하위', parent: 'p', status: 'working', since: at(1) },
      { id: 'n', name: '새 층', floor: 'ops', status: 'idle', since: at(1) },
    ],
    questions: [
      { id: 'q2', session: 'p', askedAt: at(1), text: '나중' },
      { id: 'q1', session: 'n', askedAt: at(9), text: '먼저' },
      { id: 'q0', session: '없는세션', askedAt: at(20), text: '버림' },
    ],
  });
  assert.equal(st.sessions.get('c').floor, 'pay');
  assert.deepEqual(st.floors.map(f => f.id), ['pay', 'ops']);
  assert.deepEqual(st.questions.map(q => q.id), ['q1', 'q2']);
  assert.equal(st.day, 'open');
});

test('시간 표기', () => {
  assert.equal(formatMinutes(0.5), '방금');
  assert.equal(formatMinutes(45), '45분');
  assert.equal(formatMinutes(125), '2시간 5분');
});
