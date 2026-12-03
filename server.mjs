// AI 사무실 로컬 서버 — 의존성 없음 (Node 18+)
//   node server.mjs                       ./state.json 을 그대로 제공
//   node server.mjs --state D:/x/st.json  다른 생산자가 쓰는 상태 파일 제공
//   node server.mjs --demo                내장 시연 자료(10배속) 제공
//   node server.mjs --demo --stall        시연 중 주기적으로 9초씩 갱신을 멈춰 '확인 중'을 보여 줌
//   --port 4807 (기본)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDemo } from './sim/demo.mjs';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));

function parseArgs(argv) {
  const opts = { port: 4807, state: join(ROOT, 'state.json'), demo: false, stall: false, host: '127.0.0.1' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--demo') opts.demo = true;
    else if (a === '--stall') opts.stall = true;
    else if (a === '--port') opts.port = Number(argv[++i]);
    else if (a === '--state') opts.state = resolve(argv[++i]);
    else if (a === '--host') opts.host = argv[++i];
    else if (a === '-h' || a === '--help') opts.help = true;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  console.log('사용법: node server.mjs [--demo [--stall]] [--state <state.json 경로>] [--port 4807] [--host 127.0.0.1]');
  process.exit(0);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const demo = opts.demo ? createDemo({ stall: opts.stall, log: msg => console.log(`[데모] ${msg}`) }) : null;

function send(res, status, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}

async function serveState(res) {
  if (demo) {
    send(res, 200, JSON.stringify(demo.snapshot()), TYPES['.json']);
    return;
  }
  try {
    const body = await readFile(opts.state);
    send(res, 200, body, TYPES['.json']);
  } catch (err) {
    const msg = err.code === 'ENOENT'
      ? `상태 파일이 없습니다: ${opts.state} — 생산자가 이 경로에 JSON을 쓰는지 확인하거나 --demo로 시연하세요.`
      : `상태 파일을 읽지 못했습니다: ${err.message}`;
    send(res, err.code === 'ENOENT' ? 404 : 500, JSON.stringify({ error: msg }), TYPES['.json']);
  }
}

async function serveStatic(res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = normalize(join(ROOT, rel));
  if (!file.startsWith(ROOT + sep) && file !== ROOT) return send(res, 403, '접근할 수 없는 경로입니다');
  // 개발용 내부 폴더는 내보내지 않는다
  const top = file.slice(ROOT.length + 1).split(sep)[0];
  if (['.claude', '.orchestrator', '.termsnap', 'node_modules', '.git'].includes(top)) return send(res, 404, '없는 파일입니다');
  try {
    const info = await stat(file);
    if (!info.isFile()) return send(res, 404, '없는 파일입니다');
    const body = await readFile(file);
    send(res, 200, body, TYPES[extname(file).toLowerCase()] || 'application/octet-stream');
  } catch {
    send(res, 404, '없는 파일입니다');
  }
}

const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'GET만 받습니다');
  const path = req.url.split('?')[0];
  if (path === '/state.json') return serveState(res);
  return serveStatic(res, req.url);
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error(`포트 ${opts.port}을(를) 이미 다른 프로그램이 쓰고 있습니다. --port 로 다른 번호를 지정하세요.`);
    process.exit(1);
  }
  throw err;
});

server.listen(opts.port, opts.host, () => {
  const src = demo ? `내장 시연 자료${opts.stall ? ' (주기적 멈춤 포함)' : ''}` : opts.state;
  console.log(`AI 사무실: http://${opts.host}:${opts.port}/  ·  상태 자료: ${src}`);
});
