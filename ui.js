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
const selC = id => ((S.sel || []).includes(id) ? ' sel' : '');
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
    if (t.pinned) return `<div class="tab pin${t.id === S.active ? ' on' : ''}${selC(t.id)}${t.sleeping ? ' zz' : ''}" role="tab" aria-selected="${t.id === S.active}" data-id="${t.id}" draggable="true" title="${esc(tip)}"><span class="fav">${fav}</span>${t.muted ? '<span class="pm">' + IC.mute + '</span>' : ''}</div>`;
    return `<div class="tab${t.id === S.active ? ' on' : ''}${selC(t.id)}${each < 92 ? ' narrow' : ''}${t.split ? ' sp' : ''}${S.tg && S.tg.mine && S.tg.tab === t.id ? ' tgs' : ''}${t.sleeping ? ' zz' : ''}${gs}" role="tab" aria-selected="${t.id === S.active}" data-id="${t.id}" draggable="true" title="${esc(tip)}">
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
  $('share').hidden = !(t && /^https?:/.test(t.url || ''));
  { const web = !!(t && /^https?:/.test(t.url || '')); $('rlb').hidden = !web || S.incognito; $('rlb').classList.toggle('on', !!(t && t.rl)); $('rlb').setAttribute('aria-pressed', t && t.rl ? 'true' : 'false'); $('rlb').title = t && t.rl ? '읽기 목록에서 빼기' : '읽기 목록에 넣기'; $('hlb').hidden = !(web && t.hl); $('hln').textContent = t && t.hl ? String(t.hl) : ''; $('notif').hidden = !!S.incognito; }
  $('recchip').hidden = !(t && t.rec); if (t && t.rec) $('recn').textContent = `동작 기록 중 · ${t.recN || 0}개`;
  const rd = $('reader'); rd.hidden = !(t && (t.reader || (/^https?:/.test(t.url || '') && !/^https:\/\/(www\.)?paticle\.com\//.test(t.url || ''))));
  rd.classList.toggle('on', !!(t && t.reader)); rd.setAttribute('aria-pressed', t && t.reader ? 'true' : 'false');
  $('side').classList.toggle('on', !!S.side); $('side').setAttribute('aria-pressed', S.side ? 'true' : 'false'); $('side').hidden = !!S.incognito; $('extb').hidden = !!S.incognito;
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
/* 3차: 스페이스 표시 · 집중 모드 남은 시간 */
let focusTimer = 0;
function drawB3() {
  const sp = S.space, c = $('spc');
  c.hidden = true;
  const w = $('spsw'); w.hidden = !!S.incognito;
  w.className = 'spsw' + (sp ? ' named gk-' + sp.color : '') + (sp && sp.focus ? ' focus' : '');
  $('spswn').textContent = sp ? sp.name : '';
  if (!$('spp').hidden) drawSpaces();
  const tg = S.tg, tb = $('tgb'); tb.hidden = !tg; if (tg) { $('tgbt').textContent = '공유 ' + tg.code + (tg.n ? ' · ' + tg.n + '명' : ''); tb.classList.toggle('ctrl', !!tg.ctrl); }
  const fb = $('focusb'); fb.hidden = !S.focus;
  clearInterval(focusTimer);
  if (S.focus) {
    const tick = () => { const left = Math.max(0, S.focus - Date.now()), m = Math.floor(left / 60000), s = Math.floor(left / 1000) % 60;
      $('focust').textContent = (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
    tick(); focusTimer = setInterval(tick, 1000);
  }
}
$('spc').addEventListener('click', () => { const r = $('spc').getBoundingClientRect(); F.send('space-menu', { x: r.left, y: r.bottom + 4 }); });
$('tgb').addEventListener('click', () => { const r = $('tgb').getBoundingClientRect(); F.send('tg-menu', { x: r.left, y: r.bottom + 4 }); });
$('focusb').addEventListener('click', () => { const r = $('focusb').getBoundingClientRect(); F.send('focus-menu', { x: r.left, y: r.bottom + 4 }); });
function draw() { drawTabs(); drawBar(); drawB3(); drawTr(); drawPage(); $('media').hidden = !S.tabs.some(t => t.media || t.audible); if (!$('mediap').hidden) drawMedia(); }

/* 테마: 밝게·어둡게는 운영체제 색 설정(nativeTheme)을 CSS 가 따라가고, 강조색은 클래스로 */
const ACC = ['blue', 'green', 'pink', 'orange'];
F.on('theme', d => { ACC.forEach(a => document.body.classList.toggle('acc-' + a, !!d && d.accent === a)); });
F.on('tabs', d => { S = d; document.body.classList.toggle('selmode', !!d.selMode); document.body.classList.toggle('incognito', !!d.incognito); document.body.classList.toggle('vton', !!d.vt); draw(); });
window.addEventListener('resize', drawTabs);

/* ---------- 탭 줄 ---------- */
$('tabs').addEventListener('pointerdown', e => {
  const close = e.target.closest('[data-close]');
  if (close && e.isPrimary && e.button === 0) {
    e.preventDefault();
    e.stopPropagation();
    F.send('close-tab', Number(close.dataset.close));
  }
});
$('tabs').addEventListener('mousedown', e => {
  const tab = e.target.closest('.tab'); if (!tab) return;
  if (e.button === 1) { e.preventDefault(); F.send('close-tab', +tab.dataset.id); return; }   // 가운데 클릭: 닫기
  if (e.button === 0 && !e.target.closest('button')) {
    if (S.selMode || e.ctrlKey || e.metaKey) { e.preventDefault(); F.send('sel', { act: 'toggle', id: +tab.dataset.id }); return; }   // 여러 탭 고르기
    F.send('activate', +tab.dataset.id);
  }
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
  e.preventDefault();
  if (S.selMode) {   // 고르는 중: 안 고른 탭은 더하고, 고른 탭은 한꺼번에 메뉴
    if ((S.sel || []).includes(+tab.dataset.id)) F.send('sel', { act: 'menu', x: e.clientX, y: e.clientY }); else F.send('sel', { act: 'toggle', id: +tab.dataset.id });
    return;
  }
  F.send('tab-menu', { id: +tab.dataset.id, x: e.clientX, y: e.clientY });
});
$('tabs').addEventListener('click', e => {
  const c = e.target.closest('[data-close]'); if (c) { e.stopPropagation(); if (e.detail === 0) F.send('close-tab', +c.dataset.close); return; }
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
$('extb').addEventListener('click', () => { const r = $('extb').getBoundingClientRect(); F.send('ext-menu', { x: r.left - 120, y: r.bottom + 4 }); });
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
      (d.site && !d.incognito ? `<h4>이 사이트에서</h4><div class="sb"><span>확대 비율</span><b>${d.site.zoom}%${d.site.saved ? ' · 기억함' : ''}</b>${d.site.saved ? '<button type="button" class="lk" data-sact="zoom-forget">잊기</button>' : ''}</div>
        <label class="pr"><span>자동 새로고침</span><select data-site="refresh">${[[0, '안 함'], [30, '30초마다'], [60, '1분마다'], [300, '5분마다'], [900, '15분마다']].map(([v, n]) => `<option value="${v}" ${+d.site.refresh === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="pr"><span>소리 항상 끄기</span><select data-site="mute"><option value="0" ${d.site.mute ? '' : 'selected'}>아니요</option><option value="1" ${d.site.mute ? 'selected' : ''}>예</option></select></label>` : '') +
      `<footer><button type="button" class="lk" data-sact="clear">이 사이트 데이터 삭제</button><button type="button" class="lk" data-sact="settings">사이트 설정</button></footer>` : '');
  SP.dataset.origin = d.origin || '';
  SP.hidden = false; setOverlay();
}
function closeSite() { if (SP.hidden) return; SP.hidden = true; setOverlay(); }
$('secure').addEventListener('click', () => SP.hidden ? openSite() : closeSite());
SP.addEventListener('change', e => { const ss = e.target.closest('[data-site]'); if (ss) { F.send('site-set', { k: ss.dataset.site, v: +ss.value }); toast(ss.dataset.site === 'refresh' ? (+ss.value ? '이 사이트를 자동으로 새로고침해요.' : '자동 새로고침을 껐어요.') : (+ss.value ? '이 사이트는 소리를 항상 꺼요.' : '이 사이트 소리를 다시 켰어요.')); return; } const s = e.target.closest('[data-perm]'); if (s) { F.send('site-perm', { origin: SP.dataset.origin, k: s.dataset.perm, v: s.value }); toast('권한을 바꿨어요. 새로고침하면 적용돼요.'); } });
SP.addEventListener('click', e => {
  const a = e.target.closest('[data-sact]'); if (!a) return;
  if (a.dataset.sact === 'zoom-forget') { F.send('site-set', { k: 'zoom-forget' }); toast('이 사이트의 확대 비율을 잊었어요.'); }
  else if (a.dataset.sact === 'clear') F.send('site-clear', SP.dataset.origin); else F.send('open-internal', 'settings');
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
  kw: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h10M4 17h6"/><circle cx="17" cy="16" r="3"/><path d="M19.2 18.2 21 20"/></svg>',
};
function placeSugg() { const r = $('omni').getBoundingClientRect(); SG.style.left = r.left + 'px'; SG.style.width = r.width + 'px'; }
function drawSugg() {
  if (!sugg.length) { closeSugg(); return; }
  placeSugg();
  SG.innerHTML = sugg.map((x, i) => `<li role="option" data-i="${i}" class="${i === sel ? 'on' : ''}" aria-selected="${i === sel}">${SI[x.kind] || SI.history}<span class="st"><b>${esc(x.kind === 'search' || x.kind === 'kw' ? x.title : (x.title || shown(x.url)))}</b>${x.kind === 'search' ? '' : x.kind === 'kw' ? `<small>${esc(x.host)}</small>` : `<small>${esc(shown(x.url))}</small>`}</span>${x.kind === 'bookmark' ? '<span class="k">북마크</span>' : ''}</li>`).join('');
  if (SG.hidden) { SG.hidden = false; setOverlay(); }
}
function closeSugg() { if (!SG.hidden) { SG.hidden = true; setOverlay(); } sugg = []; sel = -1; }
function setOverlay() { F.send('overlay', !$('sugg').hidden || !$('dlp').hidden || !$('sitep').hidden || !$('pwask').hidden || !$('pal').hidden || !$('mediap').hidden || !$('sharep').hidden || !$('tprev').hidden || !$('hlp').hidden || !$('hlnote').hidden || !$('notifp').hidden || !$('trp').hidden || !$('splp').hidden || !$('spp').hidden || !$('tour').hidden || !$('tgqp').hidden); }
addr.addEventListener('input', async () => {
  const q = addr.value.trim(), my = ++sugSeq;
  if (!q) { closeSugg(); return; }
  const list = await F.suggest(q);
  if (my !== sugSeq || document.activeElement !== addr) return;
  const km = /^(\S{1,12})(\s+(.*))?$/.exec(addr.value.replace(/^\s+/, '')), kw = km && FD_KW.find(k => k.k === km[1].toLowerCase());
  if (kw) sugg = [{ kind: 'kw', title: !km[2] ? `${kw.name} 열기` : km[3].trim() ? `${kw.name}에서 "${km[3].trim()}" 검색` : `${kw.name}에서 검색: 이어서 검색어를 쓰세요`, q, host: (() => { try { return new URL(kw.url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } })() }, { kind: 'search', title: `Paticle에서 "${q}" 검색`, q, raw: true }].concat(list);
  else sugg = [{ kind: 'search', title: `Paticle에서 "${q}" 검색`, q }].concat(list);
  sel = -1; drawSugg();
});
addr.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중에는 건드리지 않는다
  if (e.key === 'Escape') { if (!SG.hidden) { closeSugg(); return; } editing = false; drawBar(); addr.blur(); return; }
  if (SG.hidden || !sugg.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    sel = e.key === 'ArrowDown' ? Math.min(sugg.length - 1, sel + 1) : Math.max(-1, sel - 1);
    const x = sugg[sel]; if (x && x.kind !== 'search' && x.kind !== 'kw') addr.value = x.url;
    drawSugg();
  }
});
SG.addEventListener('mousedown', e => {
  const li = e.target.closest('li'); if (!li) return;
  e.preventDefault();
  const x = sugg[+li.dataset.i]; if (!x) return;
  go(x.kind === 'search' || x.kind === 'kw' ? x.q : x.url, x.raw);
});
// 목록 바깥(투명한 곳)을 누르면 닫는다
document.addEventListener('mousedown', e => { const el = e.target && e.target.closest ? e.target : document.body; if (!SG.hidden && !el.closest('#sugg') && !el.closest('#omni')) { closeSugg(); addr.blur(); } });
window.addEventListener('resize', () => { if (!SG.hidden) placeSugg(); });
function go(v, raw) { closeSugg(); editing = false; addr.blur(); F.send('navigate', { input: v, raw: !!raw }); }
$('omni').addEventListener('submit', e => {
  e.preventDefault();
  const x = sel >= 0 ? sugg[sel] : null;
  const v = x ? (x.kind === 'search' || x.kind === 'kw' ? x.q : x.url) : addr.value.trim();
  if (v) go(v, x && x.raw);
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
    const left = d.speed > 0 && d.total ? Math.round((d.total - d.received) / d.speed) : -1;
    const eta = left < 0 ? '' : left < 60 ? ` · ${left}초 남음` : left < 3600 ? ` · ${Math.round(left / 60)}분 남음` : ` · ${(left / 3600).toFixed(1)}시간 남음`;
    return (d.paused ? '일시 중지 · ' : '') + (d.total ? `${fmtSize(d.received) || '0 B'} / ${fmtSize(d.total)} · ${pct}%` : fmtSize(d.received) || '시작하는 중…') + (!d.paused && d.speed > 0 ? ` · ${fmtSize(d.speed)}/초${eta}` : '');
  }
  if (d.state === 'completed' && d.safe) {
    if (d.missing) { if (d.safe === 'danger') return '백신이 치운 위험한 파일이에요'; }
    else if (d.safe === 'checking') return '안전한지 확인하는 중…';
    else if (d.safe === 'danger') return '위험해서 잠갔어요. 누르면 이유가 나와요';
    else if (d.safe === 'ask') return '확실하지 않아 잠가 뒀어요. 누르면 이유가 나와요';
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
      <div class="dm"><b ${done ? 'data-a="open" title="열기"' : ''}>${esc(d.name)}</b><small>${esc(dlStatus(d))}</small>${prog ? `<i class="bar"><i data-w="${pct.toFixed(1)}"></i></i>` : ''}</div>
      <span class="da">${btns}</span></li>`;
  }).join('');
  $('dll').querySelectorAll('[data-w]').forEach(i => { i.style.width = i.dataset.w + '%'; });   // 겉 화면은 style 속성을 막아 두어서 CSSOM 으로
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

/* ---------- 명령 팔레트 (Ctrl+K) · 탭 검색 (Ctrl+Shift+A) ---------- */
const PAL = $('pal'), PQ = $('palq'), PL = $('pall');
const PIC = {
  tab: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 9h18"/></svg>',
  closed: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5"/></svg>',
  bm: '<svg viewBox="0 0 24 24"><path d="M12 3l2.6 5.9 6.4.6-4.8 4.3 1.4 6.2L12 16.9 6.4 20l1.4-6.2L3 9.5l6.4-.6L12 3z"/></svg>',
  hist: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  cmd: '<svg viewBox="0 0 24 24"><path d="M5 7l5 5-5 5M12 17h7"/></svg>',
};
let palMode = 'all', palItems = [], palSel = 0, palSeq = 0;
async function palSearch() {
  const my = ++palSeq, list = await F.palette(PQ.value, palMode);
  if (my !== palSeq) return;
  palItems = list || []; palSel = 0; palDraw();
}
function palDraw() {
  PL.innerHTML = palItems.length ? palItems.map((it, i) => {
    const ic = it.k === 'tab' && it.fav ? `<img src="${esc(it.fav)}" alt="">` : PIC[it.k] || PIC.cmd;
    return `<li role="option" data-i="${i}" class="${i === palSel ? 'on' : ''}"><span class="pi">${ic}</span><span class="pt"><b>${esc(it.title || '')}</b>${it.url ? `<small>${esc(shown(it.url) || it.url)}</small>` : ''}</span><span class="ps">${esc(it.sub || '')}</span></li>`;
  }).join('') : `<li class="pe">${palMode === 'tabs' ? '맞는 탭이 없어요.' : '찾는 결과가 없어요.'}</li>`;
  PL.querySelectorAll('img').forEach(i => i.addEventListener('error', () => { i.outerHTML = PIC.tab; }));
  const on = PL.querySelector('li.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
function openPal(mode) {
  palMode = mode === 'tabs' ? 'tabs' : 'all';
  PQ.placeholder = palMode === 'tabs' ? '열린 탭·닫은 탭 찾기' : '탭, 북마크, 방문 기록, 기능 찾기 (예: 캡처, 어둡게)';
  PAL.classList.toggle('tabs', palMode === 'tabs');
  PQ.value = ''; PAL.hidden = false; setOverlay(); PQ.focus(); palSearch();
}
function closePal() { if (PAL.hidden) return; PAL.hidden = true; setOverlay(); }
function palGo(i) { const it = palItems[i]; if (!it) return; closePal(); F.send('palette-go', it); }
F.on('palette', d => openPal(d && d.mode));
$('tsearch').addEventListener('click', () => (PAL.hidden ? openPal('tabs') : closePal()));
PQ.addEventListener('input', palSearch);
PQ.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); palSel = Math.min(palItems.length - 1, palSel + 1); palDraw(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); palSel = Math.max(0, palSel - 1); palDraw(); }
  else if (e.key === 'Enter') { e.preventDefault(); palGo(palSel); }
  else if (e.key === 'Escape') { e.preventDefault(); closePal(); }
});
PL.addEventListener('mousemove', e => { const li = e.target.closest('li[data-i]'); if (li && +li.dataset.i !== palSel) { palSel = +li.dataset.i; PL.querySelectorAll('li').forEach(x => x.classList.toggle('on', x === li)); } });
PL.addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) palGo(+li.dataset.i); });
document.addEventListener('mousedown', e => { if (!PAL.hidden && !PAL.contains(e.target) && !e.target.closest('#tsearch')) closePal(); });

/* ---------- 미디어 제어 (재생 중인 영상·소리) ---------- */
const MP = $('mediap'), ML = $('medial');
const MI = {
  play: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 4v16M17 4v16"/></svg>',
  pip: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M11 6l-6 6 6 6M19 6l-6 6 6 6"/></svg>',
  fwd: '<svg viewBox="0 0 24 24"><path d="M13 6l6 6-6 6M5 6l6 6-6 6"/></svg>',
  go: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
};
let mediaSeq = 0;
const mtm = s => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
async function drawMedia() {
  if (ML.querySelector('input[type=range]:active')) return;   // 위치를 끄는 동안은 다시 그리지 않는다
  const my = ++mediaSeq, list = await F.media(); if (my !== mediaSeq) return;
  ML.innerHTML = list.length ? list.map(m => {
    const st = m.st || {};
    const rate = st.rate || 1;
    return `<li data-id="${m.id}" data-win="${+m.win || 0}"><div class="mt">${m.fav ? `<img src="${esc(m.fav)}" alt="">` : ''}<b title="${esc(m.title)}">${esc(m.title)}</b>${m.other ? '<span class="mw">다른 창</span>' : ''}<button class="ib sm" data-m="go" title="이 탭으로 가기">${MI.go}</button></div>
      ${m.st && st.d > 0 ? `<div class="mpos"><input type="range" min="0" max="${st.d}" step="1" value="${Math.min(st.d, st.t || 0)}" data-m="seekto" aria-label="재생 위치"><span>${mtm(st.t)} / ${mtm(st.d)}</span></div>` : ''}
      <div class="mc">${m.st ? `<button class="ib sm" data-m="seek" data-v="-10" title="10초 뒤로">${MI.back}</button><button class="ib mplay" data-m="toggle" title="${st.paused ? '재생' : '멈춤'}">${st.paused ? MI.play : MI.pause}</button><button class="ib sm" data-m="seek" data-v="10" title="10초 앞으로">${MI.fwd}</button>
        ${st.video ? `<button class="ib sm${st.pip ? ' on' : ''}" data-m="pip" title="화면 속 화면">${MI.pip}</button>` : ''}
        <select data-m="rate" title="재생 속도">${[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3].map(r => `<option value="${r}" ${Math.abs(r - rate) < 0.01 ? 'selected' : ''}>${r}배</option>`).join('')}</select>` : '<small>이 사이트의 재생기는 직접 조작해 주세요. (다른 사이트 영상을 넣은 페이지)</small>'}
        <button class="ib sm" data-m="mute" title="${m.muted ? '소리 켜기' : '소리 끄기'}">${m.muted ? IC.mute : IC.snd}</button></div></li>`;
  }).join('') : '<li class="me">재생 중인 영상 · 소리가 없어요.</li>';
  ML.querySelectorAll('img').forEach(i => i.addEventListener('error', () => i.remove()));
  $('mpall').disabled = !list.some(m => m.st && !m.st.paused);
}
const mpOf = el => { const li = el.closest('li'); return { id: +li.dataset.id, win: +li.dataset.win || 0 }; };
$('media').addEventListener('click', () => { if (MP.hidden) { MP.hidden = false; setOverlay(); drawMedia(); } else { MP.hidden = true; setOverlay(); } });
ML.addEventListener('click', e => { const b = e.target.closest('button[data-m]'); if (!b) return; F.send('media-act', { ...mpOf(b), act: b.dataset.m, v: +b.dataset.v || 0 }); if (b.dataset.m === 'go') { MP.hidden = true; setOverlay(); } else setTimeout(drawMedia, 250); });
ML.addEventListener('change', e => { const s = e.target.closest('[data-m]'); if (!s) return; if (s.dataset.m === 'rate') F.send('media-act', { ...mpOf(s), act: 'rate', v: +s.value }); else if (s.dataset.m === 'seekto') { F.send('media-act', { ...mpOf(s), act: 'seekto', v: +s.value }); setTimeout(drawMedia, 250); } });
ML.addEventListener('input', e => { const s = e.target.closest('input[data-m="seekto"]'); if (s) s.nextElementSibling.textContent = mtm(+s.value) + ' / ' + mtm(+s.max); });
$('mpall').addEventListener('click', () => { F.send('media-act', { act: 'pause-all' }); setTimeout(drawMedia, 300); });
setInterval(() => { if (!MP.hidden) drawMedia(); }, 1000);   // 열려 있는 동안 재생 위치를 따라간다
document.addEventListener('mousedown', e => { if (!MP.hidden && !MP.contains(e.target) && !e.target.closest('#media')) { MP.hidden = true; setOverlay(); } });

/* ---------- 보내기: 휴대폰(QR) · Chat Space · Bang 메모 ---------- */
const SH = $('sharep'); let shareTab = 'qr', SPSEL = '', shareInfo = null;
function shareShow(tab) {
  shareTab = tab; SH.querySelectorAll('[data-st]').forEach(b => b.classList.toggle('on', b.dataset.st === tab));
  SH.querySelectorAll('[data-sp]').forEach(p => { p.hidden = p.dataset.sp !== tab; });
  if (tab === 'space') loadSpaces();
  if (tab === 'bang') { const t = cur(); if (t && !$('bnbody').dataset.filled) { $('bnbody').value = (t.title ? t.title + '\n' : '') + (t.url || ''); $('bnbody').dataset.filled = '1'; } }
}
async function openShare(d) {
  const r = await F.qr();
  if (!r || !r.ok) { toast(r && r.msg ? r.msg : '보낼 수 없는 페이지예요.'); return; }
  shareInfo = r; $('qrimg').src = r.img; $('qru').textContent = shown(r.url) || r.url; $('bnbody').dataset.filled = ''; $('spnote').value = '';
  SH.hidden = false; setOverlay(); shareShow(d && d.tab ? d.tab : 'qr');
}
async function loadSpaces() {
  const L = $('spl'); L.innerHTML = '<li class="spe">스페이스를 불러오는 중…</li>'; $('spsend').disabled = true;
  const r = await F.pjob('spaces');
  if (!r || !r.ok) { L.innerHTML = `<li class="spe">${esc((r && r.msg) || '불러오지 못했어요.')}</li>`; return; }
  if (!r.spaces.length) { L.innerHTML = '<li class="spe">참여한 Chat Space 가 없어요. Paticle 메신저에서 만들거나 초대받아 주세요.</li>'; return; }
  L.innerHTML = r.spaces.map(x => `<li><button type="button" data-sid="${esc(x.id)}" class="${x.id === SPSEL ? 'on' : ''}">${esc(x.name || '이름 없는 스페이스')}</button></li>`).join('');
  $('spsend').disabled = !r.spaces.some(x => x.id === SPSEL);
}
function closeShare() { if (!SH.hidden) { SH.hidden = true; setOverlay(); } }
$('share').addEventListener('click', () => (SH.hidden ? openShare() : closeShare()));
SH.querySelector('.stabs').addEventListener('click', e => { const b = e.target.closest('[data-st]'); if (b) shareShow(b.dataset.st); });
$('spl').addEventListener('click', e => { const b = e.target.closest('[data-sid]'); if (!b) return; SPSEL = b.dataset.sid; $('spl').querySelectorAll('[data-sid]').forEach(x => x.classList.toggle('on', x === b)); $('spsend').disabled = false; });
$('spsend').addEventListener('click', async () => {
  const t = cur(); if (!t || !SPSEL) return; $('spsend').disabled = true;
  const r = await F.pjob('space-share', { space_id: SPSEL, url: t.url, title: t.title || '', note: $('spnote').value.trim() });
  $('spsend').disabled = false;
  if (r && r.ok) { toast('Chat Space 에 보냈어요. 채팅에도 알렸어요.'); closeShare(); } else toast((r && r.msg) || '보내지 못했어요.');
});
$('bnsend').addEventListener('click', async () => {
  const t = cur(); const body = $('bnbody').value.trim(); if (!body) return; $('bnsend').disabled = true;
  const r = await F.pjob('bang-note', { title: (t && t.title ? t.title : 'Finder 에서 보낸 메모').slice(0, 120), body });
  $('bnsend').disabled = false;
  if (r && r.ok) { toast('Bang 메모로 보냈어요.'); closeShare(); } else toast((r && r.msg) || '보내지 못했어요.');
});
$('qrcopy').addEventListener('click', () => { F.send('copy-url'); closeShare(); });
F.on('share-open', d => openShare(d));
document.addEventListener('mousedown', e => { if (!SH.hidden && !SH.contains(e.target) && !e.target.closest('#share')) closeShare(); });

/* ---------- 읽기 목록 ---------- */
$('rlb').addEventListener('click', () => F.send('rl-toggle'));

/* ---------- 하이라이트 목록 · 메모 ---------- */
const HP = $('hlp'), HN = $('hlnote'); let hlColor = 'yellow';
async function openHl() {
  const list = await F.hl();
  $('hll').innerHTML = list.length ? list.map(h => `<li data-id="${esc(h.id)}" class="c-${esc(h.color)}"><button type="button" class="hq" data-h="go" title="그 자리로 가기">${esc(h.quote.slice(0, 160))}</button>
    <textarea class="hn" data-h="note" placeholder="메모 (선택)" maxlength="1000">${esc(h.note || '')}</textarea>
    <div class="ha"><span class="hlsws">${['yellow', 'green', 'pink', 'blue'].map(c => `<button type="button" class="hlsw ${c[0]}${c === h.color ? ' on' : ''}" data-h="color" data-c="${c}"></button>`).join('')}</span><button type="button" class="lk" data-h="del">지우기</button></div></li>`).join('') : '<li class="he">아직 칠한 글이 없어요.</li>';
  $('hlbang').hidden = !list.length; HP.dataset.n = list.length;
  HP.hidden = false; setOverlay();
}
function closeHl() { if (!HP.hidden) { HP.hidden = true; setOverlay(); } }
$('hlb').addEventListener('click', () => (HP.hidden ? openHl() : closeHl()));
$('hll').addEventListener('click', e => {
  const b = e.target.closest('[data-h]'); if (!b || b.tagName === 'TEXTAREA') return; const id = b.closest('li').dataset.id;
  if (b.dataset.h === 'go') F.send('hl-act', { act: 'go', id });
  else if (b.dataset.h === 'color') { F.send('hl-act', { act: 'color', id, color: b.dataset.c }); setTimeout(openHl, 150); }
  else if (b.dataset.h === 'del') { F.send('hl-act', { act: 'del', id }); setTimeout(openHl, 150); }
});
$('hll').addEventListener('change', e => { const ta = e.target.closest('textarea[data-h=note]'); if (ta) { F.send('hl-act', { act: 'note', id: ta.closest('li').dataset.id, note: ta.value }); toast('메모를 저장했어요.'); } });
$('hlbang').addEventListener('click', async () => {
  const t = cur(), list = await F.hl(); if (!list.length) return;
  const body = (t && t.title ? t.title + '\n' : '') + (t ? t.url : '') + '\n\n' + list.map(h => '- "' + h.quote + '"' + (h.note ? '\n  메모: ' + h.note : '')).join('\n');
  closeHl(); await openShare({ tab: 'bang' }); $('bnbody').value = body; $('bnbody').dataset.filled = '1';
});
F.on('hl-note', d => { $('hlq').textContent = d && d.quote ? '"' + d.quote + '"' : ''; $('hltext').value = ''; HN.hidden = false; setOverlay(); setTimeout(() => $('hltext').focus(), 30); });
HN.querySelector('.hlc').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; hlColor = b.dataset.c; HN.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x === b)); });
$('hlcancel').addEventListener('click', () => { HN.hidden = true; setOverlay(); });
$('hlsave').addEventListener('click', () => { F.send('hl-act', { act: 'add', color: hlColor, note: $('hltext').value.trim() }); HN.hidden = true; setOverlay(); });
document.addEventListener('mousedown', e => { if (!HP.hidden && !HP.contains(e.target) && !e.target.closest('#hlb')) closeHl(); });

/* ---------- 알림 센터 ---------- */
const NP = $('notifp');
const tago = iso => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? '방금' : m < 60 ? m + '분 전' : m < 1440 ? Math.round(m / 60) + '시간 전' : Math.round(m / 1440) + '일 전'; };
function drawNotifBadge(d) { const n = d && d.ok ? d.mailUnread || 0 : 0; $('notifn').hidden = !n; $('notifn').textContent = n > 99 ? '99+' : String(n); }
function drawNotif(d) {
  const B = $('ntbody');
  if (!d || !d.ok) { B.innerHTML = `<p class="ne">${esc((d && d.msg) || '불러오지 못했어요.')}</p>`; return; }
  const sec = (title, link, items, fmt) => `<h4>${title}<a href="#" data-go="${link}">열기</a></h4>${items.length ? `<ul>${items.map(fmt).join('')}</ul>` : '<p class="ne">새 소식이 없어요.</p>'}`;
  B.innerHTML = sec(`웨어메일 · 안 읽은 메일 ${d.mailUnread || 0}통`, 'mail', d.mails, x => `<li data-go="mail"><b>${esc(x.from)}</b><span>${esc(x.subject || '(제목 없음)')}</span><small>${esc(tago(x.at))}</small></li>`)
    + sec('메신저 · 최근 24시간', 'messenger', d.talks, x => `<li data-go="messenger"><b>${esc(x.from)} · ${esc(x.room)}</b><span>${esc(x.body)}</span><small>${esc(tago(x.at))}</small></li>`)
    + sec('Chat Space · 최근 24시간', 'messenger', d.spaces, x => `<li data-go="messenger"><b>${esc(x.from)} · ${esc(x.space)}</b><span>${esc(x.body)}</span><small>${esc(tago(x.at))}</small></li>`);
}
async function openNotif(fresh) {
  NP.hidden = false; setOverlay();
  if (!$('ntbody').innerHTML || fresh) $('ntbody').innerHTML = '<p class="ne">불러오는 중…</p>';
  const d = await F.notifs(!!fresh); drawNotif(d); drawNotifBadge(d);
}
function closeNotif() { if (!NP.hidden) { NP.hidden = true; setOverlay(); } }
$('notif').addEventListener('click', () => (NP.hidden ? openNotif(false) : closeNotif()));
$('ntrefresh').addEventListener('click', () => openNotif(true));
$('ntbody').addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (!g) return; e.preventDefault(); F.send('navigate', { input: 'https://paticle.com/?panel=' + g.dataset.go }); closeNotif(); });
F.on('notifs', d => { drawNotifBadge(d); if (!NP.hidden) drawNotif(d); });
F.on('notif-open', () => openNotif(true));
document.addEventListener('mousedown', e => { if (!NP.hidden && !NP.contains(e.target) && !e.target.closest('#notif')) closeNotif(); });

/* ---------- 탭 미리보기 (마우스를 올리면) ---------- */
const TP = $('tprev'); let tpT = 0, tpId = 0, tpSeq = 0;
function hidePrev() { clearTimeout(tpT); tpId = 0; if (!TP.hidden) { TP.hidden = true; setOverlay(); } }
$('tabs').addEventListener('mouseover', e => {
  const tab = e.target.closest('.tab'); if (!tab || dragId) return;
  const id = +tab.dataset.id; if (id === tpId) return;
  clearTimeout(tpT); tpId = id;
  tpT = setTimeout(async () => {
    const my = ++tpSeq, d = await F.preview(id); if (my !== tpSeq || tpId !== id || !d) return;
    const r = tab.getBoundingClientRect();
    TP.innerHTML = `${d.img ? `<img src="${esc(d.img)}" alt="">` : ''}<div class="tpb"><b>${esc(d.title)}</b><small>${esc(shown(d.url) || d.url)}</small>
      <span class="tpm">${d.sleeping ? '잠든 탭 · 메모리를 쓰지 않아요' : d.mem ? '메모리 약 ' + (d.mem >= 1024 ? (d.mem / 1024).toFixed(1) + 'GB' : d.mem + 'MB') : ''}</span></div>`;
    TP.style.left = Math.max(6, Math.min(innerWidth - 300, r.left)) + 'px';
    if (TP.hidden) { TP.hidden = false; setOverlay(); }
  }, TP.hidden ? 550 : 120);
});
$('tabs').addEventListener('mouseleave', hidePrev);
$('tabs').addEventListener('mousedown', hidePrev);

/* ---------- 동작 기록 표시 ---------- */
$('recstop').addEventListener('click', () => F.send('mc-stop', false));
$('recdrop').addEventListener('click', () => F.send('mc-stop', true));

// 아이콘 그림을 못 불러오면 빈 그림 대신 기본 동그라미로
document.addEventListener('error', e => { const im = e.target; if (im && im.tagName === 'IMG' && im.closest('.tab, .vt')) { const d = document.createElement('span'); d.className = 'dot'; im.replaceWith(d); } }, true);

/* ---------- 페이지 번역 (영어 → 한국어, 이 컴퓨터 안에서) ---------- */
const TRP = $('trp');
const mb = n => (n / 1048576).toFixed(n >= 104857600 ? 0 : 1) + 'MB';
function drawTr() {
  const t = cur(), r = t && t.tr, web = !!(t && /^https?:/.test(t.url || ''));
  const busy = !!(r && r.state === 'busy'), done = !!(r && r.state === 'done');
  const b = $('trb');
  b.hidden = !web || !r || (!r.en && !busy && !done);
  b.classList.toggle('on', done); b.classList.toggle('busy', busy);
  b.setAttribute('aria-pressed', done ? 'true' : 'false');
  b.title = busy ? '번역하는 중' : done ? '번역됨 · 누르면 원문 보기' : '페이지 번역';
  if (TRP.hidden) return;
  if (!web) { closeTr(); return; }
  const dl = r && r.dl;
  $('trtitle').textContent = done ? '한국어로 번역했어요' : busy ? '번역하는 중이에요' : '이 페이지를 한국어로 번역할까요?';
  const from = (r && r.src) || (S.trMode === 'local' ? '영어' : '외국어');
  let msg = from + ' → 한국어', pct = -1;
  if (busy && dl) { msg = '처음 한 번만 번역 모델을 받는 중… ' + (dl.total ? mb(dl.got) + ' / ' + mb(dl.total) : mb(dl.got)); pct = dl.total ? dl.got / dl.total : 0; }
  else if (busy) { msg = r.total ? '번역하는 중… ' + r.n + ' / ' + r.total : '페이지의 글을 모으는 중…'; pct = r.total ? r.n / r.total : 0; }
  else if (done) msg = from + ' → 한국어 · 번역됨' + (r.local ? ' (PC 번역)' : '');
  $('trmsg').textContent = msg;
  $('trbarw').hidden = pct < 0; if (pct >= 0) $('trbar').style.width = Math.round(pct * 100) + '%';
  $('trgo').textContent = busy ? '멈추기' : done ? '다시 번역됨' : '번역';
  $('trgo').disabled = done;
  $('trorig').disabled = !busy && !done;
  $('trauto').checked = !!S.trAuto;
  const note = document.querySelector('#trp .trnote'); if (note) note.textContent = S.trMode === 'local' || S.incognito ? '이 컴퓨터 안에서 번역해요. 페이지의 글이 밖으로 나가지 않아요. (영어만)' : '구글 번역 서버로 번역해요. 시크릿 창에서는 이 컴퓨터 안에서만 번역해요.';
  $('trnever').checked = !!(r && r.never);
}
function openTr() { TRP.hidden = false; setOverlay(); drawTr(); }
function closeTr() { if (!TRP.hidden) { TRP.hidden = true; setOverlay(); } }
$('trb').addEventListener('click', () => (TRP.hidden ? openTr() : closeTr()));
$('trx').addEventListener('click', closeTr);
$('trgo').addEventListener('click', () => { const r = cur() && cur().tr; if (r && r.state === 'done') return; F.send('tr', { act: 'run' }); if (r && r.state === 'busy') closeTr(); });
$('trorig').addEventListener('click', () => { const r = cur() && cur().tr; if (r && (r.state === 'done' || r.state === 'busy')) F.send('tr', { act: 'run' }); closeTr(); });
$('trauto').addEventListener('change', e => F.send('tr', { act: 'auto', on: e.target.checked }));
$('trnever').addEventListener('change', e => { F.send('tr', { act: 'never', on: e.target.checked }); if (e.target.checked) { closeTr(); toast('이 사이트는 번역하지 않을게요. 주소창의 번역 단추로 언제든 다시 번역할 수 있어요.'); } });
document.addEventListener('mousedown', e => { if (!TRP.hidden && !TRP.contains(e.target) && !e.target.closest('#trb')) closeTr(); });
F.on('tr-offer', () => { if ($('pal').hidden && $('sugg').hidden) openTr(); });

/* ---------- 0.6 Aurora: 주소창 '페이지' 단추 (읽기 모드 · 번역 · 형광펜 · 읽기 목록 · 보내기 · 캡처 · 화면 공유) ---------- */
function drawPage() {
  const t = cur(), web = !!(t && (/^https?:/.test(t.url || '') || t.reader));
  const b = $('pageb'); b.hidden = !web;
  b.classList.toggle('dot', !!(t && (t.reader || t.hl || t.rl)));
  b.classList.toggle('on', !!(t && t.reader));
}
$('pageb').addEventListener('click', () => { const r = $('pageb').getBoundingClientRect(); F.send('page-menu', { x: Math.round(r.left - 200), y: Math.round(r.bottom + 4) }); });
F.on('hl-open', () => { if (HP.hidden) openHl(); });
F.on('site-open', () => { if (SP.hidden) openSite(); });

/* ---------- 화면 분할: 새 칸에 무엇을 띄울지 고르기 ---------- */
const SPL = $('splp'); let splTabs = [];
function closeSpl(cancel) { if (SPL.hidden) return; SPL.hidden = true; setOverlay(); if (cancel) F.send('split-add', { kind: 'cancel' }); }
F.on('split-pick', d => {
  if (!d) { closeSpl(false); return; }
  splTabs = d.tabs || [];
  $('spltitle').textContent = d.of > 2 ? (d.n + '번째 칸에 무엇을 띄울까요?') : '오른쪽 칸에 무엇을 띄울까요?';
  $('splstep').textContent = d.of > 2 ? d.n + ' / ' + d.of + '칸' : '';
  $('spllab').hidden = !splTabs.length;
  $('spltabs').innerHTML = splTabs.map(t => `<li><button type="button" data-tid="${t.id}">${t.fav ? `<img src="${esc(t.fav)}" alt="">` : '<span class="dot"></span>'}<span><b>${esc(t.title || shown(t.url) || '새 탭')}</b><small>${esc(shown(t.url) || '')}</small></span></button></li>`).join('');
  $('splurl').value = '';
  SPL.hidden = false; setOverlay();
  setTimeout(() => $('splurl').focus(), 30);
});
$('splhome').addEventListener('click', () => { SPL.hidden = true; setOverlay(); F.send('split-add', { kind: 'home' }); });
$('splform').addEventListener('submit', e => { e.preventDefault(); const v = $('splurl').value.trim(); if (!v) return; SPL.hidden = true; setOverlay(); F.send('split-add', { kind: 'url', v }); });
$('spltabs').addEventListener('click', e => { const b = e.target.closest('[data-tid]'); if (!b) return; SPL.hidden = true; setOverlay(); F.send('split-add', { kind: 'tab', id: +b.dataset.tid }); });
$('splx').addEventListener('click', () => closeSpl(true));
SPL.addEventListener('keydown', e => { if (e.key === 'Escape') closeSpl(true); });
document.addEventListener('mousedown', e => { if (!SPL.hidden && !SPL.contains(e.target)) closeSpl(true); });

/* ---------- 0.6 Aurora: 스페이스 — 같은 창에서 탭 묶음 바꾸기 ---------- */
const SPP = $('spp');
const SP_ICON = { focus: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg>', lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>' };
let spWinMode = false;
function drawSpaces() {
  const L = S.spaces || [], cur = S.spaceId || '';
  $('splist').innerHTML = L.map((x, i) => `<li><button type="button" data-spgo="${esc(x.id)}" class="${x.id === cur ? 'on' : ''} gk-${esc(x.color || 'blue')}">
    <i class="sd"></i><span class="sn"><b>${esc(x.name)}</b><small>${x.n ? '탭 ' + x.n + '개' : '비어 있음'}${x.focus ? ' · 집중' : ''}${x.sep ? ' · 로그인 따로' : ''}</small></span>
    ${x.focus ? `<span class="sb" title="집중 스페이스: 막아 둔 사이트를 열지 않아요">${SP_ICON.focus}</span>` : ''}${x.sep ? `<span class="sb" title="로그인 · 쿠키를 따로 써요">${SP_ICON.lock}</span>` : ''}
    ${i < 9 ? `<kbd>Ctrl+Alt+${i + 1}</kbd>` : ''}</button></li>`).join('');
  const pre = S.spacePresets || [];
  $('sppre').hidden = L.length > 1 || !pre.length;
  $('sppre').innerHTML = '<small>이렇게 시작해 보세요</small>' + pre.map((p, i) => `<button type="button" class="gk-${esc(p.color)}" data-sppre="${i}"><i class="sd"></i><b>${esc(p.name)}</b><small>${p.focus ? '딴짓 사이트를 막아요' : p.sep ? '로그인을 따로 써요' : '탭만 따로 모아요'}</small></button>`).join('');
  $('spnew').disabled = !S.spaceCanAdd;
  $('spwin').classList.toggle('on', spWinMode);
  $('spwin').textContent = spWinMode ? '새 창으로 열기: 켜짐' : '새 창으로 열기';
}
function openSpaces() { spWinMode = false; drawSpaces(); SPP.hidden = false; setOverlay(); const b = SPP.querySelector('[data-spgo].on') || SPP.querySelector('[data-spgo]'); if (b) b.focus(); }
function closeSpaces() { if (SPP.hidden) return; SPP.hidden = true; setOverlay(); }
$('spsw').addEventListener('click', e => { e.stopPropagation(); if (SPP.hidden) openSpaces(); else closeSpaces(); });
$('splist').addEventListener('click', e => { const b = e.target.closest('[data-spgo]'); if (!b) return; closeSpaces(); F.send('space-go', { id: b.dataset.spgo, win: spWinMode }); });
$('sppre').addEventListener('click', e => { const b = e.target.closest('[data-sppre]'); if (!b) return; closeSpaces(); F.send('space-go', { preset: +b.dataset.sppre }); });
$('spnew').addEventListener('click', () => { closeSpaces(); F.send('space-go', { create: true }); });
$('spwin').addEventListener('click', () => { spWinMode = !spWinMode; drawSpaces(); });
$('spset').addEventListener('click', () => { closeSpaces(); F.send('space-go', { manage: true }); });
SPP.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeSpaces();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const bs = [...SPP.querySelectorAll('[data-spgo]')], i = bs.indexOf(document.activeElement); const n = bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]; if (n) { n.focus(); e.preventDefault(); } }
});
document.addEventListener('mousedown', e => { if (!SPP.hidden && !SPP.contains(e.target) && !$('spsw').contains(e.target)) closeSpaces(); });

/* ---------- 0.6 Aurora: 새 기능 둘러보기 ---------- */
const TOUR = [
  { el: null, t: 'Paticle Finder 0.6 Aurora', d: '자주 쓰는 기능은 더 가까이 두고, 덜 쓰는 기능은 한곳에 모았어요. 새로 생긴 것들을 짧게 보여 드릴게요.' },
  { el: 'spsw', t: '스페이스', d: '탭 줄 맨 왼쪽에서 업무 · 공부 · 개인처럼 탭 묶음을 같은 창에서 바꿔요. 공부 스페이스는 딴짓 사이트를 알아서 막아요. Ctrl+Alt+숫자로도 바꿀 수 있어요.' },
  { el: 'pageb', t: '페이지 단추 하나로', d: '읽기 모드 · 번역 · 형광펜 · 읽기 목록 · 보내기 · 캡처 · 화면 공유가 주소창의 이 단추 하나에 모였어요.' },
  { el: 'menu', t: '화면 분할 · 보관함', d: '메뉴 → 화면 분할에서 칸마다 Paticle 홈이나 원하는 주소를 골라 띄워요. 북마크 · 읽기 목록 · 형광펜 · 방문 기록 · 다운로드는 보관함(Ctrl+Shift+O) 한 곳에서 봐요.' },
  { el: 'menu', t: 'Paticle fDevelop', d: '메뉴에서 Paticle fDevelop을 열면 코드 없이 색, 탭 모양, 단추 배치, 새 탭 홈을 바꿀 수 있어요. 만든 스타일은 .fdev 파일로 다른 사람과 나눠 쓸 수 있어요.' },
  { el: 'menu', t: '화면 공유 · 화면 참여', d: '예전 \'함께 보기\'예요. 메뉴 → 도구 → 화면 공유로 내 탭을 보여 주고, 받은 코드나 QR 로 휴대폰에서도 paticle.com 에서 바로 화면에 참여할 수 있어요.' },
];
let tourI = -1;
function tourDraw() {
  const s = TOUR[tourI], el = s.el && $(s.el), ring = $('tourring'), card = $('tour');
  $('tourstep').textContent = (tourI + 1) + ' / ' + TOUR.length;
  $('tourt').textContent = s.t; $('tourd').textContent = s.d;
  $('tourdots').innerHTML = TOUR.map((_, i) => `<i class="${i === tourI ? 'on' : ''}"></i>`).join('');
  $('tournext').textContent = tourI === TOUR.length - 1 ? '시작하기' : '다음';
  const r = el && !el.hidden && el.offsetParent !== null ? el.getBoundingClientRect() : null;
  ring.hidden = !r;
  if (r) { ring.style.cssText = `left:${r.left - 4}px;top:${r.top - 4}px;width:${r.width + 8}px;height:${r.height + 8}px`; }
  const W = innerWidth, cw = 340;
  if (r) { card.style.left = Math.max(12, Math.min(W - cw - 12, r.left + r.width / 2 - cw / 2)) + 'px'; card.style.top = (r.bottom + 14) + 'px'; card.classList.remove('mid'); }
  else { card.style.left = (W / 2 - cw / 2) + 'px'; card.style.top = '120px'; card.classList.add('mid'); }
}
function tourOpen() { tourI = 0; ['spp', 'splp', 'trp'].forEach(id => { $(id).hidden = true; }); $('tour').hidden = false; setOverlay(); tourDraw(); $('tournext').focus(); }
function tourClose() { if ($('tour').hidden) return; $('tour').hidden = true; $('tourring').hidden = true; setOverlay(); F.send('tour-done'); }
F.on('tour', () => tourOpen());
$('tournext').addEventListener('click', () => { if (tourI >= TOUR.length - 1) tourClose(); else { tourI++; tourDraw(); } });
$('tourskip').addEventListener('click', () => tourClose());
$('tour').addEventListener('keydown', e => { if (e.key === 'Escape') tourClose(); if (e.key === 'ArrowRight') $('tournext').click(); if (e.key === 'ArrowLeft' && tourI > 0) { tourI--; tourDraw(); } });

/* ---------- 화면 공유: 참가 코드 · 휴대폰 QR ---------- */
let tgqUrl = '';
F.on('tg-qr', d => { if (!d) return; tgqUrl = d.url; $('tgqimg').src = d.img; $('tgqcode').textContent = d.code; $('tgqp').hidden = false; setOverlay(); });
const closeTgq = () => { if ($('tgqp').hidden) return; $('tgqp').hidden = true; setOverlay(); };
$('tgqx').addEventListener('click', closeTgq);
$('tgqcopy').addEventListener('click', () => { navigator.clipboard.writeText(tgqUrl).then(() => toast('참여 링크를 복사했어요.'), () => toast('복사하지 못했어요.')); });
$('tgqp').addEventListener('keydown', e => { if (e.key === 'Escape') closeTgq(); });
document.addEventListener('mousedown', e => { if (!$('tgqp').hidden && !$('tgqp').contains(e.target)) closeTgq(); });

/* ---------- Paticle fDevelop: 스타일 팩 적용 (색 · 모서리 · 탭 모양 · 글꼴 · 단추 배치) ----------
   메인에서 검사를 마친 값만 온다. 색은 CSS 변수로, 나머지는 정해진 class 로만 바꾼다 (코드는 받지 않는다). */
const FD_VARS = { strip: '--bg', bar: '--bar', tab: '--tab', tabOn: '--tab-on', field: '--field', ink: '--ink', dim: '--dim', line: '--line', accent: '--blue' };
const FD_CLS = ['fdev', 'fd-tab-pill', 'fd-tab-flat', 'fd-tab-line', 'fd-font-rounded', 'fd-font-serif', 'fd-font-mono', 'fd-dense', 'fd-strip-gradient', 'fd-omni-outline', 'fd-omni-line', 'fd-tabw-narrow', 'fd-tabw-wide', 'fd-w-thin', 'fd-w-bold', 'fd-mark-top', 'fd-mark-fill', 'fd-sugg-roomy', 'fd-sugg-compact', 'fd-close-hover', 'fd-close-never'];
const FD_IDS = ['back', 'fwd', 'reload', 'home', 'notif', 'media', 'side', 'dl', 'menu', 'trb', 'shield', 'pageb', 'star'];
let FDEV = null;
let FD_KW = [];
function fdevUi(p) {
  FD_KW = (p && p.dev && p.dev.keywords) || [];
  FDEV = p || null;
  const B = document.body;
  Object.values(FD_VARS).concat(['--grad', '--fr', '--fdms']).forEach(v => B.style.removeProperty(v));
  FD_CLS.forEach(c => B.classList.remove(c)); B.classList.remove('fd-mo-fade', 'fd-mo-lift');
  FD_IDS.forEach(id => { const el = $(id); if (el) { el.style.order = ''; el.classList.remove('fdhide'); } });
  const lk = $('fdlinks'), links = p && p.toolbar.links || [];
  lk.hidden = !links.length;
  lk.innerHTML = links.map((l, i) => `<button type="button" class="ib fdlink" data-fl="${i}" title="${esc(l.name)}" aria-label="${esc(l.name)}">${/^data:image\//.test(l.icon || '') ? `<img src="${esc(l.icon)}" alt="">` : `<b>${esc((l.name || '?').charAt(0).toUpperCase())}</b>`}</button>`).join('');
  if (!p) return;
  const t = p.theme, c = t.colors || {};
  for (const [k, v] of Object.entries(FD_VARS)) if (c[k]) B.style.setProperty(v, c[k]);
  if (c.accent) B.style.setProperty('--grad', `linear-gradient(135deg,${c.accent},${c.accent2 || c.accent})`);
  B.style.setProperty('--fr', t.radius + 'px');
  B.classList.add('fdev');
  if (t.tab !== 'classic') B.classList.add('fd-tab-' + t.tab);
  if (t.font !== 'system') B.classList.add('fd-font-' + t.font);
  if (t.density === 'compact') B.classList.add('fd-dense');
  if (t.strip === 'gradient') B.classList.add('fd-strip-gradient');
  if (t.omni && t.omni !== 'filled') B.classList.add('fd-omni-' + t.omni);
  if (t.tabw && t.tabw !== 'normal') B.classList.add('fd-tabw-' + t.tabw);
  if (t.weight && t.weight !== 'normal') B.classList.add('fd-w-' + t.weight);
  if (t.motion && (t.motion.tab === 'fade' || t.motion.tab === 'lift')) { B.classList.add('fd-mo-' + t.motion.tab); B.style.setProperty('--fdms', (+t.motion.ms || 0) + 'ms'); }
  if (t.mark && t.mark !== 'none') B.classList.add('fd-mark-' + t.mark);
  if (p.search && p.search.sugg !== 'list') B.classList.add('fd-sugg-' + p.search.sugg);
  if (t.close && t.close !== 'always') B.classList.add('fd-close-' + t.close);
  window.dispatchEvent(new Event('resize'));   // 탭 너비가 바뀌면 탭 줄을 다시 그린다
  const tb = p.toolbar;
  tb.left.forEach((id, i) => { const el = $(id); if (el) el.style.order = String(1 + i); });
  tb.omni.forEach((id, i) => { const el = $(id); if (el) el.style.order = String(10 + i); });
  tb.right.forEach((id, i) => { const el = $(id); if (el) el.style.order = String(30 + i); });
  tb.hidden.forEach(id => { const el = $(id); if (el && id !== 'menu') el.classList.add('fdhide'); });
}
F.on('fdev', p => fdevUi(p));

$('fdlinks').addEventListener('click', e => { const b = e.target.closest('[data-fl]'); if (b) F.send('fdev-link', +b.dataset.fl); });

/* 여러 탭 고르기 끝내기 */
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.selMode) F.send('sel', { act: 'clear' }); });
