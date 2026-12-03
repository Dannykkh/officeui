// 가상 시간으로 찍은 프레임(정확히 1/fps 간격)을 영상으로 묶는다.
//   node capture/build.cjs <녹화 폴더> [출력 mp4]
// HyperFrames가 프레임마다 정확히 찾아가도록 짧은 GOP(15)·B프레임 없이 고화질로 굽는다.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const dir = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3] || path.join(dir, 'tour.mp4'));
const take = JSON.parse(fs.readFileSync(path.join(dir, 'take.json'), 'utf8'));

execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(take.fps), '-i', 'frames/%06d.jpg',
  '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-g', '15', '-bf', '0',
  '-movflags', '+faststart', out], { stdio: 'inherit', cwd: dir });
console.log(`wrote ${out}`);
