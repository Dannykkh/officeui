// HyperFrames CLI를 HYPERFRAMES_SKIP_SKILLS=1로 실행한다(전역 스킬 설치·갱신 알림 차단).
// Windows npm 스크립트는 cmd.exe로 돌아 `VAR=1 명령` 문법을 쓸 수 없어서 이 래퍼를 둔다.
//   node scripts/hf.cjs lint . --json
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const bin = path.join(__dirname, '..', 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs');
const r = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, HYPERFRAMES_SKIP_SKILLS: '1' },
});
process.exit(r.status ?? 1);
