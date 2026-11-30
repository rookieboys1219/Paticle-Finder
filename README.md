# Paticle Finder

Paticle 검색을 기본으로 쓰는 Windows 웹 브라우저예요. Electron 으로 만들었고, 모든 사이트를 탭 안에서 봐요.

- 지금 버전: **0.7.0 "Aurora 2"** (2027년 5월 공개 예정)
- 받기: [GitHub Releases](https://github.com/rookieboys1219/Paticle-Finder/releases) (자동 업데이트), Microsoft Store (`9NJJ3K18HQZD`)
- 개인정보처리방침: [PRIVACY.md](PRIVACY.md)

## 주요 기능

| 분류 | 기능 |
|---|---|
| 탭과 창 | 화면 분할(2~4칸), 세로 탭, 탭 그룹, 탭 절전, 탭 서랍, 스페이스(로그인 따로 쓰기), 집중 모드 |
| 읽기와 모으기 | 보관함(북마크 · 읽기 목록 · 형광펜 · 방문 기록 · 다운로드 · 다른 기기의 탭), 읽기 모드, 글 읽어 주기, PC 안 번역(영어에서 한국어) |
| 개인정보 | 광고 · 추적 차단, 비밀번호 저장(DPAPI 암호화), 사이트 권한, 개인정보 보고서 |
| 도구 | 명령 팔레트(Ctrl+K), 캡처 편집, 페이지 감시, 동작 기록과 재생, 웹 패널, 앱으로 설치 |
| 함께 쓰기 | 화면 공유와 화면 참여, **Paticle PersonChat**(메신저 · 웨어메일 · 통화 · 회의 · 프로젝트, Ctrl+Shift+M) |
| 꾸미기 | **Paticle fDevelop**: 테마, 단추 배치, 새 탭 홈, 검색 단축어, 요소 숨기기, 사이트 CSS, 검사 도구(Ctrl+Shift+U) |
| 계정 동기화 | 북마크, 설정, 읽기 목록, 형광펜, fDevelop 스타일, 열린 탭(이어 보기). 항목마다 켜고 끌 수 있어요 |

## 파일 구조

폴더 없이 모든 파일이 저장소 맨 위에 있어요. `.github/workflows/` 와 `storeart/` 만 폴더예요.

| 파일 | 하는 일 |
|---|---|
| `main.js` | 메인 프로세스 전부 (창, 탭, 저장, 대부분의 기능) |
| `preload.js` | 겉 화면 `ui.html` 용 다리 (`finder.send / on`) |
| `internal-preload.js` | 내부 페이지(`finder://`)용 `finderInt`, 웹 탭 보조 스크립트, paticle.com 다리 `PaticleFinderSync` |
| `ui.html` `ui.js` `ui.css` | 탭 줄, 주소창, 패널 |
| `vtabs.html` `vtabs.js` `vtabs.css` | 세로 탭 |
| `internal.js` `internal.css` | 내부 페이지 공용 코드 |
| `settings.html` `library.html` `newtab.html` `tools.html` `tasks.html` `history.html` `bookmarks.html` | 내부 페이지 |
| `capture.html` `capture.js` | 캡처 편집기 |
| `together.html` `together.js` | 화면 참여 |
| `fdevelop.html` `fdevelop.js` `fdevelop.css` | fDevelop 창 |
| `devkit.js` `inspect.html` `inspect.js` `inspect.css` | fDevelop 검사 도구 (`finder://inspect/`) |
| `personchat.js` `personchat-preload.js` | PersonChat 창 (화면은 paticle.com/personchat.html) |
| `translation-worker.py` | PC 안 번역 엔진 원본 (Actions 가 exe 로 만듦) |
| `package.json` | 버전, 의존성, 빌드 설정. **새 파일을 만들면 `build.files` 에 꼭 넣어요** |
| `installer.nsh` `appx-extensions.xml` `make-appx-assets.py` | 설치 파일과 Store 패키지 설정 |
| `PRIVACY.md` | 개인정보처리방침 |

## 빌드 (GitHub Actions)

설치 파일은 GitHub Actions 로 만들어요. PC 에 따로 빌드 도구를 둘 필요는 없어요.

1. `package.json` 의 `version` 을 올려요. 같은 버전의 Release 가 이미 있으면 빌드가 멈춰요.
2. 저장소의 **Actions → "Paticle Finder 설치 파일 만들기" → Run workflow** 를 눌러요.
3. Actions 가 아래 순서로 만들어요.
   - 번역 엔진(`translation-worker.py`)을 PyInstaller 로 `finder-translate.exe` 로 만들어 함께 넣어요.
   - `PaticleFinder-Setup.exe`, `.blockmap`, `latest.yml` 을 만들어 Release 로 공개해요. 설치된 Finder 는 이걸 보고 자동 업데이트해요.
   - Store 용 `PaticleFinder-Store-<버전>.appx` 를 만들어요. 실행 화면 아래 Artifacts 의 `PaticleFinder-Store` 에서 받아 파트너 센터에 올려요.
4. 번역 모델은 `translate-model.yml` 이 Release `translate-model-1` 에 한 번만 올려 두고, Finder 가 처음 번역할 때 내려받아요.

### 내 PC 에서 바로 실행해 보기

```
npm install
npm start
```

Node.js LTS 가 필요해요. 처음 `npm install` 은 크롬 엔진을 받느라 몇 분 걸려요.

## 업데이트 원칙

- **작은 업데이트:** 한 달에 한 번, 셋째 주 화요일. 버그 수정만 담아요 (0.7.1, 0.7.2 ...).
- **대규모 업데이트:** 2~3달에 한 번 (0.8.0 ...).
- 매일 하는 작업은 `dev` 브랜치에 쌓고, 출시하는 날 `main` 으로 합쳐요.

## 단축키

| 키 | 기능 |
|---|---|
| Ctrl+T / Ctrl+W | 새 탭 / 탭 닫기 |
| Ctrl+Shift+T | 닫은 탭 다시 열기 |
| Ctrl+Tab, Ctrl+1~9 | 탭 이동 |
| Ctrl+L, Alt+D, F6 | 주소창 |
| Ctrl+K / Ctrl+Shift+A | 명령 팔레트 / 탭 검색 |
| Ctrl+Shift+M | Paticle PersonChat |
| Ctrl+Shift+U | fDevelop 검사 도구 |
| Ctrl+Shift+O / Ctrl+H / Ctrl+J | 보관함 / 방문 기록 / 다운로드 |
| Ctrl+Shift+S / Ctrl+Shift+E | 화면 캡처 저장 / 찍고 편집 |
| F9 / Alt+R | 읽기 모드 / 글 읽어 주기 |
| Alt+P | 화면 속 화면 |
| Ctrl+Shift+B | 사이드바 |
| F5, Ctrl+R (Shift: 캐시 무시) | 새로고침 |
| Alt+← / Alt+→ / Alt+Home | 뒤로 / 앞으로 / 홈 |
| Ctrl+F | 페이지에서 찾기 |
| Ctrl + / - / 0 | 확대 / 축소 / 원래 크기 |
| Ctrl+N / Ctrl+Shift+N | 새 창 / 새 시크릿 창 |
| Shift+Esc | 작업 관리자 |
| F12 | 개발자 도구 |

## 문의

https://github.com/rookieboys1219/Paticle-Finder/issues
