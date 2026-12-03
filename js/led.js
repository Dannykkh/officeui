// 엘리베이터 층 표시창: 5×7 도트 매트릭스 (화살표 + 두 자리 숫자)
const GLYPHS = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  up: ['00100', '01110', '11111', '00100', '00100', '00100', '00100'],
  down: ['00100', '00100', '00100', '00100', '11111', '01110', '00100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

const PITCH = 6;
const COLS = 17; // 화살표 5 + 간격 1 + 숫자 5 + 간격 1 + 숫자 5
const ROWS = 7;

export function createLed(host) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${COLS * PITCH} ${ROWS * PITCH}`);
  svg.setAttribute('class', 'led-matrix');
  svg.setAttribute('aria-hidden', 'true');
  const dots = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', x * PITCH + PITCH / 2);
      c.setAttribute('cy', y * PITCH + PITCH / 2);
      c.setAttribute('r', 2.1);
      if (x < 5) c.classList.add('arrow-dot');
      svg.appendChild(c);
      dots.push(c);
    }
  }
  host.appendChild(svg);

  let current = '';
  return {
    show(number, direction = null) {
      const text = String(number).slice(-2).padStart(2, ' ');
      const key = `${direction}|${text}`;
      if (key === current) return;
      current = key;
      const cells = [direction || ' ', text[0], text[1]];
      const offsets = [0, 6, 12];
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) dots[y * COLS + x].classList.remove('on');
      }
      cells.forEach((ch, i) => {
        const g = GLYPHS[ch] || GLYPHS[' '];
        for (let y = 0; y < ROWS; y++) {
          for (let x = 0; x < 5; x++) {
            if (g[y][x] === '1') dots[y * COLS + offsets[i] + x].classList.add('on');
          }
        }
      });
      svg.classList.toggle('is-moving', !!direction);
    },
  };
}
