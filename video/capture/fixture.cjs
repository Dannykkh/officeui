// 녹화용 고정 상태 자료. 화면이 1초마다 읽는 /state.json을 촬영 스크립트가 이 함수의 결과로 바꿔 끼운다.
// 인물·맡은 일·질문은 sim/demo.mjs 시연 명단에서 가져왔고(q6·q2 질문 문구만 촬영용으로 추가),
// 사건 시각은 demo-steps.json의 층 이동 시각(음악 2마디 간격)에 맞춰 각 층에 머무는 동안 그 층의 대표 장면이 일어나게 정했다.
// 화면은 1초마다(T가 정수일 때) 자료를 읽으므로 사건은 그 다음 정수 초에 반영된다.
// T = 녹화 시작(로비 화면)부터 흐른 초. 음수는 화면이 자리 잡는 예비 구간이며 그동안에도 updatedAt은 계속 바뀐다.

const BASE = Date.parse('2026-10-21T17:40:00+09:00'); // 화면 오른쪽 위 시계가 보여 줄 시각(생산자 시계 1배속)
const MIN = 60000;
const ago = m => new Date(BASE - m * MIN).toISOString();

const FLOORS = [
  { id: 'pay', name: '결제 개편' },
  { id: 'docs', name: '문서 정리' },
  { id: 'data', name: '데이터 이관' },
];

// 시작할 때 이미 자리에 있는 사람(첫 화면은 가짜 출근 없이 앉은 채로 나타난다)
const ROSTER = [
  { id: 's1', name: '결제 API', floor: 'pay', status: 'working', since: ago(12), task: '환불 API 예외 처리' },
  { id: 's2', name: '환불 테스트', floor: 'pay', status: 'working', since: ago(45), task: '환불 시나리오 통합 테스트' },
  { id: 'w2', name: '코드 검색', floor: 'pay', parent: 's1', status: 'done', since: ago(1), task: '결제 모듈 호출부 찾기' },
  { id: 's3', name: 'README', floor: 'docs', status: 'working', since: ago(6), task: '설치 안내 다듬기' },
  { id: 's4', name: 'API 문서', floor: 'docs', status: 'idle', since: ago(14), task: '엔드포인트 표 갱신' },
  { id: 'w3', name: '표 정리', floor: 'docs', parent: 's4', status: 'done', since: ago(0.5), task: '응답 코드 표 정렬' },
  { id: 's5', name: '이관 스크립트', floor: 'data', status: 'stuck', since: ago(20), task: '구 DB 날짜 형식 변환' },
  { id: 's6', name: '스키마 검토', floor: 'data', status: 'idle', since: ago(2), task: '인덱스 후보 정리' },
  { id: 's7', name: '배포 점검', floor: 'data', status: 'idle', since: ago(12), task: '배포 체크리스트 확인' },
];

const QUESTIONS = [
  { id: 'q7', session: 's7', askedAt: ago(12), text: '운영 DB 백업을 지금 받아도 될까요?' },
  { id: 'q1', session: 's1', askedAt: ago(5), text: '실패한 결제 재시도는 3회로 할까요?' },
  { id: 'q6', session: 's6', askedAt: ago(2), text: '인덱스를 지금 추가해도 될까요?' },
];

// [T초, 설명, 변경]
const EVENTS = [
  [2.4, '1F 로비: 하위 작업자 테스트 보조 출근', s => add(s, { id: 'w1', name: '테스트 보조', floor: 'pay', parent: 's1', status: 'working', task: '환불 경계값 테스트 작성' })],
  [7.5, '2F: 코드 검색 결과 보고 후 퇴근', s => remove(s, 'w2')],
  [12.6, '3F: README → 대표실에 질문', s => ask(s, 'q3', 's3', 'README 설치 절차를 Windows 기준으로 바꿀까요?')],
  [18.2, '4F: 스키마 검토 질문 답변 → 복귀', s => { answer(s, 'q6'); set(s, 's6', { status: 'working', task: '인덱스 추가 적용' }); }],
  [22.6, '5F: 환불 테스트 → 대표실에 질문', s => ask(s, 'q2', 's2', '환불 시나리오를 몇 개까지 넣을까요?')],
  [24.6, '5F: 배포 점검 질문 답변 → 대표실로', s => { answer(s, 'q7'); set(s, 's7', { status: 'working', task: '백업 후 배포 점검' }); }],
  [26.6, '하루 마감 → 소등', s => { s.day = 'closed'; }],
];

function add(st, sess) { st.sessions.push({ parent: null, since: new Date(st.now).toISOString(), ...sess }); }
function remove(st, id) {
  st.sessions = st.sessions.filter(x => x.id !== id);
  st.questions = st.questions.filter(q => q.session !== id);
}
function set(st, id, patch) {
  const x = st.sessions.find(s => s.id === id);
  if (!x) return;
  if (patch.status && patch.status !== x.status) x.since = new Date(st.now).toISOString();
  Object.assign(x, patch);
}
function ask(st, id, session, text) { st.questions.push({ id, session, askedAt: new Date(st.now).toISOString(), text }); }
function answer(st, id) { st.questions = st.questions.filter(q => q.id !== id); }

function snapshotAt(T) {
  const st = {
    now: BASE + T * 1000,
    day: 'open',
    sessions: ROSTER.map(r => ({ parent: null, ...r })),
    questions: QUESTIONS.map(q => ({ ...q })),
  };
  for (const [at, , fn] of EVENTS) if (at <= T) fn(st);
  return {
    version: 1,
    updatedAt: new Date(st.now).toISOString(),
    producer: { name: 'video-fixture', speed: 1 },
    day: { status: st.day },
    floors: FLOORS,
    sessions: st.sessions,
    questions: st.questions,
  };
}

module.exports = { snapshotAt, EVENTS: EVENTS.map(([at, label]) => ({ at, label })), BASE };
