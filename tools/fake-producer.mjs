// 파일 모드 시험용 생산자: 실제 세션 관리 프로그램 없이 state.json을 계약대로 써 본다.
//   node tools/fake-producer.mjs                 ./state.json 을 1초마다 갱신
//   node tools/fake-producer.mjs --script        6초 뒤 하위 작업자 퇴근·질문 하나 답변, 12초 뒤 다시 출근
//   node tools/fake-producer.mjs --closed        하루 마감(소등) 상태로 갱신
//   node tools/fake-producer.mjs --old           2분 전 시각으로 한 번만 쓰고 종료('확인 중' 시험)
//   --out <경로>                                  쓸 파일 (기본 ./state.json)
// 서버는 node server.mjs (또는 --state <같은 경로>)로 띄운다. 이 프로세스를 끄면 5초 뒤 화면이 '확인 중'이 된다.
import { writeFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const outIdx = args.indexOf('--out');
const OUT = resolve(outIdx >= 0 ? args[outIdx + 1] : 'state.json');
const MIN = 60000;
const iso = t => new Date(t).toISOString();

function roster(now, elapsed) {
  const script = flag('--script');
  const subGone = script && elapsed >= 6 && elapsed < 12;
  const answered = script && elapsed >= 6;
  const sessions = [
    { id: 'a', name: '결제 API', floor: 'pay', status: 'working', since: iso(now - 12 * MIN), task: '환불 예외 처리' },
    { id: 'b', name: '긴 작업', floor: 'pay', status: 'working', since: iso(now - 52 * MIN), task: '대용량 이관 검증' },
    { id: 'd', name: '문서', floor: 'docs', status: 'idle', since: iso(now - 25 * MIN), task: '표 정리' },
    { id: 'e', name: '설치 안내', floor: 'docs', status: 'idle', since: iso(now - 1 * MIN), task: '설치 절차' },
    { id: 'f', name: '재시도', floor: 'pay', status: 'idle', since: iso(now - 6 * MIN), task: '재시도 정책' },
    { id: 'g', name: '배포 확인', floor: 'docs', status: answered ? 'working' : 'idle', since: iso(now - 14 * MIN), task: '배포 체크리스트' },
  ];
  if (!subGone) sessions.push({ id: 'c', name: '보조', floor: 'pay', parent: 'a', status: 'working', since: iso(now - 3 * MIN), task: '호출부 찾기' });
  const questions = [
    { id: 'q2', session: 'f', askedAt: iso(now - 6 * MIN), text: '재시도 횟수를 3회로 할까요?' },
    { id: 'q3', session: 'e', askedAt: iso(now - 1 * MIN), text: '설치 절차를 Windows 기준으로 바꿀까요?' },
  ];
  if (!answered) questions.unshift({ id: 'q1', session: 'g', askedAt: iso(now - 14 * MIN), text: '운영 배포를 지금 진행해도 될까요?' });
  return {
    version: 1,
    updatedAt: iso(now),
    producer: { name: 'fake-producer' },
    day: { status: flag('--closed') ? 'closed' : 'open' },
    floors: [{ id: 'pay', name: '결제 개편' }, { id: 'docs', name: '문서 정리' }],
    sessions,
    questions,
  };
}

// 읽는 쪽이 반쯤 쓴 파일을 보지 않도록 임시 파일에 쓴 뒤 바꿔 끼운다.
// Windows에서는 서버가 파일을 읽는 그 순간 바꿔 끼우기가 EPERM/EBUSY로 실패할 수 있어 잠깐 뒤 다시 시도하고,
// 그래도 안 되면 이번 회차만 건너뛴다(다음 회차가 1초 뒤에 온다).
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function write(state) {
  const tmp = `${OUT}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  for (let i = 0; i < 5; i++) {
    try { renameSync(tmp, OUT); return; } catch (err) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      pause(25);
    }
  }
  console.warn('state.json을 바꿔 끼우지 못해 이번 회차를 건너뜁니다(다른 프로그램이 파일을 쥐고 있음).');
}

if (flag('--old')) {
  write(roster(Date.now() - 2 * MIN, 0));
  console.log(`2분 전 자료를 한 번 썼습니다: ${OUT}`);
} else {
  const t0 = Date.now();
  const tick = () => write(roster(Date.now(), (Date.now() - t0) / 1000));
  tick();
  setInterval(tick, 1000);
  console.log(`1초마다 갱신 중: ${OUT}  (끄면 5초 뒤 화면이 '확인 중'이 됩니다)`);
}
