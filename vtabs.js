// Paticle Finder 세로 탭 칸. 탭 줄(ui.js)과 같은 다리(window.finder)로 같은 요청만 보낸다.
'use strict';
const F = window.finder;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IC = {
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  snd: '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M16 9l5 6M21 9l-5 6"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
};
if (new URLSearchParams(location.search).get('incognito') === '1') document.body.classList.add('incognito');
let S = { tabs: [], groups: [], active: 0 }, dragId = 0, renaming = 0;
const selC = id => ((S.sel || []).includes(id) ? ' sel' : '');
function shown(url) {
  try { const u = new URL(url); if (u.href === 'https://paticle.com/') return 'Paticle'; if (u.href === 'finder://newtab/') return '새 탭'; return u.hostname || url; } catch (e) { return url || ''; }
}
function tabHTML(t, G) {
  const fav = t.loading ? '<span class="spin"></span>' : t.favicon ? `<img src="${esc(t.favicon)}" alt="" draggable="false">` : '<span class="dot"></span>';
  const title = t.error ? '페이지를 열 수 없음' : (t.title || shown(t.url) || '새 탭');
  const g = t.group && G.get(t.group);
  const cls = 'vt' + (t.id === S.active ? ' on' : '') + selC(t.id) + (t.sleeping ? ' zz' : '') + (t.split ? ' sp' : '') + (g ? ' g gk-' + esc(g.color) : '');
  return `<div class="${cls}" role="tab" aria-selected="${t.id === S.active}" data-id="${t.id}" draggable="true" title="${esc(title + (t.sleeping ? ' (잠자는 탭)' : ''))}"><span class="fav">${fav}</span><span class="tt">${esc(title)}</span>`
    + (t.pinned ? '' : `${t.audible || t.muted ? `<button class="snd" data-mute="${t.id}" aria-label="${t.muted ? '소리 켜기' : '소리 끄기'}">${t.muted ? IC.mute : IC.snd}</button>` : ''}<button class="x" data-close="${t.id}" aria-label="탭 닫기" title="탭 닫기">${IC.x}</button>`) + '</div>';
}
function draw() {
  if (renaming) return;
  document.body.classList.toggle('narrow', !!S.vtn);
  const G = new Map((S.groups || []).map(g => [g.id, g]));
  $('vpins').innerHTML = S.tabs.filter(t => t.pinned).map(t => tabHTML(t, G)).join('');
  let prev = 0;
  $('vlist').innerHTML = S.tabs.filter(t => !t.pinned).map(t => {
    let chip = '';
    const g = t.group && G.get(t.group);
    if (g && t.group !== prev) {
      const n = S.tabs.filter(x => x.group === g.id).length;
      chip = `<div class="vg gk-${esc(g.color)}${g.collapsed ? ' fold' : ''}" data-gid="${g.id}" title="${esc((g.name || '이름 없는 그룹') + ' · 누르면 ' + (g.collapsed ? '펼치기' : '접기'))}">${IC.chev}<span class="gn">${esc(g.name || '이름 없는 그룹')}</span><span class="gc">${n}</span></div>`;
    }
    prev = t.group || 0;
    return chip + (g && g.collapsed ? '' : tabHTML(t, G));
  }).join('');
  document.querySelectorAll('.vt img').forEach(i => i.addEventListener('error', () => { i.replaceWith(Object.assign(document.createElement('span'), { className: 'dot' })); }));
  const on = document.querySelector('.vt.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
F.on('tabs', d => { S = d; document.body.classList.toggle('selmode', !!d.selMode); document.body.classList.toggle('incognito', !!d.incognito); draw(); });
const ACC = ['blue', 'green', 'pink', 'orange'];
F.on('theme', d => ACC.forEach(a => document.body.classList.toggle('acc-' + a, !!d && d.accent === a)));
F.on('group-rename', d => { if (d) rename(+d.gid, d.name); });

$('vnew').addEventListener('click', () => F.send('new-tab'));
$('vnar').addEventListener('click', () => F.send('vtabs', { act: 'narrow' }));
$('voff').addEventListener('click', () => F.send('vtabs', { act: 'off' }));
document.addEventListener('pointerdown', e => {
  const close = e.target.closest('[data-close]');
  if (close && e.isPrimary && e.button === 0) {
    e.preventDefault();
    e.stopPropagation();
    F.send('close-tab', Number(close.dataset.close));
  }
});
document.addEventListener('mousedown', e => {
  const t = e.target.closest('.vt'); if (!t || e.target.closest('button')) return;
  if (e.button === 1) { e.preventDefault(); F.send('close-tab', +t.dataset.id); }
  else if (e.button === 0) {
    if (S.selMode || e.ctrlKey || e.metaKey) { e.preventDefault(); F.send('sel', { act: 'toggle', id: +t.dataset.id }); return; }   // 여러 탭 고르기
    F.send('activate', +t.dataset.id);
  }
});
document.addEventListener('click', e => {
  const c = e.target.closest('[data-close]'); if (c) { if (e.detail === 0) F.send('close-tab', +c.dataset.close); return; }
  const m = e.target.closest('[data-mute]'); if (m) { F.send('mute', +m.dataset.mute); return; }
  const g = e.target.closest('.vg'); if (g && !e.target.closest('input')) F.send('group', { act: 'toggle', gid: +g.dataset.gid });
});
document.addEventListener('dblclick', e => { const g = e.target.closest('.vg'); if (g) { const G = (S.groups || []).find(x => x.id === +g.dataset.gid); rename(+g.dataset.gid, G ? G.name : ''); } });
document.addEventListener('contextmenu', e => {
  e.preventDefault();
  const g = e.target.closest('.vg'); if (g) { F.send('group', { act: 'menu', gid: +g.dataset.gid, x: e.clientX, y: e.clientY }); return; }
  const t = e.target.closest('.vt'); if (!t) return;
  if (S.selMode) {   // 고르는 중: 안 고른 탭은 더하고, 고른 탭은 한꺼번에 메뉴
    if ((S.sel || []).includes(+t.dataset.id)) F.send('sel', { act: 'menu', x: e.clientX, y: e.clientY }); else F.send('sel', { act: 'toggle', id: +t.dataset.id });
    return;
  }
  F.send('tab-menu', { id: +t.dataset.id, x: e.clientX, y: e.clientY });
});
function rename(gid, name) {
  const g = document.querySelector(`.vg[data-gid="${gid}"]`); if (!g) return;
  g.querySelector('.gn').outerHTML = '<input class="gin" maxlength="40" spellcheck="false" placeholder="그룹 이름" aria-label="그룹 이름">';
  const i = g.querySelector('input'); i.value = name || ''; renaming = gid; i.focus(); i.select();
  let done = false;
  const fin = ok => { if (done) return; done = true; renaming = 0; if (ok) F.send('group', { act: 'rename', gid, name: i.value }); draw(); };
  i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); else if (e.key === 'Escape') fin(false); });
  i.addEventListener('blur', () => fin(true));
  i.addEventListener('mousedown', e => e.stopPropagation());
  i.addEventListener('click', e => e.stopPropagation());
}
/* 끌어서 순서 바꾸기 */
document.addEventListener('dragstart', e => { const t = e.target.closest('.vt'); if (!t) return; dragId = +t.dataset.id; e.dataTransfer.effectAllowed = 'move'; });
document.addEventListener('dragover', e => {
  const t = e.target.closest('.vt'); if (!t || !dragId) return; e.preventDefault();
  document.querySelectorAll('.vt').forEach(x => x.classList.remove('drop-t', 'drop-b'));
  const r = t.getBoundingClientRect(); t.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-t' : 'drop-b');
});
document.addEventListener('drop', e => {
  const t = e.target.closest('.vt'); if (!t || !dragId) return; e.preventDefault();
  const ids = S.tabs.map(x => x.id).filter(x => x !== dragId);
  const r = t.getBoundingClientRect(); let to = ids.indexOf(+t.dataset.id); if (e.clientY >= r.top + r.height / 2) to++;
  F.send('move-tab', { id: dragId, to }); dragId = 0;
});
document.addEventListener('dragend', () => { dragId = 0; document.querySelectorAll('.vt').forEach(x => x.classList.remove('drop-t', 'drop-b')); });

// 아이콘 그림을 못 불러오면 빈 그림 대신 기본 동그라미로
document.addEventListener('error', e => { const im = e.target; if (im && im.tagName === 'IMG' && im.closest('.tab, .vt')) { const d = document.createElement('span'); d.className = 'dot'; im.replaceWith(d); } }, true);

document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.selMode) F.send('sel', { act: 'clear' }); });
