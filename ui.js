// Paticle Finder 겉 화면: 탭 줄 · 주소 줄. 탭 안의 웹 페이지는 메인 프로세스가 그린다.
'use strict';
const F = window.finder;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IC = {
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 4l9 16H3l9-16z"/><path d="M12 10v4M12 17h.01"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  page: '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
  snd: '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M16 9l5 6M21 9l-5 6"/></svg>',
};

let S = { tabs: [], active: 0, incognito: false };
let editing = false, dragId = 0;
const cur = () => S.tabs.find(t => t.id === S.active);

if (new URLSearchParams(location.search).get('incognito') === '1') document.body.classList.add('incognito');

/* ---------- 주소 보기 ---------- */
function shown(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    if (u.hostname === 'paticle.com' && u.pathname === '/' && u.searchParams.get('q')) return u.searchParams.get('q');
    if (u.href === 'https://paticle.com/') return '';
    if (u.href === 'finder://newtab/') return '';
    if (u.protocol === 'finder:') return u.href.replace(/\/$/, '');
    return decodeURI(url);
  } catch (e) { return url; }
}
function secureIcon(t) {
  const el = $('secure');
  let u = null; try { u = new URL(t ? t.url : ''); } catch (e) {}
  if (!u || (u.hostname === 'paticle.com' && !shown(t.url)) || u.href === 'finder://newtab/') { el.innerHTML = IC.search; el.className = 'sec'; el.title = ''; el.disabled = true; return; }
  el.disabled = false;
  if (u.protocol === 'https:') { el.innerHTML = IC.lock; el.className = 'sec'; el.title = '안전한 연결 (HTTPS)'; }
  else if (u.protocol === 'http:') { el.innerHTML = IC.warn; el.className = 'sec warn'; el.title = '주의: 안전하지 않은 연결 (HTTP)'; }
  else { el.innerHTML = IC.page; el.className = 'sec'; el.title = ''; }
}

/* ---------- 그리기 ---------- */
let renaming = 0;
function drawTabs() {
  if (renaming) return;   // 그룹 이름을 고치는 중에는 탭 줄을 다시 그리지 않는다
  const box = $('tabs');
  const pins = S.tabs.filter(t => t.pinned).length;
  const G = new Map((S.groups || []).map(g => [g.id, g]));
  const folded = t => { const g = t.group && G.get(t.group); return !!(g && g.collapsed); };
  const open = S.tabs.filter(t => !t.pinned && !folded(t)).length;
  const w = box.parentElement.clientWidth - 146 - 80 - pins * 44 - G.size * 56;
  const each = open ? w / open : 220;
  let prevG = 0;
  box.innerHTML = S.tabs.map(t => {
    // 그룹이 시작되는 자리에 그룹 이름표를 넣는다. 접힌 그룹의 탭은 숨긴다
    let chip = '';
    if (t.group && t.group !== prevG && G.get(t.group)) {
      const g = G.get(t.group), n = S.tabs.filter(x => x.group === g.id).length;
      chip = `<div class="grp gk-${esc(g.color)}${g.collapsed ? ' fold' : ''}${g.name ? '' : ' noname'}" data-gid="${g.id}" title="${esc((g.name || '이름 없는 그룹') + ' · 탭 ' + n + '개 · 누르면 ' + (g.collapsed ? '펼치기' : '접기'))}"><span class="gn">${esc(g.name)}</span>${g.collapsed ? `<span class="gc">${n}</span>` : ''}</div>`;
    }
    prevG = t.group || 0;
    if (folded(t)) return chip;
    const gs = t.group && G.get(t.group) ? ` g gk-${esc(G.get(t.group).color)}` : '';   // 겉 화면은 인라인 style 을 막아 두어서 색은 클래스로
    return chip + tabHTML(t, each, gs);
  }).join('');
  box.querySelectorAll('.tab img').forEach(i => i.addEventListener('error', () => { i.replaceWith(Object.assign(document.createElement('span'), { className: 'dot' })); }));
}
function tabHTML(t, each, gs) {
  {
    const fav = t.loading ? '<span class="spin"></span>' : t.favicon ? `<img src="${esc(t.favicon)}" alt="" draggable="false">` : '<span class="dot"></span>';
    const title = t.error ? '페이지를 열 수 없음' : (t.title || shown(t.url) || '새 탭');
    const tip = title + (t.sleeping ? ' (잠자는 탭 · 누르면 다시 열려요)' : '');
    if (t.pinned) return `<div class="tab pin${t.id === S.active ? ' on' : ''}${t.sleeping ? ' zz' : ''}" role="tab" aria-selected="${t.id === S.active}" data-id="${t.id}" draggable="true" title="${esc(tip)}"><span class="fav">${fav}</span>${t.muted ? '<span class="pm">' + IC.mute + '</span>' : ''}</div>`;
    return `<div class="tab${t.id === S.active ? ' on' : ''}${each < 92 ? ' narrow' : ''}${t.split ? ' sp' : ''}${t.sleeping ? ' zz' : ''}${gs}" role="tab" aria-selected="${t.id === S.active}" data-id="${t.id}" draggable="true" title="${esc(tip)}">
      <span class="fav">${fav}</span><span class="tt">${esc(title)}</span>
      ${t.audible || t.muted ? `<button class="snd" data-mute="${t.id}" title="${t.muted ? '소리 켜기' : '소리 끄기'}" aria-label="${t.muted ? '소리 켜기' : '소리 끄기'}">${t.muted ? IC.mute : IC.snd}</button>` : ''}
      <button class="x" data-close="${t.id}" title="탭 닫기 (Ctrl+W)" aria-label="탭 닫기">${IC.x}</button></div>`;
  }
}
function drawBar() {
  const t = cur();
  $('back').disabled = !(t && t.canBack);
  $('fwd').disabled = !(t && t.canFwd);
  $('reload').classList.toggle('loading', !!(t && t.loading));
  $('reload').title = t && t.loading ? '중지 (Esc)' : '새로고침 (F5)';
  $('progress').hidden = !(t && t.loading);
  if (!editing) $('addr').value = t ? shown(t.url) : '';
  secureIcon(t);
  $('star').classList.toggle('on', !!(t && t.bookmarked)); $('star').setAttribute('aria-pressed', t && t.bookmarked ? 'true' : 'false');
  $('star').hidden = !(t && /^https?:/.test(t.url || '')) || S.incognito;
  const rd = $('reader'); rd.hidden = !(t && (t.reader || (/^https?:/.test(t.url || '') && !/^https:\/\/(www\.)?paticle\.com\//.test(t.url || ''))));
  rd.classList.toggle('on', !!(t && t.reader)); rd.setAttribute('aria-pressed', t && t.reader ? 'true' : 'false');
  $('side').classList.toggle('on', !!S.side); $('side').setAttribute('aria-pressed', S.side ? 'true' : 'false'); $('side').hidden = !!S.incognito;
  const sh = $('shield'), web = !!(t && /^https?:/.test(t.url || '')) && !/^https:\/\/(www\.)?paticle\.com\//.test(t.url || '');
  sh.hidden = !web || !t.shield || t.shield === 'none';
  if (!sh.hidden) {
    sh.className = 'shield ' + t.shield;
    $('shieldn').textContent = t.shield === 'on' && t.blocked ? (t.blocked > 99 ? '99+' : String(t.blocked)) : '';
    sh.title = t.shield === 'on' ? `광고·추적 ${t.blocked || 0}개 차단함` : t.shield === 'allow' ? '이 사이트는 차단하지 않아요' : '광고·추적 차단 꺼짐';
  }
  const z = t ? Math.round((t.zoom || 1) * 100) : 100;
  $('zoom').hidden = z === 100; $('zoom').textContent = z + '%';
}
function draw() { drawTabs(); drawBar(); }

F.on('tabs', d => { S = d; document.body.classList.toggle('incognito', !!d.incognito); draw(); });
window.addEventListener('resize', drawTabs);

/* ---------- 탭 줄 ---------- */
$('tabs').addEventListener('mousedown', e => {
  const tab = e.target.closest('.tab'); if (!tab) return;
  if (e.button === 1) { e.preventDefault(); F.send('close-tab', +tab.dataset.id); return; }   // 가운데 클릭: 닫기
  if (e.button === 0 && !e.target.closest('button')) F.send('activate', +tab.dataset.id);
});
/* 그룹 이름표: 누르면 접기/펴기, 오른쪽 클릭은 그룹 메뉴, 두 번 누르면 이름 바꾸기 */
let gClickT = 0;
$('tabs').addEventListener('click', e => {
  const g = e.target.closest('.grp'); if (!g || e.target.closest('input')) return;
  clearTimeout(gClickT); gClickT = setTimeout(() => F.send('group', { act: 'toggle', gid: +g.dataset.gid }), 220);
});
$('tabs').addEventListener('dblclick', e => { const g = e.target.closest('.grp'); if (!g) return; clearTimeout(gClickT); const G = (S.groups || []).find(x => x.id === +g.dataset.gid); renameGroup(+g.dataset.gid, G ? G.name : ''); });
function renameGroup(gid, name) {
  const g = document.querySelector(`.grp[data-gid="${gid}"]`); if (!g) return;
  g.classList.remove('noname');
  g.innerHTML = '<input class="gin" maxlength="40" spellcheck="false" placeholder="그룹 이름" aria-label="그룹 이름">';
  const i = g.querySelector('input'); i.value = name || ''; editing = true; renaming = gid; i.focus(); i.select();
  let done = false;
  const fin = ok => { if (done) return; done = true; editing = false; renaming = 0; if (ok) F.send('group', { act: 'rename', gid, name: i.value }); drawTabs(); };
  i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); else if (e.key === 'Escape') fin(false); });
  i.addEventListener('blur', () => fin(true));
  i.addEventListener('mousedown', e => e.stopPropagation());
}
F.on('group-rename', d => { if (d) renameGroup(+d.gid, d.name); });
$('tabs').addEventListener('contextmenu', e => {
  const gc = e.target.closest('.grp'); if (gc) { e.preventDefault(); F.send('group', { act: 'menu', gid: +gc.dataset.gid, x: e.clientX, y: e.clientY }); return; }
  const tab = e.target.closest('.tab'); if (!tab) return;
  e.preventDefault(); F.send('tab-menu', { id: +tab.dataset.id, x: e.clientX, y: e.clientY });
});
$('tabs').addEventListener('click', e => {
  const c = e.target.closest('[data-close]'); if (c) { e.stopPropagation(); F.send('close-tab', +c.dataset.close); return; }
  const m = e.target.closest('[data-mute]'); if (m) { e.stopPropagation(); F.send('mute', +m.dataset.mute); }
});
$('tabs').addEventListener('dragstart', e => { const t = e.target.closest('.tab'); if (!t) return; dragId = +t.dataset.id; e.dataTransfer.effectAllowed = 'move'; });
$('tabs').addEventListener('dragover', e => {
  const t = e.target.closest('.tab'); if (!t || !dragId) return; e.preventDefault();
  document.querySelectorAll('.tab').forEach(x => x.classList.remove('drop-l', 'drop-r'));
  const r = t.getBoundingClientRect(); t.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-l' : 'drop-r');
});
$('tabs').addEventListener('drop', e => {
  const t = e.target.closest('.tab'); if (!t || !dragId) return; e.preventDefault();
  const ids = S.tabs.map(x => x.id).filter(x => x !== dragId);
  const r = t.getBoundingClientRect(); let to = ids.indexOf(+t.dataset.id); if (e.clientX >= r.left + r.width / 2) to++;
  F.send('move-tab', { id: dragId, to }); dragId = 0;
});
$('tabs').addEventListener('dragend', e => {
  // 탭 줄 밖(아래쪽이나 창 바깥)에 놓으면 새 창으로 빼기 · 다른 창 탭 줄 위면 그 창으로
  if (dragId && e.dataTransfer && e.dataTransfer.dropEffect === 'none') {
    const out = e.clientY > 60 || e.clientY < -10 || e.clientX < -10 || e.clientX > innerWidth + 10;
    if (out && (e.screenX || e.screenY)) F.send('tab-detach', { id: dragId, x: e.screenX, y: e.screenY });
  }
  dragId = 0; document.querySelectorAll('.tab').forEach(x => x.classList.remove('drop-l', 'drop-r')); });
$('newtab').addEventListener('click', () => F.send('new-tab'));
$('strip').addEventListener('dblclick', e => { if (e.target.classList.contains('drag')) F.send('new-tab'); });

/* ---------- 주소 줄 ---------- */
$('back').addEventListener('click', () => F.send('back'));
$('fwd').addEventListener('click', () => F.send('forward'));
$('reload').addEventListener('click', e => { const t = cur(); if (t && t.loading) F.send('stop'); else F.send('reload', e.shiftKey); });
$('home').addEventListener('click', () => F.send('home'));
$('zoom').addEventListener('click', () => F.send('zoom', 0));
$('star').addEventListener('click', () => F.send('bookmark'));
$('reader').addEventListener('click', () => F.send('reader'));
$('side').addEventListener('click', () => { const r = $('side').getBoundingClientRect(); F.send('side', { x: r.left - 150, y: r.bottom + 4 }); });
/* 주소창 · 찾기 칸 오른쪽 클릭: 잘라내기 · 복사 · 붙여넣기 · 붙여넣고 이동 */
document.addEventListener('contextmenu', e => {
  const el = e.target.closest('input'); if (!el) return;
  e.preventDefault();
  F.send('edit-menu', { x: e.clientX, y: e.clientY, sel: el.selectionStart !== el.selectionEnd, addr: el.id === 'addr' });
});

/* ---------- 사이트 정보 (자물쇠) ---------- */
const SP = $('sitep');
const PERM_V = { '': '묻기', allow: '허용', block: '차단' };
async function openSite() {
  const d = await F.site(); if (!d) return;
  const lock = d.internal ? '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/></svg>' : d.secure ? IC.lock : IC.warn;
  SP.innerHTML = `<header><span class="si ${d.secure || d.internal ? 'ok' : 'warn'}">${lock}</span><div><b>${esc(d.host || '')}</b><small>${d.internal ? 'Paticle Finder 안쪽 화면' : d.secure ? '안전한 연결이에요 (HTTPS)' : '안전하지 않은 연결이에요. 비밀번호나 카드 정보를 입력하지 마세요.'}</small></div></header>` +
    (d.perms.length ? `<h4>권한${d.incognito ? ' (시크릿 창: 이 창을 닫으면 잊어요)' : ''}</h4>` + d.perms.map(p => `<label class="pr"><span>${esc(p.label)}</span><select data-perm="${p.k}" ${d.incognito ? 'disabled' : ''}>${Object.entries(PERM_V).map(([v, n]) => `<option value="${v}" ${p.v === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('') : '') +
    (d.origin ? `<div class="sb"><span>광고·추적 차단</span><b>${!d.adOn ? '꺼짐' : d.adAllowed ? '이 사이트는 끔' : '켜짐'}</b></div>` +
      (d.passwords ? `<div class="sb"><span>저장된 비밀번호</span><b>${d.passwords}개</b></div>` : '') +
      `<footer><button type="button" class="lk" data-sact="clear">이 사이트 데이터 삭제</button><button type="button" class="lk" data-sact="settings">사이트 설정</button></footer>` : '');
  SP.dataset.origin = d.origin || '';
  SP.hidden = false; setOverlay();
}
function closeSite() { if (SP.hidden) return; SP.hidden = true; setOverlay(); }
$('secure').addEventListener('click', () => SP.hidden ? openSite() : closeSite());
SP.addEventListener('change', e => { const s = e.target.closest('[data-perm]'); if (s) { F.send('site-perm', { origin: SP.dataset.origin, k: s.dataset.perm, v: s.value }); toast('권한을 바꿨어요. 새로고침하면 적용돼요.'); } });
SP.addEventListener('click', e => {
  const a = e.target.closest('[data-sact]'); if (!a) return;
  if (a.dataset.sact === 'clear') F.send('site-clear', SP.dataset.origin); else F.send('open-internal', 'settings');
  closeSite();
});
document.addEventListener('mousedown', e => { if (!SP.hidden && !e.target.closest('#sitep') && !e.target.closest('#secure')) closeSite(); });

/* ---------- 비밀번호 저장 묻기 ---------- */
const PA = $('pwask'); let pwId = 0;
F.on('pw-ask', d => {
  pwId = d.id;
  $('pwt').textContent = d.update ? '비밀번호를 바꿀까요?' : '비밀번호를 저장할까요?';
  $('pwd').textContent = d.host + (d.username ? ' · ' + d.username : '');
  PA.hidden = false; setOverlay();
});
PA.addEventListener('click', e => { const b = e.target.closest('[data-pw]'); if (!b) return; F.send('pw-answer', { id: pwId, act: b.dataset.pw }); PA.hidden = true; setOverlay(); });
$('shield').addEventListener('click', () => { const r = $('shield').getBoundingClientRect(); F.send('shield', { x: r.left, y: r.bottom + 4 }); });
$('menu').addEventListener('click', () => { const r = $('menu').getBoundingClientRect(); F.send('menu', { x: r.right - 240, y: r.bottom + 2 }); });
const addr = $('addr');
addr.addEventListener('focus', () => { editing = true; setTimeout(() => addr.select(), 0); });
addr.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== addr) { editing = false; closeSugg(); drawBar(); } }, 120); });

/* ---------- 주소 자동 완성 (북마크·방문 기록) ---------- */
const SG = $('sugg');
let sugg = [], sel = -1, sugSeq = 0;
const SI = {
  bookmark: '<svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.9 6.4.6-4.8 4.3 1.4 6.2L12 16.9 6.4 20l1.4-6.2L3 9.5l6.4-.6L12 3z"/></svg>',
  history: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  search: IC.search,
};
function placeSugg() { const r = $('omni').getBoundingClientRect(); SG.style.left = r.left + 'px'; SG.style.width = r.width + 'px'; }
function drawSugg() {
  if (!sugg.length) { closeSugg(); return; }
  placeSugg();
  SG.innerHTML = sugg.map((x, i) => `<li role="option" data-i="${i}" class="${i === sel ? 'on' : ''}" aria-selected="${i === sel}">${SI[x.kind] || SI.history}<span class="st"><b>${esc(x.kind === 'search' ? x.title : (x.title || shown(x.url)))}</b>${x.kind === 'search' ? '' : `<small>${esc(shown(x.url))}</small>`}</span>${x.kind === 'bookmark' ? '<span class="k">북마크</span>' : ''}</li>`).join('');
  if (SG.hidden) { SG.hidden = false; setOverlay(); }
}
function closeSugg() { if (!SG.hidden) { SG.hidden = true; setOverlay(); } sugg = []; sel = -1; }
function setOverlay() { F.send('overlay', !$('sugg').hidden || !$('dlp').hidden || !$('sitep').hidden || !$('pwask').hidden); }
addr.addEventListener('input', async () => {
  const q = addr.value.trim(), my = ++sugSeq;
  if (!q) { closeSugg(); return; }
  const list = await F.suggest(q);
  if (my !== sugSeq || document.activeElement !== addr) return;
  sugg = [{ kind: 'search', title: `Paticle에서 "${q}" 검색`, q }].concat(list);
  sel = -1; drawSugg();
});
addr.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중에는 건드리지 않는다
  if (e.key === 'Escape') { if (!SG.hidden) { closeSugg(); return; } editing = false; drawBar(); addr.blur(); return; }
  if (SG.hidden || !sugg.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    sel = e.key === 'ArrowDown' ? Math.min(sugg.length - 1, sel + 1) : Math.max(-1, sel - 1);
    const x = sugg[sel]; if (x && x.kind !== 'search') addr.value = x.url;
    drawSugg();
  }
});
SG.addEventListener('mousedown', e => {
  const li = e.target.closest('li'); if (!li) return;
  e.preventDefault();
  const x = sugg[+li.dataset.i]; if (!x) return;
  go(x.kind === 'search' ? x.q : x.url);
});
// 목록 바깥(투명한 곳)을 누르면 닫는다
document.addEventListener('mousedown', e => { const el = e.target && e.target.closest ? e.target : document.body; if (!SG.hidden && !el.closest('#sugg') && !el.closest('#omni')) { closeSugg(); addr.blur(); } });
window.addEventListener('resize', () => { if (!SG.hidden) placeSugg(); });
function go(v) { closeSugg(); editing = false; addr.blur(); F.send('navigate', { input: v }); }
$('omni').addEventListener('submit', e => {
  e.preventDefault();
  const x = sel >= 0 ? sugg[sel] : null;
  const v = x ? (x.kind === 'search' ? x.q : x.url) : addr.value.trim();
  if (v) go(v);
});
F.on('focus-address', () => { addr.focus(); addr.select(); });

/* ---------- 페이지에서 찾기 ---------- */
const fq = $('findq');
function openFind() { $('find').hidden = false; fq.focus(); fq.select(); }
function closeFind() { $('find').hidden = true; $('findn').textContent = ''; F.send('find-stop'); }
F.on('find-open', openFind);
F.on('find-result', r => { $('findn').textContent = r.total ? `${r.active}/${r.total}` : '0/0'; });
fq.addEventListener('input', () => { if (fq.value) F.send('find', { text: fq.value }); else { $('findn').textContent = ''; F.send('find-stop'); } });
fq.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); if (fq.value) F.send('find', { text: fq.value, forward: !e.shiftKey, findNext: true }); }
  else if (e.key === 'Escape') closeFind();
});
$('findup').addEventListener('click', () => fq.value && F.send('find', { text: fq.value, forward: false, findNext: true }));
$('finddn').addEventListener('click', () => fq.value && F.send('find', { text: fq.value, forward: true, findNext: true }));
$('findx').addEventListener('click', closeFind);

/* ---------- 알림 · 다운로드 ---------- */
let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3500); }
F.on('toast', toast);
/* 자동 업데이트: 새 버전을 다 받으면 "업데이트" 단추가 나타난다 */
function drawUpd(st) { const b = $('upd'); if (!st) return; b.hidden = st.state !== 'ready'; if (st.version) b.title = '새 버전 ' + st.version + ' 으로 업데이트하고 다시 시작'; }
F.on('update', drawUpd);
F.info().then(i => drawUpd(i && i.update)).catch(() => {});
$('upd').addEventListener('click', () => F.send('install-update'));
/* ---------- 다운로드 목록 ---------- */
const DIC = {
  file: '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M9 6v12M15 6v12"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>',
  retry: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
let DL = [];
const DLP = $('dlp');
function fmtSize(n) { if (!(n > 0)) return ''; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return (n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)) + ' ' + u[i]; }
function dlStatus(d) {
  if (d.state === 'progressing') {
    const pct = d.total ? Math.floor(d.received / d.total * 100) : 0;
    return (d.paused ? '일시 중지 · ' : '') + (d.total ? `${fmtSize(d.received) || '0 B'} / ${fmtSize(d.total)} · ${pct}%` : fmtSize(d.received) || '시작하는 중…');
  }
  if (d.state === 'completed') return d.missing ? '파일이 삭제되었거나 옮겨졌어요' : '완료 · ' + (fmtSize(d.total || d.received) || '');
  if (d.state === 'cancelled') return '취소됨';
  return '받지 못했어요';
}
function drawDL() {
  const active = DL.some(d => d.state === 'progressing');
  const b = $('dl'); b.hidden = !DL.length; b.classList.toggle('busy', active);
  if (DLP.hidden) return;
  $('dlempty').hidden = DL.length > 0;
  $('dll').innerHTML = DL.map(d => {
    const done = d.state === 'completed' && !d.missing, prog = d.state === 'progressing';
    const pct = prog && d.total ? Math.min(100, d.received / d.total * 100) : 0;
    const btns = prog
      ? `<button class="ib sm" data-a="${d.paused ? 'resume' : 'pause'}" title="${d.paused ? '이어 받기' : '일시 중지'}">${d.paused ? DIC.play : DIC.pause}</button><button class="ib sm" data-a="cancel" title="취소">${DIC.x}</button>`
      : (done ? `<button class="ib sm" data-a="show" title="폴더에서 보기">${DIC.folder}</button>` : `<button class="ib sm" data-a="retry" title="다시 받기">${DIC.retry}</button>`) + `<button class="ib sm" data-a="remove" title="목록에서 지우기">${DIC.x}</button>`;
    return `<li data-id="${d.id}" class="${done ? 'done' : ''} ${d.state}"><span class="fi">${DIC.file}</span>
      <div class="dm"><b ${done ? 'data-a="open" title="열기"' : ''}>${esc(d.name)}</b><small>${esc(dlStatus(d))}</small>${prog ? `<i class="bar"><i style="width:${pct.toFixed(1)}%"></i></i>` : ''}</div>
      <span class="da">${btns}</span></li>`;
  }).join('');
}
function openDL() { if (!DLP.hidden) return; DLP.hidden = false; setOverlay(); drawDL(); }
function closeDL() { if (DLP.hidden) return; DLP.hidden = true; setOverlay(); }
F.on('downloads', list => { DL = list || []; drawDL(); });
F.on('dl-open', openDL);
F.info().then(i => { if (i && i.downloads) { DL = i.downloads; drawDL(); } }).catch(() => {});
$('dl').addEventListener('click', () => DLP.hidden ? openDL() : closeDL());
$('dll').addEventListener('click', e => {
  const a = e.target.closest('[data-a]'); if (!a) return;
  const li = a.closest('li'); F.send('dl', { id: +li.dataset.id, act: a.dataset.a });
});
$('dlfolder').addEventListener('click', () => F.send('open-downloads'));
$('dlclear').addEventListener('click', () => F.send('dl-clear'));
document.addEventListener('mousedown', e => { if (!DLP.hidden && !e.target.closest('#dlp') && !e.target.closest('#dl')) closeDL(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!DLP.hidden) closeDL(); closeSite(); } });

/* ---------- 겉 화면에 초점이 있을 때의 단축키 (탭 안의 단축키는 메인 프로세스가 처리) ---------- */
document.addEventListener('keydown', e => {
  const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (c && e.shiftKey && k === 't') { e.preventDefault(); F.send('reopen'); }
  else if (c && k === 't') { e.preventDefault(); F.send('new-tab'); }
  else if (c && k === 'd') { e.preventDefault(); F.send('bookmark'); }
  else if (c && k === 'w') { e.preventDefault(); const t = cur(); if (t) F.send('close-tab', t.id); }
  else if (c && k === 'l') { e.preventDefault(); addr.focus(); addr.select(); }
  else if (c && k === 'f') { e.preventDefault(); openFind(); }
  else if (k === 'f5' || (c && k === 'r')) { e.preventDefault(); F.send('reload', e.shiftKey); }
});
