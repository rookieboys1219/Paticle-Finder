# Paticle Finder 0.4.2 — 실행 · 설치 파일 만들기 (Windows)

## 1. 준비 (한 번만)
1. Node.js LTS 를 설치해요: https://nodejs.org (설치 중 옵션은 기본값 그대로)
2. 바탕 화면 같은 곳에 `paticle-finder` 폴더를 만들고, 받은 파일 8개를 **그 폴더 안에 그대로** 넣어요.
   - `package.json`, `main.js`, `preload.js`, `ui.html`, `ui.css`, `ui.js`, `finder-icon.png`, `README.md`

## 2. 바로 실행해 보기
폴더 안의 빈 곳에서 Shift + 오른쪽 클릭 → "터미널에서 열기"(또는 PowerShell), 그다음:

```
npm install
npm start
```
처음 `npm install` 은 크롬 엔진을 받아서 몇 분 걸려요.

## 3. 설치 파일(.exe) 만들기
Finder 를 끈 상태에서(실행 중이면 Ctrl+C) 같은 폴더에서:
```
npm run dist
```
- 처음에는 설치 파일 도구를 받느라 몇 분 걸려요.
- 끝나면 `dist` 폴더에 `PaticleFinder-Setup.exe` 가 생겨요. 이 파일 하나만 있으면 어느 PC 에서든 설치할 수 있어요.
- 설치하면 바탕 화면 · 시작 메뉴에 바로가기가 생기고, 제어판 "앱"에서 지울 수 있어요.
- 코드 서명을 안 했기 때문에 처음 실행할 때 Windows 가 "Windows의 PC 보호" 경고를 띄울 수 있어요. "추가 정보 → 실행"을 누르면 돼요.
- `Cannot create symbolic link` 오류가 나면: PowerShell 을 **관리자 권한으로 실행**해서 다시 `npm run dist` 하거나, Windows 설정 → 개발자용 → 개발자 모드를 켜고 다시 해요.

## 단축키
| 키 | 기능 |
|---|---|
| Ctrl+T / Ctrl+W | 새 탭 / 탭 닫기 |
| Ctrl+Tab, Ctrl+1~9 | 탭 이동 |
| Ctrl+L, Alt+D, F6 | 주소창 |
| F5, Ctrl+R (Shift: 캐시 무시) | 새로고침 |
| Alt+← / Alt+→ / Alt+Home | 뒤로 / 앞으로 / Paticle 홈 |
| Ctrl+F | 페이지에서 찾기 |
| Ctrl + / - / 0 | 확대 / 축소 / 원래 크기 |
| Ctrl+N / Ctrl+Shift+N | 새 창 / 새 시크릿 창 |
| Ctrl+P / Ctrl+S | 인쇄 / 페이지 저장 |
| F12 | 개발자 도구 |
| Ctrl+J | 다운로드 목록 |
| Ctrl+H | 방문 기록 |
| Ctrl+Shift+O | 북마크 관리 |
| Ctrl+, | 설정 |
| Ctrl+Shift+B | Paticle 사이드바 |
| F9 | 읽기 모드 |
| 탭 오른쪽 클릭 → 지금 탭과 화면 분할 | 화면 분할 |
| 탭 오른쪽 클릭 | 고정 · 복제 · 소리 끄기 · 다른 탭 닫기 |
| 탭 가운데 클릭 | 탭 닫기 |

## 4. 새 버전 내보내기 (자동 업데이트)
1. `package.json` 의 `"version"` 숫자를 올려요. (예: 0.3.0 → 0.3.1)
2. `npm run dist`
3. GitHub → Paticle-Finder → Releases → Draft a new release
   - Tag: `v0.3.1` (버전 앞에 v)
   - `dist` 폴더의 파일 **3개**를 올려요: `PaticleFinder-Setup.exe`, `PaticleFinder-Setup.exe.blockmap`, `latest.yml`
   - Publish release
4. 설치된 Finder 는 켤 때·4시간마다 새 버전을 확인해 조용히 받아 두고, 주소창 옆에 "업데이트" 단추를 띄워요. 누르거나 Finder 를 끄면 새 버전으로 바뀌어요.

## 5. GitHub 이 설치 파일을 대신 만들게 하기 (추천)
백신 때문에 내 PC 에서 `spawn UNKNOWN` 으로 실패할 일이 없어요.
1. 처음 한 번: 저장소에 `.github/workflows/build.yml` 파일을 만들어요. (Add file → Create new file → 이름 칸에 `.github/workflows/build.yml` 입력 → build.yml 내용 붙여넣기 → Commit)
2. 바뀐 파일을 저장소에 올려요. (Add file → Upload files → 끌어다 놓기 → Commit) node_modules · dist · .tmp 폴더는 올리지 않아요.
3. Actions 탭 → "Paticle Finder 설치 파일 만들기" → Run workflow
4. 5~10분 뒤 Releases 에 새 버전이 저절로 올라가고, 설치된 Finder 들이 자동으로 업데이트해요.
