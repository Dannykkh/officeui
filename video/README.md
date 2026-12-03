# AI 사무실 층별 투어 영상 (30초)

실제 앱 화면을 1층 로비부터 5층 대표실까지 한 층씩 올라가며 녹화하고, 그 위에 가상 카메라·커서·층 표시·음악을 얹은 30초 영상입니다.
앱(`../`)은 설치할 패키지가 없도록 그대로 두고, 영상 도구는 이 폴더에만 설치합니다.

- 결과물: `out/officeui-tour.mp4` (1920×1080 · 30fps · H.264 + AAC 48kHz 스테레오 · 30.0초)
- 저장소에는 녹화본 `assets/tour.mp4`(약 55MB)와 완성 영상 `out/*.mp4`(약 34MB)를 넣지 않습니다. 아래 순서로 다시 만들거나, 완성 영상은 GitHub Releases에서 받으세요.
- 장면 설계: [STORYBOARD.md](STORYBOARD.md)
- 엔진: HyperFrames 0.8.168(Apache-2.0, `package.json`에 정확한 버전 고정), Node 22 이상, FFmpeg

## 다시 만들기

```bash
cd video
npm install                 # hyperframes@0.8.168
# 1) 녹화 — 앱 서버가 정적 파일을 줘야 한다(상태 자료는 녹화 스크립트가 고정 자료로 바꿔 끼움)
node ../server.mjs --demo   # 다른 창에서
npm run capture             # capture/take-06 → assets/tour.mp4 (약 2분, 다시 찍어도 같은 영상)
# 2) 확인·렌더
npm run video:lint
npm run video:check
npm run video:preview       # 브라우저 미리보기
npm run video:render        # out/officeui-tour.mp4 (약 5분)
```

HyperFrames 명령은 `scripts/hf.cjs`가 `HYPERFRAMES_SKIP_SKILLS=1`을 붙여 실행합니다(전역 스킬 설치·갱신 알림 차단, Windows npm 스크립트에서 환경 변수 문법을 쓸 수 없어 래퍼를 둠).
녹화 스크립트는 전역 설치된 `@playwright/test`(1.57)를 씁니다. 다른 위치라면 `PLAYWRIGHT_PATH`로 지정하세요.

## 녹화 방식

`capture/record.cjs`는 실시간 화면 전송(screencast)을 쓰지 않고 **가상 시간으로 한 프레임씩** 찍습니다.

- Playwright 시계(`page.clock`)가 `Date`·타이머·`requestAnimationFrame`·`performance`를 대신하고, CDP `Animation.setPlaybackRate(0)`으로 문서 애니메이션 시간축을 멈춘 뒤 프레임마다 모든 애니메이션의 `currentTime`을 1/30초씩 직접 진행시킵니다. 그래서 CSS·Web Animations·앱의 `sleep()`이 같은 가상 시간을 따릅니다.
- `/state.json`은 `capture/fixture.cjs`의 고정 자료로 바꿔 끼웁니다(인물·업무는 `sim/demo.mjs` 시연 명단). 화면이 정수 초마다 자료를 읽으므로 사건은 그 다음 정수 초에 반영됩니다.
- 층 버튼은 `capture/demo-steps.json`의 시각(음악 2마디 간격)에 마우스로 누릅니다.
- 창을 3200×1800으로 열고 문서에 `zoom: 2`를 걸어 1600×900 배치를 두 배 픽셀로 받습니다(1.78배까지 당겨도 1080p에서 원본 화질).

실시간 화면 전송을 쓰지 않는 이유(2026-10-21 측정): 프레임이 CSS 픽셀 크기(1600×900)로만 나오고, 3200×1800에서는 25fps에 그치며, 2560×1440·GPU에서도 사건이 일어나는 순간 최대 0.6초 끊겼습니다.

## 자산 출처

| 자산 | 경로 | 출처 | 권리 | 표기 | 변경 | SHA-256 | 상태 |
|---|---|---|---|---|---|---|---|
| 앱 화면 녹화 | `assets/tour.mp4` | 이 저장소의 앱(`../index.html`, Git 없음 — 2026-10-21 18:07 KST 파일 기준)을 `capture/record.cjs`로 녹화, 2026-10-21T09:07:10Z | 자체 제작 | 없음 | 고정 시연 자료(가상 인물·업무) | `3c131125c7b7f240…5688b3` | verified |
| 음악 | `assets/bgm/holizna-old-age.mp3` | Holizna "Old Age", OpenGameArt "Chill Beats Collection" (https://opengameart.org/content/chill-beats-collection, 2026-10-21 받음) | CC0 1.0 | 의무 없음(작가 표기: Holizna) | 원곡 5.74초부터 30초 사용, 페이드 | `6931b7ae6e4f2471…07af75` | verified |
| 효과음 | `assets/sfx/click.mp3`, `chime.mp3`, `whoosh-short.mp3` | Pixabay(HyperFrames `media-use` 번들, `assets/sfx/PIXABAY-CREDITS.md`) | Pixabay Content License | 의무 없음 | 띵은 1.6초로 자르고 페이드 | click `075e17bd…04103d`, chime `74823b1b…6d12`, whoosh `c2efd9d9…a30` | verified |
| 글꼴 | `assets/fonts/PretendardVariable.woff2`, `Galmuri11.woff2` | 앱과 같은 파일(`../assets/fonts/`) | SIL OFL 1.1(라이선스 동봉) | 동봉 파일 | 없음 | Pretendard `9599f12f…00b4`, Galmuri `f467d1b1…d6` | verified |
| 애니메이션 런타임 | `vendor/gsap.min.js` | GSAP 3.14.2 (jsDelivr npm 배포본) | GSAP Standard License(파일 머리말) | 없음 | 없음 | `c174bfce…8280` | verified |
| 최종 영상 | `out/officeui-tour.mp4` | `npm run video:render` | — | — | — | `5429c654…58f3` | verified |

## 검증 결과 (2026-10-21)

- `hyperframes lint`: 0 errors, 0 warnings / `hyperframes check`: lint·runtime·layout(9 샘플)·motion 0건, contrast 16/16 WCAG AA 통과(처음 1건 — 끝 각주 3.34:1 — 은 색을 `#b6bfd4`로 바꾼 뒤 재검사로 확인)
- 설치가 전역 스킬을 건드리지 않음: `~/.claude/skills`의 hyperframes·media-use 폴더 수정 시각이 모두 2026-10-17(설치는 10-21 17:56)
- 알고 둔 절충: 1F 카드(17자 2.2초)·끝 문구(22자 2.2초)·각주(17자 약 1.9초)는 읽기 시간이 빠듯함. 층 카드 LED 글자의 호박색 빛번짐은 앱 층 표시창과 맞춘 의도된 표현
- ffprobe: h264 1920×1080 30/1 900프레임 30.000초, aac 48kHz 2ch 30.000초
- 정지 구간(freezedetect −60dB, 1초): 없음
- 음량(ebur128): 통합 −16.6 LUFS, LRA 4.7 LU, 트루 피크 −2.3 dBTP, max_volume −2.3 dB(클리핑 없음)
- 음악·화면 동기: 출력 오디오 시작점(onset) 5.57·5.69초 = 드럼 진입·딸깍, 화면 첫 클릭 5.600초
- 접촉 시트: `out/contact.png`(2초 간격). 층마다 "이동 → 당기기 → 층 카드"가 다섯 번 반복되는 것은 층별 투어라는 구성 의도
