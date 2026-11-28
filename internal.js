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

  <h2>탭 절전</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>오래 안 본 탭 잠재우기</b><small>잠든 탭은 메모리를 거의 쓰지 않아요. 누르면 그 주소를 다시 열어요. 소리가 나는 탭과 보고 있는 탭은 잠재우지 않아요.</small></span>
      <select id="sleep">${[[0, '끄기'], [15, '15분 뒤'], [30, '30분 뒤'], [60, '1시간 뒤'], [120, '2시간 뒤']].map(([v, n]) => `<option value="${v}" ${+S.sleep === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
  </div>

  <h2>검색</h2>
  <div class="card"><div class="row"><span class="tx"><b>주소창에서 쓸 검색 엔진</b><small>주소가 아닌 말을 입력하면 이 검색 엔진으로 찾아요.</small></span>
    <select id="search">${Object.entries(st.engines).map(([k, n]) => `<option value="${k}" ${S.search === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div></div>

  <h2>다운로드</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>저장 위치</b><small id="dldir">${esc(st.dlDir)}</small></span>
      ${S.dlDir ? '<button class="btn" id="dlreset">기본 폴더로</button>' : ''}<button class="btn" id="dlpick">바꾸기</button></div>
    <div class="row"><span class="tx"><b>받기 전에 저장 위치 묻기</b></span>${sw('dlask', S.dlAsk)}</div>
  </div>

  <h2>광고 · 추적 차단</h2>
  <div class="card">
    <div class="row"><span class="tx"><b>광고와 추적 막기</b><small>${st.ad.ready ? 'EasyList · EasyPrivacy 목록으로 광고와 추적 요청을 막아요.' : '차단 목록을 아직 받지 못했어요. 인터넷에 연결되면 자동으로 받아요.'}</small></span>${sw('adon', st.ad.on)}</div>
    <div class="row"><span class="tx"><b>한국 사이트 광고 목록 함께 쓰기</b><small>YousList — 네이버 · 다음 · 커뮤니티 같은 한국 사이트 광고를 더 막아요.</small></span>${sw('adkr', S.adKr)}</div>
    <div class="row"><span class="tx"><b>차단 목록 새로 받기</b><small>목록은 7일마다 자동으로 새로 받아요.</small></span><button class="btn" id="adref">지금 받기</button></div>
  </div>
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
  <div class="card"><div class="row"><span class="tx"><b>Paticle Finder ${esc(st.version)}</b><small>${st.update.packaged ? '새 버전이 나오면 자동으로 받아요.' : '개발용 실행(npm start)에서는 업데이트를 확인하지 않아요.'}</small></span><button class="btn" id="upd">업데이트 확인</button></div></div>`;

  const set = (k, v) => call('set', k, v).then(() => toast('저장했어요.'));
  V.querySelectorAll('input[name=newtab]').forEach(r => r.addEventListener('change', () => set('newtab', r.value)));
  drawPasswords(); drawPerms(); drawSync();
  V.querySelectorAll('input[name=startup]').forEach(r => r.addEventListener('change', () => set('startup', r.value)));
  V.querySelectorAll('input[name=home]').forEach(r => r.addEventListener('change', () => { if (r.value === '') { $('#homeurl').value = ''; set('home', ''); } else $('#homeurl').focus(); }));
  $('#homesave').addEventListener('click', () => {
    let v = $('#homeurl').value.trim(); if (v && !/^https?:\/\//i.test(v)) v = 'https://' + v;
    if (v && !/^https?:\/\/\S+\.\S+/i.test(v)) { toast('주소를 다시 확인해 주세요.'); return; }
    call('set', 'home', v).then(s => { $('#homeurl').value = s.home; V.querySelector(`input[name=home][value="${s.home ? 'custom' : ''}"]`).checked = true; toast(s.home ? '홈 화면 주소를 저장했어요.' : 'Paticle 홈으로 돌아갔어요.'); });
  });
  $('#search').addEventListener('change', e => set('search', e.target.value));
  $('#sleep').addEventListener('change', e => set('sleep', +e.target.value));
  $('#dlpick').addEventListener('click', () => call('pick-dl-dir').then(() => settingsPage()));
  const r = $('#dlreset'); if (r) r.addEventListener('click', () => call('set', 'dlDir', '').then(() => settingsPage()));
  $('#dlask').addEventListener('change', e => set('dlAsk', e.target.checked));
  $('#adon').addEventListener('change', e => call('ad-on', e.target.checked).then(on => toast(on ? '광고·추적 차단을 켰어요.' : '광고·추적 차단을 껐어요.')));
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
  html += d.list.length ? d.list.map(p => `<div class="row"><span class="lt">${esc(letter(p.origin))}</span><span class="tx"><b>${esc(host(p.origin))}</b><small>${esc(p.username || '(아이디 없음)')} · <span class="pwv" data-v="${esc(p.id)}">••••••••</span></small></span>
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
  const d = await call('newtab');
  $('#ntq').placeholder = d.engine + ' 검색 또는 주소 입력';
  // 사이트 아이콘은 Finder 가 저장해 둔 그림(data:)만 쓴다. 없으면 첫 글자
  const ico = (h, icon) => /^data:image\//.test(icon || '') ? `<span class="lt fav"><img src="${esc(icon)}" alt=""></span>` : `<span class="lt">${esc((h || '?').charAt(0).toUpperCase())}</span>`;
  const tile = (u, title, h, rm, icon) => `<a class="tile" href="${esc(u)}" title="${esc(title)}">${ico(h, icon)}<b>${esc(title)}</b>${rm ? `<button class="tx" data-hide="${esc(h)}" title="숨기기">${IC.x}</button>` : ''}</a>`;
  $('#tiles').innerHTML = d.tiles.map(t => tile(t.url, t.title.length > 24 ? t.host : t.title, t.host, true, t.icon)).join('');
  $('#tiles-h').hidden = !d.tiles.length;
  $('#bms').innerHTML = d.bookmarks.map(b => tile(b.url, b.title || host(b.url), host(b.url), false, b.icon)).join('');
  $('#bm-h').hidden = !d.bookmarks.length;
}
function newtabWire() {
  $('#ntf').addEventListener('submit', e => { e.preventDefault(); const v = $('#ntq').value.trim(); if (v) call('go', v); });
  document.addEventListener('click', async e => { const h = e.target.closest('[data-hide]'); if (h) { e.preventDefault(); e.stopPropagation(); await call('nt-hide', h.dataset.hide); newtabPage(); } });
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

if (API) {
  if (PAGE === 'settings') settingsPage();
  else if (PAGE === 'history') { historyWire(); historyPage(); }
  else if (PAGE === 'bookmarks') { bookmarksWire(); bookmarksPage(); }
  else if (PAGE === 'newtab') { newtabWire(); newtabPage(); try { window.finderInt.onIcons(() => newtabPage()); } catch (e) {} }
  // 다른 창에서 바뀐 내용이 있으면 화면으로 돌아올 때 새로 그린다
  window.addEventListener('focus', () => { if (PAGE === 'history') historyPage(true); else if (PAGE === 'bookmarks' && !EDIT) bookmarksPage(true); });
}
