// 상태 JSON → 화면에 그릴 몸짓으로 바꾸는 순수 함수 모음.
// 모든 경과 시간은 생산자 시계(state.updatedAt) 기준이라, 자료가 멈추면 판정도 함께 멈춘다.

export const STALE_MS = 5000;          // 이보다 오래 updatedAt이 바뀌지 않으면 '확인 중'
export const LONG_TASK_MIN = 40;       // 작업이 이만큼 길어지면 땀
export const DOZE_AFTER_MIN = 10;      // 대기가 이만큼 길어지면 커피 → 졸음
export const QUEUE_SWEAT_MIN = 3;      // 질문 대기 땀 시작
export const QUEUE_SQUAT_MIN = 10;     // 질문 대기 쪼그려 앉기

const MIN = 60000;

export function parseTime(value) {
  if (value == null || value === '') return NaN;
  const ms = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ms) ? ms : NaN;
}

export function minutesBetween(fromMs, toMs) {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
  return Math.max(0, (toMs - fromMs) / MIN);
}

export function formatMinutes(min) {
  const m = Math.floor(min);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}시간 ${r}분` : `${h}시간`;
}

/**
 * 원본 JSON을 검증·정규화한다. 형식이 깨졌으면 throw — 호출 측은 직전 자료를 유지하고 '확인 중'으로 본다.
 */
export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('상태 JSON이 객체가 아닙니다');
  const updatedAt = parseTime(raw.updatedAt);
  if (!Number.isFinite(updatedAt)) throw new Error('updatedAt이 없거나 시각 형식이 아닙니다');

  const floors = (Array.isArray(raw.floors) ? raw.floors : [])
    .filter(f => f && f.id != null)
    .map(f => ({ id: String(f.id), name: String(f.name ?? f.id) }));
  const floorIds = new Set(floors.map(f => f.id));

  const sessions = new Map();
  for (const s of Array.isArray(raw.sessions) ? raw.sessions : []) {
    if (!s || s.id == null) continue;
    const id = String(s.id);
    let floor = s.floor != null ? String(s.floor) : null;
    if (floor && !floorIds.has(floor)) {
      // 선언되지 않은 묶음도 버리지 않고 층을 만들어 준다
      floors.push({ id: floor, name: floor });
      floorIds.add(floor);
    }
    sessions.set(id, {
      id,
      name: String(s.name ?? id),
      floor,
      parent: s.parent != null ? String(s.parent) : null,
      status: String(s.status ?? 'unknown'),
      since: parseTime(s.since),
      task: s.task != null ? String(s.task) : '',
    });
  }
  // 하위 작업자의 층이 비어 있으면 상위 세션의 층을 따른다
  for (const s of sessions.values()) {
    if (!s.floor && s.parent && sessions.has(s.parent)) s.floor = sessions.get(s.parent).floor;
  }

  const questions = (Array.isArray(raw.questions) ? raw.questions : [])
    .filter(q => q && q.session != null && sessions.has(String(q.session)))
    .map(q => ({
      id: String(q.id ?? q.session),
      session: String(q.session),
      askedAt: parseTime(q.askedAt),
      text: q.text != null ? String(q.text) : '',
    }))
    .sort((a, b) => (a.askedAt || 0) - (b.askedAt || 0));

  const dayStatus = raw.day && raw.day.status === 'closed' ? 'closed' : 'open';
  return { updatedAt, day: dayStatus, floors, sessions, questions };
}

/**
 * 자리에 있는 세션의 몸짓.
 * pose: typing | cheer | coffee | doze | unknown
 * sweat: 0 없음, 1 오래 걸림, 2 막힘
 */
export function deskPose(session, nowMs) {
  const min = minutesBetween(session.since, nowMs);
  switch (session.status) {
    case 'working':
      if (min >= LONG_TASK_MIN) {
        return { pose: 'typing', sweat: 1, label: `오래 걸림 · ${formatMinutes(min)}째`, tone: 'warn', minutes: min };
      }
      return { pose: 'typing', sweat: 0, label: `작업 중 · ${formatMinutes(min)}째`, tone: 'work', minutes: min };
    case 'stuck':
      return { pose: 'typing', sweat: 2, label: `막힘 · ${formatMinutes(min)}째`, tone: 'warn', minutes: min };
    case 'done':
      return { pose: 'cheer', sweat: 0, label: '결과 보고', tone: 'done', minutes: min };
    case 'idle':
      if (min >= DOZE_AFTER_MIN) {
        return { pose: 'doze', sweat: 0, label: `대기 · 졸음 (${formatMinutes(min)})`, tone: 'idle', minutes: min };
      }
      return { pose: 'coffee', sweat: 0, label: `대기 · 커피 (${formatMinutes(min)})`, tone: 'idle', minutes: min };
    default:
      return { pose: 'unknown', sweat: 0, label: `알 수 없는 상태(${session.status})`, tone: 'idle', minutes: min };
  }
}

/** 대표실 앞 줄에서의 몸짓: 오래 기다릴수록 땀 → 쪼그려 앉기 */
export function queuePose(question, nowMs) {
  const min = minutesBetween(question.askedAt, nowMs);
  const short = formatMinutes(min);
  if (min >= QUEUE_SQUAT_MIN) return { pose: 'squat', sweat: 2, minutes: min, short, label: `${short}째 대기` };
  if (min >= QUEUE_SWEAT_MIN) return { pose: 'stand', sweat: 1, minutes: min, short, label: `${short}째 대기` };
  return { pose: 'stand', sweat: 0, minutes: min, short, label: min < 1 ? '방금 도착' : `${short}째 대기` };
}

/**
 * 자료 신선도 추적. 생산자와 화면의 시계가 달라도 되도록
 * '화면이 updatedAt 값의 변화를 마지막으로 본 시각'으로 판정한다.
 */
export function createFreshness(staleMs = STALE_MS) {
  let lastValue = null;
  let lastChangeWall = -Infinity;
  let failing = false;
  let failReason = '';
  return {
    observe(updatedAtMs, wallNow) {
      failing = false;
      failReason = '';
      if (lastValue === null) {
        // 첫 표본: 이미 오래된 파일이면 처음부터 '확인 중'
        const age = wallNow - updatedAtMs;
        lastChangeWall = age <= staleMs ? wallNow - Math.max(0, age) : updatedAtMs;
      } else if (updatedAtMs !== lastValue) {
        lastChangeWall = wallNow;
      }
      lastValue = updatedAtMs;
    },
    fail(reason, _wallNow) {
      failing = true;
      failReason = reason || '';
    },
    isStale(wallNow) {
      return failing || lastValue === null || wallNow - lastChangeWall > staleMs;
    },
    /** 마지막으로 새 자료를 확인한 뒤 지난 시간(ms). 아직 한 번도 못 받았으면 Infinity */
    ageMs(wallNow) {
      return lastValue === null ? Infinity : Math.max(0, wallNow - lastChangeWall);
    },
    get failReason() { return failReason; },
    get hasData() { return lastValue !== null; },
  };
}

/** 문자열 → 안정적인 정수 해시 (사람마다 같은 머리색 유지용) */
export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
