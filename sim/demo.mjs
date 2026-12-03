// 시연용 상태 생산자. 실제 생산자와 같은 JSON 계약을 따르며, 생산자 시계를 10배속으로 돌린다.
// 화면은 경과 시간을 updatedAt 기준으로 계산하므로 40분 땀·질문 대기 쪼그림이 몇 초 만에 보인다.
// 첫 하루는 '이미 출근해 있는' 상태로 시작하고(첫 화면에 가짜 출근 없음), 다음 날부터는 엘리베이터로 출근한다.

const SPEED = 10;          // 생산자 시계 배속
const CYCLE = 150;         // 하루 길이(실제 초)
const STALL_AT = 95;       // --stall: 이 시점부터
const STALL_LEN = 11;      // 이만큼 갱신을 멈춘다

const MIN = 60000;

const FLOORS = [
  { id: 'pay', name: '결제 개편' },
  { id: 'docs', name: '문서 정리' },
  { id: 'data', name: '데이터 이관' },
];

// 출근 명단: since는 '출근 시점 기준 몇 분 전부터 그 상태였나'
const ROSTER = [
  { id: 's1', name: '결제 API', floor: 'pay', status: 'working', ago: 12, task: '환불 API 예외 처리' },
  { id: 's2', name: '환불 테스트', floor: 'pay', status: 'working', ago: 39, task: '환불 시나리오 통합 테스트' },
  { id: 's3', name: 'README', floor: 'docs', status: 'idle', ago: 2, task: '설치 안내 다듬기' },
  { id: 's4', name: 'API 문서', floor: 'docs', status: 'done', ago: 1, task: '엔드포인트 표 갱신' },
  { id: 's5', name: '이관 스크립트', floor: 'data', status: 'stuck', ago: 20, task: '구 DB 날짜 형식 변환' },
  { id: 's6', name: '스키마 검토', floor: 'data', status: 'idle', ago: 9.4, task: '인덱스 후보 정리' },
  { id: 's7', name: '배포 점검', floor: 'data', status: 'idle', ago: 12, task: '배포 체크리스트 확인' },
];
const MORNING_QUESTIONS = [
  { id: 'q7', session: 's7', ago: 9.5, text: '운영 DB 백업을 지금 받아도 될까요?' },
];

// 하루 일정: [실제 초, 설명, 변경 함수]
const EVENTS = [
  [4, '하위 작업자 출근: 테스트 보조', s => add(s, { id: 'w1', name: '테스트 보조', floor: 'pay', parent: 's1', status: 'working', task: '환불 경계값 테스트 작성' })],
  [7, '하위 작업자 출근: 코드 검색', s => add(s, { id: 'w2', name: '코드 검색', floor: 'pay', parent: 's1', status: 'working', task: '결제 모듈 호출부 찾기' })],
  [12, 'README → 대표에게 질문', s => ask(s, 'q3', 's3', 'README 설치 절차를 Windows 기준으로 바꿀까요?')],
  [20, 'API 문서 → 대기', s => set(s, 's4', { status: 'idle' })],
  [26, '코드 검색 → 결과 보고', s => set(s, 'w2', { status: 'done' })],
  [31, '코드 검색 퇴근', s => remove(s, 'w2')],
  [36, '배포 점검 질문 답변됨 → 작업', s => { answer(s, 'q7'); set(s, 's7', { status: 'working', task: '백업 후 배포 점검' }); }],
  [42, '이관 스크립트 막힘 해소', s => set(s, 's5', { status: 'working' })],
  [48, '환불 테스트 → 결과 보고', s => set(s, 's2', { status: 'done' })],
  [55, '환불 테스트 → 대기', s => set(s, 's2', { status: 'idle' })],
  [60, '결제 API → 대표에게 질문', s => ask(s, 'q1', 's1', '실패한 결제 재시도는 3회로 할까요?')],
  [64, '하위 작업자 출근: 표 정리', s => add(s, { id: 'w3', name: '표 정리', floor: 'docs', parent: 's4', status: 'working', task: '응답 코드 표 정렬' })],
  [68, '테스트 보조 → 결과 보고', s => set(s, 'w1', { status: 'done' })],
  [72, '테스트 보조 퇴근', s => remove(s, 'w1')],
  [75, 'README 질문 답변됨 → 작업', s => { answer(s, 'q3'); set(s, 's3', { status: 'working', task: 'Windows 설치 절차 작성' }); }],
  [82, '표 정리 → 결과 보고', s => set(s, 'w3', { status: 'done' })],
  [86, '표 정리 퇴근', s => remove(s, 'w3')],
  [90, '결제 API 질문 답변됨 → 작업', s => { answer(s, 'q1'); set(s, 's1', { status: 'working', task: '재시도 3회 적용' }); }],
  [107, '저녁: 결과 보고', s => { set(s, 's5', { status: 'done' }); set(s, 's7', { status: 'done' }); set(s, 's3', { status: 'done' }); }],
  [111, '스키마 검토 퇴근', s => remove(s, 's6')],
  [113, 'API 문서 퇴근', s => remove(s, 's4')],
  [115, '환불 테스트 퇴근', s => remove(s, 's2')],
  [117, '이관 스크립트 퇴근', s => remove(s, 's5')],
  [119, '배포 점검 퇴근', s => remove(s, 's7')],
  [121, 'README 퇴근', s => remove(s, 's3')],
  [123, '결제 API 퇴근', s => remove(s, 's1')],
  [127, '하루 마감 → 소등', s => { s.day = 'closed'; }],
];

function add(state, sess) {
  state.sessions.set(sess.id, { parent: null, ...sess, since: state.now });
}
function set(state, id, patch) {
  const s = state.sessions.get(id);
  if (!s) return;
  if (patch.status && patch.status !== s.status) s.since = state.now;
  Object.assign(s, patch);
}
function remove(state, id) {
  state.sessions.delete(id);
  state.questions = state.questions.filter(q => q.session !== id);
}
function ask(state, qid, session, text) {
  if (!state.sessions.has(session)) return;
  state.questions.push({ id: qid, session, askedAt: state.now, text });
}
function answer(state, qid) {
  state.questions = state.questions.filter(q => q.id !== qid);
}

export function createDemo({ stall = false, log = () => {} } = {}) {
  const realStart = Date.now();
  const vStart = realStart;
  let cycle = -1;
  let state = null;
  let applied = 0;
  let frozen = null;

  const vnow = realNow => vStart + (realNow - realStart) * SPEED;

  function newDay(cycleIndex, now) {
    const st = { now, day: 'open', sessions: new Map(), questions: [], pending: [] };
    const arriveLater = cycleIndex > 0;
    ROSTER.forEach((r, i) => {
      const sess = { id: r.id, name: r.name, floor: r.floor, parent: null, status: r.status, task: r.task };
      if (arriveLater) {
        // 다음 날부터는 한 명씩 출근한다 (출근 시점 기준으로 since를 계산)
        st.pending.push({ at: 1 + i * 1.6, sess, ago: r.ago });
      } else {
        st.sessions.set(r.id, { ...sess, since: now - r.ago * MIN });
      }
    });
    for (const q of MORNING_QUESTIONS) {
      if (arriveLater) st.pending.push({ at: 1 + ROSTER.length * 1.6 + 1, question: q });
      else st.questions.push({ id: q.id, session: q.session, askedAt: now - q.ago * MIN, text: q.text });
    }
    return st;
  }

  function toJSON(st) {
    return {
      version: 1,
      updatedAt: new Date(st.now).toISOString(),
      producer: { name: 'demo', speed: SPEED },
      day: { status: st.day },
      floors: FLOORS,
      sessions: [...st.sessions.values()].map(s => ({
        id: s.id, name: s.name, floor: s.floor, parent: s.parent ?? null,
        status: s.status, since: new Date(s.since).toISOString(), task: s.task,
      })),
      questions: st.questions.map(q => ({ id: q.id, session: q.session, askedAt: new Date(q.askedAt).toISOString(), text: q.text })),
    };
  }

  return {
    snapshot() {
      const realNow = Date.now();
      const elapsed = (realNow - realStart) / 1000;
      const c = Math.floor(elapsed / CYCLE);
      const t = elapsed - c * CYCLE;

      if (stall && t >= STALL_AT && t < STALL_AT + STALL_LEN) {
        if (!frozen) {
          log(`갱신 멈춤 ${STALL_LEN}초 (화면은 5초 뒤 '확인 중'이어야 함)`);
          frozen = state ? toJSON(state) : null;
        }
        if (frozen) return frozen;
      } else if (frozen) {
        frozen = null;
        log('갱신 재개');
      }

      if (c !== cycle) {
        cycle = c;
        applied = 0;
        state = newDay(c, vnow(realNow));
        log(c === 0 ? '첫 하루 시작 (이미 출근한 상태)' : `${c + 1}일째 아침 — 순서대로 출근`);
      }
      state.now = vnow(realNow);

      state.pending = state.pending.filter(p => {
        if (p.at > t) return true;
        if (p.sess) state.sessions.set(p.sess.id, { ...p.sess, since: state.now - p.ago * MIN });
        if (p.question && state.sessions.has(p.question.session)) {
          state.questions.push({ id: p.question.id, session: p.question.session, askedAt: state.now - p.question.ago * MIN, text: p.question.text });
        }
        return false;
      });
      while (applied < EVENTS.length && EVENTS[applied][0] <= t) {
        const [, label, fn] = EVENTS[applied];
        fn(state);
        log(label);
        applied++;
      }
      return toJSON(state);
    },
  };
}
