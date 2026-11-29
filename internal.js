// Finder 안쪽 화면 (설정 · 방문 기록 · 북마크)
'use strict';
const API = window.finderInt;
const call = (ch, ...a) => API ? API.call(ch, ...a) : Promise.reject(new Error('no api'));
const $ = s => document.querySelector(s);
const V = $('#view');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return u; } };
const letter = u => (host(u) || '?').charAt(0).toUpperCase();
const PAGE = document.body.dataset.page;
document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === PAGE));
let toastT = 0;
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }
const IC = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
};
if (!API && V) V.innerHTML = '<div class="empty">이 화면은 Paticle Finder 안에서만 열 수 있어요.</div>';

/* ---------------- 설정 ---------------- */
async function settingsPage() {
  const st = await call('state');
  const S = st.settings;
  const sw = (id, on) => `<label class="sw"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></label>`;
  V.innerHTML = `
  <h2>테마</h2>
  <div class="card">
    <label class="opt"><input type="radio" name="theme" value="system" ${S.theme !== 'light' && S.theme !== 'dark' ? 'checked' : ''}><span class="tx"><b>Windows 설정 따라가기</b><small>Windows가 어두운 모드면 Finder도 어둡게</small></span></label>
    <label class="opt"><input type="radio" name="theme" value="light" ${S.theme === 'light' ? 'checked' : ''}><span class="tx"><b>밝게</b></span></label>
    <label class="opt"><input type="radio" name="theme" value="dark" ${S.theme === 'dark' ? 'checked' : ''}><span class="tx"><b>어둡게</b></span></label>
    <div class="row"><span class="tx"><b>강조색</b><small>단추·선택 표시·로고 글씨에 쓰는 색</small></span>
      <div class="swatches">${[['paticle', 'Paticle'], ['blue', '파랑'], ['green', '초록'], ['pink', '분홍'], ['orange', '주황']].map(([k, n]) => `<button type="button" class="sw-${k}${(S.accent || 'paticle') === k ? ' on' : ''}" data-acc="${k}" title="${n}" aria-label="${n}"></button>`).join('')}</div></div>
  </div>

  <h2>시작할 때</h2>
  <div class="card">
    <label class="opt"><input type="radio" name="startup" value="restore" ${S.startup === 'restore' ? 'checked' : ''}><span class="tx"><b>마지막에 열려 있던 탭 다시 열기</b></span></label>
    <label class="opt"><input type="radio" name="startup" value="home" ${S.startup === 'home' ? 'checked' : ''}><span class="tx"><b>홈 화면 열기</b></span></label>
  </div>

  <h2>홈 화면 (홈 단추)</h2>
  <div class="card">
    <label class="opt"><input type="radio" name="home" value="" ${!S.home ? 'checked' : ''}><span class="tx"><b>Paticle 홈</b><small>paticle.com</small></span></label>
    <label class="opt"><input type="radio" name="home" value="custom" ${S.home ? 'checked' : ''}><span class="tx"><b>직접 정한 주소</b></span></label>
    <div class="row"><input class="in" id="homeurl" placeholder="https://" value="${esc(S.home)}" spellcheck="false"><button class="btn" id="homesave">저장</button></div>
  </div>

  <h2>새 탭</h2>
  <div class="card">
    <label class="opt"><input type="radio" name="newtab" value="finder" ${S.newtab !== 'home' ? 'checked' : ''}><span class="tx"><b>Finder 새 탭</b><small>검색창 · 자주 가는 사이트 · 북마크</small></span></label>
    <label class="opt"><input type="radio" name="newtab" value="home" ${S.newtab === 'home' ? 'checked' : ''}><span class="tx"><b>홈 화면과 같게</b></span></label>
  </div>

  <h2>탭</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>세로 탭</b><small>탭을 창 왼쪽에 세로로 늘어놓아요. 탭이 많을 때 제목을 읽기 쉬워요.</small></span>${sw('vtabs', S.vtabs)}</div>
    <div class="row"><span class="tx"><b>마우스 제스처</b><small>오른쪽 단추를 누른 채 긋기 — ← 뒤로 · → 앞으로 · ↑ 새 탭 · ↑↓ 새로고침 · ↓→ 탭 닫기 · ←↑ 닫은 탭 다시 열기 · ↓ 맨 아래 · ↓↑ 맨 위</small></span>${sw('gestures', S.gestures !== false)}</div>
    <div class="row"><span class="tx"><b>오래 안 본 탭을 탭 서랍에 넣기</b><small>며칠 동안 안 본 탭을 닫고 탭 서랍(새 탭 화면)에 보관해요. 고정 탭과 소리 나는 탭은 빼요.</small></span>
      <select id="drawerdays">${[[0, '끄기'], [1, '1일'], [3, '3일'], [7, '7일'], [14, '14일']].map(([v, n]) => `<option value="${v}" ${+S.drawerDays === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
  </div>

  <h2>탭 절전</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>오래 안 본 탭 잠재우기</b><small>잠든 탭은 메모리를 거의 쓰지 않아요. 누르면 그 주소를 다시 열어요. 소리가 나는 탭과 보고 있는 탭은 잠재우지 않아요.</small></span>
      <select id="sleep">${[[0, '끄기'], [15, '15분 뒤'], [30, '30분 뒤'], [60, '1시간 뒤'], [120, '2시간 뒤']].map(([v, n]) => `<option value="${v}" ${+S.sleep === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
  </div>

  <div id="trset"></div>
  <div id="b3"></div>

  <h2>검색</h2>
  <div class="card"><div class="row"><span class="tx"><b>주소창에서 쓸 검색 엔진</b><small>주소가 아닌 말을 입력하면 이 검색 엔진으로 찾아요.</small></span>
    <select id="search">${Object.entries(st.engines).map(([k, n]) => `<option value="${k}" ${S.search === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div></div>

  <h2>다운로드</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>저장 위치</b><small id="dldir">${esc(st.dlDir)}</small></span>
      ${S.dlDir ? '<button class="btn" id="dlreset">기본 폴더로</button>' : ''}<button class="btn" id="dlpick">바꾸기</button></div>
    <div class="row"><span class="tx"><b>받기 전에 저장 위치 묻기</b></span>${sw('dlask', S.dlAsk)}</div>
    <div class="row"><span class="tx"><b>종류별 폴더에 나눠 담기</b><small>다운로드 폴더 안에 그림 · 영상 · 음악 · 문서 · 압축 파일 · 설치 파일 · 기타 폴더를 만들어 나눠요.</small></span>${sw('dlsort', S.dlSort)}</div>
    <div class="row"><span class="tx"><b>다 받으면 Windows 알림</b><small>알림을 누르면 파일이 있는 폴더가 열려요.</small></span>${sw('dlnotify', S.dlNotify !== false)}</div>
  </div>

  <h2>광고 · 추적 차단</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>광고와 추적 막기</b><small>${st.ad.ready ? 'EasyList · EasyPrivacy 목록으로 광고와 추적 요청을 막아요.' : '차단 목록을 아직 받지 못했어요. 인터넷에 연결되면 자동으로 받아요.'}</small></span>${sw('adon', st.ad.on)}</div>
    <div class="row"><span class="tx"><b>한국 사이트 광고 목록 함께 쓰기</b><small>YousList — 네이버 · 다음 · 커뮤니티 같은 한국 사이트 광고를 더 막아요.</small></span>${sw('adkr', S.adKr)}</div>
    <div class="row"><span class="tx"><b>쿠키 동의 창 숨기기</b><small>사이트마다 뜨는 '쿠키를 허용할까요?' 배너를 숨겨요 (EasyList Cookie). 동의 버튼을 대신 누르지는 않아요.</small></span>${sw('adcookie', S.adCookie !== false)}</div>
    <div class="row"><span class="tx"><b>차단 목록 새로 받기</b><small>목록은 7일마다 자동으로 새로 받아요.</small></span><button class="btn" id="adref">지금 받기</button></div>
  </div>
  <h2>개인정보 보고서</h2>
  <div class="card" id="privcard"></div>

  <h2>차단하지 않는 사이트</h2>
  <div class="card" id="allow">${st.ad.allow.length ? st.ad.allow.map(h => `<div class="row"><span class="lt">${esc(h.charAt(0).toUpperCase())}</span><span class="tx"><b>${esc(h)}</b></span><button class="ibtn danger" data-allow="${esc(h)}" title="목록에서 빼기">${IC.x}</button></div>`).join('') : '<div class="row"><span class="tx"><small>없어요. 주소창의 방패를 눌러 사이트마다 끌 수 있어요.</small></span></div>'}</div>

  <h2>비밀번호</h2>
  <div class="card" id="pwcard"><div class="row"><span class="tx"><small>불러오는 중…</small></span></div></div>

  <h2>사이트 권한</h2>
  <div class="card" id="permcard"><div class="row"><span class="tx"><small>불러오는 중…</small></span></div></div>

  <h2>기본 브라우저</h2>
  <div class="card"><div class="row"><span class="tx"><b>Paticle Finder 를 기본 브라우저로</b><small>다른 프로그램에서 링크를 누르면 Finder 로 열려요. 윈도우 설정 화면에서 'Paticle Finder' 를 골라 주세요.</small></span>
    ${st.defaultBrowser === 'yes' ? '<span class="badge ok">기본 브라우저예요</span>' : `<button class="btn pri" id="defb" ${st.platform !== 'win32' ? 'disabled' : ''}>기본 브라우저로 설정</button>`}</div></div>

  <h2>Paticle 계정 동기화</h2>
  <div class="card" id="synccard"></div>

  <h2>개인 정보</h2>
  <div class="card"><div class="row"><span class="tx"><b>인터넷 사용 기록 삭제</b><small>방문 기록 · 쿠키 · 로그인 · 캐시를 모두 지워요.</small></span><button class="btn danger" id="clear">삭제</button></div></div>

  <h2>정보</h2>
  <div class="card"><div class="row"><span class="tx"><b>Paticle Finder ${esc(st.version)}</b><small>${st.startMs ? `이번에 켜는 데 ${(st.startMs / 1000).toFixed(1)}초 걸렸어요 · ` : ''}${st.update.packaged ? '새 버전이 나오면 자동으로 받아요.' : '개발용 실행(npm start)에서는 업데이트를 확인하지 않아요.'}</small></span><button class="btn" id="upd">업데이트 확인</button></div></div>`;

  const set = (k, v) => call('set', k, v).then(() => toast('저장했어요.'));
  V.querySelectorAll('input[name=newtab]').forEach(r => r.addEventListener('change', () => set('newtab', r.value)));
  drawPasswords(); drawPerms(); drawSync(); drawPrivacy(); drawB3(); drawTrSet();
  V.querySelectorAll('input[name=startup]').forEach(r => r.addEventListener('change', () => set('startup', r.value)));
  V.querySelectorAll('input[name=theme]').forEach(r => r.addEventListener('change', () => set('theme', r.value)));
  V.querySelectorAll('[data-acc]').forEach(b => b.addEventListener('click', () => { V.querySelectorAll('[data-acc]').forEach(x => x.classList.toggle('on', x === b)); set('accent', b.dataset.acc); }));
  V.querySelectorAll('input[name=home]').forEach(r => r.addEventListener('change', () => { if (r.value === '') { $('#homeurl').value = ''; set('home', ''); } else $('#homeurl').focus(); }));
  $('#homesave').addEventListener('click', () => {
    let v = $('#homeurl').value.trim(); if (v && !/^https?:\/\//i.test(v)) v = 'https://' + v;
    if (v && !/^https?:\/\/\S+\.\S+/i.test(v)) { toast('주소를 다시 확인해 주세요.'); return; }
    call('set', 'home', v).then(s => { $('#homeurl').value = s.home; V.querySelector(`input[name=home][value="${s.home ? 'custom' : ''}"]`).checked = true; toast(s.home ? '홈 화면 주소를 저장했어요.' : 'Paticle 홈으로 돌아갔어요.'); });
  });
  $('#search').addEventListener('change', e => set('search', e.target.value));
  $('#sleep').addEventListener('change', e => set('sleep', +e.target.value));
  $('#vtabs').addEventListener('change', e => set('vtabs', e.target.checked));
  $('#gestures').addEventListener('change', e => set('gestures', e.target.checked));
  $('#drawerdays').addEventListener('change', e => set('drawerDays', +e.target.value));
  $('#dlpick').addEventListener('click', () => call('pick-dl-dir').then(() => settingsPage()));
  const r = $('#dlreset'); if (r) r.addEventListener('click', () => call('set', 'dlDir', '').then(() => settingsPage()));
  $('#dlask').addEventListener('change', e => set('dlAsk', e.target.checked));
  $('#dlsort').addEventListener('change', e => set('dlSort', e.target.checked));
  $('#dlnotify').addEventListener('change', e => set('dlNotify', e.target.checked));
  $('#adon').addEventListener('change', e => call('ad-on', e.target.checked).then(on => toast(on ? '광고·추적 차단을 켰어요.' : '광고·추적 차단을 껐어요.')));
  $('#adcookie').addEventListener('change', e => call('set', 'adCookie', e.target.checked).then(() => toast('차단 목록을 다시 만들고 있어요. 잠시 뒤 적용돼요.')));
  $('#adkr').addEventListener('change', e => call('set', 'adKr', e.target.checked).then(() => toast('차단 목록을 다시 만들고 있어요. 잠시 뒤 적용돼요.')));
  $('#adref').addEventListener('click', e => { e.target.disabled = true; e.target.textContent = '받는 중…'; call('ad-refresh').then(ok => { toast(ok ? '차단 목록을 새로 받았어요.' : '받지 못했어요. 인터넷 연결을 확인해 주세요.'); settingsPage(); }); });
  $('#allow').addEventListener('click', e => { const b = e.target.closest('[data-allow]'); if (b) call('ad-allow-remove', b.dataset.allow).then(() => settingsPage()); });
  const d = $('#defb'); if (d) d.addEventListener('click', () => call('default-browser').then(() => toast("윈도우 설정에서 'Paticle Finder' 를 골라 주세요.")));
  $('#clear').addEventListener('click', () => call('clear-data'));
  $('#upd').addEventListener('click', () => call('check-update'));
}

async function drawPasswords() {
  const c = $('#pwcard'); if (!c) return;
  const d = await call('passwords');
  let html = '';
  if (!d.available) html += '<div class="row"><span class="tx"><small>이 PC에서는 비밀번호를 안전하게 잠글 수 없어서 저장하지 않아요.</small></span></div>';
  const weakN = d.list.filter(p => p.weak).length, reuseN = d.list.filter(p => p.reused).length;
  if (d.list.length) html += `<div class="row"><span class="tx"><b>비밀번호 점검</b><small>${weakN || reuseN ? `${weakN ? `약한 비밀번호 ${weakN}개` : ''}${weakN && reuseN ? ' · ' : ''}${reuseN ? `다른 사이트와 같은 비밀번호 ${reuseN}개` : ''} — 그 사이트에서 비밀번호를 바꾸는 게 좋아요. 새 비밀번호 칸을 누르면 Finder 가 안전한 비밀번호를 만들어 줘요.` : '약하거나 겹치는 비밀번호가 없어요.'}</small></span><span class="badge ${weakN || reuseN ? 'warn' : 'ok'}">${weakN || reuseN ? '확인 필요' : '안전'}</span></div>`;
  html += d.list.length ? d.list.map(p => `<div class="row"><span class="lt">${esc(letter(p.origin))}</span><span class="tx"><b>${esc(host(p.origin))}${p.weak ? ' <span class="badge warn">약함</span>' : ''}${p.reused ? ` <span class="badge warn">${p.reused}곳과 같음</span>` : ''}</b><small>${esc(p.username || '(아이디 없음)')} · <span class="pwv" data-v="${esc(p.id)}">••••••••</span></small></span>
      <button class="btn" data-pwshow="${esc(p.id)}">보기</button><button class="ibtn danger" data-pwdel="${esc(p.id)}" title="삭제">${IC.trash}</button></div>`).join('')
    : '<div class="row"><span class="tx"><small>저장된 비밀번호가 없어요. 로그인할 때 저장할지 물어봐요.</small></span></div>';
  if (d.never.length) html += `<div class="row"><span class="tx"><b>저장을 묻지 않는 사이트</b><small>${d.never.map(o => `${esc(host(o))} <button class="lk2" data-never="${esc(o)}">빼기</button>`).join(' · ')}</small></span></div>`;
  c.innerHTML = html;
  c.onclick = async e => {
    const s = e.target.closest('[data-pwshow]');
    if (s) { const v = await call('pw-reveal', s.dataset.pwshow); if (v !== null) { const el = c.querySelector(`[data-v="${CSS.escape(s.dataset.pwshow)}"]`); if (el) el.textContent = v; setTimeout(() => drawPasswords(), 20000); } return; }
    const d2 = e.target.closest('[data-pwdel]'); if (d2) { await call('pw-delete', d2.dataset.pwdel); toast('비밀번호를 지웠어요.'); drawPasswords(); return; }
    const n = e.target.closest('[data-never]'); if (n) { await call('pw-never-remove', n.dataset.never); drawPasswords(); }
  };
}
async function drawPrivacy() {
  const c = $('#privcard'); if (!c) return;
  const r = await call('privacy');
  const max = Math.max(1, ...r.days), dn = ['일', '월', '화', '수', '목', '금', '토'];
  const days = r.days.map((v, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return `<div class="pd"><i data-h="${Math.round(v / max * 100)}" title="${v}개"></i><small>${dn[d.getDay()]}</small></div>`; }).join('');
  const diff = r.prev ? Math.round((r.week - r.prev) / r.prev * 100) : 0;
  c.innerHTML = `<div class="row"><span class="tx"><b>이번 주에 막은 광고·추적 ${r.week.toLocaleString('ko-KR')}개</b><small>${r.prev ? `지난주보다 ${diff >= 0 ? diff + '% 많아요' : Math.abs(diff) + '% 적어요'} · ` : ''}아낀 양(추정): 데이터 약 ${r.mb}MB · 시간 약 ${r.sec >= 60 ? Math.round(r.sec / 60) + '분' : r.sec + '초'}</small></span></div>
    <div class="row pchart">${days}</div>
    ${r.who.length ? `<div class="row"><span class="tx"><b>많이 따라붙은 곳</b><small>${r.who.map(w => `${esc(w.name)} ${w.c.toLocaleString('ko-KR')}`).join(' · ')}</small></span></div>` : ''}
    <div class="row"><span class="tx"><small>방문한 사이트 주소는 기록하지 않고, 막힌 추적 서버가 어느 회사 것인지만 세요. 시크릿 창은 세지 않아요. 이 PC에만 저장돼요.</small></span><button class="btn" id="privreset">기록 지우기</button></div>`;
  c.querySelectorAll('.pd i').forEach(i => { i.style.height = Math.max(2, +i.dataset.h) + '%'; });   // CSP 때문에 style 속성 대신 CSSOM 으로
  $('#privreset').addEventListener('click', async () => { await call('privacy-reset'); toast('보고서 기록을 지웠어요.'); drawPrivacy(); });
}
async function drawSync() {
  const c = $('#synccard'); if (!c) return;
  const st = await call('sync-state');
  const sw = (id, on) => `<label class="sw"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></label>`;
  const when = st.last ? new Date(st.last).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const err = st.err === 'login' ? 'Paticle에 로그인되어 있지 않아요. Finder에서 paticle.com을 열고 로그인해 주세요. (게스트는 동기화할 수 없어요)' : st.err;
  c.innerHTML = `<div class="row"><span class="tx"><b>북마크와 설정 동기화</b><small>Finder에서 로그인한 Paticle 계정으로 북마크, 설정, 광고 차단 예외 사이트를 다른 PC의 Finder와 맞춰요. 방문 기록과 비밀번호는 올리지 않아요.</small></span>${sw('syncon', st.on)}</div>
    ${st.on ? `<div class="row"><span class="tx"><b>${st.account ? esc(st.account) : '계정 확인 전'}</b><small>${st.busy ? '동기화하는 중…' : err ? esc(err) : when ? '마지막 동기화: ' + esc(when) : '아직 동기화하지 않았어요.'}</small></span><button class="btn" id="syncnow">지금 동기화</button></div>` : ''}`;
  $('#syncon').addEventListener('change', async e => { await call('sync-set', e.target.checked); toast(e.target.checked ? '동기화를 켰어요. 잠시 뒤 맞춰져요.' : '동기화를 껐어요. 서버에 올린 내용은 그대로 남아 있어요.'); drawSync(); });
  const n = $('#syncnow'); if (n) n.addEventListener('click', async () => { await call('sync-now'); toast('동기화를 시작했어요.'); setTimeout(drawSync, 600); setTimeout(drawSync, 6000); });
}
async function drawPerms() {
  const c = $('#permcard'); if (!c) return;
  const list = await call('perms');
  const V2 = { allow: '허용', block: '차단' };
  c.innerHTML = list.length ? list.map(s => `<div class="row"><span class="lt">${esc(letter(s.origin))}</span><span class="tx"><b>${esc(host(s.origin))}</b><small>${s.perms.map(p => esc(p.label) + ' ' + (V2[p.v] || p.v)).join(' · ')}</small></span><button class="btn" data-preset="${esc(s.origin)}">초기화</button></div>`).join('')
    : '<div class="row"><span class="tx"><small>따로 정한 사이트가 없어요. 사이트가 권한을 물으면 고른 것이 여기에 기억돼요.</small></span></div>';
  c.onclick = async e => { const b = e.target.closest('[data-preset]'); if (b) { await call('perm-reset', b.dataset.preset); toast('사이트 권한을 초기화했어요.'); drawPerms(); } };
}

/* ---------------- 새 탭 ---------------- */
async function newtabPage() {
  const [d, N, RL] = await Promise.all([call('newtab'), call('nt-state'), call('readlist').catch(() => [])]);
  $('#ntq').placeholder = d.engine + ' 검색 또는 주소 입력';
  // 사이트 아이콘은 Finder 가 저장해 둔 그림(data:)만 쓴다. 없으면 첫 글자
  const ico = (h, icon) => /^data:image\//.test(icon || '') ? `<span class="lt fav"><img src="${esc(icon)}" alt=""></span>` : `<span class="lt">${esc((h || '?').charAt(0).toUpperCase())}</span>`;
  const tile = (u, title, h, rm, icon, attr) => `<a class="tile" href="${esc(u)}" title="${esc(title)}">${ico(h, icon)}<b>${esc(title)}</b>${rm ? `<button class="tx" ${attr || 'data-hide'}="${esc(attr ? u : h)}" title="${attr ? '빼기' : '숨기기'}">${IC.x}</button>` : ''}</a>`;
  $('#pins').innerHTML = N.pins.map(p => tile(p.url, p.title, host(p.url), true, p.icon, 'data-unpin')).join('') + `<button type="button" class="tile addt" id="pinadd" title="바로가기 추가"><span class="lt add">${IC.plus}</span><b>추가</b></button>`;
  $('#tiles').innerHTML = N.sites ? d.tiles.map(t => tile(t.url, t.title.length > 24 ? t.host : t.title, t.host, true, t.icon)).join('') : '';
  $('#tiles-h').hidden = !N.sites || !d.tiles.length;
  $('#bms').innerHTML = d.bookmarks.map(b => tile(b.url, b.title || host(b.url), host(b.url), false, b.icon)).join('');
  $('#bm-h').hidden = !d.bookmarks.length;
  $('#drawer').innerHTML = N.drawer.map(x => `<li><a href="#" data-dopen="${esc(x.url)}" title="${esc(x.url)}"><b>${esc(x.title)}</b><small>${esc(host(x.url))}${x.group ? ' · ' + esc(x.group) : ''} · ${esc(new Date(x.ts).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' }))}</small></a><button class="tx" data-dremove="${esc(x.url)}" title="서랍에서 빼기">${IC.x}</button></li>`).join('');
  $('#dr-h').hidden = !N.drawer.length;
  const rl = RL.filter(x => !x.read).slice(0, 8);
  $('#rls').innerHTML = rl.map(x => `<li><a href="#" data-rlopen="${esc(x.url)}" title="${esc(x.url)}"><b>${esc(x.title)}</b><small>${esc(host(x.url))} · ${esc(new Date(x.added || x.ts).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' }))}</small></a><button class="tx" data-rlread="${esc(x.url)}" title="읽음으로 표시">${IC.check || '✓'}</button><button class="tx" data-rlrm="${esc(x.url)}" title="목록에서 빼기">${IC.x}</button></li>`).join('');
  $('#rl-h').hidden = !rl.length; $('#rl-h').textContent = `읽기 목록 · 안 읽은 글 ${RL.filter(x => !x.read).length}개`;
  ntLook(N);
}
let NTS = null, clockT = 0;
function ntLook(N) {
  NTS = N;
  document.body.className = document.body.className.replace(/\bbg-\S+/g, '').trim();
  document.body.classList.add('bg-' + (N.bg || 'none'));
  document.body.classList.toggle('hasbg', (N.bg || 'none') !== 'none');
  const bg = $('#ntbg');
  bg.style.backgroundImage = N.bg === 'img' && N.img ? `url("finder://newtab/bg?v=${N.ts || 0}")` : '';   // CSP: style 속성 대신 CSSOM
  $('#clock').hidden = !N.clock;
  document.querySelector('.ntlogo').hidden = !!N.clock;
  clearInterval(clockT);
  if (N.clock) { const tick = () => { const n = new Date(); $('#ctime').textContent = n.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false }); $('#cdate').textContent = n.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' }); }; tick(); clockT = setInterval(tick, 10000); }
  $('#wx').textContent = '';
  if (N.clock && N.weather && N.city) call('nt-weather').then(w => { if (w) $('#wx').textContent = ` · ${w.city} ${w.temp}° ${w.text}${isFinite(w.hi) ? ` (최고 ${w.hi}° · 최저 ${w.lo}°)` : ''}`; }).catch(() => {});
}
function ntPanel() {
  const P = $('#ntpanel'), N = NTS || {};
  const BGS = [['none', '기본'], ['aurora', '오로라'], ['sunset', '노을'], ['ocean', '바다'], ['forest', '숲'], ['night', '밤'], ['paper', '종이']];
  P.innerHTML = `<header><b>새 탭 꾸미기</b><button type="button" class="tx" id="ntpx" title="닫기">${IC.x}</button></header>
    <h4>배경</h4><div class="bgs">${BGS.map(([k, n]) => `<button type="button" class="bgsw bg-${k}${N.bg === k ? ' on' : ''}" data-bg="${k}" title="${n}"><span>${n}</span></button>`).join('')}
      <button type="button" class="bgsw pick${N.bg === 'img' ? ' on' : ''}" id="bgpick" title="사진 고르기"><span>사진 고르기</span></button></div>
    <h4>보이기</h4>
    <label class="ck"><input type="checkbox" id="ckclock" ${N.clock ? 'checked' : ''}> 시계와 날짜</label>
    <label class="ck"><input type="checkbox" id="cksites" ${N.sites ? 'checked' : ''}> 자주 가는 사이트</label>
    <label class="ck"><input type="checkbox" id="ckwx" ${N.weather ? 'checked' : ''}> 날씨 (시계 옆)</label>
    <form id="cityf" class="cityf"${N.weather ? '' : ' hidden'}><input id="city" placeholder="도시 이름 (예: 서울, 부산)" value="${esc(N.city || '')}" maxlength="60"><button class="btn">저장</button></form>
    <p class="hint2">날씨를 켜면 고른 도시 이름과 위치만 날씨 서비스(Open-Meteo)에 보내요.</p>`;
  P.hidden = false;
  P.onclick = async e => {
    if (e.target.closest('#ntpx')) { P.hidden = true; return; }
    const b = e.target.closest('[data-bg]'); if (b) { await call('nt-set', { bg: b.dataset.bg }); newtabPage().then(ntPanel); return; }
    if (e.target.closest('#bgpick')) { const r = await call('nt-pick-bg'); if (r === 'big') toast('12MB 이하의 사진만 쓸 수 있어요.'); newtabPage().then(ntPanel); }
  };
  P.onchange = async e => {
    const id = e.target.id;
    if (id === 'ckclock') await call('nt-set', { clock: e.target.checked });
    else if (id === 'cksites') await call('nt-set', { sites: e.target.checked });
    else if (id === 'ckwx') { await call('nt-set', { weather: e.target.checked }); $('#cityf').hidden = !e.target.checked; if (e.target.checked && !$('#city').value) $('#city').focus(); }
    newtabPage();
  };
  $('#cityf').onsubmit = async e => { e.preventDefault(); const r = await call('nt-city', $('#city').value); if (r && r.ok) { toast(r.city ? `날씨: ${r.city}` : '날씨를 껐어요.'); newtabPage(); } else toast((r && r.msg) || '도시를 찾지 못했어요.'); };
}
function newtabWire() {
  $('#ntf').addEventListener('submit', e => { e.preventDefault(); const v = $('#ntq').value.trim(); if (v) call('go', v); });
  document.addEventListener('click', async e => {
    const h = e.target.closest('[data-hide]'); if (h) { e.preventDefault(); e.stopPropagation(); await call('nt-hide', h.dataset.hide); newtabPage(); return; }
    const up = e.target.closest('[data-unpin]'); if (up) { e.preventDefault(); e.stopPropagation(); await call('nt-pin-remove', up.dataset.unpin); newtabPage(); return; }
    if (e.target.closest('#pinadd')) { $('#pinf').hidden = false; $('#pinu').focus(); return; }
    const dop = e.target.closest('[data-dopen]'); if (dop) { e.preventDefault(); await call('drawer-open', dop.dataset.dopen); return; }
    const drm = e.target.closest('[data-dremove]'); if (drm) { e.preventDefault(); await call('drawer-remove', drm.dataset.dremove); newtabPage(); return; }
    if (e.target.closest('#drclear')) { await call('drawer-clear'); newtabPage(); return; }
    const ro = e.target.closest('[data-rlopen]'); if (ro) { e.preventDefault(); await call('rl-open', ro.dataset.rlopen); return; }
    const rr = e.target.closest('[data-rlread]'); if (rr) { e.preventDefault(); await call('rl-mark', rr.dataset.rlread, true); newtabPage(); return; }
    const rm = e.target.closest('[data-rlrm]'); if (rm) { e.preventDefault(); await call('rl-remove', rm.dataset.rlrm); newtabPage(); return; }
    if (e.target.closest('#ntcust')) { const P = $('#ntpanel'); if (P.hidden) ntPanel(); else P.hidden = true; }
  });
  $('#pinx').addEventListener('click', () => { $('#pinf').hidden = true; });
  $('#pinf').addEventListener('submit', async e => { e.preventDefault(); const ok = await call('nt-pin-add', $('#pinu').value, $('#pinn').value); if (!ok) { toast('주소를 다시 확인해 주세요.'); return; } $('#pinu').value = ''; $('#pinn').value = ''; $('#pinf').hidden = true; newtabPage(); });
  setTimeout(() => $('#ntq').focus(), 50);
}

/* ---------------- 방문 기록 ---------------- */
let HQ = '', HLIM = 300, HSEL = new Set();
function dayLabel(ts) {
  const d = new Date(ts), t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((t - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  const base = d.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
  return diff === 0 ? '오늘 · ' + base : diff === 1 ? '어제 · ' + base : base;
}
async function historyPage(keep) {
  if (!keep) V.innerHTML = `<div class="tools"><div class="search">${IC.search}<input id="q" placeholder="방문 기록 검색" value="${esc(HQ)}"></div><button class="btn danger" id="hclear">기록 모두 지우기</button></div><div id="sel"></div><div id="list"></div>`;
  const list = await call('history', HQ, HLIM);
  const sel = $('#sel');
  sel.innerHTML = HSEL.size ? `<div class="sel-bar"><span>${HSEL.size}개 선택함</span><button class="btn" id="hcancel">취소</button><button class="btn danger" id="hdel">삭제</button></div>` : '';
  if (!list.length) { $('#list').innerHTML = `<div class="card"><div class="empty">${HQ ? '찾는 기록이 없어요.' : '방문 기록이 없어요.'}</div></div>`; return; }
  let html = '', day = '';
  for (const h of list) {
    const dl = dayLabel(h.ts);
    if (dl !== day) { if (day) html += '</div>'; html += `<div class="day">${esc(dl)}</div><div class="card">`; day = dl; }
    const key = h.url + '|' + h.ts;
    html += `<div class="item"><input type="checkbox" class="ck" data-k="${esc(key)}" ${HSEL.has(key) ? 'checked' : ''} aria-label="선택">
      <time>${new Date(h.ts).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })}</time><span class="lt">${esc(letter(h.url))}</span>
      <span class="tx" data-open="${esc(h.url)}"><b>${esc(h.title || h.url)}</b><small>${esc(host(h.url))}</small></span>
      <span class="acts"><button class="ibtn" data-new="${esc(h.url)}" title="새 탭에서 열기">${IC.ext}</button><button class="ibtn danger" data-del="${esc(key)}" title="이 기록 지우기">${IC.trash}</button></span></div>`;
  }
  html += '</div>';
  if (list.length >= HLIM) html += '<button class="btn more" id="more">더 보기</button>';
  $('#list').innerHTML = html;
}
function historyWire() {
  V.addEventListener('input', e => { if (e.target.id === 'q') { HQ = e.target.value; HLIM = 300; clearTimeout(historyWire.t); historyWire.t = setTimeout(() => historyPage(true), 200); } });
  V.addEventListener('change', e => { const c = e.target.closest('.ck'); if (!c) return; c.checked ? HSEL.add(c.dataset.k) : HSEL.delete(c.dataset.k); historyPage(true); });
  V.addEventListener('click', async e => {
    const o = e.target.closest('[data-open]'); if (o) { call('open', o.dataset.open, e.ctrlKey || e.button === 1); return; }
    const n = e.target.closest('[data-new]'); if (n) { call('open', n.dataset.new, true); return; }
    const d = e.target.closest('[data-del]'); if (d) { await call('history-delete', [d.dataset.del]); HSEL.delete(d.dataset.del); historyPage(true); return; }
    if (e.target.id === 'hcancel') { HSEL.clear(); historyPage(true); }
    if (e.target.id === 'hdel') { await call('history-delete', [...HSEL]); toast(HSEL.size + '개를 지웠어요.'); HSEL.clear(); historyPage(true); }
    if (e.target.id === 'hclear') { if (await call('history-clear')) { HSEL.clear(); historyPage(true); toast('방문 기록을 모두 지웠어요.'); } }
    if (e.target.id === 'more') { HLIM += 300; historyPage(true); }
  });
}

/* ---------------- 북마크 ---------------- */
let BQ = '', EDIT = '';
async function bookmarksPage(keep) {
  if (!keep) V.innerHTML = `<div class="tools"><div class="search">${IC.search}<input id="q" placeholder="북마크 검색" value="${esc(BQ)}"></div></div><div id="list"></div>`;
  const all = await call('bookmarks');
  const q = BQ.trim().toLowerCase();
  const list = q ? all.filter(b => (b.title || '').toLowerCase().includes(q) || b.url.toLowerCase().includes(q)) : all;
  if (!list.length) { $('#list').innerHTML = `<div class="card"><div class="empty">${q ? '찾는 북마크가 없어요.' : '북마크가 없어요. 주소창의 별(Ctrl+D)을 누르면 저장돼요.'}</div></div>`; return; }
  $('#list').innerHTML = '<div class="card">' + list.map(b => EDIT === b.url
    ? `<div class="item"><span class="lt">${esc(letter(b.url))}</span><input class="in" id="etitle" value="${esc(b.title || '')}" data-url="${esc(b.url)}"><button class="btn pri" id="esave">저장</button><button class="btn" id="ecancel">취소</button></div>`
    : `<div class="item"><span class="lt">${esc(letter(b.url))}</span>
      <span class="tx" data-open="${esc(b.url)}"><b>${esc(b.title || b.url)}</b><small>${esc(b.url)}</small></span>
      <span class="acts">${q ? '' : `<button class="ibtn" data-move="-1" data-url="${esc(b.url)}" title="위로">${IC.up}</button><button class="ibtn" data-move="1" data-url="${esc(b.url)}" title="아래로">${IC.down}</button>`}
      <button class="ibtn" data-new="${esc(b.url)}" title="새 탭에서 열기">${IC.ext}</button><button class="ibtn" data-edit="${esc(b.url)}" title="이름 바꾸기">${IC.edit}</button><button class="ibtn danger" data-del="${esc(b.url)}" title="삭제">${IC.trash}</button></span></div>`).join('') + '</div>';
  const et = $('#etitle'); if (et) { et.focus(); et.select(); }
}
function bookmarksWire() {
  const save = () => { const et = $('#etitle'); if (!et) return; call('bookmark-save', et.dataset.url, et.value).then(() => { EDIT = ''; bookmarksPage(true); toast('이름을 바꿨어요.'); }); };
  V.addEventListener('input', e => { if (e.target.id === 'q') { BQ = e.target.value; bookmarksPage(true); } });
  V.addEventListener('keydown', e => { if (e.target.id === 'etitle') { if (e.key === 'Enter') save(); if (e.key === 'Escape') { EDIT = ''; bookmarksPage(true); } } });
  V.addEventListener('click', async e => {
    const o = e.target.closest('[data-open]'); if (o) { call('open', o.dataset.open, e.ctrlKey); return; }
    const n = e.target.closest('[data-new]'); if (n) { call('open', n.dataset.new, true); return; }
    const ed = e.target.closest('[data-edit]'); if (ed) { EDIT = ed.dataset.edit; bookmarksPage(true); return; }
    const d = e.target.closest('[data-del]'); if (d) { await call('bookmark-delete', d.dataset.del); bookmarksPage(true); toast('북마크를 지웠어요.'); return; }
    const m = e.target.closest('[data-move]'); if (m) { await call('bookmark-move', m.dataset.url, +m.dataset.move); bookmarksPage(true); return; }
    if (e.target.id === 'esave') save();
    if (e.target.id === 'ecancel') { EDIT = ''; bookmarksPage(true); }
  });
}

/* ---------------- 도구함: 페이지 감시 · 동작 기록 · 저장한 세션 ---------------- */
const ago = ts => { if (!ts) return '아직 안 함'; const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? '방금' : m < 60 ? m + '분 전' : m < 1440 ? Math.round(m / 60) + '시간 전' : Math.round(m / 1440) + '일 전'; };
const everyName = m => m < 60 ? m + '분마다' : m < 1440 ? (m / 60) + '시간마다' : '하루에 한 번';
const TIC = {
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>',
  rec: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/></svg>',
  layers: '<svg viewBox="0 0 24 24"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg>',
};
async function toolsPage() {
  const d = await call('tools');
  const W8 = d.watch, M = d.macros, S = d.sessions;
  V.innerHTML = `
  <h2>${TIC.eye} 페이지 감시 <span class="cnt">${W8.length}</span>${W8.length ? '<button class="btn sm" id="wall">모두 지금 확인</button>' : ''}</h2>
  ${W8.length ? W8.map(w => `<div class="card wcard${w.unread ? ' unread' : ''}"><div class="row"><span class="tx"><b>${w.unread ? '<i class="dotn"></i>' : ''}${esc(w.label)}</b><small>${esc(host(w.url))}${w.whole ? ' · 페이지 전체' : ' · 고른 부분'} · 확인 ${esc(ago(w.checkedAt))}${w.changedAt ? ' · 바뀜 ' + esc(ago(w.changedAt)) : ''}${w.paused ? ' · 멈춤' : ''}</small></span>
      <select data-wev="${esc(w.id)}" title="확인 간격">${d.every.map(m => `<option value="${m}" ${w.every === m ? 'selected' : ''}>${everyName(m)}</option>`).join('')}</select></div>
    ${w.err ? `<div class="row werr"><span class="tx"><small>${esc(w.err)}</small></span></div>` : ''}
    ${w.prev ? `<div class="row wdiff"><span class="tx"><small class="old">${esc(w.prev.slice(0, 160))}</small><small class="new">${esc(w.last.slice(0, 160))}</small></span>${w.diff ? `<span class="badge ${/내려감/.test(w.diff) ? 'ok' : 'warn'}">${esc(w.diff)}</span>` : ''}</div>` : `<div class="row"><span class="tx"><small>지금 내용: ${esc(w.last.slice(0, 160))}</small></span></div>`}
    <div class="row acts"><button class="btn" data-wopen="${esc(w.url)}" data-wid="${esc(w.id)}">열기</button><button class="btn" data-wnow="${esc(w.id)}">지금 확인</button><button class="btn" data-wpause="${esc(w.id)}" data-v="${w.paused ? 0 : 1}">${w.paused ? '다시 감시' : '잠시 멈춤'}</button>${w.unread ? `<button class="btn" data-wread="${esc(w.id)}">확인했어요</button>` : ''}<span class="sp"></span><button class="btn danger" data-wdel="${esc(w.id)}">삭제</button></div></div>`).join('')
    : `<div class="card"><div class="empty">${TIC.eye}<p>웹 페이지에서 <b>오른쪽 클릭 → "이 부분이 바뀌면 알려 주기"</b>를 누르면 그 부분(가격, 재고, 새 글, 공지 등)을 정해진 간격마다 확인하고, 바뀌면 Windows 알림으로 알려 줘요. Finder 가 켜져 있을 때 확인해요.</p></div></div>`}

  <h2>${TIC.rec} 동작 기록 · 재생 <span class="cnt">${M.length}</span></h2>
  ${M.length ? M.map(m => `<div class="card"><div class="row"><span class="tx"><input class="in nm" data-mname="${esc(m.id)}" value="${esc(m.name)}" maxlength="60" aria-label="이름"><small>${esc(host(m.start))} · 동작 ${m.n}개 · 마지막 실행 ${esc(ago(m.lastRun))}${m.lastRun ? (m.lastOk ? ' · 성공' : ' · 실패') : ''}</small></span>
      <button class="btn pri" data-mrun="${esc(m.id)}" ${m.running ? 'disabled' : ''}>${TIC.play} ${m.running ? '실행 중' : '실행'}</button></div>
    ${m.lastErr ? `<div class="row werr"><span class="tx"><small>${esc(m.lastErr)}</small></span></div>` : ''}
    <div class="row"><span class="tx"><b>매일 자동 실행</b><small>Finder 가 켜져 있으면 이 시각에 새 탭에서 실행해요. 비워 두면 끔.</small></span><input type="time" class="in tm" data-mdaily="${esc(m.id)}" value="${esc(m.daily || '')}"></div>
    <details class="steps"><summary>동작 보기</summary><ol>${m.steps.map(s => `<li>${esc(s.d)}</li>`).join('')}</ol></details>
    <div class="row acts"><span class="sp"></span><button class="btn danger" data-mdel="${esc(m.id)}">삭제</button></div></div>`).join('')
    : `<div class="card"><div class="empty">${TIC.rec}<p>메뉴 → <b>동작 기록 시작</b>을 누르고 사이트에서 평소처럼 누르고 입력한 뒤 주소창의 <b>끝내기</b>를 누르면, 그 동작을 저장해 두었다가 한 번에(또는 매일 정한 시각에) 다시 실행해요. 비밀번호는 기록하지 않아요. 결제·송금처럼 되돌릴 수 없는 일에는 쓰지 마세요.</p></div></div>`}

  <h2>${TIC.layers} 저장한 세션 <span class="cnt">${S.length}</span><button class="btn sm" id="ssave">지금 탭들 저장</button></h2>
  ${S.length ? `<div class="card">${S.map(s => `<div class="row"><span class="tx"><b>${esc(s.name)}</b><small>${s.sample.map(esc).join(' · ')}${s.n > 4 ? ` 외 ${s.n - 4}개` : ''}</small></span><button class="btn" data-sopen="${esc(s.id)}">새 창으로 열기</button><button class="ibtn danger" data-sdel="${esc(s.id)}" title="삭제">${IC.trash}</button></div>`).join('')}</div>`
    : `<div class="card"><div class="empty">${TIC.layers}<p>지금 열려 있는 탭들을 이름 붙여 저장해 두고, 나중에 새 창으로 한 번에 열어요. (Ctrl+K 에서도 열 수 있어요)</p></div></div>`}`;
}
function toolsWire() {
  V.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const ds = b.dataset;
    if (b.id === 'wall') { await call('watch-now', ''); toast('모두 확인하고 있어요. 잠시 뒤 결과가 나와요.'); }
    else if (ds.wopen) { await call('watch-set', ds.wid, { read: true }); await call('open', ds.wopen, true); }
    else if (ds.wnow) { await call('watch-now', ds.wnow); toast('확인하고 있어요…'); }
    else if (ds.wpause) await call('watch-set', ds.wpause, { paused: ds.v === '1' });
    else if (ds.wread) await call('watch-set', ds.wread, { read: true });
    else if (ds.wdel) await call('watch-del', ds.wdel);
    else if (ds.mrun) { await call('macro-run', ds.mrun); toast('새 탭에서 실행해요.'); }
    else if (ds.mdel) await call('macro-del', ds.mdel);
    else if (b.id === 'ssave') await call('session-save');
    else if (ds.sopen) await call('session-open', ds.sopen);
    else if (ds.sdel) await call('session-del', ds.sdel);
    else return;
    setTimeout(toolsPage, 150);
  });
  V.addEventListener('change', async e => {
    const el = e.target;
    if (el.dataset.wev) { await call('watch-set', el.dataset.wev, { every: +el.value }); toast('확인 간격을 바꿨어요.'); }
    else if (el.dataset.mname) { await call('macro-set', el.dataset.mname, { name: el.value }); toast('이름을 바꿨어요.'); }
    else if (el.dataset.mdaily !== undefined) { await call('macro-set', el.dataset.mdaily, { daily: el.value }); toast(el.value ? `매일 ${el.value} 에 실행해요.` : '매일 실행을 껐어요.'); }
  });
  try { window.finderInt.onIcons(() => { if (!document.activeElement || !document.activeElement.matches('input')) toolsPage(); }); } catch (e) {}
  setInterval(() => { if (!document.hidden && !(document.activeElement && document.activeElement.matches('input,select'))) toolsPage(); }, 15000);
}

/* ---------------- 작업 관리자 ---------------- */
async function tasksPage() {
  const d = await call('tasks');
  const fmt = mb => mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : mb + ' MB';
  const rows = d.rows.slice().sort((a, b) => (b.mem - a.mem));
  V.innerHTML = `<div class="tools"><span class="tm-total">Finder 전체 메모리 약 <b>${fmt(d.totalMb)}</b></span><small class="tm-note">2초마다 새로 고쳐요. 잠든 탭은 메모리를 거의 쓰지 않아요.</small></div>
    <div class="card"><div class="row tmh"><span class="tx"><b>이름</b></span><span class="tmc">메모리</span><span class="tmc">CPU</span><span class="tma"></span></div>
    ${rows.map(r => `<div class="row"><span class="tx"><b>${esc(r.title || '')}</b><small>${r.kind === 'tab' ? (r.sleeping ? '잠든 탭' : r.active ? '보고 있는 탭' : '탭') + (r.audible ? ' · 소리 나는 중' : '') : r.kind === 'panel' ? '사이드바' : '시스템'}</small></span>
      <span class="tmc">${r.sleeping ? '-' : fmt(r.mem)}</span><span class="tmc">${r.sleeping ? '-' : r.cpu + '%'}</span>
      <span class="tma">${r.kind === 'tab' ? `<button class="btn" data-ta="go" data-w="${r.win}" data-i="${r.id}">보기</button>${r.sleeping || r.active ? '' : `<button class="btn" data-ta="sleep" data-w="${r.win}" data-i="${r.id}">잠재우기</button>`}<button class="btn danger" data-ta="end" data-w="${r.win}" data-i="${r.id}">닫기</button>` : ''}</span></div>`).join('')}</div>`;
}
function tasksWire() {
  V.addEventListener('click', async e => { const b = e.target.closest('[data-ta]'); if (!b) return; const r = await call('task-act', +b.dataset.w, +b.dataset.i, b.dataset.ta); if (r === 'busy') toast('지금은 잠재울 수 없는 탭이에요 (소리 나는 중이거나 보고 있는 탭).'); tasksPage(); });
  setInterval(() => { if (!document.hidden) tasksPage(); }, 2000);
}
const ACCS = ['blue', 'green', 'pink', 'orange'];
const setAccent = d => ACCS.forEach(a => document.body.classList.toggle('acc-' + a, !!d && d.accent === a));
if (API) {
  call('theme').then(setAccent).catch(() => {});
  try { window.finderInt.onTheme(setAccent); } catch (e) {}
  if (PAGE === 'settings') settingsPage();
  else if (PAGE === 'history') { historyWire(); historyPage(); }
  else if (PAGE === 'bookmarks') { bookmarksWire(); bookmarksPage(); }
  else if (PAGE === 'tasks') { tasksWire(); tasksPage(); }
  else if (PAGE === 'tools') { toolsWire(); toolsPage(); }
  else if (PAGE === 'newtab') { newtabWire(); newtabPage(); try { window.finderInt.onIcons(() => newtabPage()); } catch (e) {} }
  // 다른 창에서 바뀐 내용이 있으면 화면으로 돌아올 때 새로 그린다
  window.addEventListener('focus', () => { if (PAGE === 'history') historyPage(true); else if (PAGE === 'bookmarks' && !EDIT) bookmarksPage(true); });
}

/* ---------------- 3차: 스페이스 · 집중 모드 · 모든 사이트 어둡게 · 웹 패널 · 설치한 앱 ---------------- */
async function drawB3() {
  const box = $('#b3'); if (!box) return;
  const st = await call('b3-state');
  const swc = (on, id) => `<label class="sw"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></label>`;
  const colorSel = (x) => `<select data-spcolor="${esc(x.id)}" aria-label="색">${st.colors.map(c => `<option value="${esc(c.k)}" ${x.color === c.k ? 'selected' : ''}>${esc(c.n)}</option>`).join('')}</select>`;
  const until = st.focus.on ? new Date(st.focus.until) : null;
  box.innerHTML = `
  <h2>스페이스</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>로그인을 따로 쓰는 창</b><small>스페이스마다 로그인 · 쿠키 · 사이트 저장공간이 따로라서, 같은 사이트에 다른 계정으로 동시에 들어갈 수 있어요. 북마크와 방문 기록은 함께 써요.</small></span>
      <button class="btn pri" id="spadd" ${st.spaces.length >= st.spaceMax ? 'disabled' : ''}>새 스페이스</button></div>
    ${st.spaces.map(x => `<div class="row"><span class="lt spdot gk-${esc(x.color)}"></span>
      <input class="in" data-spname="${esc(x.id)}" value="${esc(x.name)}" maxlength="24" aria-label="스페이스 이름">${colorSel(x)}
      <button class="btn" data-spopen="${esc(x.id)}">열기</button><button class="ibtn danger" data-spdel="${esc(x.id)}" title="스페이스 지우기">${IC.trash}</button></div>`).join('')
      || '<div class="row"><span class="tx"><small>아직 만든 스페이스가 없어요. 회사 · 개인 · 부계정처럼 나눠 써 보세요.</small></span></div>'}
  </div>

  <h2>집중 모드</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>${st.focus.on ? '지금 집중하는 중' : '딴짓 사이트 막기'}</b><small>${st.focus.on ? esc(until.getHours() + '시 ' + String(until.getMinutes()).padStart(2, '0') + '분') + '까지 아래 사이트를 막아요.' : '정한 시간 동안 아래 사이트를 열면 대신 집중 화면을 보여 줘요. 시간이 끝나면 알려 주고, 막았던 탭은 원래 페이지로 돌아가요.'}</small></span>
      ${st.focus.on ? '<button class="btn" id="fstop">끝내기</button>' : [25, 50, 90].map(m => `<button class="btn" data-fstart="${m}">${m}분</button>`).join('')}</div>
    <div class="row col"><span class="tx"><b>막을 사이트</b><small>한 줄에 하나씩 (예: youtube.com). 하위 주소도 함께 막아요.</small></span>
      <textarea class="in ta" id="fblock" rows="6" spellcheck="false">${esc(st.focus.block.join('\n'))}</textarea>
      <div class="acts"><button class="btn" id="fdef">처음 목록으로</button><button class="btn pri" id="fsave">저장</button></div></div>
  </div>

  <h2>모든 사이트 어둡게</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>밝은 사이트를 어둡게 바꾸기</b><small>밝은 배경의 사이트만 색을 뒤집어 어둡게 보여 줘요. 이미 어두운 사이트와 사진 · 영상은 그대로예요. 페이지에서 오른쪽 클릭으로 사이트마다 끌 수 있어요.</small></span>${swc(st.dark, 'darkon')}</div>
    ${st.noDark.map(h => `<div class="row"><span class="lt">${esc(letter('https://' + h))}</span><span class="tx"><b>${esc(h)}</b><small>어둡게 하지 않는 사이트</small></span><button class="ibtn" data-nodark="${esc(h)}" title="다시 어둡게">${IC.x}</button></div>`).join('')}
  </div>

  <h2>웹 패널</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>아무 사이트나 옆 칸에</b><small>사이드바 단추를 누르고 '지금 페이지를 웹 패널로 넣기'를 고르거나, 여기에서 주소를 넣으세요. 좁은 칸에 맞게 휴대폰 화면으로 열어요.</small></span></div>
    <div class="row"><input class="in" id="wpurl" placeholder="https://" spellcheck="false"><button class="btn" id="wpadd">넣기</button></div>
    ${st.webPanels.map(p => `<div class="row"><span class="lt">${esc(letter(p.url))}</span><span class="tx"><b>${esc(p.title || host(p.url))}</b><small>${esc(p.url)}</small></span><button class="ibtn danger" data-wpdel="${esc(p.id)}" title="빼기">${IC.trash}</button></div>`).join('')}
  </div>

  <h2>설치한 앱</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>사이트를 앱처럼</b><small>메뉴 → 설치한 앱 → '이 사이트를 앱으로 설치'. 탭과 주소창 없는 창으로 열려요.${st.shortcuts ? ' 시작 메뉴와 바탕 화면에 바로 가기도 만들어요.' : ' 이 설치본에서는 시작 메뉴 바로 가기를 만들지 않아요. 메뉴와 Ctrl+K 에서 열 수 있어요.'}</small></span></div>
    ${st.apps.map(a => `<div class="row">${a.icon ? `<span class="lt fav"><img src="${esc(a.icon)}" alt=""></span>` : `<span class="lt">${esc(letter(a.url))}</span>`}
      <input class="in" data-appname="${esc(a.id)}" value="${esc(a.name)}" maxlength="40" aria-label="앱 이름"><small class="dim">${esc(host(a.url))}${a.space ? ' · ' + esc(a.space) : ''}</small>
      <button class="btn" data-appopen="${esc(a.id)}">열기</button><button class="ibtn danger" data-appdel="${esc(a.id)}" title="앱 지우기">${IC.trash}</button></div>`).join('')}
  </div>`;
  const on = (sel, ev, fn) => box.querySelectorAll(sel).forEach(el => el.addEventListener(ev, fn));
  on('#spadd', 'click', async () => { const x = await call('space-add'); if (x) toast(`'${x.name}' 스페이스를 만들었어요.`); drawB3(); });
  on('[data-spname]', 'change', async e => { await call('space-set', e.target.dataset.spname, { name: e.target.value }); toast('이름을 바꿨어요.'); });
  on('[data-spcolor]', 'change', async e => { await call('space-set', e.target.dataset.spcolor, { color: e.target.value }); drawB3(); });
  on('[data-spopen]', 'click', e => call('space-open', e.currentTarget.dataset.spopen));
  on('[data-spdel]', 'click', async e => { if (await call('space-del', e.currentTarget.dataset.spdel)) { toast('스페이스를 지웠어요.'); drawB3(); } });
  on('[data-fstart]', 'click', async e => { await call('focus-set', $('#fblock').value.split(/\n+/)); await call('focus-start', +e.currentTarget.dataset.fstart); toast('집중 모드를 시작했어요.'); drawB3(); });
  on('#fstop', 'click', async () => { await call('focus-stop'); toast('집중 모드를 끝냈어요.'); drawB3(); });
  on('#fsave', 'click', async () => { const l = await call('focus-set', $('#fblock').value.split(/\n+/)); $('#fblock').value = l.join('\n'); toast(`사이트 ${l.length}개를 막도록 저장했어요.`); });
  on('#fdef', 'click', () => { $('#fblock').value = st.focus.def.join('\n'); });
  on('#darkon', 'change', async e => { await call('dark-set', e.target.checked); toast(e.target.checked ? '밝은 사이트를 어둡게 보여 줘요.' : '사이트를 원래 색으로 보여 줘요.'); });
  on('[data-nodark]', 'click', async e => { await call('dark-site', e.currentTarget.dataset.nodark); drawB3(); });
  on('#wpadd', 'click', async () => { if (await call('wp-add', $('#wpurl').value)) { toast('웹 패널에 넣었어요.'); drawB3(); } else toast('주소를 확인해 주세요. (최대 12개)'); });
  on('[data-wpdel]', 'click', async e => { await call('wp-del', e.currentTarget.dataset.wpdel); drawB3(); });
  on('[data-appname]', 'change', async e => { await call('app-rename', e.target.dataset.appname, e.target.value); toast('앱 이름을 바꿨어요.'); });
  on('[data-appopen]', 'click', e => call('app-open', e.currentTarget.dataset.appopen));
  on('[data-appdel]', 'click', async e => { if (await call('app-remove', e.currentTarget.dataset.appdel)) { toast('앱을 지웠어요.'); drawB3(); } });
}

/* ---------------- 페이지 번역 (영어 → 한국어, 이 컴퓨터 안에서) ---------------- */
async function drawTrSet() {
  const box = $('#trset'); if (!box) return;
  const st = await call('tr-state');
  const mb = n => (n / 1048576).toFixed(0) + 'MB';
  const m = st.model;
  box.innerHTML = `
  <h2>페이지 번역</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>영어 페이지는 항상 한국어로 번역</b><small>영어 페이지를 열면 바로 번역해요. 끄면 크롬처럼 사이트마다 한 번 "번역할까요?"를 물어봐요. 주소창의 번역 단추로 원문을 다시 볼 수 있어요.</small></span><label class="sw"><input type="checkbox" id="trautoset" ${st.auto ? 'checked' : ''}><i></i></label></div>
    <div class="row"><span class="tx"><b>번역 모델</b><small>${!st.engine ? '이 Finder 에는 번역 엔진이 들어 있지 않아요. 새 버전으로 업데이트해 주세요.'
      : st.dl ? '받는 중… ' + mb(st.dl.got) + (st.dl.total ? ' / ' + mb(st.dl.total) : '')
      : m ? '받아 둠 · ' + mb(m.size) + ' · 인터넷 없이 이 컴퓨터 안에서 번역해요. 페이지의 글은 밖으로 나가지 않아요.'
      : '아직 받지 않았어요. 처음 번역할 때 한 번만 받아요 (약 250MB).'}</small></span>
      ${st.engine && !st.dl ? (m ? '<button class="btn danger" id="trdel">지우기</button>' : '<button class="btn" id="trget">지금 받기</button>') : ''}</div>
    ${m && m.model ? `<div class="row"><span class="tx"><small>번역 모델: ${esc(m.by || 'OPUS-MT')} (${esc(m.model)}) · ${esc(m.license || '')}</small></span></div>` : ''}
    ${st.never.map(h => `<div class="row"><span class="lt">${esc(h.charAt(0).toUpperCase())}</span><span class="tx"><b>${esc(h)}</b><small>번역하지 않는 사이트</small></span><button class="ibtn" data-trnever="${esc(h)}" title="목록에서 빼기">${IC.x}</button></div>`).join('')}
  </div>`;
  const on = (sel, ev, fn) => box.querySelectorAll(sel).forEach(el => el.addEventListener(ev, fn));
  on('#trautoset', 'change', async e => { await call('tr-auto', e.target.checked); toast(e.target.checked ? '영어 페이지를 열면 바로 번역해요.' : '사이트마다 번역할지 물어볼게요.'); });
  on('#trget', 'click', async e => {
    e.target.disabled = true; toast('번역 모델을 받고 있어요.');
    const poll = setInterval(drawTrSet, 1000);
    const r = await call('tr-model-get'); clearInterval(poll);
    toast(r && r.ok ? '번역 모델을 받았어요.' : r && r.msg === 'NOMODEL' ? '번역 모델이 아직 준비되지 않았어요.' : '번역 모델을 받지 못했어요. 인터넷 연결을 확인해 주세요.');
    drawTrSet();
  });
  on('#trdel', 'click', async () => { await call('tr-model-del'); toast('번역 모델을 지웠어요. 다음에 번역할 때 다시 받아요.'); drawTrSet(); });
  on('[data-trnever]', 'click', async e => { await call('tr-never-del', e.currentTarget.dataset.trnever); drawTrSet(); });
}
