// Paticle Finder — 메인 프로세스
// 겉 화면(탭·주소창)은 ui.html, 탭 안의 웹 페이지는 탭마다 따로 만든 WebContentsView(크롬 엔진)에 그린다.
// 보안: 웹 페이지에는 Node 기능을 주지 않고(nodeIntegration 끔), 겉 화면과 분리(contextIsolation)하고, 샌드박스를 켠다.
'use strict';
const T0 = Date.now();   // 시작 시간 재기 (설정 → 정보에 보여 줌)
let startMs = 0;
const electronMod = require('electron');
const { Notification } = require('electron');
const { app, BaseWindow, BrowserWindow, WebContentsView, ipcMain, Menu, clipboard, dialog, shell, session, nativeTheme, screen, protocol, net, safeStorage, nativeImage, webContents } = require('electron');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
// Finder 안쪽 화면(설정·방문 기록·북마크)은 finder:// 주소로 연다
protocol.registerSchemesAsPrivileged([{ scheme: 'finder', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const path = require('path');
const fs = require('fs');
let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch (e) { /* npm start 로 개발 중이면 없어도 된다 */ }

const PATICLE_HOME = 'https://paticle.com/';
const ENGINES = {
  paticle: { name: 'Paticle', url: q => 'https://paticle.com/?q=' + encodeURIComponent(q) },
  google: { name: 'Google', url: q => 'https://www.google.com/search?q=' + encodeURIComponent(q) },
  naver: { name: '네이버', url: q => 'https://search.naver.com/search.naver?query=' + encodeURIComponent(q) },
  bing: { name: 'Bing', url: q => 'https://www.bing.com/search?q=' + encodeURIComponent(q) },
  duckduckgo: { name: 'DuckDuckGo', url: q => 'https://duckduckgo.com/?q=' + encodeURIComponent(q) },
};
const SEARCH = q => (ENGINES[DB.settings.search] || ENGINES.paticle).url(q);
const NEWTAB = 'finder://newtab/';
function newTabUrl() { return DB.settings.newtab === 'home' ? homeUrl() : NEWTAB; }
function homeUrl() { const h = DB.settings.home; return /^https?:\/\//i.test(h || '') ? h : PATICLE_HOME; }
const TOP = 84;                       // 탭 줄(40) + 주소 줄(44)
const PARTITION = 'persist:finder';   // 일반 탭: 로그인·쿠키가 남는다
let INCOG_N = 0;

if (!app.requestSingleInstanceLock()) { app.quit(); }
// Windows 알림이 'Paticle Finder' 이름으로 뜨게 (Store 판은 패키지 정보를 쓴다)
if (process.platform === 'win32' && !process.windowsStore) { try { app.setAppUserModelId('com.paticle.finder'); } catch (e) {} }

/* ---------------- 북마크 · 방문 기록 (시크릿 창은 남기지 않는다) ---------------- */
const DATA_FILE = () => path.join(app.getPath('userData'), 'finder-data.json');
const ICON_FILE = () => path.join(app.getPath('userData'), 'finder-icons.json');
/* 0.7.4: 파일을 그 자리에서 덮어쓰다 꺼지면 내용이 깨져 북마크·기록·설정이 모두 사라질 수 있었다.
   임시 파일에 다 쓴 다음 바꿔치기하고, 10분에 한 번 이전 파일을 .bak 으로 남긴다. 읽다가 깨져 있으면 .bak 을 읽는다. */
const bakAt = new Map();
function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text);
  try { if (fs.existsSync(file) && Date.now() - (bakAt.get(file) || 0) > 600000) { fs.copyFileSync(file, file + '.bak'); bakAt.set(file, Date.now()); } } catch (e) { errLog('backup', e); }
  fs.renameSync(tmp, file);
}
function readJsonSafe(file) {
  for (const f of [file, file + '.bak']) {
    try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (j && typeof j === 'object') { if (f !== file) errLog('restore', new Error(path.basename(file) + ' 가 깨져 있어 백업에서 불러왔어요')); return j; } }
    catch (e) { if (e.code !== 'ENOENT') errLog('read ' + path.basename(f), e); }
  }
  return null;
}
/* 0.7.4: 오류 기록. 이 PC 안에만 남고 어디에도 보내지 않는다. 설정 > 정보에서 복사해 문의할 때 붙여 넣는다 */
const ERR_FILE = () => path.join(app.getPath('userData'), 'finder-errors.log');
let errCount = 0;
function errLog(where, e) {
  try {
    if (++errCount > 2000) return;
    const msg = (e && (e.stack || e.message)) || String(e);
    const line = new Date().toISOString() + ' [' + where + '] ' + String(msg).replace(/\r?\n\s*/g, ' | ').slice(0, 1200) + '\n';
    const f = ERR_FILE();
    try { if (fs.statSync(f).size > 256 * 1024) fs.renameSync(f, f + '.old'); } catch (x) {}
    fs.appendFileSync(f, line);
  } catch (x) {}
}
process.on('uncaughtException', e => errLog('main', e));
process.on('unhandledRejection', e => errLog('main promise', e));
const ACCENTS = ['paticle', 'blue', 'green', 'pink', 'orange'];
const DEF_SETTINGS = { startup: 'restore', home: '', search: 'paticle', dlDir: '', dlAsk: false, dlSort: false, dlNotify: true, adKr: true, adCookie: true, newtab: 'finder', sleep: 30, theme: 'system', accent: 'paticle', vtabs: false, vtNarrow: false, gestures: true, drawerDays: 0, darkSites: false, trAuto: false, trMode: 'online' };
let iconsDirty = true;   // 0.7.4: 아이콘이 바뀐 때만 아이콘 파일을 쓴다 (처음 한 번은 예전 파일에서 옮겨 쓴다)
let DB = { snoozed: [], bookmarks: [], history: [], downloads: [], ad: { on: true, allow: [] }, settings: { ...DEF_SETTINGS }, perms: {}, ntHide: [], pw: [], pwNever: [], icons: {}, bmDel: [], drawer: [], readlist: [], rlDel: [], hl: {}, tour: '', fdev: { active: '', packs: [] }, fdevHist: {}, fdevLocal: { uiCss: '', siteCss: {}, hide: {}, off: false, offSites: [], look: {} }, ntTodo: [], spaces: [], focus: { until: 0, block: null, mins: 25 }, webPanels: [], apps: [], watch: [], macros: [], sessions: [], site: {}, nt: { bg: 'alpine', img: '', ts: 0, clock: true, weather: false, city: '', lat: 0, lon: 0, sites: true, pins: [] }, stats: { days: {}, who: {} }, setT: 0, sync: { on: false, last: 0, account: '', err: '' } }, saveT = 0;
function loadDB() {
  try {
    const j = readJsonSafe(DATA_FILE()); if (!j) throw new Error('no data');
    { const ic = readJsonSafe(ICON_FILE()); if (ic && typeof ic === 'object') j.icons = { ...(j.icons || {}), ...ic }; }   // 0.7.4: 사이트 아이콘은 따로 저장
    DB.bookmarks = Array.isArray(j.bookmarks) ? j.bookmarks : [];
    DB.history = Array.isArray(j.history) ? j.history : [];
    DB.downloads = Array.isArray(j.downloads) ? j.downloads.slice(0, 100) : [];
    if (j.perms && typeof j.perms === 'object') DB.perms = j.perms;
    if (Array.isArray(j.ntHide)) DB.ntHide = j.ntHide.slice(-200);
    if (Array.isArray(j.bmDel)) DB.bmDel = j.bmDel.filter(x => x && typeof x.url === 'string').slice(-500);
    DB.setT = +j.setT || 0;
    if (j.site && typeof j.site === 'object') for (const [h, v] of Object.entries(j.site).slice(0, 2000)) if (v && typeof v === 'object') DB.site[h] = { zoom: +v.zoom > 0 ? +v.zoom : 0, refresh: [0, 30, 60, 300, 900].includes(+v.refresh) ? +v.refresh : 0, mute: !!v.mute, nodark: !!v.nodark, notr: !!v.notr };
    if (j.stats && typeof j.stats === 'object') DB.stats = { days: j.stats.days && typeof j.stats.days === 'object' ? j.stats.days : {}, who: j.stats.who && typeof j.stats.who === 'object' ? j.stats.who : {} };
    if (j.nt && typeof j.nt === 'object') DB.nt = { ...DB.nt, ...j.nt, pins: Array.isArray(j.nt.pins) ? j.nt.pins.filter(p => p && typeof p.url === 'string').slice(0, 30) : [] };
    if (Array.isArray(j.readlist)) DB.readlist = j.readlist.filter(x => x && isWeb(x.url)).slice(0, 1000);
    if (Array.isArray(j.rlDel)) DB.rlDel = j.rlDel.slice(-500);
    if (typeof j.tour === 'string') DB.tour = j.tour.slice(0, 10);
    if (j.fdev && typeof j.fdev === 'object') { const packs = (Array.isArray(j.fdev.packs) ? j.fdev.packs : []).map(x => fdevClean(x, x && x.id)).filter(Boolean).slice(0, FDEV_MAX); DB.fdev = { packs, active: packs.some(x => x.id === j.fdev.active) ? j.fdev.active : '' }; }
    if (j.fdevLocal && typeof j.fdevLocal === 'object') DB.fdevLocal = fdevLocalClean(j.fdevLocal);
    if (Array.isArray(j.ntTodo)) DB.ntTodo = ntTodoClean(j.ntTodo);
    if (j.fdevHist && typeof j.fdevHist === 'object') { DB.fdevHist = {}; for (const [id, list] of Object.entries(j.fdevHist)) if (/^[0-9a-f]{8}$/.test(id) && Array.isArray(list) && DB.fdev.packs.some(x => x.id === id)) DB.fdevHist[id] = list.slice(0, FDEV_HIST).map(v => v && { ts: +v.ts || 0, pack: fdevClean(v.pack, id) }).filter(v => v && v.pack); }
    if (j.hl && typeof j.hl === 'object') for (const [u, list] of Object.entries(j.hl).slice(0, 3000)) if (Array.isArray(list) && isWeb(u)) DB.hl[u] = list.filter(h => h && typeof h.quote === 'string').slice(0, 200);
    if (Array.isArray(j.watch)) DB.watch = j.watch.filter(w => w && isWeb(w.url)).slice(0, 100);
    if (Array.isArray(j.macros)) DB.macros = j.macros.filter(m => m && isWeb(m.start) && Array.isArray(m.steps)).slice(0, 100);
    if (Array.isArray(j.sessions)) DB.sessions = j.sessions.filter(s => s && Array.isArray(s.tabs)).slice(0, 50);
    if (Array.isArray(j.spaces)) DB.spaces = j.spaces.filter(x => x && /^[0-9a-f]{8}$/.test(x.id)).slice(0, 8).map(x => ({ id: x.id, name: String(x.name || '스페이스').slice(0, 24), color: String(x.color || 'blue'), sep: x.sep !== false, focus: !!x.focus, start: spaceStartOk(x.start), fdev: typeof x.fdev === 'string' && /^[0-9a-f]{8}$/.test(x.fdev) ? x.fdev : '' }));
    if (j.focus && typeof j.focus === 'object') DB.focus = { until: +j.focus.until || 0, mins: +j.focus.mins || 25, block: Array.isArray(j.focus.block) ? j.focus.block.filter(h => typeof h === 'string' && /^[a-z0-9.-]+$/i.test(h)).slice(0, 200) : null };
    if (Array.isArray(j.webPanels)) DB.webPanels = j.webPanels.filter(x => x && /^[0-9a-f]{8}$/.test(x.id) && isWeb(x.url)).slice(0, 12);
    if (Array.isArray(j.apps)) DB.apps = j.apps.filter(x => x && /^[0-9a-f]{8}$/.test(x.id) && isWeb(x.url)).slice(0, 40);
    if (Array.isArray(j.drawer)) DB.drawer = j.drawer.filter(x => x && typeof x.url === 'string').slice(0, 500);
    if (Array.isArray(j.clips)) DB.clips = j.clips.filter(x => x && typeof x.id === 'string' && typeof x.url === 'string').slice(0, 500);
    if (j.sync && typeof j.sync === 'object') { const o = j.sync; DB.sync = { on: !!o.on, last: +o.last || 0, account: String(o.account || '').slice(0, 200), err: '', what: o.what && typeof o.what === 'object' ? { ...o.what } : {}, device: o.device && typeof o.device === 'object' ? { id: String(o.device.id || ''), name: String(o.device.name || '') } : null, devices: Array.isArray(o.devices) ? o.devices.slice(0, 8) : [], fdevDel: Array.isArray(o.fdevDel) ? o.fdevDel.slice(-200) : [], fdevKnown: Array.isArray(o.fdevKnown) ? o.fdevKnown.filter(x => /^[0-9a-f]{8}$/.test(String(x))).slice(0, 60) : null }; }
    if (j.icons && typeof j.icons === 'object') for (const [h, v] of Object.entries(j.icons)) if (v && typeof v.d === 'string' && /^data:image\//.test(v.d)) DB.icons[h] = { d: v.d, t: +v.t || 0 };
    if (Array.isArray(j.pw)) DB.pw = j.pw.filter(x => x && typeof x.origin === 'string' && typeof x.enc === 'string').slice(0, 2000);
    if (Array.isArray(j.pwNever)) DB.pwNever = j.pwNever.slice(0, 500);
    if (j.conv && typeof j.conv === 'object') DB.conv = { id: /^[0-9a-f]{16}$/.test(j.conv.id || '') ? j.conv.id : '', name: String(j.conv.name || '').slice(0, 40), on: !!j.conv.on, ctrl: !!j.conv.ctrl, trusted: Array.isArray(j.conv.trusted) ? j.conv.trusted.filter(x => x && typeof x.id === 'string').slice(0, 20).map(x => ({ id: x.id.slice(0, 40), name: String(x.name || '').slice(0, 60), at: +x.at || 0 })) : [] };
    if (Array.isArray(j.snoozed)) DB.snoozed = j.snoozed.filter(x => x && isRestorable(x.url) && +x.at > 0).slice(0, 300);
    if (j.settings && typeof j.settings === 'object') DB.settings = cleanSettings({ ...DEF_SETTINGS, ...j.settings });
    if (j.ad && typeof j.ad === 'object') DB.ad = { on: j.ad.on !== false, allow: Array.isArray(j.ad.allow) ? j.ad.allow.filter(x => typeof x === 'string').slice(0, 500) : [], t: +j.ad.t || 0 };
  } catch (e) { if (e.message !== 'no data') errLog('loadDB', e); }
  if (!Array.isArray(DB.focus.block)) DB.focus.block = FOCUS_DEF.slice();
}
function cleanSettings(x) {
  return {
    startup: x.startup === 'home' ? 'home' : 'restore',
    home: typeof x.home === 'string' && /^https?:\/\/\S+$/i.test(x.home) ? x.home.slice(0, 500) : '',
    search: ENGINES[x.search] ? x.search : 'paticle',
    dlDir: typeof x.dlDir === 'string' ? x.dlDir.slice(0, 500) : '',
    dlAsk: !!x.dlAsk,
    dlSort: !!x.dlSort,
    dlNotify: x.dlNotify !== false,
    adKr: x.adKr !== false,
    adCookie: x.adCookie !== false,
    newtab: x.newtab === 'home' ? 'home' : 'finder',
    sleep: [0, 15, 30, 60, 120].includes(+x.sleep) ? +x.sleep : 30,
    theme: ['system', 'light', 'dark'].includes(x.theme) ? x.theme : 'system',
    accent: ACCENTS.includes(x.accent) ? x.accent : 'paticle',
    vtabs: !!x.vtabs, vtNarrow: !!x.vtNarrow,
    gestures: x.gestures !== false,
    drawerDays: [0, 1, 3, 7, 14].includes(+x.drawerDays) ? +x.drawerDays : 0,
    darkSites: !!x.darkSites,
    trAuto: !!x.trAuto,
    trMode: x.trMode === 'local' ? 'local' : 'online',
  };
}
function saveDB(now) {
  clearTimeout(saveT);
  const go = () => {
    try { writeAtomic(DATA_FILE(), JSON.stringify({ ...DB, icons: undefined, downloads: DB.downloads.filter(d => !d.incog).slice(0, 100).map(({ _t, _r, speed, ...d }) => d) })); } catch (e) { errLog('saveDB', e); }
    if (iconsDirty) { iconsDirty = false; try { writeAtomic(ICON_FILE(), JSON.stringify(DB.icons)); } catch (e) { errLog('saveIcons', e); } }
  };
  if (now) go(); else saveT = setTimeout(go, 800);
}
const isWeb = u => /^https?:\/\//i.test(u || '');
const isRestorable = u => isWeb(u) || /^finder:\/\/(settings|history|bookmarks|library|newtab|tasks|tools)\//i.test(u || '');
const isBookmarked = u => DB.bookmarks.some(b => b.url === u);
/* ---------------- 사이트 아이콘 (새 탭의 자주 가는 사이트·북마크용) ----------------
   페이지가 알려 준 아이콘을 받아 64px 그림(data: URL)으로 이 PC에만 저장한다. 새 탭 화면은 바깥 주소를 불러오지 않는다.
   시크릿 창에서는 저장하지 않고, 방문 기록을 지우면 같이 지운다. */
const ICON_TTL = 7 * 864e5, iconBusy = new Set();
const iconHost = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.hostname.replace(/^www\./, '') : ''; } catch (e) { return ''; } };
async function saveIcon(host, iconUrl) {
  if (!host || !/^https?:\/\//i.test(iconUrl || '') || iconBusy.has(host)) return false;
  const old = DB.icons[host]; if (old && Date.now() - old.t < ICON_TTL) return true;
  iconBusy.add(host);
  try {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
    const r = await session.fromPartition('persist:finder').fetch(iconUrl, { signal: ac.signal, redirect: 'follow' });
    clearTimeout(to);
    const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!r.ok || (type && !/^image\//.test(type) && type !== 'application/octet-stream')) return false;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length || buf.length > 400 * 1024) return false;
    let d = '';
    let img = nativeImage.createFromBuffer(buf);
    if (!img.isEmpty()) { const z = img.getSize(); if (z.width < 8) return false; if (z.width > 64) img = img.resize({ width: 64, height: Math.round(64 * z.height / z.width) || 64, quality: 'best' }); d = img.toDataURL(); }
    else if (buf.length <= 64 * 1024 && /^image\/(svg\+xml|x-icon|vnd\.microsoft\.icon|png|gif|webp)$/.test(type)) d = 'data:' + type + ';base64,' + buf.toString('base64');
    if (!d) return false;
    DB.icons[host] = { d, t: Date.now() }; iconsDirty = true;
    const keys = Object.keys(DB.icons); if (keys.length > 300) keys.sort((a, b) => DB.icons[a].t - DB.icons[b].t).slice(0, keys.length - 300).forEach(k => delete DB.icons[k]);
    saveDB(); return true;
  } catch (e) { return false; }
  finally { iconBusy.delete(host); }
}
/** 아이콘이 없는 사이트는 그 사이트의 기본 아이콘 주소로 한 번 받아 본다 (다음에 새 탭을 열 때 보인다) */
const iconTried = new Set();
function fetchMissingIcon(origin) {
  const host = iconHost(origin); if (!host || DB.icons[host] || iconTried.has(host)) return;
  iconTried.add(host);
  const o = origin.replace(/\/$/, '');
  saveIcon(host, o + '/apple-touch-icon.png').then(ok => ok || saveIcon(host, o + '/favicon.ico')).then(ok => ok || iconFromPage(host, o)).then(ok => { if (ok) iconsChanged(); });
}
/** 기본 주소에 아이콘이 없으면 그 사이트 첫 화면의 <link rel="icon"> 을 읽어 받는다 (네이버 · 구글처럼 아이콘 주소가 따로 있는 곳) */
async function iconFromPage(host, origin) {
  try {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
    const r = await session.fromPartition('persist:finder').fetch(origin + '/', { signal: ac.signal, redirect: 'follow' });
    clearTimeout(to);
    if (!r.ok || !/text\/html/i.test(r.headers.get('content-type') || '')) return false;
    const html = (await r.text()).slice(0, 300000);
    const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(m => m[0]).filter(t => /rel\s*=\s*["']?[^"'>]*\b(icon|apple-touch-icon)\b/i.test(t));
    const pick = links.sort((a, b) => (/apple-touch|sizes=["']?(1[2-9]\d|[2-9]\d\d)/i.test(b) ? 1 : 0) - (/apple-touch|sizes=["']?(1[2-9]\d|[2-9]\d\d)/i.test(a) ? 1 : 0));
    for (const t of pick.slice(0, 4)) {
      const m = /href\s*=\s*["']([^"']+)["']/i.exec(t); if (!m) continue;
      let u; try { u = new URL(m[1].replace(/&amp;/g, '&'), r.url || origin + '/').href; } catch (e) { continue; }
      if (await saveIcon(host, u)) return true;
    }
  } catch (e) {}
  return false;
}
/** 열려 있는 새 탭 화면에 아이콘이 새로 생겼다고 알려 다시 그리게 한다 (조금 모아서 한 번) */
let iconsT = 0;
function iconsChanged() {
  clearTimeout(iconsT);
  iconsT = setTimeout(() => { for (const W of wins.values()) { sendTabs(W); const f = !W.incognito && fdevFor(W); if (f && (f.toolbar.links || []).length) send(W, 'fdev', fdevResolve(f)); } for (const w of webContents.getAllWebContents()) { try { if (!w.isDestroyed() && /^finder:\/\/newtab\//i.test(w.getURL())) w.send('fi-ev:icons'); } catch (e) {} } }, 400);
}
function addHistory(url, title) {
  if (!isWeb(url)) return;
  const last = DB.history[0];
  if (last && last.url === url) { if (title) last.title = title; last.ts = Date.now(); }
  else DB.history.unshift({ url, title: title || '', ts: Date.now() });
  if (DB.history.length > 5000) DB.history.length = 5000;
  saveDB();
}
function suggest(q) {
  q = String(q || '').trim().toLowerCase(); if (!q) return [];
  const seen = new Set(), out = [];
  const add = (x, kind) => { if (out.length >= 6 || seen.has(x.url)) return; const t = (x.title || '').toLowerCase(), u = x.url.toLowerCase().replace(/^https?:\/\/(www\.)?/, ''); if (u.startsWith(q) || u.includes(q) || t.includes(q)) { seen.add(x.url); out.push({ url: x.url, title: x.title || '', kind }); } };
  DB.bookmarks.forEach(b => add(b, 'bookmark'));
  DB.history.forEach(h => add(h, 'history'));
  return out;
}

/* ---------------- 탭 복원: 끄고 다시 켜도 열려 있던 창·탭을 되살린다 (시크릿 창 제외) ---------------- */
const SESSION_FILE = () => path.join(app.getPath('userData'), 'finder-session.json');
let sessT = 0, sessFrozen = false;
function sessionSnapshot() {
  return { v: 1, windows: [...wins.values()].filter(W => !W.incognito && !W.win.isDestroyed()).map(W => ({
    bounds: W.win.getNormalBounds(), max: W.win.isMaximized(), space: W.space || '',
    active: Math.max(0, W.order.indexOf(W.active)),
    tabs: W.order.map(id => { const t = W.tabs.get(id); return { url: t.lazy || t.url, title: t.title || '', pinned: !!t.pinned, g: t.group || 0, s: t.seen || 0 }; }),
    groups: [...W.groups.values()].map(g => ({ id: g.id, name: g.name, color: g.color, collapsed: !!g.collapsed })),
    others: Object.entries(W.buckets || {}).filter(([k, b]) => b && b.order.length && (k === '' || spaceOf(k))).map(([k, b]) => ({ space: k, active: Math.max(0, b.order.indexOf(b.active)),
      tabs: b.order.map(id => W.tabs.get(id)).filter(t => t && isRestorable(t.lazy || t.url)).map(t => ({ url: t.lazy || t.url, title: t.title || '', pinned: !!t.pinned, g: t.group || 0 })),
      groups: [...b.groups.values()].map(g => ({ id: g.id, name: g.name, color: g.color, collapsed: !!g.collapsed })) }))
      .concat(Object.entries(W.pend || {}).filter(([k]) => k === '' || spaceOf(k)).map(([k, P]) => ({ space: k, ...P }))).filter(o => o.tabs.length).slice(0, 9),
  })).map(w => { const ok = w.tabs.map(x => isRestorable(x.url)); const act = w.tabs[w.active]; w.tabs = w.tabs.filter((x, i) => ok[i]); w.active = Math.max(0, w.tabs.indexOf(act)); return w; }).filter(w => w.tabs.length) };
}
function saveSession(now) {
  if (sessFrozen) return;
  clearTimeout(sessT);
  const go = () => { try { writeAtomic(SESSION_FILE(), JSON.stringify(sessionSnapshot())); } catch (e) { errLog('saveSession', e); } };
  if (now) go(); else sessT = setTimeout(go, 1200);
}
function loadSession() {
  try { const j = readJsonSafe(SESSION_FILE()) || {}; return Array.isArray(j.windows) ? j.windows.filter(w => w && Array.isArray(w.tabs) && w.tabs.length).slice(0, 8) : []; } catch (e) { return []; }
}
function fitBounds(b) {
  if (!b || !(b.width > 300) || !(b.height > 200)) return null;
  const d = screen.getDisplayMatching(b).workArea;
  const vis = Math.min(b.x + b.width, d.x + d.width) - Math.max(b.x, d.x) > 100 && Math.min(b.y + b.height, d.y + d.height) - Math.max(b.y, d.y) > 60;
  return vis ? { x: b.x, y: b.y, width: Math.min(b.width, d.width), height: Math.min(b.height, d.height) } : { width: Math.min(b.width, d.width), height: Math.min(b.height, d.height) };
}

/* ---------------- 광고·추적 차단 (Ghostery 차단 엔진 + EasyList/EasyPrivacy 목록) ---------------- */
let adEngine = null, AdRequest = null, AD_PRELOAD = '';
const adHost = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
function adAllowed(u) { const h = adHost(u); return !!h && DB.ad.allow.some(a => h === a || h.endsWith('.' + a)); }
function tabByWcId(id) { for (const W of wins.values()) for (const t of W.tabs.values()) { try { if (t.view.webContents.id === id) return { W, t }; } catch (e) {} } return null; }
function tabByWc(wc) { try { return wc ? tabByWcId(wc.id) : null; } catch (e) { return null; } }
const pushLater = new WeakMap();
function sendTabsSoon(W) { if (pushLater.get(W)) return; pushLater.set(W, setTimeout(() => { pushLater.delete(W); sendTabs(W); }, 400)); }
const KR_LIST = 'https://raw.githubusercontent.com/yous/YousList/master/youslist.txt';
const COOKIE_LIST = 'https://secure.fanboy.co.nz/fanboy-cookiemonster.txt';   // EasyList Cookie List (fanboy)   // 한국 사이트 광고 목록 (YousList)
async function buildAdEngine(lib, fresh) {
  const kr = DB.settings.adKr, ck = DB.settings.adCookie;
  const cache = path.join(app.getPath('userData'), 'adblock-engine' + (kr ? '-kr' : '') + (ck ? '-ck' : '') + '.bin');
  try { const st = fs.statSync(cache); if (fresh || Date.now() - st.mtimeMs > 7 * 864e5) fs.unlinkSync(cache); } catch (e) {}   // 7일마다 목록을 새로 받는다
  // 쿠키 동의 창 목록(EasyList Cookie): 사이트마다 뜨는 '쿠키를 허용할까요' 배너를 숨긴다. 동의 버튼을 대신 누르지는 않는다
  const lists = lib.adsAndTrackingLists.concat(kr ? [KR_LIST] : [], ck ? [COOKIE_LIST] : []);
  return lib.ElectronBlocker.fromLists(fetch, lists, {}, { path: cache, read: fs.promises.readFile, write: fs.promises.writeFile });
}
async function rebuildAdblock() {
  try { const lib = require('@ghostery/adblocker-electron'); const e = await buildAdEngine(lib, false); if (e) adEngine = e; } catch (e) {}
}
async function loadAdblock() {
  try {
    const lib = require('@ghostery/adblocker-electron');
    AdRequest = lib.Request;
    AD_PRELOAD = require.resolve('@ghostery/adblocker-electron-preload');
    adEngine = await buildAdEngine(lib, false);
    // 화면에 남는 광고 칸 숨기기(코스메틱 필터): 모든 세션이 같은 처리기를 쓴다
    ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (e, url, msg) => {
      if (!adEngine || !DB.ad.on) return;
      const T = tabByWc(e.sender);
      if (adAllowed(T ? (T.t.lazy || T.t.url) : url)) return;
      return adEngine.onInjectCosmeticFilters(e, url, msg);
    });
    ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', e => adEngine ? adEngine.onIsMutationObserverEnabled(e) : false);
    for (const ses of sessionsReady.list) adSetupSession(ses);
  } catch (e) { adEngine = null; }
}
/* ---------------- 개인정보 보고서 ----------------
   막은 광고·추적 요청을 날짜별·회사별로 센다 (방문한 사이트 주소는 남기지 않고, 막힌 추적 서버의 회사 이름만). 시크릿 창은 세지 않는다. */
const TRACKERS = [[/(^|\.)(google-analytics|googletagmanager|googlesyndication|doubleclick|googleadservices|google)\.(com|net)$|(^|\.)gstatic\.com$/, 'Google'],
  [/(^|\.)(facebook|fbcdn)\.(com|net)$|(^|\.)facebook\.net$/, 'Meta (Facebook)'], [/(^|\.)(naver|pstatic)\.(com|net)$|(^|\.)wcs\.naver\.net$/, '네이버'],
  [/(^|\.)(kakao|daum|kakaocdn)\.(com|net)$|(^|\.)daumcdn\.net$/, '카카오'], [/(^|\.)criteo\.(com|net)$/, 'Criteo'], [/(^|\.)(amazon-adsystem|amazon)\.com$/, 'Amazon'],
  [/(^|\.)(tiktok|tiktokcdn|byteoversea)\.com$/, 'TikTok'], [/(^|\.)(twitter|x|ads-twitter)\.com$/, 'X (Twitter)'], [/(^|\.)(scorecardresearch|comscore)\.com$/, 'comScore'],
  [/(^|\.)(hotjar|clarity\.ms)$|(^|\.)clarity\.ms$/, '방문 기록 분석 도구'], [/(^|\.)(taboola|outbrain)\.com$/, '추천 광고 (Taboola·Outbrain)'], [/(^|\.)(adnxs|rubiconproject|pubmatic|openx|casalemedia)\.(com|net)$/, '광고 거래소']];
const dayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
function statBlocked(url, type) {
  let h = ''; try { h = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return; }
  const k = dayKey(); DB.stats.days[k] = (DB.stats.days[k] || 0) + 1;
  const who = (TRACKERS.find(([re]) => re.test(h)) || [0, h.split('.').slice(-2).join('.')])[1];
  DB.stats.who[who] = (DB.stats.who[who] || 0) + 1;
  if (!statBlocked.t) statBlocked.t = setTimeout(() => {   // 가끔만 정리·저장
    statBlocked.t = 0;
    const days = Object.keys(DB.stats.days).sort(); while (days.length > 60) delete DB.stats.days[days.shift()];
    const who2 = Object.entries(DB.stats.who).sort((a, b) => b[1] - a[1]); if (who2.length > 300) DB.stats.who = Object.fromEntries(who2.slice(0, 200));
    saveDB();
  }, 30000);
}
function privacyReport() {
  const today = new Date(), week = [], last = [];
  for (let i = 0; i < 14; i++) { const d = new Date(today); d.setDate(d.getDate() - i); (i < 7 ? week : last).push(DB.stats.days[dayKey(d)] || 0); }
  const n = week.reduce((a, b) => a + b, 0), prev = last.reduce((a, b) => a + b, 0);
  return { week: n, prev, days: week.slice().reverse(), total: Object.values(DB.stats.days).reduce((a, b) => a + b, 0),
    who: Object.entries(DB.stats.who).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, c]) => ({ name, c })),
    mb: Math.round(n * 22 / 1024), sec: Math.round(n * 0.05) };   // 대략: 요청 하나에 약 22KB · 0.05초로 셈
}
intHandle('privacy', () => privacyReport());
intHandle('privacy-reset', () => { DB.stats = { days: {}, who: {} }; saveDB(); return true; });

function adSetupSession(ses) {
  if (!adEngine || ses.__adOn) return;
  ses.__adOn = true;
  try { if (AD_PRELOAD && ses.registerPreloadScript) ses.registerPreloadScript({ type: 'frame', id: 'finder-adblock', filePath: AD_PRELOAD }); } catch (e) {}
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) => {
    if (!adEngine || !DB.ad.on || !d.webContentsId || d.resourceType === 'mainFrame' || !/^(https?|wss?):/i.test(d.url)) return cb({});
    const T = tabByWcId(d.webContentsId);
    const top = T ? (T.t.url || '') : (d.referrer || '');
    if (adAllowed(top) || /^https:\/\/([a-z0-9-]+\.)*paticle\.com\//i.test(top)) return cb({});
    let req;
    try { req = AdRequest.fromRawDetails({ requestId: String(d.id), sourceUrl: top || d.referrer, tabId: d.webContentsId, type: d.resourceType || 'other', url: d.url }); } catch (e) { return cb({}); }
    if (req.type === 'other') req.guessTypeOfRequest();
    let r; try { r = adEngine.match(req); } catch (e) { return cb({}); }
    if (r.redirect || r.match) { if (T) { T.t.blocked = (T.t.blocked || 0) + 1; sendTabsSoon(T.W); if (!T.W.incognito) statBlocked(d.url, d.resourceType); } }
    if (r.redirect) return cb({ redirectURL: r.redirect.dataUrl });
    if (r.match) return cb({ cancel: true });
    cb({});
  });
}
function adToggleSite(W, t) {
  const h = adHost(t.url); if (!h) return;
  const i = DB.ad.allow.indexOf(h);
  if (i >= 0) { DB.ad.allow.splice(i, 1); send(W, 'toast', h + ' 에서 광고·추적 차단을 다시 켰어요.'); }
  else { DB.ad.allow.push(h); send(W, 'toast', h + ' 에서는 광고·추적을 차단하지 않아요.'); }
  DB.ad.t = Date.now(); saveDB(); syncSoon(); t.view.webContents.reload();
}
function adToggleAll(W) {
  DB.ad.on = !DB.ad.on; saveDB();
  send(W, 'toast', DB.ad.on ? '광고·추적 차단을 켰어요.' : '광고·추적 차단을 껐어요.');
  const t = W.tabs.get(W.active); if (t && isWeb(t.url)) t.view.webContents.reload();
  for (const X of wins.values()) sendTabs(X);
}
function shieldMenu(W, pos) {
  const t = W.tabs.get(W.active); if (!t) return;
  const h = adHost(t.url), allowed = adAllowed(t.url);
  Menu.buildFromTemplate([
    { label: !adEngine ? '차단 목록을 아직 받지 못했어요 (인터넷 연결 확인)' : !DB.ad.on ? '광고·추적 차단이 꺼져 있어요' : allowed ? h + ' 에서는 차단하지 않아요' : '이 페이지에서 광고·추적 ' + (t.blocked || 0) + '개를 막았어요', enabled: false },
    { type: 'separator' },
    { label: allowed ? h + ' 에서 다시 차단하기' : h + ' 에서 차단 끄기', enabled: !!h && DB.ad.on, click: () => adToggleSite(W, t) },
    { label: DB.ad.on ? '광고·추적 차단 모두 끄기' : '광고·추적 차단 켜기', click: () => adToggleAll(W) },
  ]).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || TOP) });
}

/* ---------------- 다운로드 목록 ---------------- */
let dlSeq = 0, dlT = 0;
const DL_LIVE = new Map();
function dlList(W) {
  return DB.downloads.filter(d => W.incognito || !d.incog).slice(0, 60).map(d => ({
    id: d.id, name: d.name, url: d.url, total: d.total, received: d.received, state: d.state, paused: !!d.paused, ts: d.ts, safe: d.safe ? d.safe.state : '', speed: d.state === 'progressing' ? d.speed || 0 : 0,
    missing: d.state === 'completed' && !fs.existsSync(d.path || ''),
  }));
}
/* 기록을 새로 베끼면 Save Computer 가 들고 있던 기록이 목록에서 떨어져 검사 결과가 사라진다. 그대로 두고 오래된 것만 뺀다 */
function dlSave() { if (DB.downloads.length > 100) DB.downloads = DB.downloads.filter((d, i) => i < 100 || DL_LIVE.has(d.id)); saveDB(); }
/** 종류별 폴더: 다운로드 폴더 안에 그림·영상·음악·문서·압축 파일·설치 파일 폴더를 만들어 나눠 담는다 */
const DL_KINDS = [['그림', /\.(png|jpe?g|gif|webp|bmp|svg|heic|avif|ico)$/i, /^image\//], ['영상', /\.(mp4|mkv|mov|avi|webm|wmv|m4v)$/i, /^video\//], ['음악', /\.(mp3|wav|flac|m4a|aac|ogg|wma)$/i, /^audio\//],
  ['문서', /\.(pdf|docx?|xlsx?|pptx?|hwpx?|txt|csv|rtf|odt|ods|odp|md)$/i, /pdf|msword|officedocument|text\//], ['압축 파일', /\.(zip|rar|7z|tar|gz|bz2|xz|egg|alz)$/i, /zip|compressed|x-7z|x-rar|x-tar/], ['설치 파일', /\.(exe|msi|msix|appx|dmg|apk|bat|cmd)$/i, /x-msdownload|x-msi|android/]];
function dlSortDir(name, mime) {
  const k = DL_KINDS.find(([, re, mr]) => re.test(name || '') || mr.test(mime || ''));
  const dir = path.join(dlDir(), k ? k[0] : '기타');
  try { fs.mkdirSync(dir, { recursive: true }); return dir; } catch (e) { return dlDir(); }
}
function dlNotify(d) {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: '다운로드 완료', body: d.name, icon: path.join(__dirname, 'finder-icon.png'), silent: false });
    n.on('click', () => { if (d.path && fs.existsSync(d.path)) shell.showItemInFolder(d.path); });
    n.show();
  } catch (e) {}
}
function dlBroadcast() { clearTimeout(dlT); dlT = 0; for (const W of wins.values()) send(W, 'downloads', dlList(W)); }
function dlBroadcastSoon() { if (!dlT) dlT = setTimeout(dlBroadcast, 250); }
function dlDir() { const d = DB.settings.dlDir; try { if (d && fs.statSync(d).isDirectory()) return d; } catch (e) {} return app.getPath('downloads'); }
function uniquePath(dir, name) {
  name = String(name || 'download').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 180) || 'download';
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  let p = path.join(dir, name), n = 1;
  while (fs.existsSync(p) || fs.existsSync(p + '.locked') || DB.downloads.some(d => d.state === 'progressing' && d.path === p)) p = path.join(dir, `${base} (${n++})${ext}`);
  return p;
}
function dlAction(W, id, act) {
  const i = DB.downloads.findIndex(d => d.id === id); if (i < 0) return;
  const d = DB.downloads[i], item = DL_LIVE.get(id);
  if (act === 'open' && d.state === 'completed' && fs.existsSync(d.path)) {
    if (SAFE.locked(d)) { SAFE.ask(W, d).catch(e => errLog('safe ask', e)); return; }
    // 0.7.4: 실행되는 파일은 열기 전에 한 번 더 묻는다
    if (dlRisky(d.path)) {
      const WW = W || [...wins.values()][0];
      const opts = { type: 'warning', buttons: ['열기', '취소'], defaultId: 1, cancelId: 1, title: '실행 파일 열기', message: d.name + ' 은 프로그램을 실행하는 파일이에요.', detail: '믿을 수 있는 곳에서 받은 파일일 때만 여세요.\n받은 곳: ' + (d.url || '').slice(0, 200) };
      (WW ? dialog.showMessageBox(WW.win, opts) : dialog.showMessageBox(opts)).then(r => { if (r.response === 0) shell.openPath(d.path); }).catch(() => {});
    } else shell.openPath(d.path);
  }
  else if (act === 'show' && d.path && fs.existsSync(d.path)) shell.showItemInFolder(d.path);
  else if (act === 'cancel' && item) item.cancel();
  else if (act === 'pause' && item) item.pause();
  else if (act === 'resume' && item && item.canResume()) item.resume();
  else if (act === 'retry' && d.url && /^https?:/i.test(d.url)) { session.fromPartition(W.partition).downloadURL(d.url); DB.downloads.splice(i, 1); }
  else if (act === 'remove' && d.state !== 'progressing') DB.downloads.splice(i, 1);
  dlSave(); dlBroadcast();
}

/* ---------------- 사이트 권한 ---------------- */
const PERM_ASK = { media: '카메라·마이크', geolocation: '위치', notifications: '알림', 'clipboard-read': '클립보드 읽기', midi: 'MIDI 기기', 'display-capture': '화면 공유' };
const PERM_OK = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'window-management']);
function permGet(origin, p) { const o = DB.perms[origin]; return o && (o[p] === 'allow' || o[p] === 'block') ? o[p] : ''; }
function permSet(origin, p, v) {
  if (!PERM_ASK[p] || !/^https?:\/\/[^/]+$/i.test(origin)) return;
  const o = DB.perms[origin] || (DB.perms[origin] = {});
  if (v === 'allow' || v === 'block') o[p] = v; else delete o[p];
  if (!Object.keys(o).length) delete DB.perms[origin];
  saveDB();
}
/* ---------------- 사이트별 설정: 확대 비율 기억 · 자동 새로고침 · 소리 항상 끄기 ----------------
   사이트(호스트)마다 이 PC에 저장한다. 시크릿 창에서는 저장하지 않고 이미 정한 값만 따른다. */
const siteKey = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.hostname.replace(/^www\./, '') : ''; } catch (e) { return ''; } };
function siteSet(host, patch) {
  if (!host) return;
  const cur = { zoom: 0, refresh: 0, mute: false, ...(DB.site[host] || {}), ...patch };
  if (!cur.zoom && !cur.refresh && !cur.mute && !cur.nodark && !cur.notr) delete DB.site[host]; else DB.site[host] = cur;
  const keys = Object.keys(DB.site); if (keys.length > 2000) delete DB.site[keys[0]];
  saveDB();
}
function zoomBy(W, t, v) {
  const wc = t.view.webContents;
  const z = v === 0 ? 1 : Math.max(0.3, Math.min(3, +(wc.getZoomFactor() + v).toFixed(2)));
  wc.setZoomFactor(z);
  const h = siteKey(t.url); if (h && !W.incognito) siteSet(h, { zoom: Math.abs(z - 1) < 0.001 ? 0 : z });   // 사이트마다 확대 비율을 기억
  sendTabs(W);
}
function applySite(t) {
  const h = siteKey(t.url), st = (h && DB.site[h]) || {};
  const wc = t.view.webContents;
  try { if (st.zoom) wc.setZoomFactor(st.zoom); } catch (e) {}
  try { if (st.mute) wc.setAudioMuted(true); } catch (e) {}
  clearInterval(t.refreshT); t.refreshT = 0; t.refreshHost = '';
  if (st.refresh) { t.refreshHost = h; t.refreshT = setInterval(() => { try { if (!t.lazy && siteKey(t.url) === t.refreshHost && !wc.isDestroyed()) wc.reload(); else clearInterval(t.refreshT); } catch (e) { clearInterval(t.refreshT); } }, st.refresh * 1000); }
}
ipcMain.on('finder:site-set', (e, d) => {
  const W = winOf(e); if (!W || W.incognito || !d) return;
  const t = W.tabs.get(W.active); const h = t && siteKey(t.url); if (!h) return;
  if (d.k === 'refresh') siteSet(h, { refresh: [0, 30, 60, 300, 900].includes(+d.v) ? +d.v : 0 });
  else if (d.k === 'mute') siteSet(h, { mute: !!d.v });
  else if (d.k === 'zoom-forget') { siteSet(h, { zoom: 0 }); t.view.webContents.setZoomFactor(1); }
  for (const X of wins.values()) for (const T of X.tabs.values()) if (siteKey(T.url) === h && !T.lazy) { applySite(T); if (d.k === 'mute') T.view.webContents.setAudioMuted(!!d.v); }
  for (const X of wins.values()) sendTabs(X);
});

function siteInfo(W) {
  const t = W.tabs.get(W.active); if (!t) return null;
  let u; try { u = new URL(t.lazy || t.url); } catch (e) { return null; }
  const web = /^https?:$/.test(u.protocol);
  return {
    origin: web ? u.origin : '', host: u.hostname, secure: u.protocol === 'https:', internal: u.protocol === 'finder:', incognito: W.incognito,
    perms: web ? Object.entries(PERM_ASK).map(([k, label]) => ({ k, label, v: W.incognito ? '' : permGet(u.origin, k) })) : [],
    passwords: web ? DB.pw.filter(p => p.origin === u.origin).length : 0,
    adAllowed: adAllowed(u.href), adOn: DB.ad.on,
    site: web ? { zoom: Math.round((t.lazy ? 1 : t.view.webContents.getZoomFactor()) * 100), saved: !!(DB.site[siteKey(u.href)] || {}).zoom, refresh: (DB.site[siteKey(u.href)] || {}).refresh || 0, mute: !!(DB.site[siteKey(u.href)] || {}).mute } : null,
  };
}

/* ---------------- 비밀번호 저장 · 자동 입력 ----------------
 * 비밀번호는 윈도우 사용자 계정 암호화(DPAPI, safeStorage)로 잠가서 저장한다. 평문으로는 디스크에 남기지 않는다.
 * 페이지(맨 바깥 화면)가 보낸 요청만 받고, 그 화면의 실제 주소(origin)와 같은 사이트의 비밀번호만 돌려준다. */
const pwOK = u => { try { const x = new URL(u); return x.protocol === 'https:' || (x.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(x.hostname)); } catch (e) { return false; } };
const PW_PENDING = new Map(); let pwSeq = 0, pwWarned = false;
function pwFrame(e) {
  const f = e.senderFrame; if (!f || f.parent) return null;
  const T = tabByWc(e.sender); if (!T) return null;
  let origin = ''; try { origin = new URL(f.url).origin; } catch (x) { return null; }
  if (!pwOK(f.url)) return null;
  return { ...T, origin };
}
function pwDec(x) { try { return safeStorage.decryptString(Buffer.from(x.enc, 'base64')); } catch (e) { return null; } }
ipcMain.on('pw:captured', (e, d) => {
  const F = pwFrame(e); if (!F || F.W.incognito || !d) return;
  const username = String(d.username || '').slice(0, 300), password = String(d.password || '');
  if (!password || password.length > 500 || DB.pwNever.includes(F.origin)) return;
  if (!safeStorage.isEncryptionAvailable()) { if (!pwWarned) { pwWarned = true; send(F.W, 'toast', '이 PC에서는 비밀번호를 안전하게 잠글 수 없어서 저장하지 않아요.'); } return; }
  const old = DB.pw.find(x => x.origin === F.origin && x.username === username);
  if (old && pwDec(old) === password) return;
  const id = ++pwSeq;
  PW_PENDING.set(id, { origin: F.origin, username, enc: safeStorage.encryptString(password).toString('base64'), W: F.W });
  setTimeout(() => PW_PENDING.delete(id), 5 * 60 * 1000);
  send(F.W, 'pw-ask', { id, host: new URL(F.origin).hostname, username, update: !!old });
});
ipcMain.on('finder:pw-answer', (e, d) => {
  const W = winOf(e); if (!W || !d) return;
  const P = PW_PENDING.get(+d.id); if (!P || P.W !== W) return;
  PW_PENDING.delete(+d.id);
  if (d.act === 'save') {
    DB.pw = DB.pw.filter(x => !(x.origin === P.origin && x.username === P.username));
    DB.pw.unshift({ origin: P.origin, username: P.username, enc: P.enc, ts: Date.now() });
    saveDB(); send(W, 'toast', '비밀번호를 저장했어요.');
  } else if (d.act === 'never') {
    if (!DB.pwNever.includes(P.origin)) DB.pwNever.push(P.origin);
    saveDB(); send(W, 'toast', '이 사이트에서는 비밀번호 저장을 묻지 않아요.');
  }
});
ipcMain.handle('pw:list', e => { const F = pwFrame(e); if (!F) return []; return DB.pw.filter(x => x.origin === F.origin).map(x => ({ id: x.ts + '|' + x.username, username: x.username })); });
ipcMain.handle('pw:get', (e, id) => {
  const F = pwFrame(e); if (!F) return null;
  const x = DB.pw.find(p => p.origin === F.origin && (p.ts + '|' + p.username) === id);
  return x ? { username: x.username, password: pwDec(x) } : null;
});

/* ---------------- 읽기 모드 (Mozilla Readability) ----------------
 * 페이지에서 본문만 뽑아(페이지 스크립트와 분리된 곳에서 실행) 스크립트가 전혀 실행되지 않는 페이지로 다시 그린다. */
const READER_PREFIX = 'data:text/html;charset=utf-8,%3C!--finder-reader';
let READABILITY = null;
function readabilitySrc() { if (READABILITY === null) { try { READABILITY = fs.readFileSync(require.resolve('@mozilla/readability/Readability.js'), 'utf8'); } catch (e) { READABILITY = ''; } } return READABILITY; }
const escH = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function readerPage(a, url) {
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } })();
  return '<!--finder-reader--><!doctype html><html lang="' + escH(a.lang || 'ko') + '"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src https: http: data:; media-src https:; style-src \'unsafe-inline\'; font-src data:; base-uri \'none\'; form-action \'none\'">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escH(a.title || host) + '</title><style>' +
    ':root{color-scheme:light dark;--bg:#fbfaf7;--ink:#26272b;--dim:#6b6f78;--line:#e6e3dc;--a:#4b50e6}@media(prefers-color-scheme:dark){:root{--bg:#1d1e21;--ink:#e6e6e3;--dim:#9b9ea4;--line:#34363b;--a:#9ea1ff}}' +
    'html{background:var(--bg)}body{margin:0;color:var(--ink);font:19px/1.85 "Noto Serif KR","Malgun Gothic",Georgia,serif;-webkit-font-smoothing:antialiased}' +
    'main{max-width:720px;margin:0 auto;padding:56px 24px 120px}.src{font:600 13px/1.4 "Segoe UI","Malgun Gothic",sans-serif;color:var(--dim);margin-bottom:14px;letter-spacing:.02em}' +
    'h1.t{font:800 34px/1.3 "Segoe UI","Malgun Gothic",sans-serif;letter-spacing:-.02em;margin:0 0 12px}.by{font:14px "Segoe UI","Malgun Gothic",sans-serif;color:var(--dim);padding-bottom:22px;margin-bottom:30px;border-bottom:1px solid var(--line)}' +
    'img,video,figure{max-width:100%;height:auto;border-radius:10px}figure{margin:28px 0}figcaption{font-size:14px;color:var(--dim);text-align:center;margin-top:6px}' +
    'a{color:var(--a)}p{margin:0 0 1.15em}h2,h3,h4{font-family:"Segoe UI","Malgun Gothic",sans-serif;line-height:1.4;margin:1.8em 0 .6em}blockquote{margin:1.4em 0;padding:.2em 1.2em;border-left:4px solid var(--a);color:var(--dim)}' +
    'pre,code{font:15px Consolas,monospace;background:rgba(127,127,127,.12);border-radius:6px}pre{padding:14px;overflow:auto}code{padding:1px 5px}table{border-collapse:collapse;width:100%;font-size:16px}td,th{border:1px solid var(--line);padding:6px 10px}' +
    '.end{margin-top:60px;padding-top:20px;border-top:1px solid var(--line);font:13px "Segoe UI","Malgun Gothic",sans-serif;color:var(--dim)}' +
    '</style></head><body><main><div class="src">' + escH(a.site || host) + '</div><h1 class="t">' + escH(a.title || '') + '</h1>' +
    (a.byline ? '<div class="by">' + escH(a.byline) + '</div>' : '<div class="by"></div>') + '<article>' + (a.content || '') + '</article>' +
    '<div class="end">읽기 모드 · 원문: <a href="' + escH(url) + '">' + escH(url) + '</a></div></main></body></html>';
}
async function toggleReader(W, t) {
  if (!t) return;
  const wc = t.view.webContents;
  if (t.readerOn) { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); else loadUrl(t, t.url); return; }
  if (!isWeb(t.url) || t.error || t.crashed) { send(W, 'toast', '이 페이지는 읽기 모드로 볼 수 없어요.'); return; }
  const src = readabilitySrc(); if (!src) { send(W, 'toast', '읽기 모드를 불러오지 못했어요.'); return; }
  let a = null;
  try {
    a = await wc.executeJavaScriptInIsolatedWorld(1001, [{ code: src + '\n;(function(){try{var d=document.cloneNode(true);var r=new Readability(d,{charThreshold:200}).parse();return r&&r.content?{title:r.title,byline:r.byline,site:r.siteName,content:r.content,lang:document.documentElement.lang||"ko"}:null}catch(e){return null}})();' }]);
  } catch (e) { a = null; }
  if (!a || !a.content || a.content.length < 200) { send(W, 'toast', '이 페이지는 읽기 모드로 볼 수 없어요.'); return; }
  const url = t.url;
  t.readerSrc = url;
  wc.loadURL(READER_PREFIX + encodeURIComponent(readerPage(a, url).slice('<!--finder-reader'.length))).catch(() => {});
}

/* ---------------- Paticle 사이드바 ---------------- */
const SIDE_PANELS = { home: ['Paticle 홈', ''], messenger: ['메신저', 'messenger'], mail: ['웨어메일', 'mail'], bang: ['BANG', 'bang'], life: ['메모 · 생활 도구', 'life'] };
function sideUrl(panel) { const wp = webPanelOf(panel); if (wp) return wp.url; const p = SIDE_PANELS[panel] ? SIDE_PANELS[panel][1] : ''; return 'https://paticle.com/' + (p ? '?panel=' + p : ''); }
function openSide(W, panel) {
  if (W.incognito) { send(W, 'toast', '시크릿 창에서는 Paticle 사이드바를 쓸 수 없어요.'); return; }
  EXT.restore(W);   // 확장 프로그램이 쓰던 옆 칸을 돌려받는다
  panel = SIDE_PANELS[panel] || webPanelOf(panel) ? panel : 'home';
  if (!W.side) {
    const view = new WebContentsView({ webPreferences: { partition: W.partition, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, safeDialogs: true } });
    view.setBackgroundColor('#ffffff');
    const wc = view.webContents;
    wc.setWindowOpenHandler(({ url: u, disposition }) => {
      if (disposition === 'new-window' && /^https?:/i.test(u)) return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, autoHideMenuBar: true, webPreferences: { partition: W.partition, contextIsolation: true, nodeIntegration: false, sandbox: true } } };
      if (/^https?:/i.test(u)) newTab(W, u, true); return { action: 'deny' };
    });
    wc.on('will-navigate', (e, u) => { if (!/^https?:/i.test(u)) { e.preventDefault(); openExternal(W, u); } });
    wc.on('dom-ready', () => { wc.insertCSS('*,*::before,*::after{-webkit-app-region:no-drag!important}', { cssOrigin: 'user' }).catch(() => {}); });
    wc.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && (input.control || input.meta) && input.shift && String(input.key).toLowerCase() === 'b') { e.preventDefault(); closeSide(W); } });
    W.side = { view, open: false, panel: '', attached: false };
  }
  if (W.side.panel !== panel) {
    W.side.panel = panel;
    const swc = W.side.view.webContents;
    try { swc.setUserAgent(webPanelOf(panel) ? MOBILE_UA : swc.session.getUserAgent()); } catch (e) {}   // 웹 패널은 좁은 칸에 맞게 휴대폰 화면으로
    swc.loadURL(sideUrl(panel)).catch(() => {});
  }
  W.side.open = true; W.layout(); sendTabs(W);
}
function closeSide(W) { if (W.ext && W.side === W.ext) { W.ext.open = false; W.layout(); W.side = W.sideOwn || null; W.sideOwn = null; sendTabs(W); return; } if (W.side) { W.side.open = false; W.layout(); sendTabs(W); } }
function sideMenu(W, pos) {
  const open = W.side && W.side.open;
  if (!open) { openSide(W, (W.side && W.side.panel) || 'home'); return; }
  const at = W.tabs.get(W.active);
  Menu.buildFromTemplate(Object.entries(SIDE_PANELS).map(([k, v]) => ({ label: v[0], type: 'radio', checked: W.side.panel === k, click: () => openSide(W, k) }))
    .concat(DB.webPanels.length ? [{ type: 'separator' }, ...DB.webPanels.map(p => ({ label: p.title || hostOf(p.url), type: 'radio', checked: W.side.panel === 'w:' + p.id, click: () => openSide(W, 'w:' + p.id) }))] : [])
    .concat([{ type: 'separator' }, { label: '지금 페이지를 웹 패널로 넣기', enabled: !!(at && isWeb(at.url)), click: () => webPanelAdd(W, at) },
      ...(DB.webPanels.length ? [{ label: '웹 패널 빼기', submenu: DB.webPanels.map(p => ({ label: p.title || hostOf(p.url), click: () => webPanelDel(W, p.id) })) }] : [])])
    .concat([{ type: 'separator' }, { label: '새로고침', click: () => W.side.view.webContents.reload() }, { label: '사이드바 닫기', accelerator: 'CmdOrCtrl+Shift+B', click: () => closeSide(W) }]))
    .popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || TOP) });
}

/* ---------------- Finder 안쪽 화면: finder://settings · history · bookmarks ---------------- */
const INTERNAL = { together: 'together.html', capture: 'capture.html', settings: 'settings.html', history: 'library.html', bookmarks: 'library.html', library: 'library.html', fdevelop: 'fdevelop.html', newtab: 'newtab.html', tasks: 'tasks.html', tools: 'tools.html', inspect: 'inspect.html', extensions: 'extensions.html', safe: 'safe.html' };
const INTERNAL_ASSETS = { '/ext-ui.js': 'ext-ui.js', '/safe-ui.js': 'safe-ui.js', '/theme-flight.jpg': 'theme-flight.jpg', '/theme-blue.jpg': 'theme-blue.jpg', '/theme-hill.jpg': 'theme-hill.jpg', '/theme-alpine.jpg': 'theme-alpine.jpg', '/theme-dunes.jpg': 'theme-dunes.jpg', '/theme-cove.jpg': 'theme-cove.jpg', '/fdevelop-pro.js': 'fdevelop-pro.js', '/boost-ui.js': 'boost-ui.js', '/boost.css': 'boost.css', '/libclips.js': 'libclips.js', '/inspect.js': 'inspect.js', '/inspect.css': 'inspect.css', '/fdevelop.js': 'fdevelop.js', '/fdevelop.css': 'fdevelop.css', '/fdevelop-logo.png': 'fdevelop-logo.png', '/fdevelop-icon.png': 'fdevelop-icon.png', '/together.js': 'together.js', '/capture.js': 'capture.js', '/internal.css': 'internal.css', '/internal.js': 'internal.js', '/finder-icon.png': 'finder-icon.png' };
const INTERNAL_TITLE = { together: '화면 참여', capture: '캡처 편집', settings: '설정', history: '보관함', bookmarks: '보관함', library: '보관함', newtab: '새 탭', tasks: '작업 관리자', tools: '도구함', inspect: 'fDevelop 검사', extensions: '확장 프로그램', safe: 'Save Computer 베타' };
function serveInternal(req) {
  let u; try { u = new URL(req.url); } catch (e) { return new Response('', { status: 400 }); }
  if ((u.hostname === 'newtab' || u.hostname === 'fdevelop') && /^\/fdbg\/[0-9a-f]{16}\.(png|jpg|webp)$/.test(u.pathname)) {   // fDevelop 홈 배경 사진
    const f = path.join(FDEV_BG_DIR(), path.basename(u.pathname));
    if (!fs.existsSync(f)) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(f).toString());
  }
  if (u.hostname === 'newtab' && u.pathname === '/bg') {   // 새 탭 배경 사진 (사용자가 고른 그림을 Finder 폴더에 복사해 둔 것)
    const f = DB.nt.img && path.join(app.getPath('userData'), path.basename(DB.nt.img));
    if (!f || !fs.existsSync(f)) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(f).toString());
  }
  const file = u.pathname === '/' ? INTERNAL[u.hostname] : (INTERNAL[u.hostname] && INTERNAL_ASSETS[u.pathname]);
  if (!file) return new Response('없는 화면이에요.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return net.fetch(pathToFileURL(path.join(__dirname, file)).toString());
}
function openInternal(W, name, hash) {
  const url = 'finder://' + name + '/', full = url + (hash && /^[a-z0-9-]+$/.test(hash) ? '#' + hash : '');
  for (const id of W.order) { const t = W.tabs.get(id); if ((t.lazy || t.url || '').startsWith(url)) { activateTab(W, id); if (full !== url && !t.lazy) t.view.webContents.executeJavaScript('location.hash=' + JSON.stringify(hash), true).catch(() => {}); return; } }
  const cur = W.tabs.get(W.active);
  const blank = cur && !cur.lazy && (cur.url === PATICLE_HOME || cur.url === homeUrl()) && !cur.view.webContents.navigationHistory.canGoBack();
  if (blank) loadUrl(cur, full); else newTab(W, full, true);
}
// 기본 브라우저: 설치할 때 윈도우에 'Paticle Finder' 를 브라우저로 등록해 두고(installer.nsh), 고르는 건 윈도우 설정에서 사용자가 한다
function defaultBrowserState() {
  return new Promise(res => {
    if (process.platform !== 'win32' || process.windowsStore) return res('unknown');
    execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId'], { windowsHide: true, timeout: 4000 }, (err, out) => {
      if (err) return res('unknown');
      res(/PaticleFinderURL/i.test(String(out)) ? 'yes' : 'no');
    });
  });
}
function openDefaultAppsSettings() {
  if (process.platform !== 'win32') return;
  if (process.windowsStore) { shell.openExternal('ms-settings:defaultapps').catch(() => {}); return; }
  shell.openExternal('ms-settings:defaultapps?registeredAppUser=' + encodeURIComponent('Paticle Finder')).catch(() => shell.openExternal('ms-settings:defaultapps').catch(() => {}));
}
// 안쪽 화면에서 오는 요청만 받는다 (보낸 곳이 finder:// 의 맨 바깥 화면인지 확인)
function intFrom(e) {
  const f = e.senderFrame;
  if (!f || f.parent || !/^finder:\/\/(settings|history|bookmarks|library|newtab|tasks|tools|capture|fdevelop|inspect|extensions|safe)\//i.test(f.url || '')) return null;
  const T = tabByWc(e.sender); return T || { W: [...wins.values()][0], t: null };
}
function intHandle(ch, fn) { ipcMain.handle('fi:' + ch, async (e, ...a) => { const T = intFrom(e); if (!T) throw new Error('denied'); return fn(T, ...a); }); }
intHandle('state', async () => ({
  version: app.getVersion(), settings: DB.settings, engines: Object.fromEntries(Object.entries(ENGINES).map(([k, v]) => [k, v.name])),
  downloadsDefault: app.getPath('downloads'), dlDir: dlDir(),
  ad: { on: DB.ad.on, allow: DB.ad.allow.slice(), ready: !!adEngine },
  defaultBrowser: await defaultBrowserState(), platform: process.platform,
  update: { state: UPD.state, version: UPD.version, packaged: app.isPackaged, store: !!process.windowsStore },
  startMs,
}));
intHandle('theme', () => themeInfo());
intHandle('set', (T, key, value) => {
  const before = DB.settings.adKr, beforeCk = DB.settings.adCookie;
  if (!(key in DEF_SETTINGS)) return DB.settings;
  DB.settings = cleanSettings({ ...DB.settings, [key]: value }); DB.setT = Date.now(); saveDB(); syncSoon();
  if ((key === 'adKr' && before !== DB.settings.adKr) || (key === 'adCookie' && beforeCk !== DB.settings.adCookie)) rebuildAdblock();
  if (key === 'theme' || key === 'accent') applyTheme();
  if (key === 'vtabs' || key === 'vtNarrow') vtApplyAll();
  return DB.settings;
});
intHandle('pick-dl-dir', async T => {
  const r = await dialog.showOpenDialog(T.W.win, { title: '다운로드 폴더 고르기', defaultPath: dlDir(), properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return DB.settings;
  DB.settings = cleanSettings({ ...DB.settings, dlDir: r.filePaths[0] }); saveDB(); return DB.settings;
});
intHandle('ad-on', (T, on) => { DB.ad.on = !!on; saveDB(); for (const X of wins.values()) sendTabs(X); return DB.ad.on; });
intHandle('ad-allow-remove', (T, host) => { DB.ad.allow = DB.ad.allow.filter(h => h !== host); DB.ad.t = Date.now(); saveDB(); syncSoon(); return DB.ad.allow.slice(); });
intHandle('ad-refresh', async () => { try { const lib = require('@ghostery/adblocker-electron'); adEngine = await buildAdEngine(lib, true); return true; } catch (e) { return false; } });
intHandle('clear-data', T => clearData(T.W));
// 0.7.4: 문제 보고. 오류 기록을 사람이 읽는 글로 모아 클립보드에 넣는다 (주소는 사이트 이름까지만 남아 있다)
intHandle('errlog', async (T, act) => {
  const f = ERR_FILE();
  if (act === 'clear') { try { fs.unlinkSync(f); } catch (e) {} try { fs.unlinkSync(f + '.old'); } catch (e) {} return { ok: true, count: 0 }; }
  let txt = ''; try { txt = fs.readFileSync(f, 'utf8'); } catch (e) {}
  const lines = txt.split('\n').filter(Boolean);
  if (act !== 'copy') return { ok: true, count: lines.length };
  const head = ['Paticle Finder ' + app.getVersion() + (process.windowsStore ? ' (Microsoft Store)' : ''), 'Electron ' + process.versions.electron + ' · Chrome ' + process.versions.chrome, require('os').type() + ' ' + require('os').release() + ' ' + process.arch, '메모리 ' + Math.round(process.getSystemMemoryInfo().total / 1024) + 'MB', '탭 ' + [...wins.values()].reduce((n, W) => n + W.tabs.size, 0) + '개', ''];
  await clipboard.writeText(head.concat(lines.slice(-150)).join('\r\n'));
  return { ok: true, count: lines.length };
});
intHandle('default-browser', () => { openDefaultAppsSettings(); return true; });
intHandle('check-update', T => { checkUpdatesNow(T.W); return true; });
intHandle('history', (T, q, limit) => {
  q = String(q || '').trim().toLowerCase();
  const L = q ? DB.history.filter(h => (h.title || '').toLowerCase().includes(q) || h.url.toLowerCase().includes(q)) : DB.history;
  return L.slice(0, Math.min(+limit || 300, 2000));
});
intHandle('history-delete', (T, urls) => { const set = new Set(Array.isArray(urls) ? urls : []); DB.history = DB.history.filter(h => !set.has(h.url + '|' + h.ts)); saveDB(); return true; });
intHandle('history-clear', async T => {
  const r = await dialog.showMessageBox(T.W.win, { type: 'warning', buttons: ['지우기', '취소'], defaultId: 1, cancelId: 1, title: '방문 기록 지우기', message: '방문 기록을 모두 지울까요?', detail: '쿠키·로그인은 그대로 남아요. 되돌릴 수 없어요.' });
  if (r.response !== 0) return false;
  DB.history = []; DB.icons = {}; iconsDirty = true; saveDB(); return true;
});
intHandle('bookmarks', () => DB.bookmarks.slice());
intHandle('bookmark-save', (T, url, title) => {
  const b = DB.bookmarks.find(x => x.url === url); if (!b) return false;
  b.title = String(title || '').trim().slice(0, 300) || b.title; b.ts = Date.now(); saveDB(); syncSoon(); for (const X of wins.values()) sendTabs(X); return true;
});
intHandle('bookmark-delete', (T, url) => { DB.bookmarks = DB.bookmarks.filter(x => x.url !== url); bmTomb(url); saveDB(); syncSoon(); for (const X of wins.values()) sendTabs(X); return true; });
intHandle('bookmark-move', (T, url, dir) => {
  const i = DB.bookmarks.findIndex(x => x.url === url), j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= DB.bookmarks.length) return false;
  [DB.bookmarks[i], DB.bookmarks[j]] = [DB.bookmarks[j], DB.bookmarks[i]]; saveDB(); return true;
});
// 새 탭 화면: 자주 간 사이트(방문 기록에서 사이트별로 센 것) · 북마크
// 비밀번호 점검: 약한 비밀번호, 여러 사이트에 같은 비밀번호. 평문은 이 함수 안에서만 잠깐 풀고 화면으로 보내지 않는다
const WEAK_PW = new Set(['123456', '12345678', '123456789', '1234567890', 'password', 'qwerty', 'qwer1234', 'asdf1234', '1q2w3e4r', '1q2w3e4r!', 'abc123', '111111', '000000', 'iloveyou', 'a123456', 'qwerty123', 'password1', 'admin', 'letmein']);
function pwHealth() {
  const crypto = require('crypto'), byHash = new Map(), info = new Map();
  if (!safeStorage.isEncryptionAvailable()) return info;
  for (const x of DB.pw) {
    let p = ''; try { p = safeStorage.decryptString(Buffer.from(x.enc, 'base64')); } catch (e) { continue; }
    const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(p)).length;
    const weak = p.length < 8 || WEAK_PW.has(p.toLowerCase()) || /^(.)\1+$/.test(p) || (p.length < 12 && kinds < 2);
    const h = crypto.createHash('sha256').update(p).digest('hex'); p = '';
    const id = x.ts + '|' + x.origin + '|' + x.username;
    info.set(id, { weak, h });
    byHash.set(h, (byHash.get(h) || new Set()).add(x.origin));
  }
  for (const v of info.values()) { v.reused = byHash.get(v.h).size - 1; delete v.h; }
  return info;
}
intHandle('passwords', () => ({ available: safeStorage.isEncryptionAvailable(), list: (() => { const H = pwHealth(); return DB.pw.map(x => { const id = x.ts + '|' + x.origin + '|' + x.username, h = H.get(id) || {}; return { id, origin: x.origin, username: x.username, ts: x.ts, weak: !!h.weak, reused: h.reused || 0 }; }); })(), never: DB.pwNever.slice() }));
intHandle('pw-reveal', async (T, id) => {
  const x = DB.pw.find(p => (p.ts + '|' + p.origin + '|' + p.username) === id); if (!x) return null;
  const r = await dialog.showMessageBox(T.W.win, { type: 'warning', buttons: ['보기', '취소'], defaultId: 1, cancelId: 1, title: '비밀번호 보기', message: x.origin + ' 의 비밀번호를 화면에 보여 줄까요?', detail: '주변에 화면을 보는 사람이 없는지 확인해 주세요.' });
  return r.response === 0 ? pwDec(x) : null;
});
intHandle('pw-delete', (T, id) => { DB.pw = DB.pw.filter(p => (p.ts + '|' + p.origin + '|' + p.username) !== id); saveDB(); return true; });
intHandle('pw-never-remove', (T, origin) => { DB.pwNever = DB.pwNever.filter(o => o !== origin); saveDB(); return true; });
intHandle('perms', () => Object.entries(DB.perms).map(([origin, o]) => ({ origin, perms: Object.entries(o).map(([k, v]) => ({ k, label: PERM_ASK[k] || k, v })) })));
intHandle('perm-set', (T, origin, p, v) => { permSet(String(origin || ''), String(p || ''), v); return true; });
intHandle('perm-reset', (T, origin) => { delete DB.perms[String(origin || '')]; saveDB(); return true; });
intHandle('newtab', () => {
  const hide = new Set(DB.ntHide || []), cnt = new Map();
  for (const h of DB.history.slice(0, 3000)) {
    let u; try { u = new URL(h.url); } catch (e) { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    const host = u.hostname.replace(/^www\./, '');
    if (hide.has(host) || host === 'paticle.com') continue;
    const c = cnt.get(host) || { host, url: u.origin + '/', title: '', n: 0 };
    c.n++; if (!c.title && h.title && u.pathname === '/') c.title = h.title;
    cnt.set(host, c);
  }
  const ic = h => (DB.icons[h] && DB.icons[h].d) || '';
  const tiles = [...cnt.values()].sort((a, b) => b.n - a.n).slice(0, 8).map(c => ({ url: c.url, host: c.host, title: c.title || c.host, icon: ic(c.host) }));
  const bookmarks = DB.bookmarks.slice(0, 8).map(b => ({ ...b, icon: ic(iconHost(b.url)) }));
  tiles.concat(bookmarks).forEach(x => { if (!x.icon) { try { fetchMissingIcon(new URL(x.url).origin); } catch (e) {} } });
  return { tiles, bookmarks, engine: (ENGINES[DB.settings.search] || ENGINES.paticle).name };
});
/* 새 탭 꾸미기: 배경(색·사진), 시계, 날씨, 내 바로가기. 날씨는 고른 도시 이름·좌표만 Open-Meteo 에 보내 받아 온다 (켰을 때만) */
const NT_BG = ['none', 'aurora', 'sunset', 'ocean', 'forest', 'night', 'paper', 'alpine', 'dunes', 'cove', 'flight', 'blue', 'hill'];
intHandle('nt-state', () => { DB.nt.pins.forEach(p => { if (!(DB.icons[iconHost(p.url)] || {}).d) { try { fetchMissingIcon(new URL(p.url).origin); } catch (e) {} } }); return ({ ...DB.nt, pins: DB.nt.pins.map(p => ({ ...p, icon: (DB.icons[iconHost(p.url)] || {}).d || '' })), drawer: DB.drawer.slice(0, 12) }); });
intHandle('nt-set', (T, patch) => {
  patch = patch || {};
  if ('bg' in patch && NT_BG.concat('img').includes(patch.bg)) DB.nt.bg = patch.bg === 'img' && !DB.nt.img ? 'none' : patch.bg;
  for (const k of ['clock', 'weather', 'sites']) if (k in patch) DB.nt[k] = !!patch[k];
  saveDB(); ntBroadcast(); return true;
});
intHandle('nt-pick-bg', async T => {
  const r = await dialog.showOpenDialog(T.W.win, { title: '새 탭 배경 사진 고르기', properties: ['openFile'], filters: [{ name: '그림', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }] });
  if (r.canceled || !r.filePaths[0]) return false;
  const src = r.filePaths[0]; let st; try { st = fs.statSync(src); } catch (e) { return false; }
  if (st.size > 12 * 1024 * 1024) return 'big';
  const name = 'newtab-bg' + path.extname(src).toLowerCase();
  try { for (const f of fs.readdirSync(app.getPath('userData'))) if (/^newtab-bg\./.test(f)) fs.unlinkSync(path.join(app.getPath('userData'), f)); fs.copyFileSync(src, path.join(app.getPath('userData'), name)); } catch (e) { return false; }
  DB.nt.img = name; DB.nt.bg = 'img'; DB.nt.ts = Date.now(); saveDB(); ntBroadcast(); return true;
});
intHandle('nt-pin-add', (T, url, title) => {
  let u = String(url || '').trim(); if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
  if (!isWeb(u) || u.length > 2000) return false;
  try { new URL(u); } catch (e) { return false; }
  DB.nt.pins = DB.nt.pins.filter(p => p.url !== u).concat({ url: u, title: String(title || '').trim().slice(0, 40) || new URL(u).hostname.replace(/^www\./, '') }).slice(0, 30);
  saveDB(); try { fetchMissingIcon(new URL(u).origin); } catch (e) {} return true;
});
intHandle('nt-pin-remove', (T, url) => { DB.nt.pins = DB.nt.pins.filter(p => p.url !== url); saveDB(); return true; });
const WMO = { 0: '맑음', 1: '대체로 맑음', 2: '구름 조금', 3: '흐림', 45: '안개', 48: '안개', 51: '이슬비', 53: '이슬비', 55: '이슬비', 61: '비', 63: '비', 65: '강한 비', 66: '어는 비', 67: '어는 비', 71: '눈', 73: '눈', 75: '많은 눈', 77: '싸락눈', 80: '소나기', 81: '소나기', 82: '강한 소나기', 85: '눈 소나기', 86: '눈 소나기', 95: '뇌우', 96: '뇌우', 99: '뇌우' };
let WX = { at: 0, key: '', data: null };
intHandle('nt-city', async (T, name) => {
  name = String(name || '').trim().slice(0, 60); if (!name) { DB.nt.city = ''; DB.nt.weather = false; saveDB(); return { ok: true }; }
  try {
    const r = await net.fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=ko&name=' + encodeURIComponent(name));
    const j = await r.json(); const g = j && j.results && j.results[0]; if (!g) return { ok: false, msg: '그 도시를 찾지 못했어요.' };
    DB.nt.city = String(g.name || name).slice(0, 60); DB.nt.lat = +g.latitude; DB.nt.lon = +g.longitude; DB.nt.weather = true; WX = { at: 0, key: '', data: null }; saveDB();
    return { ok: true, city: DB.nt.city };
  } catch (e) { return { ok: false, msg: '날씨 서버에 연결하지 못했어요.' }; }
});
intHandle('nt-weather', async () => {
  if (!DB.nt.weather || !DB.nt.city) return null;
  const key = DB.nt.lat + ',' + DB.nt.lon;
  if (WX.data && WX.key === key && Date.now() - WX.at < 30 * 60000) return WX.data;
  try {
    const r = await net.fetch(`https://api.open-meteo.com/v1/forecast?latitude=${DB.nt.lat}&longitude=${DB.nt.lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto`);
    const j = await r.json(); const c = j.current || {};
    WX = { at: Date.now(), key, data: { city: DB.nt.city, temp: Math.round(c.temperature_2m), text: WMO[c.weather_code] || '', hi: Math.round(((j.daily || {}).temperature_2m_max || [])[0]), lo: Math.round(((j.daily || {}).temperature_2m_min || [])[0]) } };
    return WX.data;
  } catch (e) { return null; }
});
function ntBroadcast() { for (const w of webContents.getAllWebContents()) { try { if (!w.isDestroyed() && /^finder:\/\/newtab\//i.test(w.getURL())) w.send('fi-ev:icons'); } catch (e) {} } }

/* 작업 관리자: 탭·패널마다 메모리·CPU 를 보고, 무거운 탭을 닫거나 잠재운다 */
function taskList() {
  const cores = Math.max(1, require('os').cpus().length);   // CPU 는 '컴퓨터 전체 중 몇 %' 로 보여 준다
  const M = new Map(); for (const m of app.getAppMetrics()) M.set(m.pid, m);
  const used = new Set(), rows = [];
  const row = (wc, kind, title, extra) => {
    let pid = 0; try { pid = wc.getOSProcessId(); } catch (e) {}
    const m = M.get(pid); if (m) used.add(pid);
    rows.push({ kind, title, pid, mem: m && m.memory ? Math.round((m.memory.privateBytes || m.memory.workingSetSize || 0) / 1024) : 0, cpu: m && m.cpu ? Math.min(100, Math.round(m.cpu.percentCPUUsage / cores * 10) / 10) : 0, ...extra });
  };
  for (const W of wins.values()) {
    for (const id of W.order) { const t = W.tabs.get(id); if (t.lazy) { rows.push({ kind: 'tab', title: t.title || t.lazy, pid: 0, mem: 0, cpu: 0, win: W.win.id, id, sleeping: true }); continue; } row(t.view.webContents, 'tab', t.title || t.url, { win: W.win.id, id, active: id === W.active, audible: t.view.webContents.isCurrentlyAudible() }); }
    if (W.side && W.side.view) row(W.side.view.webContents, 'panel', 'Paticle 사이드바');
  }
  for (const m of app.getAppMetrics()) if (!used.has(m.pid) && /Browser|GPU|Utility/i.test(m.type)) rows.push({ kind: 'sys', title: m.type === 'Browser' ? 'Paticle Finder (본체)' : m.type === 'GPU' ? '그래픽 처리' : '도우미 (' + (m.serviceName || m.name || m.type) + ')', pid: m.pid, mem: m.memory ? Math.round((m.memory.privateBytes || m.memory.workingSetSize || 0) / 1024) : 0, cpu: m.cpu ? Math.min(100, Math.round(m.cpu.percentCPUUsage / cores * 10) / 10) : 0 });
  const total = app.getAppMetrics().reduce((a, m) => a + (m.memory ? (m.memory.privateBytes || m.memory.workingSetSize || 0) : 0), 0);
  return { rows, totalMb: Math.round(total / 1024) };
}
intHandle('tasks', () => taskList());
intHandle('task-act', (T, win, id, act) => {
  const W = [...wins.values()].find(X => X.win.id === +win); const t = W && W.tabs.get(+id); if (!t) return false;
  if (act === 'end') closeTab(W, t.id);
  else if (act === 'sleep') { if (sleepTab(W, t)) sendTabs(W); else return 'busy'; }
  else if (act === 'go') { activateTab(W, t.id); try { W.win.focus(); } catch (e) {} }
  return true;
});

intHandle('nt-hide', (T, host) => { DB.ntHide = (DB.ntHide || []).filter(h => h !== host).concat(String(host || '').slice(0, 200)).slice(-200); saveDB(); return true; });
intHandle('go', (T, text) => { const u = toUrl(String(text || '').slice(0, 2000)); if (!T.t) return false; loadUrl(T.t, u); return true; });
intHandle('open', (T, url, inNew) => {
  if (!isWeb(url)) return false;
  if (inNew || !T.t) newTab(T.W, url, true, T.t ? T.t.id : 0); else loadUrl(T.t, url);
  return true;
});

/** @type {Map<number, any>} 창 id → 창 정보 */
const wins = new Map();

/* ---------------- 주소창 입력 → 주소 ---------------- */
function toUrl(input) {
  const t = String(input || '').trim();
  if (!t) return homeUrl();
  if (/^(https?|file|about|view-source):/i.test(t)) return t;
  if (/^finder:\/\/(settings|history|bookmarks|library|newtab|tasks|tools)\/?$/i.test(t)) return t.toLowerCase().replace(/\/?$/, '/');
  { const m = /^finder:\/\/together\/?(#[A-Za-z0-9]{0,6})?$/i.exec(t); if (m) return 'finder://together/' + (m[1] || '').toUpperCase(); }
  if (/^localhost(:\d+)?(\/|$)/i.test(t)) return 'http://' + t;
  if (/^(\d{1,3}\.){3}\d{1,3}(:\d+)?([/?#].*)?$/.test(t)) return 'http://' + t;
  if (!/\s/.test(t) && /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.[\p{L}]{2,}(:\d+)?([/?#].*)?$/u.test(t)) return 'https://' + t;
  return SEARCH(t);
}

/* ---------------- 창 ---------------- */
/* ---------------- 테마: 밝게 · 어둡게 · Windows 따라가기, 강조색 ----------------
   Finder 겉 화면과 안쪽 화면(설정·새 탭 등)은 nativeTheme 을 따라 색이 바뀐다. 시크릿 창은 늘 어둡다. */
const darkNow = () => { try { return nativeTheme.shouldUseDarkColors; } catch (e) { return false; } };
function overlayFor(incognito, W) {
  const dark = incognito || darkNow(), f = !incognito && fdevResolve(W ? fdevFor(W) : fdevLive());
  const c = f && f.theme.colors;
  if (c && c.strip) return { color: c.strip, symbolColor: c.ink || (fdevLum(c.strip) < 0.45 ? '#e8eaed' : '#3c4043'), height: 40 };
  return { color: incognito ? '#202124' : dark ? '#1f2023' : '#f1f3f8', symbolColor: dark ? '#e8eaed' : '#3c4043', height: 40 };
}
const themeInfo = () => ({ theme: DB.settings.theme, accent: DB.settings.accent, dark: darkNow() });
function applyTheme() {
  try { const fm = fdevLive() && fdevLive().theme.mode; const want = fm && fm !== 'auto' ? fm : (DB.settings.theme || 'system'); if (nativeTheme.themeSource !== want) nativeTheme.themeSource = want; } catch (e) {}
  for (const W of wins.values()) {
    try { if (!W.win.isDestroyed()) { W.win.setTitleBarOverlay(overlayFor(W.incognito, W)); if (!W.incognito) W.win.setBackgroundColor(darkNow() ? '#1f2023' : '#ffffff'); } } catch (e) {}
    send(W, 'theme', themeInfo());
    send(W, 'fdev', W.incognito ? null : fdevResolve(fdevFor(W)));
  }
  for (const w of webContents.getAllWebContents()) { try { if (!w.isDestroyed() && /^finder:/i.test(w.getURL())) w.send('fi-ev:theme', themeInfo()); } catch (e) {} }
}
/* ---------------- 세로 탭: 탭 목록을 창 왼쪽에 세로로 ----------------
   왼쪽 칸은 따로 만든 겉 화면(vtabs.html, 같은 preload)이고, 탭 줄의 탭은 숨긴다. 좁게(아이콘만)도 쓸 수 있다. */
const VT_WIDE = 248, VT_NARROW = 56;
function vtLayout(W, b, h) {
  if (!DB.settings.vtabs) { if (W.vt) { try { W.win.contentView.removeChildView(W.vt); } catch (e) {} try { W.vt.webContents.close(); } catch (e) {} W.vt = null; } return 0; }
  const w = DB.settings.vtNarrow ? VT_NARROW : VT_WIDE;
  if (!W.vt) {
    const v = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
    v.setBackgroundColor(W.incognito ? '#202124' : darkNow() ? '#1f2023' : '#f1f3f8');
    v.webContents.on('will-navigate', e => e.preventDefault());
    v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    v.webContents.on('before-input-event', (e, input) => onKey(W, e, input, null));
    v.webContents.once('did-finish-load', () => { send(W, 'theme', themeInfo()); sendTabs(W); });
    v.webContents.loadFile(path.join(__dirname, 'vtabs.html'), { query: { incognito: W.incognito ? '1' : '0' } });
    W.vt = v;
    W.win.contentView.addChildView(v, 0);   // 겉 화면(ui)이 펼쳐질 때(팔레트·패널) 그 아래에 있도록
  }
  W.vt.setBounds({ x: 0, y: TOP, width: w, height: h });
  return w + 1;
}
function vtApplyAll() { for (const W of wins.values()) { W.layout(); sendTabs(W); } }
/* ================= Paticle fDevelop (0.6 Aurora) =================
   코드 없이 브라우저를 꾸미는 '스타일 팩'. 스타일 팩에는 코드(JS · CSS 원문)가 들어가지 않고, 정해진 칸의 값만 담는다.
   - theme:   색 · 모서리 · 탭 모양 · 글꼴 · 밝게/어둡게
   - toolbar: 단추 순서 · 숨기기
   - home:    새 탭 화면 배경 · 위젯 (fDevelop 3단계)
   받은 스타일 팩은 fdevClean 으로 칸마다 검사해서, 모르는 칸 · 틀린 값은 버린다. 그래서 남이 만든 팩을 적용해도 코드가 실행되지 않는다. */
const FDEV_MAX = 30;
const FDEV_COLOR_KEYS = ['strip', 'bar', 'tab', 'tabOn', 'field', 'ink', 'dim', 'line', 'accent', 'accent2'];
const FDEV_LEFT = ['back', 'fwd', 'reload', 'home'];
const FDEV_RIGHT = ['notif', 'media', 'side', 'dl', 'menu'];
const FDEV_OMNI = ['trb', 'shield', 'pageb', 'star'];
const FDEV_NOHIDE = new Set(['menu']);
const FDEV_SB = ['pill', 'rounded', 'square', 'line', 'glass', 'outline', 'soft', 'gradient', 'neon', 'paper', 'minimal'];   // 검색창 디자인
const FDEV_STK = ['star', 'heart', 'sparkle', 'flower', 'cloud', 'sun', 'moon', 'note', 'leaf', 'bolt', 'bubble', 'crown'];   // 모양 스티커   // 메뉴는 숨길 수 없다 (설정 · fDevelop 으로 돌아갈 길)
const FDEV_WIDGETS = ['search', 'clock', 'weather', 'sites', 'readlist', 'note', 'greeting', 'logo', 'bookmarks', 'drawer', 'image', 'calendar', 'dday', 'todo', 'links'];
const fdevHex = v => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
const fdevEnum = (v, list, d) => (list.includes(v) ? v : d);
const fdevNum = (v, a, b, d) => (Number.isFinite(+v) ? Math.max(a, Math.min(b, Math.round(+v))) : d);
const fdevStr = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
function fdevLum(hex) { const h = fdevHex(hex); if (!h) return 1; const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; }
function fdevOrder(list, allowed) { const out = []; for (const x of Array.isArray(list) ? list : []) if (allowed.includes(x) && !out.includes(x)) out.push(x); for (const x of allowed) if (!out.includes(x)) out.push(x); return out; }
/* 0.7 Aurora 2: 위젯 · 스티커 검사를 함수로 나눴다 (홈 화면 여러 장에서 같이 쓴다). lock · hide 는 레이어 패널 값 */
function fdevCleanWidgets(list) {
  return (Array.isArray(list) ? list : []).slice(0, 30).map(w => w && typeof w === 'object' && FDEV_WIDGETS.includes(w.type) ? {
    type: w.type, x: fdevNum(w.x, 0, 11, 0), y: fdevNum(w.y, 0, 40, 0), w: fdevNum(w.w, 1, 12, 4), h: fdevNum(w.h, 1, 12, 2),
    style: fdevEnum(w.style, ['card', 'glass', 'plain'], 'card'), text: fdevStr(w.text, 300), size: fdevEnum(w.size, ['s', 'm', 'l'], 'l'), align: fdevEnum(w.align, ['left', 'center'], 'center'),
    img: typeof w.img === 'string' && /^[0-9a-f]{16}\.(png|jpg|webp)$/.test(w.img) ? w.img : '', url: typeof w.url === 'string' && isWeb(w.url) && w.url.length <= 500 ? w.url : '', fit: fdevEnum(w.fit, ['cover', 'contain'], 'cover'), date: typeof w.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(w.date) ? w.date : '',
    items: (Array.isArray(w.items) ? w.items : []).slice(0, 30).map(l => l && typeof l === 'object' && typeof l.url === 'string' && isWeb(l.url) && l.url.length <= 500 ? { name: fdevStr(l.name, 20) || hostOf(l.url), url: l.url } : null).filter(Boolean),
    lock: !!w.lock, hide: !!w.hide,
  } : null).filter(Boolean);
}
function fdevCleanStickers(list) {
  return (Array.isArray(list) ? list : []).slice(0, 30).map(k => {
    if (!k || typeof k !== 'object') return null;
    const kind = fdevEnum(k.k, ['shape', 'text', 'image'], ''); if (!kind) return null;
    const o = { k: kind, x: fdevNum(k.x, 0, 100, 50), y: fdevNum(k.y, 0, 100, 50), z: fdevNum(k.z, 16, 480, 96), r: fdevNum(k.r, -180, 180, 0), o: fdevNum(k.o, 20, 100, 100), c: fdevHex(k.c) || '#f59e0b', lock: !!k.lock, hide: !!k.hide };
    if (kind === 'shape') { o.s = fdevEnum(k.s, FDEV_STK, 'star'); }
    if (kind === 'text') { o.t = fdevStr(k.t, 30); if (!o.t) return null; o.f = fdevEnum(k.f, ['round', 'bold', 'hand'], 'round'); }
    if (kind === 'image') { o.img = typeof k.img === 'string' && /^[0-9a-f]{16}\.(png|jpg|webp)$/.test(k.img) ? k.img : ''; if (!o.img) return null; }
    return o;
  }).filter(Boolean);
}
/* 디자인 토큰: 이름 붙은 색(최대 24) · 간격 · 둥글기. 테마 색은 토큰 이름으로 연결할 수 있다 (값만, 코드 없음) */
const FDEV_TOKEN_NAME = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,19}$/u;
function fdevCleanTokens(tk) {
  tk = tk && typeof tk === 'object' ? tk : {};
  const seen = new Set(), colors = [];
  for (const c of (Array.isArray(tk.colors) ? tk.colors : []).slice(0, 24)) {
    if (!c || typeof c !== 'object') continue;
    const n = fdevStr(c.n, 20), v = fdevHex(c.v);
    if (!v || !FDEV_TOKEN_NAME.test(n) || seen.has(n)) continue;
    seen.add(n); colors.push({ n, v });
  }
  return { colors, space: fdevNum(tk.space, 0, 48, 8), radius: fdevNum(tk.radius, 0, 24, 10) };
}
function fdevCleanRefs(r, tokens, colors) {
  const out = {}; if (!r || typeof r !== 'object') return out;
  for (const k of FDEV_COLOR_KEYS) { const t = tokens.colors.find(c => c.n === r[k]); if (t) { out[k] = t.n; colors[k] = t.v; } }   // 연결된 색은 토큰 값을 따른다
  return out;
}
function fdevClean(x, keepId) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  try { if (JSON.stringify(x).length > 400000) return null; } catch (e) { return null; }
  const t = x.theme && typeof x.theme === 'object' ? x.theme : {}, c = t.colors && typeof t.colors === 'object' ? t.colors : {};
  const colors = {}; for (const k of FDEV_COLOR_KEYS) { const v = fdevHex(c[k]); if (v) colors[k] = v; }
  const dk = t.dark && typeof t.dark === 'object' ? t.dark : {}, dc = dk.colors && typeof dk.colors === 'object' ? dk.colors : {};
  const darkColors = {}; for (const k of FDEV_COLOR_KEYS) { const v = fdevHex(dc[k]); if (v) darkColors[k] = v; }
  const tokens = fdevCleanTokens(x.tokens), refs = fdevCleanRefs(t.refs, tokens, colors), darkRefs = fdevCleanRefs(dk.refs, tokens, darkColors);
  const mo = t.motion && typeof t.motion === 'object' ? t.motion : {};
  const links = (Array.isArray((x.toolbar || {}).links) ? x.toolbar.links : []).slice(0, 30).map(l => l && typeof l.url === 'string' && isWeb(l.url) && l.url.length <= 500 ? { name: fdevStr(l.name, 20) || hostOf(l.url), url: l.url } : null).filter(Boolean);
  const tb = x.toolbar && typeof x.toolbar === 'object' ? x.toolbar : {};
  const hidden = (Array.isArray(tb.hidden) ? tb.hidden : []).filter(k => (FDEV_LEFT.includes(k) || FDEV_RIGHT.includes(k) || FDEV_OMNI.includes(k)) && !FDEV_NOHIDE.has(k));
  const h = x.home && typeof x.home === 'object' ? x.home : {}, bg = h.bg && typeof h.bg === 'object' ? h.bg : {};
  const id = typeof keepId === 'string' && /^[0-9a-f]{8}$/.test(keepId) ? keepId : (typeof x.id === 'string' && /^[0-9a-f]{8}$/.test(x.id) ? x.id : require('crypto').randomBytes(4).toString('hex'));
  return {
    fdev: 1, id, name: fdevStr(x.name, 40) || '내 스타일', author: fdevStr(x.author, 40), ts: Number.isFinite(+x.ts) ? +x.ts : Date.now(),
    theme: {
      mode: fdevEnum(t.mode, ['auto', 'light', 'dark'], 'auto'), colors, refs, darkOn: !!t.darkOn, dark: { colors: darkColors, refs: darkRefs },
      radius: fdevNum(t.radius, 0, 18, 10), tab: fdevEnum(t.tab, ['classic', 'pill', 'flat', 'line'], 'classic'),
      font: fdevEnum(t.font, ['system', 'rounded', 'serif', 'mono'], 'system'), density: fdevEnum(t.density, ['normal', 'compact'], 'normal'),
      strip: fdevEnum(t.strip, ['plain', 'gradient'], 'plain'),
      omni: fdevEnum(t.omni, ['filled', 'outline', 'line'], 'filled'), tabw: fdevEnum(t.tabw, ['narrow', 'normal', 'wide'], 'normal'),
      weight: fdevEnum(t.weight, ['thin', 'normal', 'bold'], 'normal'), mark: fdevEnum(t.mark, ['none', 'top', 'fill'], 'none'), close: fdevEnum(t.close, ['always', 'hover', 'never'], 'always'),
      motion: { tab: fdevEnum(mo.tab, ['none', 'fade', 'lift'], 'none'), widget: fdevEnum(mo.widget, ['none', 'fade', 'slide'], 'none'), ms: fdevNum(mo.ms, 0, 800, 180) },
    },
    tokens,
    toolbar: { left: fdevOrder(tb.left, FDEV_LEFT), right: fdevOrder(tb.right, FDEV_RIGHT), omni: fdevOrder(tb.omni, FDEV_OMNI), hidden: [...new Set(hidden)], links },
    home: {
      bg: { type: fdevEnum(bg.type, ['none', 'color', 'gradient', 'image'], 'none'), c1: fdevHex(bg.c1) || '#eef0ff', c2: fdevHex(bg.c2) || '#fde7f3', img: typeof bg.img === 'string' && /^[0-9a-f]{16}\.(png|jpg|webp)$/.test(bg.img) ? bg.img : '', dim: fdevNum(bg.dim, 0, 80, 0), tone: fdevEnum(bg.tone, ['dark', 'light'], 'dark') },
      widgets: fdevCleanWidgets(h.widgets), layout: h.layout === 'free' ? 'free' : 'stack',
      stickers: fdevCleanStickers(h.stickers),
      // 홈 화면 여러 장: 첫 장은 widgets · stickers, 나머지 장(최대 3)은 pages 에. 배경과 모양은 모든 장이 같이 쓴다
      pages: (Array.isArray(h.pages) ? h.pages : []).slice(0, 3).map(pg => pg && typeof pg === 'object' ? { name: fdevStr(pg.name, 20), widgets: fdevCleanWidgets(pg.widgets), stickers: fdevCleanStickers(pg.stickers) } : null).filter(Boolean),
      searchbox: (() => { const b = h.searchbox && typeof h.searchbox === 'object' ? h.searchbox : {}; return {
        shape: fdevEnum(b.shape, FDEV_SB, 'pill'), size: fdevEnum(b.size, ['s', 'm', 'l'], 'm'), shadow: b.shadow !== false,
        icon: b.icon !== false, ph: fdevStr(b.ph, 40) }; })(),
      look: (() => { const k = h.look && typeof h.look === 'object' ? h.look : {}; return {
        width: fdevEnum(k.width, ['narrow', 'normal', 'wide'], 'normal'), gap: fdevEnum(k.gap, ['s', 'm', 'l'], 'm'), radius: fdevNum(k.radius, 0, 24, 12),
        opacity: fdevNum(k.opacity, 40, 100, 100), pos: fdevEnum(k.pos, ['top', 'center'], 'top'), clock: fdevEnum(k.clock, ['thin', 'bold', 'mono'], 'thin'),
        font: fdevEnum(k.font, ['system', 'rounded', 'serif'], 'system') }; })(),
    },
    dev: { keywords: (Array.isArray((x.dev || {}).keywords) ? x.dev.keywords : []).slice(0, 30).map(k => k && typeof k.url === 'string' && isWeb(k.url) && k.url.includes('%s') && k.url.length <= 500 && /^[\p{L}\p{N}!@#.]{1,12}$/u.test(String(k.k || '')) ? { k: String(k.k).toLowerCase(), name: fdevStr(k.name, 20) || String(k.k), url: k.url } : null).filter(Boolean) },
    search: (() => { const q = x.search && typeof x.search === 'object' ? x.search : {}; return {
      layout: fdevEnum(q.layout, ['list', 'card', 'compact'], 'list'), size: fdevEnum(q.size, ['s', 'm', 'l'], 'm'), title: fdevEnum(q.title, ['classic', 'accent'], 'classic'),
      width: fdevEnum(q.width, ['normal', 'wide', 'center'], 'normal'), fav: q.fav !== false, bg: !!q.bg, sugg: fdevEnum(q.sugg, ['list', 'roomy', 'compact'], 'list') }; })(),
  };
}
/* 새 탭에 보내는 홈 값: 홈 + 움직임 설정 */
const fdevHomeOut = p => (p ? JSON.parse(JSON.stringify({ ...p.home, motion: p.theme.motion })) : null);
/* 웹 아이디어스에 올리거나 받을 때: 이 컴퓨터의 사진(배경 · 사진 위젯 · 사진 스티커)은 빼고 값만 남긴다 */
function fdevShareable(p) {
  if (!p) return null;
  const s = JSON.parse(JSON.stringify(p)); delete s.id;
  if (s.home.bg.type === 'image') s.home.bg.type = 'none';
  s.home.bg.img = '';
  const strip = pg => { pg.widgets = (pg.widgets || []).filter(w => w.type !== 'image'); pg.stickers = (pg.stickers || []).filter(k => k.k !== 'image'); };
  strip(s.home); (s.home.pages || []).forEach(strip);
  return s;
}
let FDEV_PREVIEW = null;   // fDevelop 창에서 고치는 동안 잠깐 보여 주는 팩 (저장하지 않음)
const FDEV_HIST = 15;
const FDEV_LIGHT = { strip: '#f1f3f8', bar: '#ffffff', tab: '#e4e7f0', tabOn: '#ffffff', field: '#f1f3f4', ink: '#202124', dim: '#5f6368', line: '#dadce0', accent: '#2f6bff', accent2: '#22a6f2' };
const FDEV_DARK = { strip: '#1f2023', bar: '#2b2c30', tab: '#26272b', tabOn: '#2b2c30', field: '#1f2023', ink: '#e8eaed', dim: '#9aa0a6', line: '#3c3e43', accent: '#7c8cff', accent2: '#c084fc' };
const fdevActive = () => DB.fdev.packs.find(x => x.id === DB.fdev.active) || null;
const fdevLive = () => FDEV_PREVIEW || fdevActive();
/** 이 창에 쓸 스타일: 미리보기 > 스페이스에 정한 스타일 > 모든 창 기본 스타일 */
function fdevFor(W) {
  if (!W || W.incognito) return null;
  if (FDEV_PREVIEW) return FDEV_PREVIEW;
  const sp = spaceOf(W.space), own = sp && sp.fdev && DB.fdev.packs.find(x => x.id === sp.fdev);
  return own || fdevActive();
}
/** 밝기에 맞는 색을 골라 채워 보낸다 (밝을 때 · 어두울 때 색을 따로 정한 스타일) */
function fdevResolve(p) {
  if (!p) return null;
  const r = JSON.parse(JSON.stringify(p)), t = r.theme, dk = t.mode === 'dark' || (t.mode === 'auto' && darkNow());
  if (t.darkOn && dk) t.colors = { ...FDEV_DARK, ...t.dark.colors };
  else if (t.mode === 'light') t.colors = { ...FDEV_LIGHT, ...t.colors };
  else if (t.mode === 'dark') t.colors = { ...FDEV_DARK, ...t.colors };
  r.toolbar.links = (r.toolbar.links || []).map(l => { const ic = (DB.icons[iconHost(l.url)] || {}).d || ''; if (!ic) { try { fetchMissingIcon(new URL(l.url).origin); } catch (e) {} } return { ...l, icon: ic }; });
  return r;
}
function fdevApply() {
  applyTheme();
  for (const W of wins.values()) for (const t of W.tabs.values()) { try { if (!t.lazy && /^https:\/\/paticle\.com\//i.test(t.view.webContents.getURL())) t.view.webContents.send('fs:fdev-search', fdevSearchFor(W)); } catch (e) {} }
  for (const w of webContents.getAllWebContents()) { try { if (!w.isDestroyed() && /^finder:\/\/newtab/i.test(w.getURL())) { const T = tabByWc(w), p = fdevFor(T ? T.W : null) || (T ? null : fdevLive()); w.send('fi-ev:fdev-home', fdevHomeOut(p)); } } catch (e) {} }
}
function fdevSave(x) {
  const p = fdevClean(x, x && x.id); if (!p) return null;
  p.ts = Date.now();
  const i = DB.fdev.packs.findIndex(y => y.id === p.id);
  if (i >= 0) {
    const old = DB.fdev.packs[i], same = JSON.stringify({ ...old, ts: 0 }) === JSON.stringify({ ...p, ts: 0 });
    if (!same) { const h = DB.fdevHist[p.id] || []; h.unshift({ ts: old.ts, pack: old }); DB.fdevHist[p.id] = h.slice(0, FDEV_HIST); }
    DB.fdev.packs[i] = p;
  } else { if (DB.fdev.packs.length >= FDEV_MAX) return null; DB.fdev.packs.unshift(p); }
  saveDB(); fdevApply();
  return p;
}
function fdevActivate(id) { DB.fdev.active = DB.fdev.packs.some(x => x.id === id) ? id : ''; FDEV_PREVIEW = null; saveDB(); fdevApply(); return DB.fdev.active; }
function fdevDelete(id) { DB.fdev.packs = DB.fdev.packs.filter(x => x.id !== id); if (DB.fdev.active === id) DB.fdev.active = ''; delete DB.fdevHist[id]; for (const sp of DB.spaces) if (sp.fdev === id) sp.fdev = ''; saveDB(); fdevApply(); return true; }
function fdevPreview(x) { FDEV_PREVIEW = x ? fdevClean(x, x.id) : null; fdevApply(); return !!FDEV_PREVIEW; }

intHandle('fdev-open', () => { fdevOpen(); return true; });
intHandle('fdev-home', T => { const p = T && T.t ? fdevFor(T.W) : fdevLive(); return fdevHomeOut(p); });
/* 홈 배경 사진: 고른 사진을 Finder 폴더(fdev-bg)에 복사해 두고 이름(해시)만 스타일에 적는다 */
const FDEV_BG_DIR = () => path.join(app.getPath('userData'), 'fdev-bg');
intHandle('fdev-bg-pick', async T => {
  const W = T.W || [...wins.values()][0];
  const r = await dialog.showOpenDialog(FDEV_WIN && !FDEV_WIN.isDestroyed() ? FDEV_WIN : W.win, { title: '홈 배경 사진 고르기', properties: ['openFile'], filters: [{ name: '사진', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const f = r.filePaths[0], ext = path.extname(f).toLowerCase().replace('.', '').replace('jpeg', 'jpg');
  if (!['png', 'jpg', 'webp'].includes(ext)) return { err: 'PNG, JPG, WEBP 사진만 쓸 수 있어요.' };
  if (fs.statSync(f).size > 12 * 1024 * 1024) return { err: '12MB 보다 작은 사진을 골라 주세요.' };
  const buf = fs.readFileSync(f), name = require('crypto').createHash('sha256').update(buf).digest('hex').slice(0, 16) + '.' + ext;
  fs.mkdirSync(FDEV_BG_DIR(), { recursive: true }); fs.writeFileSync(path.join(FDEV_BG_DIR(), name), buf);
  return { name };
});
intHandle('fdev-state', () => ({ packs: DB.fdev.packs.map(x => JSON.parse(JSON.stringify(x))), active: DB.fdev.active, preview: !!FDEV_PREVIEW, max: FDEV_MAX, dark: darkNow(),
  spaces: DB.spaces.map(x => ({ id: x.id, name: x.name, color: x.color, pack: x.fdev || '' })), hist: Object.fromEntries(Object.entries(DB.fdevHist).map(([k, v]) => [k, v.length])),
  parts: { left: FDEV_LEFT, right: FDEV_RIGHT, omni: FDEV_OMNI, widgets: FDEV_WIDGETS, colors: FDEV_COLOR_KEYS, nohide: [...FDEV_NOHIDE] } }));
intHandle('fdev-save', (T, x) => fdevSave(x));
intHandle('fdev-check', (T, x) => fdevClean(x, x && x.id));
intHandle('fdev-hist', (T, id) => (DB.fdevHist[String(id)] || []).map(v => JSON.parse(JSON.stringify(v))));
intHandle('fdev-space', (T, spaceId, packId) => {   // 스페이스마다 스타일 정하기 ('' = 모든 창 기본을 따라감)
  const sp = spaceOf(String(spaceId || '')); if (!sp) return false;
  sp.fdev = DB.fdev.packs.some(x => x.id === packId) ? packId : '';
  saveDB(); fdevApply(); return true;
});   // JSON 붙여넣기: 저장하지 않고 검사만
intHandle('fdev-activate', (T, id) => fdevActivate(String(id || '')));
intHandle('fdev-del', (T, id) => fdevDelete(String(id || '')));
intHandle('fdev-preview', (T, x) => fdevPreview(x || null));
intHandle('fdev-export', async (T, id) => {
  const p = DB.fdev.packs.find(x => x.id === id); if (!p) return false;
  const W = T.W || [...wins.values()][0];
  const r = await dialog.showSaveDialog(W.win, { title: '스타일 팩 내보내기', defaultPath: path.join(app.getPath('documents'), (p.name.replace(/[\\/:*?"<>|]/g, '') || 'style') + '.fdev'), filters: [{ name: 'Paticle fDevelop 스타일', extensions: ['fdev'] }] });
  if (r.canceled || !r.filePath) return false;
  const out = { ...p }; delete out.id; out.home = { ...p.home, bg: { ...p.home.bg, img: '' } };   // 배경 사진은 이 컴퓨터에만 있어서 빼고 내보낸다
  fs.writeFileSync(r.filePath, JSON.stringify(out, null, 2)); return true;
});
intHandle('fdev-import', async T => {
  const W = T.W || [...wins.values()][0];
  const r = await dialog.showOpenDialog(W.win, { title: '스타일 팩 불러오기', properties: ['openFile'], filters: [{ name: 'Paticle fDevelop 스타일', extensions: ['fdev', 'json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  try { if (fs.statSync(r.filePaths[0]).size > 400000) return { err: '파일이 너무 커요.' }; const x = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); delete x.id; const p = fdevSave(x); return p || { err: '스타일 팩을 읽지 못했어요.' }; }
  catch (e) { return { err: 'Paticle fDevelop 스타일 파일이 아니에요.' }; }
});

/* fDevelop 창: Finder 와 따로 뜨는 창 하나 (이미 열려 있으면 앞으로 가져온다) */
let FDEV_WIN = null;
function fdevOpen() {
  if (FDEV_WIN && !FDEV_WIN.isDestroyed()) { if (FDEV_WIN.isMinimized()) FDEV_WIN.restore(); FDEV_WIN.focus(); return FDEV_WIN; }
  setupSession(session.fromPartition(PARTITION), PARTITION);
  const w = new BrowserWindow({ width: 1320, height: 820, minWidth: 900, minHeight: 560, title: 'Paticle fDevelop', icon: path.join(__dirname, 'fdevelop-icon.png'), autoHideMenuBar: true, show: false,
    backgroundColor: darkNow() ? '#17181c' : '#f6f7fb',
    webPreferences: { partition: PARTITION, preload: path.join(__dirname, 'internal-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: false } });
  w.setMenu(null);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.once('ready-to-show', () => w.show());
  w.on('closed', () => { FDEV_WIN = null; if (FDEV_PREVIEW) fdevPreview(null); if (FDEV_LPREV.ui != null || FDEV_LPREV.site) { const h = (FDEV_LPREV.site || {}).host || ''; FDEV_LPREV = { ui: null, site: null }; fdevLocalApply(h); } });
  w.loadURL('finder://fdevelop/');
  FDEV_WIN = w; return w;
}

/* ---- fDevelop 개발자 기능: 이 컴퓨터에만 저장 (스타일 팩 · .fdev 내보내기에 들어가지 않는다) ----
   · Finder 겉모습 CSS: 겉 화면(ui)에 넣는 내 CSS
   · 사이트 CSS: 사이트(호스트)마다 넣는 내 CSS
   · 숨긴 요소: 페이지에서 마우스로 고른 부분을 사이트마다 숨긴다 (선택자만 저장) */
function fdevLocalClean(x) {
  const L = { uiCss: typeof x.uiCss === 'string' ? x.uiCss.slice(0, 50000) : '', siteCss: {}, hide: {}, off: x.off === true, offSites: [] };
  for (const [h, c] of Object.entries(x.siteCss || {}).slice(0, 200)) if (/^[a-z0-9.-]+$/i.test(h) && typeof c === 'string') L.siteCss[h.toLowerCase()] = c.slice(0, 50000);
  for (const [h, l] of Object.entries(x.hide || {}).slice(0, 500)) if (/^[a-z0-9.-]+$/i.test(h) && Array.isArray(l)) { const v = l.map(fdevSel).filter(Boolean).slice(0, 100); if (v.length) L.hide[h.toLowerCase()] = v; }
  L.offSites = (Array.isArray(x.offSites) ? x.offSites : []).filter(h => typeof h === 'string' && /^[a-z0-9.-]+$/i.test(h)).slice(0, 500);
  L.look = {}; for (const [h, v] of Object.entries(x.look || {}).slice(0, 300)) { const c = fdevLookClean(v); if (/^[a-z0-9.-]+$/i.test(h) && c) L.look[h.toLowerCase()] = c; }
  return L;
}
/* 사이트 모양 (코드 없이): 값만 저장하고 CSS 는 여기서 만든다 */
const LOOK_FONT = { rounded: '"NanumSquareRound","Nanum Gothic","Malgun Gothic",sans-serif', serif: '"Noto Serif KR","Nanum Myeongjo","Batang",serif', sans: '"Pretendard","Malgun Gothic","Apple SD Gothic Neo",sans-serif', mono: '"Cascadia Mono","D2Coding",Consolas,monospace' };
function fdevLookClean(v) {
  if (!v || typeof v !== 'object') return null;
  const o = { size: fdevNum(v.size, 80, 160, 100), line: fdevEnum(v.line, ['auto', 'wide', 'wider'], 'auto'), width: fdevEnum(v.width, ['auto', 'read', 'full'], 'auto'),
    font: fdevEnum(v.font, ['auto', 'sans', 'rounded', 'serif', 'mono'], 'auto'), bg: fdevHex(v.bg) || '', fg: fdevHex(v.fg) || '', link: fdevHex(v.link) || '',
    img: fdevEnum(v.img, ['auto', 'dim', 'hide'], 'auto'), motion: v.motion === 'off' ? 'off' : 'auto',
    weight: fdevEnum(v.weight, ['auto', 'bold'], 'auto'), under: fdevEnum(v.under, ['auto', 'always', 'never'], 'auto') };
  return o.weight !== 'auto' || o.under !== 'auto' || o.size !== 100 || o.line !== 'auto' || o.width !== 'auto' || o.font !== 'auto' || o.bg || o.fg || o.link || o.img !== 'auto' || o.motion !== 'auto' ? o : null;
}
function fdevLookCss(o) {
  if (!o) return ''; const r = [];
  if (o.size !== 100) r.push(`body{zoom:${(o.size / 100).toFixed(2)}}`);   // rem 쓰는 사이트에서 두 번 커지지 않게 zoom 하나만
  if (o.line !== 'auto') r.push(`p,li,dd,blockquote,article div{line-height:${o.line === 'wide' ? 1.8 : 2.1} !important}`);
  if (o.width === 'read') r.push('article,main,[role=main],.content,#content{max-width:720px !important;margin-left:auto !important;margin-right:auto !important}');
  if (o.width === 'full') r.push('article,main,[role=main],.container,.content,#content,.wrap,#wrap{max-width:none !important}');
  if (o.font !== 'auto') r.push(`body,body *:not(code):not(pre):not(kbd):not([class*=icon]):not(i){font-family:${LOOK_FONT[o.font]} !important}`);
  if (o.bg) r.push(`html,body{background:${o.bg} !important}`);
  if (o.fg) r.push(`body,body p,body li,body h1,body h2,body h3,body h4,body span,body td{color:${o.fg} !important}`);
  if (o.link) r.push(`a,a *{color:${o.link} !important}`);
  if (o.img === 'dim') r.push('img,video,picture,svg image{opacity:.3 !important;transition:opacity .2s}img:hover,video:hover{opacity:1 !important}');
  if (o.img === 'hide') r.push('img,video,picture,figure{visibility:hidden !important}');
  if (o.weight === 'bold') r.push('body,body p,body li,body span,body td{font-weight:600 !important}');
  if (o.under === 'always') r.push('a{text-decoration:underline !important;text-underline-offset:2px}');
  if (o.under === 'never') r.push('a{text-decoration:none !important}');
  if (o.motion === 'off') r.push('*,*::before,*::after{animation:none !important;transition:none !important;scroll-behavior:auto !important}');
  return r.join('\n');
}
/* 개발자 탭에서 CSS 를 쓰는 동안 저장 전에 미리 보여 준다. fDevelop 창을 닫거나 저장하면 없어진다 */
let FDEV_LPREV = { ui: null, site: null };
function fdevSel(v) { v = String(v || '').trim(); return v && v.length <= 300 && !/[{}<;@\\]/.test(v) ? v : ''; }
const fdevChain = h => { const p = String(h || '').split('.'), out = []; if (/^[\d.]+$/.test(h)) return [h]; for (let i = 0; i <= p.length - 2; i++) out.push(p.slice(i).join('.')); return out; };
const fdevHostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } };
function fdevUiCss(W) {
  if (!W || W.win.isDestroyed()) return;
  const wc = W.ui.webContents, css = FDEV_LPREV.ui != null ? FDEV_LPREV.ui : DB.fdevLocal.off ? '' : (DB.fdevLocal.uiCss || '');
  const old = W.fdUiKey; W.fdUiKey = null; const gen = W.fdUiGen = (W.fdUiGen || 0) + 1;
  if (old) wc.removeInsertedCSS(old).catch(() => {});
  // 빠르게 여러 번 불리면 늦게 끝난 옛 CSS 가 남지 않게 세대 번호로 확인한다
  if (css.trim()) wc.insertCSS(css).then(k => { if (gen === W.fdUiGen && !wc.isDestroyed()) W.fdUiKey = k; else if (!wc.isDestroyed()) wc.removeInsertedCSS(k).catch(() => {}); }).catch(() => {});
}
function fdevSiteCss(t) {
  try {
    const wc = t.view.webContents; if (wc.isDestroyed()) return;
    const h = fdevHostOf(wc.getURL());
    for (const k of t.fdKeys || []) wc.removeInsertedCSS(k).catch(() => {});
    t.fdKeys = []; const gen = t.fdGen = (t.fdGen || 0) + 1;
    if (!h) return;
    const keep = k => { if (gen === t.fdGen && !wc.isDestroyed()) t.fdKeys.push(k); else if (!wc.isDestroyed()) wc.removeInsertedCSS(k).catch(() => {}); };
    const L = DB.fdevLocal, chain = fdevChain(h), off = L.off || chain.some(x => L.offSites.includes(x));
    if (off) return;
    // 숨기기는 그 주소만, 사이트 CSS 는 naver.com 에 쓰면 m.naver.com 같은 하위 주소에도 들어간다 (넓은 것부터)
    const hide = L.hide[h] || [];
    const css = chain.slice().reverse().map(x => fdevLookCss(L.look[x]) + '\n' + (FDEV_LPREV.site && FDEV_LPREV.site.host === x ? FDEV_LPREV.site.css : L.siteCss[x] || '')).filter(c => c.trim()).join('\n');
    if (hide.length) wc.insertCSS(hide.map(x => x + '{display:none!important}').join('\n'), { cssOrigin: 'user' }).then(keep).catch(() => {});
    if (css.trim()) wc.insertCSS(css).then(keep).catch(() => {});
  } catch (e) {}
}
function fdevLocalApply(host) {
  for (const W of wins.values()) { fdevUiCss(W); for (const t of W.tabs.values()) if (!t.lazy && (!host || fdevChain(fdevHostOf(t.url)).includes(host))) fdevSiteCss(t); }
  fdevLocalNotify();
}
function fdevLocalNotify() { if (FDEV_WIN && !FDEV_WIN.isDestroyed()) FDEV_WIN.webContents.send('fi-ev:fdev-local', JSON.parse(JSON.stringify(DB.fdevLocal))); }
const FDEV_PICK = `(()=>new Promise(res=>{
const box=document.createElement('div'),tip=document.createElement('div'),bar=document.createElement('div');
box.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #4f5bd5;background:rgba(79,91,213,.12);border-radius:3px';
tip.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;background:#1f2328;color:#fff;font:12px/1.3 system-ui,sans-serif;padding:3px 7px;border-radius:4px;max-width:70vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
bar.style.cssText='position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:2147483647;background:#1f2328;color:#fff;font:13px system-ui,sans-serif;padding:8px 14px;border-radius:6px;pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,.3)';
bar.textContent='숨길 부분을 누르세요.  Shift 누르고 클릭: 비슷한 것 모두  ↑ 더 큰 부분  ↓ 더 작은 부분  Esc 그만두기';
document.documentElement.append(box,tip,bar);let cur=null,stack=[];
const ok=c=>/^[A-Za-z_][\\w-]*$/.test(c)&&!/\\d{4,}/.test(c);
const sel=el=>{if(el.id&&ok(el.id))return'#'+el.id;const parts=[];let e=el;while(e&&e.nodeType===1&&e!==document.body&&e!==document.documentElement&&parts.length<5){let p=e.tagName.toLowerCase();if(e.id&&ok(e.id)){parts.unshift('#'+e.id);break;}const cls=[...e.classList].filter(ok).slice(0,2);if(cls.length)p+='.'+cls.join('.');const sib=e.parentElement?[...e.parentElement.children].filter(x=>x.tagName===e.tagName):[];if(sib.length>1)p+=':nth-of-type('+(sib.indexOf(e)+1)+')';parts.unshift(p);e=e.parentElement;}return parts.join(' > ');};
const show=el=>{cur=el;const r=el.getBoundingClientRect();Object.assign(box.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});tip.textContent=sel(el)+'  '+Math.round(r.width)+'×'+Math.round(r.height);tip.style.left=Math.max(4,r.left)+'px';tip.style.top=Math.max(4,r.top-26)+'px';};
const mv=ev=>{const el=document.elementFromPoint(ev.clientX,ev.clientY);if(el&&el!==cur&&el!==document.documentElement&&el!==document.body){stack=[];show(el);}};
const done=v=>{removeEventListener('mousemove',mv,true);removeEventListener('click',ck,true);removeEventListener('keydown',kd,true);box.remove();tip.remove();bar.remove();res(v);};
const ck=ev=>{ev.preventDefault();ev.stopPropagation();if(!cur){done(null);return;}let s=sel(cur);if(ev.shiftKey){const g=s.replace(/:nth-of-type\\(\\d+\\)/g,'');if(g.trim()&&!/^#/.test(s))s=g;}done(s);};
const kd=ev=>{if(ev.key==='Escape'){ev.preventDefault();done(null);}else if(ev.key==='ArrowUp'&&cur&&cur.parentElement&&cur.parentElement!==document.body){ev.preventDefault();stack.push(cur);show(cur.parentElement);}else if(ev.key==='ArrowDown'&&stack.length){ev.preventDefault();show(stack.pop());}};
addEventListener('mousemove',mv,true);addEventListener('click',ck,true);addEventListener('keydown',kd,true);
}))()`;
async function fdevPick(W, t) {
  if (!t || !isWeb(t.url)) { send(W, 'toast', '웹 페이지에서만 고를 수 있어요.'); return; }
  if (t.fdPicking) return;
  const h = fdevHostOf(t.url);
  t.view.webContents.focus();
  let v = null; t.fdPicking = true;
  try { v = await t.view.webContents.executeJavaScriptInIsolatedWorld(1060, [{ code: FDEV_PICK }], true); } catch (e) {} finally { t.fdPicking = false; }
  const sel = fdevSel(v); if (!sel) return;
  if (fdevHostOf(t.url) !== h) return;   // 고르는 사이에 다른 사이트로 넘어갔으면 저장하지 않는다
  const l = DB.fdevLocal.hide[h] = DB.fdevLocal.hide[h] || [];
  if (!l.includes(sel)) { l.push(sel); if (l.length > 100) l.shift(); }
  saveDB(); fdevLocalApply(h);
  send(W, 'toast', '숨겼어요. 페이지 단추 메뉴나 fDevelop 의 개발자 탭에서 다시 보이게 할 수 있어요.');
}
/** 주소창 검색 단축어: "yt 고양이" → 스타일에 정한 주소로 바로 검색 */
function fdevKeyword(W, input) {
  const v = String(input || '').trim(), m = /^(\S{1,12})(?:\s+(.+))?$/.exec(v); if (!m) return '';
  const p = fdevFor(W); if (!p) return '';
  const k = (p.dev && p.dev.keywords || []).find(x => x.k === m[1].toLowerCase());
  if (!k) return '';
  if (m[2]) return k.url.split('%s').join(encodeURIComponent(m[2]));
  try { return new URL(k.url.replace('%s', '')).origin + '/'; } catch (e) { return ''; }   // 단축어만 치면 그 사이트 첫 화면
}
intHandle('fdev-local', () => JSON.parse(JSON.stringify(DB.fdevLocal)));
/* fDevelop 을 열면서 바로 보여 줄 곳 (페이지 메뉴의 "이 사이트 모양 바꾸기") */
let FDEV_FOCUS = null;
intHandle('fdev-focus', () => { const f = FDEV_FOCUS; FDEV_FOCUS = null; return f; });
function fdevFocusSite(t) { const h = fdevHostOf(t && t.url); if (!h) return; FDEV_FOCUS = { tab: 'dev', host: h }; const w = fdevOpen(); if (w && !w.webContents.isLoading()) w.webContents.send('fi-ev:fdev-focus'); }
/* 새 탭 할 일 위젯: 이 컴퓨터에만 저장 */
function ntTodoClean(l) { return (Array.isArray(l) ? l : []).slice(0, 50).map(x => x && typeof x.t === 'string' && x.t.trim() ? { id: /^[0-9a-f]{8}$/.test(x.id) ? x.id : require('crypto').randomBytes(4).toString('hex'), t: fdevStr(x.t, 100), done: !!x.done } : null).filter(Boolean); }
intHandle('nt-todo', () => DB.ntTodo.slice());
intHandle('nt-todo-set', (T, l) => { DB.ntTodo = ntTodoClean(l); saveDB(); for (const W of wins.values()) for (const t of W.tabs.values()) if (/^finder:\/\/newtab/i.test(t.url) && t !== T.t) try { t.view.webContents.send('fi-ev:todo'); } catch (e) {} return DB.ntTodo.slice(); });
/* 페이지 글자 직접 고치기: 새로고침하면 원래대로 (저장하지 않는다) */
const EDIT_BAR = `(()=>{if(window.__fdEdit)return 'on';window.__fdEdit=1;const b=document.createElement('div');
b.style.cssText='position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647;background:#1f2328;color:#fff;font:13px system-ui,sans-serif;padding:8px 8px 8px 14px;border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.3);display:flex;gap:10px;align-items:center';
const s=document.createElement('span');s.textContent='글자를 눌러 고칠 수 있어요. 새로고침하면 원래대로 돌아와요.';const x=document.createElement('button');x.textContent='끝내기';
x.style.cssText='background:#fff;color:#1f2328;border:0;border-radius:5px;padding:5px 10px;font:600 12px system-ui,sans-serif;cursor:pointer';
const end=()=>{window.__fdEdit=0;b.remove();removeEventListener('keydown',k,true);document.dispatchEvent(new CustomEvent('__fdEditEnd'));};const k=e=>{if(e.key==='Escape'&&e.shiftKey)end();};
x.onclick=end;b.append(s,x);b.contentEditable='false';document.documentElement.append(b);addEventListener('keydown',k,true);return 'started';})()`;
async function pageEdit(W, t) {
  if (!t || !isWeb(t.url)) { send(W, 'toast', '웹 페이지에서만 고칠 수 있어요.'); return; }
  const wc = t.view.webContents;
  try {
    const r = await wc.executeJavaScriptInIsolatedWorld(1062, [{ code: EDIT_BAR }]);
    if (r === 'on') return;
    await wc.executeJavaScript("document.designMode='on'");
    wc.focus(); send(W, 'toast', '페이지 글자 고치기를 켰어요. 아래 끝내기 단추나 Shift+Esc 로 끝내요.');
    wc.executeJavaScriptInIsolatedWorld(1062, [{ code: "new Promise(r=>document.addEventListener('__fdEditEnd',()=>r(1),{once:true}))" }]).then(() => { if (!wc.isDestroyed()) wc.executeJavaScript("document.designMode='off'").catch(() => {}); }).catch(() => {});
  } catch (e) {}
}
/** 숨긴 선택자가 열린 탭에서 몇 개 맞는지 센다 (안 맞는 선택자를 찾기 위해). 그 사이트 탭이 없으면 null */
intHandle('fdev-local-count', async (T, host) => {
  host = String(host || ''); const sels = DB.fdevLocal.hide[host] || []; if (!sels.length) return null;
  let t = null; for (const W of wins.values()) { if (W.incognito) continue; for (const y of W.tabs.values()) if (!t && !y.lazy && fdevHostOf(y.url) === host) t = y; }
  if (!t) return null;
  try { return await t.view.webContents.executeJavaScriptInIsolatedWorld(1061, [{ code: `(${JSON.stringify(sels)}).map(s=>{try{return document.querySelectorAll(s).length}catch(e){return -1}})` }]); } catch (e) { return null; }
});
intHandle('fdev-local-preview', (T, x) => {
  x = x || {};
  if (x.ui !== undefined) FDEV_LPREV.ui = typeof x.ui === 'string' ? x.ui.slice(0, 50000) : null;
  let host = '';
  if (x.site !== undefined) { const old = FDEV_LPREV.site; FDEV_LPREV.site = x.site && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(x.site.host || '')) ? { host: x.site.host.toLowerCase(), css: String(x.site.css || '').slice(0, 50000) } : null; host = (FDEV_LPREV.site || old || {}).host || ''; if (old && FDEV_LPREV.site && old.host !== FDEV_LPREV.site.host) fdevLocalApply(old.host); }
  if (x.ui !== undefined) for (const W of wins.values()) fdevUiCss(W);
  if (host) for (const W of wins.values()) for (const t of W.tabs.values()) if (!t.lazy && fdevChain(fdevHostOf(t.url)).includes(host)) fdevSiteCss(t);
  return true;
});
/** 사이트 CSS 를 쓰다가 "페이지에서 고르기": 그 사이트 탭으로 가서 고른 부분의 선택자를 돌려준다 */
intHandle('fdev-local-pick', async (T, host) => {
  host = String(host || '').toLowerCase();
  const Ws = [...wins.values()].filter(W => !W.incognito && !W.win.isDestroyed());
  let W = null, t = null;
  for (const X of Ws) { const a = X.tabs.get(X.active); if (a && fdevHostOf(a.url) === host) { W = X; t = a; break; } }
  if (!t) for (const X of Ws) for (const y of X.tabs.values()) if (!t && !y.lazy && fdevHostOf(y.url) === host && isWeb(y.url)) { W = X; t = y; }
  if (!t) return { err: host ? `${host} 탭이 열려 있지 않아요. 먼저 그 사이트를 열어 주세요.` : '사이트 주소를 먼저 쓰세요.' };
  if (W.active !== t.id) activateTab(W, t.id);
  W.win.focus(); t.view.webContents.focus();
  if (t.fdPicking) return { err: '이미 그 탭에서 고르는 중이에요.' };
  let v = null; t.fdPicking = true;
  try { v = await t.view.webContents.executeJavaScriptInIsolatedWorld(1060, [{ code: FDEV_PICK.replace('숨길 부분을 누르세요.', 'CSS 를 넣을 부분을 누르세요.') }], true); } catch (e) {} finally { t.fdPicking = false; }
  if (FDEV_WIN && !FDEV_WIN.isDestroyed()) FDEV_WIN.focus();
  const sel = fdevSel(v); return sel ? { sel } : { err: '고르지 않았어요.' };
});
intHandle('fdev-local-export', async T => {
  const W = T.W || [...wins.values()][0];
  const r = await dialog.showSaveDialog(FDEV_WIN && !FDEV_WIN.isDestroyed() ? FDEV_WIN : W.win, { title: '개발자 설정 백업', defaultPath: path.join(app.getPath('documents'), 'finder-dev-settings.json'), filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, JSON.stringify({ finderDev: 1, ...DB.fdevLocal }, null, 2)); return true;
});
intHandle('fdev-local-import', async T => {
  const W = T.W || [...wins.values()][0];
  const r = await dialog.showOpenDialog(FDEV_WIN && !FDEV_WIN.isDestroyed() ? FDEV_WIN : W.win, { title: '개발자 설정 불러오기', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  try {
    if (fs.statSync(r.filePaths[0]).size > 2000000) return { err: '파일이 너무 커요.' };
    const j = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); if (!j || j.finderDev !== 1) return { err: 'Finder 개발자 설정 백업 파일이 아니에요.' };
    const n = fdevLocalClean(j), L = DB.fdevLocal;
    // 합치기: 백업에 있는 것만 덮어쓰고 지금 것은 남긴다
    if (n.uiCss.trim()) L.uiCss = n.uiCss;
    Object.assign(L.siteCss, n.siteCss); Object.assign(L.look, n.look);
    for (const [h, l] of Object.entries(n.hide)) L.hide[h] = [...new Set([...(L.hide[h] || []), ...l])].slice(0, 100);
    L.offSites = [...new Set([...L.offSites, ...n.offSites])];
    saveDB(); fdevLocalApply(''); return JSON.parse(JSON.stringify(L));
  } catch (e) { return { err: '파일을 읽지 못했어요.' }; }
});
intHandle('fdev-local-set', (T, x) => {
  if (!x || typeof x !== 'object') return null;
  const L = DB.fdevLocal; let host = '';
  if (typeof x.uiCss === 'string') { L.uiCss = x.uiCss.slice(0, 50000); FDEV_LPREV.ui = null; }
  if (typeof x.off === 'boolean') L.off = x.off;
  if (x.siteOff && typeof x.siteOff === 'object') { host = String(x.siteOff.host || '').toLowerCase(); L.offSites = L.offSites.filter(h => h !== host); if (x.siteOff.off && /^[a-z0-9.-]+$/.test(host)) L.offSites.push(host); }
  if (x.site && typeof x.site === 'object') { host = String(x.site.host || '').toLowerCase().replace(/^www\./, ''); if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) { const c = String(x.site.css || '').slice(0, 50000); if (c.trim()) L.siteCss[host] = c; else delete L.siteCss[host]; FDEV_LPREV.site = null; } else return { err: '사이트 주소를 확인해 주세요. (예: naver.com)' }; }
  if (typeof x.clearHost === 'string') { host = x.clearHost.toLowerCase(); delete L.look[host]; delete L.siteCss[host]; delete L.hide[host]; L.offSites = L.offSites.filter(h => h !== host); }
  if (x.look && typeof x.look === 'object') { host = String(x.look.host || '').toLowerCase().replace(/^www\./, ''); if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return { err: '사이트 주소를 확인해 주세요. (예: naver.com)' }; const c = fdevLookClean(x.look.v); if (c) L.look[host] = c; else delete L.look[host]; }
  if (x.addHide && typeof x.addHide === 'object') { host = String(x.addHide.host || '').toLowerCase().replace(/^www\./, ''); const v = fdevSel(x.addHide.sel); if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return { err: '사이트 주소를 확인해 주세요. (예: naver.com)' }; if (!v) return { err: '쓸 수 없는 선택자예요. { } ; < @ 는 넣을 수 없어요.' }; const l = L.hide[host] = L.hide[host] || []; if (!l.includes(v)) l.push(v); if (l.length > 100) l.shift(); }
  if (x.editHide && typeof x.editHide === 'object') { host = String(x.editHide.host || ''); const v = fdevSel(x.editHide.to), l = L.hide[host] || []; const i = l.indexOf(x.editHide.from); if (i < 0) return { err: '그 선택자를 찾지 못했어요.' }; if (!v) return { err: '쓸 수 없는 선택자예요. { } ; < @ 는 넣을 수 없어요.' }; l[i] = v; L.hide[host] = [...new Set(l)]; }
  if (x.unhide && typeof x.unhide === 'object') { host = String(x.unhide.host || ''); const l = L.hide[host] || []; L.hide[host] = x.unhide.sel ? l.filter(v => v !== x.unhide.sel) : []; if (!L.hide[host].length) delete L.hide[host]; }
  saveDB(); fdevLocalApply(host || '');
  return JSON.parse(JSON.stringify(L));
});

let LDOCK = null;
const TOUR_V = '0.6'; let tourShown = false;
function createWindow(opts = {}) {
  const incognito = !!opts.incognito;
  if (!incognito) sessFrozen = false;
  const sp = incognito ? null : spaceOf(opts.space || (opts.restore && opts.restore.space) || '');
  const fb = fitBounds(opts.restore && opts.restore.bounds) || fitBounds(opts.bounds) || {};
  const win = new BaseWindow({
    width: fb.width || 1280, height: fb.height || 820, x: fb.x, y: fb.y, minWidth: 520, minHeight: 360,
    title: incognito ? 'Paticle Finder (시크릿)' : sp ? 'Paticle Finder (' + sp.name + ')' : 'Paticle Finder',
    icon: path.join(__dirname, 'finder-icon.png'),
    backgroundColor: incognito ? '#202124' : (darkNow() ? '#1f2023' : '#ffffff'),
    titleBarStyle: 'hidden',
    titleBarOverlay: overlayFor(incognito),
    show: false,   // 겉 화면이 그려진 뒤에 보여 준다 (하얀 화면이 번쩍이지 않게)
  });
  const ui = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  ui.setBackgroundColor('#00000000');
  win.contentView.addChildView(ui);
  ui.webContents.loadFile(path.join(__dirname, 'ui.html'), { query: { incognito: incognito ? '1' : '0' } });
  // 겉 화면은 다른 곳으로 이동하거나 새 창을 열 수 없다
  ui.webContents.on('will-navigate', e => e.preventDefault());
  ui.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const W = {
    win, ui, incognito, space: sp ? sp.id : '',
    partition: incognito ? 'finder-incognito-' + (++INCOG_N) : spacePart(sp ? sp.id : ''),
    tabs: new Map(), order: [], active: 0, seq: 0, closed: [], overlay: false,
    shown: new Set(), split: null, side: null,
    groups: new Map(), gseq: 0,
  };
  const WID = win.id;   // 창이 닫힌 뒤에는 win.id 를 읽으면 오류가 나므로 미리 기억해 둔다
  wins.set(WID, W);
  setupSession(session.fromPartition(W.partition), W.partition);

  const layout = () => {
    if (win.isDestroyed()) return;
    const b = win.getContentBounds(), h = Math.max(0, b.height - TOP);
    ui.setBounds({ x: 0, y: 0, width: b.width, height: W.overlay ? b.height : TOP });
    const sideW = W.side && W.side.open ? Math.min(420, Math.max(300, Math.round(b.width * 0.3))) : 0;
    const L = vtLayout(W, b, h);   // 세로 탭 칸 너비 (꺼져 있으면 0)
    const cw = b.width - L - (sideW ? sideW + 1 : 0);
    const vs = visibleTabs(W);
    const want = new Set(vs.map(t => t.view));
    for (const v of [...W.shown]) if (!want.has(v)) { try { win.contentView.removeChildView(v); } catch (e) {} W.shown.delete(v); }
    for (const t of vs) if (!W.shown.has(t.view)) { win.contentView.addChildView(t.view, 0); W.shown.add(t.view); }   // 웹 페이지는 맨 아래, 겉 화면(ui)은 맨 위
    if (LDOCK) LDOCK.layout(W);
    TABKIT.bars(W, vs.length > 1 ? { n: vs.length, L, y: TOP, w: cw, h } : null);
    if (vs.length > 1) { const rc = TABKIT.rects(W, vs.length, L, TOP, cw, h); vs.forEach((t, k) => t.view.setBounds(rc[k])); }
    else if (vs[0]) vs[0].view.setBounds({ x: L, y: TOP, width: cw, height: h });
    if (W.side && W.side.view) {
      if (sideW) { if (!W.side.attached) { win.contentView.addChildView(W.side.view, 0); W.side.attached = true; } W.side.view.setBounds({ x: b.width - sideW, y: TOP, width: sideW, height: h }); }
      else if (W.side.attached) { try { win.contentView.removeChildView(W.side.view); } catch (e) {} W.side.attached = false; }
    }
  };
  W.layout = layout;
  win.on('resize', layout);
  win.on('maximize', layout); win.on('unmaximize', layout);
  if (opts.restore && opts.restore.max) win.maximize();
  // 마지막 일반 창을 닫으면 그때의 탭을 기억해 두고(다음에 켤 때 복원), 그 뒤로는 덮어쓰지 않는다
  win.on('close', () => {
    if (W.incognito) return;
    const others = [...wins.values()].filter(X => X !== W && !X.incognito);
    if (!others.length) { saveSession(true); sessFrozen = true; }
  });
  win.on('closed', () => {
    if (TG.host && TG.host.t && TG.host.t.W === W) tgEnd('closed');
    for (const t of W.tabs.values()) { try { t.view.webContents.close(); } catch (e) {} }
    for (const x of new Set([W.side, W.sideOwn, W.ext])) if (x) { try { x.view.webContents.close(); } catch (e) {} }
    try { if (W.vt && !W.vt.webContents.isDestroyed()) W.vt.webContents.close(); } catch (e) {}
    try { if (!ui.webContents.isDestroyed()) ui.webContents.close(); } catch (e) {}   // 겉 화면도 같이 정리 (창만 닫히고 남아 있지 않게)
    wins.delete(WID);
    if (W.incognito && ![...wins.values()].some(X => X.incognito)) { DB.downloads = DB.downloads.filter(d => !d.incog); }
    saveSession();
  });
  win.on('moved', () => saveSession()); win.on('resized', () => saveSession());
  const reveal = () => { try { if (!win.isDestroyed() && !win.isVisible()) { win.show(); if (!startMs) startMs = Date.now() - T0; } } catch (e) {} };
  setTimeout(reveal, 1500);   // 혹시 늦어지면 그냥 보여 준다
  ui.webContents.once('did-finish-load', () => {
    send(W, 'theme', themeInfo());
    fdevUiCss(W);
    if (!incognito && fdevFor(W)) { send(W, 'fdev', fdevResolve(fdevFor(W))); try { win.setTitleBarOverlay(overlayFor(false, W)); } catch (e) {} }
    // 0.6 Aurora: 업데이트하고 처음 켰을 때 한 번만 새 기능을 둘러보게 한다
    if (!incognito && app.isPackaged && DB.tour !== TOUR_V && !tourShown) { tourShown = true; setTimeout(() => { if (!win.isDestroyed()) send(W, 'tour'); }, 2200); }
    reveal();
    layout();
    const R = opts.restore;
    if (R && Array.isArray(R.others) && !W.incognito) { W.pend = {}; for (const o of R.others.slice(0, 9)) if (o && Array.isArray(o.tabs) && o.tabs.length && (o.space === '' || spaceOf(o.space)) && o.space !== W.space) W.pend[o.space] = { active: o.active | 0, tabs: o.tabs.slice(0, 200), groups: o.groups }; }
    if (R && R.tabs && R.tabs.length) {
      const act = Math.min(Math.max(0, R.active | 0), R.tabs.length - 1);
      const gmap = new Map();
      for (const g of (Array.isArray(R.groups) ? R.groups : [])) { if (!g || !g.id) continue; const gid = ++W.gseq; gmap.set(g.id, gid); W.groups.set(gid, { id: gid, name: String(g.name || '').slice(0, 40), color: GCOLORS.some(c => c.k === g.color) ? g.color : 'blue', collapsed: !!g.collapsed }); }
      const made = R.tabs.map((x, i) => TABKIT.seenFrom(newTab(W, x.url, false, 0, { lazy: i !== act, title: x.title, pinned: !!x.pinned, group: gmap.get(x.g) || 0 }), x));
      cleanGroups(W);
      activateTab(W, made[act].id);
      if (opts.url) newTab(W, opts.url, true);
    } else if (opts.adopt) attachTab(W, opts.adopt);
    else newTab(W, opts.url || homeUrl(), true);
  });
  ui.webContents.on('before-input-event', (e, input) => onKey(W, e, input, null));
  layout();
  return W;
}

/* ---------------- 세션: 권한·다운로드 ---------------- */
const sessionsReady = new WeakSet(); sessionsReady.list = [];
const permMemory = new Map(); // "partition|origin|permission" → true/false (이번 실행 동안만 기억)
const permPending = new Map();
function setupSession(ses, part) {
  if (sessionsReady.has(ses)) return;
  sessionsReady.add(ses); sessionsReady.list.push(ses);
  adSetupSession(ses);
  try { PCHAT.setupDisplayMedia(ses); } catch (e) {}   // 0.7: 화상 회의 사이트 · PersonChat 통화의 화면 공유 (사용자가 메뉴에서 고른 화면만)
  try { ses.protocol.handle('finder', serveInternal); } catch (e) {}
  ses.setUserAgent(ses.getUserAgent().replace(/Electron\/\S+\s?/, '').replace(/paticle-finder\/\S+\s?/i, '') + ' PaticleFinder/' + app.getVersion());
  // 카메라·마이크·위치·알림 같은 권한은 사이트마다 물어본다. 고른 것은 사이트별로 기억하고(시크릿 창은 이번만), 주소창 자물쇠에서 바꿀 수 있다
  const persistent = /^persist:/.test(part || PARTITION);
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    if (CONV.isHost(wc)) return cb(permission === 'display-capture' || permission === 'media');   // 스마트 컨버전 숨은 화면: 화면 보내기만
    if (permission === 'clipboard-sanitized-write' && wc) setTimeout(() => SAFE.page(wc), 250);
    if (PERM_OK.has(permission)) return cb(true);
    if (!PERM_ASK[permission]) return cb(false);
    let origin = '';
    try { origin = new URL(details.requestingUrl || wc.getURL()).origin; } catch (e) { return cb(false); }
    const saved = persistent ? permGet(origin, permission) : '';
    if (saved) return cb(saved === 'allow');
    const key = ses.storagePath + '|' + origin + '|' + permission;
    if (permMemory.has(key)) return cb(permMemory.get(key));
    // 0.7.4: 같은 사이트가 같은 권한을 연달아 요청해도 묻는 창은 하나만 띄우고, 고른 답을 모두에게 돌려준다
    if (permPending.has(key)) { const q = permPending.get(key); if (q.length < 20) q.push(cb); else cb(false); return; }
    permPending.set(key, [cb]); const done = ok => { const q = permPending.get(key) || []; permPending.delete(key); q.forEach(f => { try { f(ok); } catch (e) {} }); };
    cb = done;
    const W = findWinByContents(wc);
    const opts = { type: 'question', buttons: ['허용', '차단'], defaultId: 1, cancelId: 1, title: '권한 요청', message: origin + ' 사이트가 ' + PERM_ASK[permission] + ' 권한을 요청해요.',
      detail: persistent ? '고른 것은 이 사이트에 기억돼요. 주소창 왼쪽 자물쇠를 눌러 언제든 바꿀 수 있어요.' : '시크릿 창이라 이 창을 닫으면 잊어요.' };
    (W ? dialog.showMessageBox(W.win, opts) : dialog.showMessageBox(opts)).then(r => {
      const ok = r.response === 0;
      if (persistent) permSet(origin, permission, ok ? 'allow' : 'block'); else permMemory.set(key, ok);
      cb(ok);
    }).catch(() => cb(false));
  });
  ses.setPermissionCheckHandler((wc, permission, origin) => {
    if (wc && CONV.isHost(wc)) return permission === 'display-capture' || permission === 'media';
    if (PERM_OK.has(permission)) return true;
    if (!PERM_ASK[permission]) return false;
    let o = ''; try { o = new URL(origin).origin; } catch (e) { return false; }
    if (persistent) return permGet(o, permission) === 'allow';
    return permMemory.get(ses.storagePath + '|' + o + '|' + permission) === true;
  });
  // 다운로드: 크롬처럼 '다운로드' 폴더에 바로 저장하고(같은 이름이 있으면 (1) 을 붙임) 목록에 보여 준다
  ses.on('will-download', (_e, item, wc) => {
    const W = findWinByContents(wc) || [...wins.values()][0];
    if (!DB.settings.dlAsk) item.setSavePath(uniquePath(DB.settings.dlSort ? dlSortDir(item.getFilename(), item.getMimeType()) : dlDir(), item.getFilename()));
    const id = Date.now() * 10 + (++dlSeq % 10);
    const d = { id, name: path.basename(item.getSavePath() || item.getFilename()), url: item.getURL(), path: item.getSavePath(), total: item.getTotalBytes(), received: 0, state: 'progressing', paused: false, ts: Date.now(), incog: !!(W && W.incognito) };
    DB.downloads.unshift(d); DL_LIVE.set(id, item);
    item.on('updated', (_ev, state) => { if (!d.path || d.path !== item.getSavePath()) { d.path = item.getSavePath(); d.name = path.basename(d.path) || d.name; } d.received = item.getReceivedBytes(); d.total = item.getTotalBytes(); d.paused = item.isPaused(); d.state = state === 'interrupted' ? 'interrupted' : 'progressing'; dlBroadcastSoon(); });
    item.on('updated', () => {   // 받는 속도 (최근 값과 섞어 부드럽게)
      const now = Date.now(), got = item.getReceivedBytes();
      if (d._t && now > d._t) { const sp = (got - d._r) * 1000 / (now - d._t); d.speed = d.speed ? Math.round(d.speed * 0.7 + sp * 0.3) : Math.round(sp); }
      if (item.isPaused()) d.speed = 0;
      d._t = now; d._r = got;
    });
    item.once('done', (_ev, state) => {
      d.path = item.getSavePath() || d.path; d.name = path.basename(d.path || '') || d.name;
      if (state === 'completed') markFromWeb(d.path, d.url, wc);
      d.state = state; d.received = item.getReceivedBytes(); d.paused = false; DL_LIVE.delete(id);
      dlSave(); dlBroadcast();
      d.speed = 0;
      const say = m => { if (W && !W.win.isDestroyed()) send(W, 'toast', m); };
      if (state !== 'completed') { say(state === 'cancelled' ? '다운로드를 취소했어요: ' + d.name : '다운로드하지 못했어요: ' + d.name); return; }
      SAFE.guard(d).catch(e => { errLog('safe', e); return { state: 'off' }; }).then(v => {   // Save Computer: 확인이 끝난 뒤에 알리고 연다
        say(v.state === 'danger' ? '위험한 파일이라 잠갔어요: ' + d.name : SAFE.locked(d) ? '확실하지 않은 파일이라 잠가 뒀어요: ' + d.name : '다운로드 완료: ' + d.name);
        if (SAFE.locked(d) || v.state === 'danger') return;
        if (DB.settings.dlNotify && !d.incog) dlNotify(d); try { BOOST.dlDone(d, state); } catch (e) {}
      });
    });
    dlBroadcast();
    if (W) send(W, 'dl-open');
  });
}

/* 0.7.4: 받은 파일에 '인터넷에서 받음' 표시(Zone.Identifier)를 붙인다.
   크롬·엣지처럼 Windows SmartScreen 과 Office 보호된 보기가 이 파일을 검사하게 된다 */
const RISKY_EXT = /\.(exe|msi|msix|msixbundle|appx|appxbundle|bat|cmd|com|scr|pif|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|cpl|lnk|reg|jar|dll|iso|img|vhd|vhdx)$/i;
const dlRisky = f => RISKY_EXT.test(String(f || ''));
function markFromWeb(file, url, wc) {
  if (process.platform !== 'win32' || !file) return;
  try {
    const clean = u => { try { const x = new URL(u); if (!/^https?:$/.test(x.protocol)) return ''; x.username = ''; x.password = ''; return x.toString(); } catch (e) { return ''; } };
    let ref = ''; try { ref = clean(wc && !wc.isDestroyed() ? wc.getURL() : ''); } catch (e) {}
    const host = clean(url);
    const lines = ['[ZoneTransfer]', 'ZoneId=3'];
    if (ref) lines.push('ReferrerUrl=' + ref);
    if (host) lines.push('HostUrl=' + host);
    fs.writeFileSync(file + ':Zone.Identifier', lines.join('\r\n') + '\r\n');
  } catch (e) { errLog('zone mark', e); }
}

function findWinByContents(wc) {
  for (const W of wins.values()) {
    if (W.ui.webContents === wc) return W;
    for (const t of W.tabs.values()) if (t.view.webContents === wc) return W;
  }
  return null;
}

/* ---------------- 탭 ---------------- */
/** 탭의 웹 화면(WebContentsView)을 만들고 이벤트를 붙인다. 탭 절전에서 깨울 때도 새로 만든다 */
function makeView(t) {
  const W = t.W;
  const view = new WebContentsView({
    webPreferences: { partition: W.partition, preload: path.join(__dirname, 'internal-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, safeDialogs: true, spellcheck: true },
  });
  view.setBackgroundColor('#ffffff');
  t.view = view;
  EXT.watch(t);
  const wc = view.webContents;
  // 웹 페이지가 '창 끌기 영역(-webkit-app-region: drag)'을 써도 Finder 창 끌기로 바뀌어 클릭이 먹히지 않는 일이 없게 막는다
  wc.on('dom-ready', () => { if (t.rec) { try { wc.send('mc:rec', true); } catch (e) {} } });
  wc.on('dom-ready', () => { wc.insertCSS('::highlight(finder-hl-yellow){background-color:rgba(255,214,0,.48);color:inherit}::highlight(finder-hl-green){background-color:rgba(52,211,153,.42);color:inherit}::highlight(finder-hl-pink){background-color:rgba(244,114,182,.42);color:inherit}::highlight(finder-hl-blue){background-color:rgba(96,165,250,.42);color:inherit}::highlight(finder-hl-flash){background-color:rgba(255,120,0,.65)}').catch(() => {}); });   // ::highlight 는 user 스타일에 적용되지 않아 author 로 넣는다
  wc.on('dom-ready', () => { wc.insertCSS('*,*::before,*::after{-webkit-app-region:no-drag!important}', { cssOrigin: 'user' }).catch(() => {}); });
  const push = () => sendTabs(t.W);

  wc.on('page-title-updated', (_e, title) => { t.title = title; if (!t.W.incognito && DB.history[0] && DB.history[0].url === t.url) { DB.history[0].title = title; saveDB(); } push(); });
  wc.on('page-favicon-updated', (_e, favs) => { t.favicon = (favs || []).find(f => /^https?:|^data:image\//.test(f)) || ''; push();
    if (!t.W.incognito && /^https?:/.test(t.favicon)) saveIcon(iconHost(wc.getURL()), t.favicon).then(ok => { if (ok) iconsChanged(); }); });
  wc.on('did-start-loading', () => { t.loading = true; t.crashed = false; push(); });
  wc.on('did-stop-loading', () => { t.loading = false; setTimeout(() => { if (t.W && t.W.active === t.id && !t.loading) snapThumb(t); }, 1500); push();
    if (!t.W.incognito && isWeb(t.url)) { const h = iconHost(t.url); if (h && !DB.icons[h]) setTimeout(() => { if (DB.icons[h]) return; if (/^https?:/.test(t.favicon || '')) saveIcon(h, t.favicon).then(ok => { if (ok) iconsChanged(); else fetchMissingIcon(new URL(t.url).origin); }); else fetchMissingIcon(new URL(t.url).origin); }, 1500); } if (DB.settings.darkSites && !t.darkKey) darkApply(t); if (isWeb(t.url) && hlLive(t.url).length) hlPush(t); setTimeout(() => { if (!t.loading) trOnLoaded(t); }, 600); });
  wc.on('media-started-playing', () => { t.media = true; t.playing = true; push(); });
  wc.on('media-paused', () => { t.playing = false; push(); });
  wc.on('did-start-navigation', ev => { try { if (ev.isMainFrame && !ev.isSameDocument) { t.blocked = 0; t.media = false; t.playing = false;
    if (focusBlocked(ev.url, t)) { const u = ev.url; t.url = u; t.focusHeld = true; setImmediate(() => { try { wc.loadURL(focusPage(u, t)).catch(() => {}); } catch (e) {} }); } } } catch (e) {} });
  wc.on('dom-ready', () => { t.darkKey = null; if (DB.settings.darkSites) darkApply(t); t.fdKeys = []; fdevSiteCss(t); });
  wc.on('did-start-navigation', ev => { try { if (ev.isMainFrame && !ev.isSameDocument) { t.tr = trNew(); if (!String(ev.url || '').startsWith(ERR_PREFIX) && (t.error || t.crashed)) { t.error = null; t.crashed = false; } } } catch (e) {} });   // 0.7.4: 오류 뒤 다른 페이지로 가면 오류 표시를 지운다   // 다른 페이지로 가면 번역 상태 초기화
  wc.on('did-navigate', (_e, u) => {
    if (String(u).startsWith(READER_PREFIX)) { t.readerOn = true; t.url = t.readerSrc || t.url; push(); return; }
    t.readerOn = false;
    if (String(u).startsWith(ERR_PREFIX)) return; if (String(u).startsWith(FOCUS_PREFIX)) { push(); return; } t.focusHeld = false; t.url = u; t.favicon = t.favicon && sameHost(t.favicon, u) ? t.favicon : ''; if (!t.W.incognito) addHistory(u, ''); applySite(t); if (t.rec) recOnNavigate(t, u); push(); });
  wc.on('did-navigate-in-page', (_e, u, main) => { if (main) { t.url = u; push(); } });
  wc.on('destroyed', () => { clearInterval(t.refreshT); });
  wc.on('did-fail-load', (_e, code, desc, u, main) => {
    if (!main || code === -3 || String(u).startsWith(ERR_PREFIX)) return;   // -3: 사용자가 멈춤
    t.loading = false; t.error = { code, desc, url: u }; t.url = u; push();
    wc.loadURL(errorPage(code, desc, u)).catch(() => {});
  });
  wc.on('render-process-gone', (_e, d) => { errLog('tab gone ' + (d && d.reason) + ' ' + (d && d.exitCode), new Error(siteKey(t.url) || 'tab')); t.crashed = true; t.loading = false; t.error = { code: 'CRASH', desc: d.reason }; push(); });
  wc.on('before-input-event', (e, input) => onKey(t.W, e, input, t));
  wc.on('focus', () => { if (t.W.active !== t.id && inSplit(t.W, t.id)) { t.W.active = t.id; sendTabs(t.W); } });
  wc.on('context-menu', (_e, p) => contextMenu(t.W, t, p));
  wc.on('found-in-page', (_e, r) => send(t.W, 'find-result', { id: t.id, active: r.activeMatchOrdinal, total: r.matches }));
  // 새 창으로 여는 링크(target=_blank, window.open)는 새 탭으로
  wc.setWindowOpenHandler(({ url: u, disposition }) => {
    // 사이트가 크기를 정해 여는 작은 창(로그인·결제 팝업)은 진짜 작은 창으로 연다. 끝나면 사이트가 스스로 닫는다
    if (disposition === 'new-window' && (/^https?:/i.test(u) || u === 'about:blank')) {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, parent: undefined, autoHideMenuBar: true, icon: path.join(__dirname, 'finder-icon.png'),
        webPreferences: { partition: t.W.partition, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false } } };
    }
    if (/^https?:/i.test(u)) newTab(t.W, u, disposition !== 'background-tab', t.id);
    else openExternal(t.W, u);
    return { action: 'deny' };
  });
  wc.on('did-create-window', child => {
    child.setMenuBarVisibility(false);
    child.webContents.setWindowOpenHandler(({ url: u2 }) => { if (/^https?:/i.test(u2)) newTab(t.W, u2, true, t.id); return { action: 'deny' }; });
    child.webContents.on('will-navigate', (e, u2) => { if (!/^(https?|about|data|blob):/i.test(u2)) { e.preventDefault(); openExternal(t.W, u2); } });
  });
  // http(s) 가 아닌 주소(mailto:, tel:, 앱 실행 주소)는 물어보고 운영체제에 넘긴다
  wc.on('will-navigate', (e, u) => {
    if (/^finder:/i.test(u)) { if (!/^finder:/i.test(wc.getURL())) e.preventDefault(); return; }   // 웹 페이지가 Finder 안쪽 화면으로 가지 못하게
    if (!/^(https?|about|data|blob|file|view-source):/i.test(u)) { e.preventDefault(); openExternal(t.W, u); }
  });
  wc.on('will-frame-navigate', e => { try { if (!e.isMainFrame && /^finder:/i.test(e.url)) e.preventDefault(); } catch (x) {} });

}
function newTab(W, url, activate = true, afterId = 0, o = {}) {
  const id = ++W.seq;
  const t = { id, view: null, title: o.title || '새 탭', url: url, favicon: '', loading: !o.lazy, crashed: false, pinned: !!o.pinned, blocked: 0, lazy: o.lazy ? url : null, W, space: W.space || '' };   // t.W: 이 탭이 있는 창 (탭을 다른 창으로 옮기면 바뀐다)
  makeView(t);
  W.tabs.set(id, t);
  const pc = W.order.filter(x => W.tabs.get(x).pinned).length;
  let at = afterId ? W.order.indexOf(afterId) + 1 : W.order.length;
  if (at <= 0) at = W.order.length;
  at = t.pinned ? Math.min(at, pc) : Math.max(at, pc);
  W.order.splice(at, 0, id);
  if (o.group && W.groups.has(o.group)) t.group = o.group;
  else if (afterId && !t.pinned) { const p = W.tabs.get(afterId); if (p && p.group && W.order[at - 1] === afterId) t.group = p.group; }   // 그룹 안의 탭에서 연 탭은 같은 그룹으로
  { const m = /^finder:\/\/(\w+)/i.exec(url || ''); if (m && INTERNAL_TITLE[m[1]]) t.title = INTERNAL_TITLE[m[1]]; }
  if (!o.lazy) loadUrl(t, url);
  if (activate) activateTab(W, id); else sendTabs(W);
  return t;
}
function sameHost(a, b) { try { return new URL(a).hostname.replace(/^www\./, '').endsWith(new URL(b).hostname.replace(/^www\./, '').split('.').slice(-2).join('.')); } catch (e) { return false; } }

/* 접속 실패 화면 (탭 안에 그린다. 스크립트 없음) */
const ERR_PREFIX = 'data:text/html;charset=utf-8,%3C!--finder-error';
const ERRS = { '-105': ['주소를 찾을 수 없어요', '주소가 맞는지 확인해 주세요.'], '-106': ['인터넷에 연결되어 있지 않아요', '네트워크 연결을 확인한 뒤 새로고침(F5)을 눌러 주세요.'], '-102': ['사이트가 연결을 거부했어요', '잠시 후 다시 시도해 주세요.'], '-118': ['응답이 너무 늦어요', '잠시 후 새로고침(F5)을 눌러 주세요.'], '-201': ['안전하지 않은 연결이에요', '이 사이트의 보안 인증서에 문제가 있어서 열지 않았어요.'], '-202': ['안전하지 않은 연결이에요', '이 사이트의 보안 인증서를 믿을 수 없어서 열지 않았어요.'] };
function errorPage(code, desc, u) {
  const e = ERRS[String(code)] || (String(code).startsWith('-2') ? ERRS['-202'] : ['페이지를 열 수 없어요', '새로고침(F5)을 누르거나 주소를 확인해 주세요.']);
  const esc = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = `<!--finder-error--><!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(e[0])}</title><style>body{font-family:system-ui,'Malgun Gothic',sans-serif;background:#f8f9fb;color:#202124;display:flex;align-items:center;justify-content:center;min-height:90vh;margin:0}.b{max-width:520px;padding:24px}h1{font-size:22px;margin:0 0 10px}p{color:#5f6368;line-height:1.6;margin:0 0 6px}code{display:block;margin-top:14px;font-size:12px;color:#80868b;word-break:break-all}</style></head><body><div class="b"><h1>${esc(e[0])}</h1><p>${esc(e[1])}</p><code>${esc(u)}<br>${esc(desc)} (${esc(code)})</code></div></body></html>`;
  return ERR_PREFIX + encodeURIComponent(html.slice('<!--finder-error'.length));
}

function loadUrl(t, url) {
  t.error = null; t.crashed = false;
  t.view.webContents.loadURL(url).catch(() => {});
}

// 지금 보여 줄 탭: 화면 분할 중이면 2~4개, 아니면 하나
const inSplit = (W, id) => !!(W.split && W.split.ids.includes(id));
function visibleTabs(W) {
  const t = W.tabs.get(W.active); if (!t) return [];
  const s = W.split;
  if (s) { s.ids = s.ids.filter(x => W.tabs.has(x)); if (s.ids.length < 2) W.split = null; }
  if (W.split && W.split.ids.includes(W.active)) return W.split.ids.map(x => W.tabs.get(x));
  return [t];
}
function wake(t) { if (t.lazy) { const u = t.lazy; t.lazy = null; t.sleeping = false; t.loading = true; loadUrl(t, u); } }
/** 지금 탭과 화면을 나눈다 (최대 4칸). 이미 나뉘어 있으면 한 칸을 더한다 */
function splitWith(W, id) {
  if (!W.tabs.has(id) || id === W.active) return;
  if (W.split && W.split.ids.includes(W.active)) {
    if (W.split.ids.includes(id)) return;
    if (W.split.ids.length >= 4) { send(W, 'toast', '화면은 최대 4칸까지 나눌 수 있어요.'); return; }
    W.split.ids.push(id);
  } else W.split = { ids: [W.active, id], mode: W.split ? W.split.mode : 'auto' };
  wake(W.tabs.get(id));
  W.layout(); sendTabs(W);
}
function splitRemove(W, id) { if (!inSplit(W, id)) return; W.split.ids = W.split.ids.filter(x => x !== id); if (W.split.ids.length < 2) W.split = null; W.layout(); sendTabs(W); }
/** 지금 탭 오른쪽의 탭들로 n칸을 만든다 */
function splitN(W, n) {
  const i = W.order.indexOf(W.active), ids = [W.active];
  for (let k = 1; ids.length < n && k < W.order.length; k++) { const x = W.order[(i + k) % W.order.length]; if (!ids.includes(x)) ids.push(x); }
  if (ids.length < 2) { send(W, 'toast', '나눌 탭이 더 필요해요.'); return; }
  W.split = { ids, mode: W.split ? W.split.mode : 'auto' };
  for (const x of ids) wake(W.tabs.get(x));
  W.layout(); sendTabs(W);
}
function splitMode(W, m) { if (!W.split) return; W.split.mode = m; W.layout(); }
function splitSwap(W) { if (!W.split) return; W.split.ids.push(W.split.ids.shift()); W.layout(); sendTabs(W); }
function endSplit(W) { if (!W.split) return; W.split = null; W.layout(); sendTabs(W); }
/** 칸 자리 계산: 2칸(좌우/위아래), 3칸(왼쪽 크게 + 오른쪽 둘), 4칸(2×2) */
function splitRects(n, mode, x, y, w, h) {
  const G = 2, half = (a) => Math.floor((a - G) / 2);
  if (n === 2) return mode === 'rows'
    ? [{ x, y, width: w, height: half(h) }, { x, y: y + half(h) + G, width: w, height: h - half(h) - G }]
    : [{ x, y, width: half(w), height: h }, { x: x + half(w) + G, y, width: w - half(w) - G, height: h }];
  if (n === 3) {
    if (mode === 'cols') { const c = Math.floor((w - 2 * G) / 3); return [0, 1, 2].map(k => ({ x: x + k * (c + G), y, width: k === 2 ? w - 2 * (c + G) : c, height: h })); }
    const lw = half(w), rw = w - lw - G;
    return [{ x, y, width: lw, height: h }, { x: x + lw + G, y, width: rw, height: half(h) }, { x: x + lw + G, y: y + half(h) + G, width: rw, height: h - half(h) - G }];
  }
  const lw = half(w), th = half(h);
  return [{ x, y, width: lw, height: th }, { x: x + lw + G, y, width: w - lw - G, height: th }, { x, y: y + th + G, width: lw, height: h - th - G }, { x: x + lw + G, y: y + th + G, width: w - lw - G, height: h - th - G }];
}
function activateTab(W, id) {
  const t = W.tabs.get(id); if (!t) return;
  { const prev = W.tabs.get(W.active); if (prev && prev !== t) snapThumb(prev); }
  W.active = id; t.seen = Date.now();
  { const g = t.group && W.groups.get(t.group); if (g && g.collapsed) g.collapsed = false; }
  if (t.lazy) { const u = t.lazy; t.lazy = null; t.sleeping = false; t.loading = true; loadUrl(t, u); }
  W.layout();
  if (!t.error) t.view.webContents.focus();
  sendTabs(W);
}

function closeTab(W, id) {
  const t = W.tabs.get(id); if (!t) return;
  if (TG.host && TG.host.t === t) tgEnd('closed');
  const i = W.order.indexOf(id);
  W.order.splice(i, 1);
  W.tabs.delete(id); cleanGroups(W);
  if (!W.incognito && isWeb(t.url)) { W.closed.push({ url: t.url, title: t.title || '', at: i }); if (W.closed.length > 25) W.closed.shift(); }
  if (inSplit(W, id)) { W.split.ids = W.split.ids.filter(x => x !== id); if (W.split.ids.length < 2) W.split = null; }
  if (W.shown.has(t.view)) { try { W.win.contentView.removeChildView(t.view); } catch (e) {} W.shown.delete(t.view); }
  try { t.view.webContents.close(); } catch (e) {}
  if (!W.order.length) { if (!W.win.isDestroyed() && !spaceFallback(W)) W.win.close(); return; }
  if (W.active === id) activateTab(W, W.order[Math.min(i, W.order.length - 1)]);
  else sendTabs(W);
}

function moveTab(W, id, to) {
  const i = W.order.indexOf(id); if (i < 0) return;
  W.order.splice(i, 1);
  const pc = W.order.filter(x => W.tabs.get(x).pinned).length, t = W.tabs.get(id);
  to = Math.max(0, Math.min(to, W.order.length));
  to = t.pinned ? Math.min(to, pc) : Math.max(to, pc);
  W.order.splice(to, 0, id);
  regroupAfterMove(W, t);
  sendTabs(W);
}
function setPinned(W, id, on) {
  const t = W.tabs.get(id); if (!t || !!t.pinned === !!on) return;
  W.order.splice(W.order.indexOf(id), 1);
  t.pinned = !!on; if (t.pinned && t.group) { t.group = 0; cleanGroups(W); }
  const pc = W.order.filter(x => W.tabs.get(x).pinned).length;
  W.order.splice(pc, 0, id);
  sendTabs(W);
}
function duplicateTab(W, id) {
  const t = W.tabs.get(id); if (!t) return;
  const u = t.lazy || t.url; if (!isWeb(u)) return;
  newTab(W, u, true, id);
}
function closeMany(W, ids) { for (const x of ids) if (W.order.length > 1 || x !== W.active) closeTab(W, x); }
/* ---------------- 여러 창: 탭을 새 창으로 빼거나 다른 창으로 옮기기 ----------------
   웹 페이지(WebContentsView)를 그대로 옮기므로 입력하던 내용·스크롤·뒤로 가기 기록이 유지된다.
   시크릿 창은 저장 공간이 따로라 일반 창과 탭을 주고받지 않는다. */
function detachTab(W, id) {
  const t = W.tabs.get(id); if (!t) return null;
  const i = W.order.indexOf(id);
  W.order.splice(i, 1); W.tabs.delete(id); cleanGroups(W);
  if (inSplit(W, id)) { W.split.ids = W.split.ids.filter(x => x !== id); if (W.split.ids.length < 2) W.split = null; }
  if (W.shown.has(t.view)) { try { W.win.contentView.removeChildView(t.view); } catch (e) {} W.shown.delete(t.view); }
  if (!W.order.length) { if (!W.win.isDestroyed()) W.win.close(); }
  else { if (W.active === id) activateTab(W, W.order[Math.min(i, W.order.length - 1)]); else { W.layout(); sendTabs(W); } }
  return t;
}
function attachTab(W, t, at) {
  t.id = ++W.seq; t.W = W; t.group = 0; t.space = W.space || '';
  W.tabs.set(t.id, t);
  const pc = W.order.filter(x => W.tabs.get(x).pinned).length;
  let pos = typeof at === 'number' && at >= 0 ? Math.min(at, W.order.length) : W.order.length;
  pos = t.pinned ? Math.min(pos, pc) : Math.max(pos, pc);
  W.order.splice(pos, 0, t.id);
  activateTab(W, t.id);
  try { if (!W.win.isDestroyed()) { if (W.win.isMinimized()) W.win.restore(); W.win.focus(); } } catch (e) {}
}
const canTrade = (A, B) => A && B && A !== B && !A.incognito && !B.incognito && A.partition === B.partition;
function moveTabToWindow(W, id, W2, at) {
  if (!canTrade(W, W2) || !W.tabs.has(id)) return;
  const t = detachTab(W, id); if (t) attachTab(W2, t, at);
}
function moveTabToNewWindow(W, id, pt) {
  if (!W.tabs.has(id) || W.order.length < 2) return;   // 탭이 하나뿐이면 창을 그대로 쓰면 된다
  const b = W.win.getBounds();
  const bounds = { width: b.width, height: b.height, x: pt ? Math.round(pt.x - 120) : b.x + 40, y: pt ? Math.round(pt.y - 20) : b.y + 40 };
  const t = W.tabs.get(id);
  if (W.incognito) {   // 시크릿 창: 같은 시크릿 저장 공간을 쓰는 새 창을 만들 수 없어서 주소만 새 시크릿 창으로 연다
    SECRET.open(W, { url: t.lazy || t.url, bounds }); closeTab(W, id); return;
  }
  detachTab(W, id);
  createWindow({ adopt: t, bounds, space: W.space });
}
function otherWindows(W) { return [...wins.values()].filter(X => canTrade(W, X) && !X.win.isDestroyed()); }
function winTitle(X) { const a = X.tabs.get(X.active); return (a && a.title ? a.title.slice(0, 30) : '창') + ' (탭 ' + X.order.length + '개)'; }

/* ---------------- 탭 절전: 오래 안 본 탭의 웹 화면을 닫아 메모리를 아낀다 ----------------
   탭 자리·제목·아이콘·주소는 그대로 두고, 다시 누르면 그 주소를 새로 연다. (뒤로 가기 기록과 입력하던 내용은 사라진다)
   소리가 나는 탭, 보고 있는 탭, 화면 분할 중인 탭, 불러오는 중인 탭은 잠재우지 않는다. */
// 0.7.4: 새 탭·보관함 같은 안쪽 화면도 오래 안 보면 재운다. 새 탭 하나가 메모리를 100MB 넘게 쓰고 있었다
const isIdleInternal = u => /^finder:\/\/(newtab|library|settings|tools|tasks|history|bookmarks)\//i.test(u || '');
function canSleep(W, t) {
  if (!t || t.lazy || !(isWeb(t.url) || isIdleInternal(t.url)) || t.loading || W.active === t.id || W.shown.has(t.view)) return false;
  if (EXT.busy(t) || inSplit(W, t.id)) return false;
  try { const wc = t.view.webContents; if (wc.isCurrentlyAudible() || wc.isDevToolsOpened()) return false; } catch (e) { return false; }
  return true;
}
function sleepTab(W, t) {
  if (!canSleep(W, t)) return false;
  const old = t.view; let muted = false, zoom = 1;
  try { muted = old.webContents.isAudioMuted(); zoom = old.webContents.getZoomFactor(); } catch (e) {}
  t.lazy = t.url; t.sleeping = true; t.loading = false; t.readerOn = false;
  makeView(t);
  try { t.view.webContents.setAudioMuted(muted); t.view.webContents.setZoomFactor(zoom); } catch (e) {}
  try { old.webContents.close(); } catch (e) {}
  return true;
}
setInterval(() => {
  const min = DB.settings.sleep; if (!min) return;
  const limit = Date.now() - min * 60000;
  for (const W of wins.values()) {
    let n = 0;
    const limitIdle = Date.now() - Math.min(min, 3) * 60000;   // 안쪽 화면은 3분이면 재운다
    for (const t of W.tabs.values()) { if (!t.seen) t.seen = Date.now(); if (t.seen < (isIdleInternal(t.url) ? limitIdle : limit) && sleepTab(W, t)) n++; }
    if (n) sendTabs(W);
  }
}, 60000);

/* ---------------- 페이지 캡처 ----------------
   보이는 화면: capturePage. 페이지 전체: 크롬 개발 도구 프로토콜(Page.captureScreenshot)로 스크롤 아래까지 찍는다 (높이 최대 16000px).
   그림은 고른 위치에 PNG 로 저장하거나 클립보드에 복사한다. 어디에도 보내지 않는다. */
const capName = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `Finder 캡처 ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`; };
async function fullPagePng(wc) {
  const dbg = wc.debugger; let attached = false;
  try {
    if (!dbg.isAttached()) { dbg.attach('1.3'); attached = true; }
    const m = await dbg.sendCommand('Page.getLayoutMetrics');
    const cs = m.cssContentSize || m.contentSize;
    const width = Math.max(1, Math.ceil(cs.width)), height = Math.max(1, Math.min(16000, Math.ceil(cs.height)));
    const r = await dbg.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, fromSurface: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
    return Buffer.from(r.data, 'base64');
  } finally { if (attached) { try { dbg.detach(); } catch (e) {} } }
}
async function copyPng(png) {
  if (typeof clipboard.writeImage === 'function') { clipboard.writeImage(nativeImage.createFromBuffer(png)); return; }
  const CI = electronMod.ClipboardItem || globalThis.ClipboardItem;
  await clipboard.write([new CI({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
}
async function capturePageTo(W, t, mode, dest) {
  if (!t || t.lazy) return;
  const wc = t.view.webContents;
  let png;
  try {
    if (mode === 'full') png = await fullPagePng(wc);
    else png = (await wc.capturePage()).toPNG();
  } catch (e) { send(W, 'toast', mode === 'full' ? '페이지 전체를 찍지 못했어요. 개발자 도구가 열려 있으면 닫고 다시 해 보세요.' : '화면을 찍지 못했어요.'); return; }
  if (!png || !png.length) { send(W, 'toast', '화면을 찍지 못했어요.'); return; }
  if (dest === 'edit') { capEdit(W, t, png); return; }
  if (dest === 'copy') {
    try { await copyPng(png); send(W, 'toast', '캡처한 그림을 복사했어요. 원하는 곳에 붙여넣으세요.'); }
    catch (e) { send(W, 'toast', '클립보드에 복사하지 못했어요. 파일로 저장해 주세요.'); }
    return;
  }
  let dir; try { dir = app.getPath('pictures'); } catch (e) { dir = app.getPath('downloads'); }
  const r = await dialog.showSaveDialog(W.win, { title: '캡처 저장', defaultPath: path.join(dir, capName()), filters: [{ name: 'PNG 그림', extensions: ['png'] }] });
  if (r.canceled || !r.filePath) return;
  try { fs.writeFileSync(r.filePath, png); send(W, 'toast', '캡처를 저장했어요.'); } catch (e) { send(W, 'toast', '저장하지 못했어요.'); }
}
const captureMenu = (W, t) => ({ label: '페이지 캡처', enabled: !!(t && !t.lazy), submenu: [
  { label: '보이는 화면 저장', accelerator: 'CmdOrCtrl+Shift+S', click: () => capturePageTo(W, t, 'view', 'save') },
  { label: '보이는 화면 복사', click: () => capturePageTo(W, t, 'view', 'copy') },
  { type: 'separator' },
  { label: '페이지 전체 저장', click: () => capturePageTo(W, t, 'full', 'save') },
  { label: '페이지 전체 복사', click: () => capturePageTo(W, t, 'full', 'copy') },
  { type: 'separator' },
  { label: '보이는 화면 찍고 편집', accelerator: 'CmdOrCtrl+Shift+E', click: () => capturePageTo(W, t, 'view', 'edit') },
  { label: '페이지 전체 찍고 편집', click: () => capturePageTo(W, t, 'full', 'edit') },
] });

/* ---------------- 탭 그룹: 탭을 색·이름으로 묶고, 접거나 한꺼번에 닫는다 ----------------
   같은 그룹의 탭은 항상 붙어 있게 순서를 맞춘다. 고정한 탭은 그룹에 넣지 않는다. 시크릿 창에서도 쓸 수 있다. */
const GCOLORS = [
  { k: 'blue', c: '#4f7cff', n: '파랑' }, { k: 'red', c: '#ef4444', n: '빨강' }, { k: 'yellow', c: '#e0a800', n: '노랑' },
  { k: 'green', c: '#22a55a', n: '초록' }, { k: 'pink', c: '#ec4899', n: '분홍' }, { k: 'purple', c: '#8b5cf6', n: '보라' },
  { k: 'cyan', c: '#0ea5b7', n: '청록' }, { k: 'orange', c: '#f97316', n: '주황' }, { k: 'gray', c: '#6b7280', n: '회색' },
];
function groupIds(W, gid) { return W.order.filter(x => W.tabs.get(x).group === gid); }
function cleanGroups(W) { for (const gid of [...W.groups.keys()]) if (!groupIds(W, gid).length) W.groups.delete(gid); }
/** 그룹의 탭을 첫 탭 자리부터 붙여 세운다 */
function packGroup(W, gid) {
  const ids = groupIds(W, gid); if (ids.length < 2) return;
  const first = W.order.indexOf(ids[0]);
  const rest = W.order.filter(x => !ids.includes(x));
  const before = W.order.slice(0, first).filter(x => !ids.includes(x)).length;
  rest.splice(before, 0, ...ids); W.order = rest;
}
function groupNew(W, ids, name) {
  ids = ids.filter(x => W.tabs.has(x) && !W.tabs.get(x).pinned); if (!ids.length) return 0;
  const used = new Set([...W.groups.values()].map(g => g.color));
  const color = (GCOLORS.find(c => !used.has(c.k)) || GCOLORS[W.gseq % GCOLORS.length]).k;
  const gid = ++W.gseq;
  W.groups.set(gid, { id: gid, name: String(name || '').slice(0, 40), color, collapsed: false });
  ids.forEach(x => { W.tabs.get(x).group = gid; });
  packGroup(W, gid); cleanGroups(W); sendTabs(W);
  return gid;
}
function groupAdd(W, id, gid) {
  const t = W.tabs.get(id); if (!t || t.pinned || !W.groups.has(gid) || t.group === gid) return;
  const ids = groupIds(W, gid), last = ids[ids.length - 1];
  t.group = gid;
  W.order.splice(W.order.indexOf(id), 1);
  W.order.splice(W.order.indexOf(last) + 1, 0, id);
  cleanGroups(W); sendTabs(W);
}
function groupRemove(W, id) {
  const t = W.tabs.get(id); if (!t || !t.group) return;
  const gid = t.group, ids = groupIds(W, gid), last = ids[ids.length - 1];
  t.group = 0;
  if (id !== last && ids.length > 1) { W.order.splice(W.order.indexOf(id), 1); W.order.splice(W.order.indexOf(last) + 1, 0, id); }
  cleanGroups(W); sendTabs(W);
}
function groupUngroup(W, gid) { for (const x of groupIds(W, gid)) W.tabs.get(x).group = 0; W.groups.delete(gid); sendTabs(W); }
function groupToggle(W, gid) {
  const g = W.groups.get(gid); if (!g) return;
  g.collapsed = !g.collapsed;
  if (g.collapsed && W.tabs.get(W.active) && W.tabs.get(W.active).group === gid) {
    // 보고 있던 탭이 접히면 그룹 밖의 가까운 탭으로 (없으면 새 탭)
    const ids = groupIds(W, gid), last = W.order.indexOf(ids[ids.length - 1]), first = W.order.indexOf(ids[0]);
    const vis = x => { const T = W.tabs.get(x), G = T.group && W.groups.get(T.group); return T.group !== gid && !(G && G.collapsed); };
    const next = W.order.slice(last + 1).find(vis) || W.order.slice(0, first).reverse().find(vis);
    if (next) activateTab(W, next); else newTab(W, newTabUrl(), true);
  }
  sendTabs(W);
}
/** 드래그로 순서를 바꾼 뒤: 같은 그룹 탭 사이에 놓이면 그 그룹으로, 그룹 탭들과 떨어지면 그룹에서 뺀다 */
function regroupAfterMove(W, t) {
  if (t.pinned) return;
  const i = W.order.indexOf(t.id), L = W.tabs.get(W.order[i - 1]), R = W.tabs.get(W.order[i + 1]);
  if (L && R && L.group && L.group === R.group) t.group = L.group;
  else if (t.group && !(L && L.group === t.group) && !(R && R.group === t.group)) t.group = 0;
  cleanGroups(W);
}
function groupMenu(W, gid, pos) {
  const g = W.groups.get(gid); if (!g) return;
  const ids = groupIds(W, gid);
  Menu.buildFromTemplate([
    { label: '그룹 이름 바꾸기', click: () => { W.ui.webContents.focus(); send(W, 'group-rename', { gid, name: g.name }); } },
    { label: '색', submenu: GCOLORS.map(c => ({ label: c.n, type: 'radio', checked: g.color === c.k, click: () => { g.color = c.k; sendTabs(W); } })) },
    { label: g.collapsed ? '그룹 펼치기' : '그룹 접기', click: () => groupToggle(W, gid) },
    ...(W.incognito ? [] : [PLUS.sendTabsMenu(W, ids, '이 그룹을 다른 기기로 보내기')]),
    { type: 'separator' },
    { label: '그룹에 새 탭', click: () => { const nt = newTab(W, newTabUrl(), true, ids[ids.length - 1], { group: gid }); if (nt) { nt.group = gid; sendTabs(W); } } },
    { label: '그룹을 새 창으로 옮기기', enabled: !W.incognito && ids.length < W.order.length, click: () => {
        const first = W.tabs.get(ids[0]); moveTabToNewWindow(W, ids[0]);
        const W2 = first && first.W; if (!W2 || W2 === W) return;
        const later = () => { for (const x of ids.slice(1)) moveTabToWindow(W, x, W2); const ng = groupNew(W2, W2.order.slice(), g.name); const G = W2.groups.get(ng); if (G) { G.color = g.color; sendTabs(W2); } };
        W2.ui.webContents.isLoading() ? W2.ui.webContents.once('did-finish-load', () => setTimeout(later, 50)) : later();
      } },
    { type: 'separator' },
    { label: '그룹 해제', click: () => groupUngroup(W, gid) },
    { label: '그룹 닫기 (탭 ' + ids.length + '개)', click: () => { if (ids.length >= W.order.length) newTab(W, newTabUrl(), true); closeMany(W, ids); } },
  ]).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || 40) });
}

/* 화면 분할 고르기: 늘어나는 칸마다 'Paticle 홈 / 주소 입력 / 열린 탭' 중에서 고르게 한다 */
function splitStart(W, n) {
  n = Math.max(2, Math.min(4, n | 0));
  const have = W.split && W.split.ids.includes(W.active) ? W.split.ids.length : 1;
  if (have > n) { W.split.ids = W.split.ids.slice(0, n); if (W.split.ids.length < 2) W.split = null; W.layout(); sendTabs(W); return; }
  if (have === n) return;
  W.splitWant = n; splitAsk(W);
}
function splitAsk(W) {
  const have = W.split && W.split.ids.includes(W.active) ? W.split.ids.length : 1;
  if (!W.splitWant || have >= W.splitWant) { W.splitWant = 0; send(W, 'split-pick', null); return; }
  const used = new Set(W.split && W.split.ids.includes(W.active) ? W.split.ids : [W.active]);
  const tabs = W.order.filter(id => !used.has(id)).map(id => { const t = W.tabs.get(id); return { id, title: String(t.title || '').slice(0, 120), url: t.lazy || t.url, fav: favOf(t) }; });
  W.ui.webContents.focus();
  send(W, 'split-pick', { n: have + 1, of: W.splitWant, tabs });
}
function splitAdd(W, d) {
  if (!d || d.kind === 'cancel') { W.splitWant = 0; return; }
  let id = 0;
  if (d.kind === 'tab' && W.tabs.has(+d.id) && +d.id !== W.active) id = +d.id;
  else if (d.kind === 'home') id = newTab(W, homeUrl(), false, W.active).id;
  else if (d.kind === 'url') { const u = toUrl(String(d.v || '').slice(0, 2000)); if (!u) return; id = newTab(W, u, false, W.active).id; }
  if (!id) return;
  if (!W.splitWant) W.splitWant = Math.min(4, (W.split && W.split.ids.includes(W.active) ? W.split.ids.length : 1) + 1);
  splitWith(W, id);
  setTimeout(() => splitAsk(W), 60);
}
/* 주소창의 '페이지' 단추: 이 페이지에 하는 일을 한곳에 모았다 */
function pageMenu(W, pos) {
  const t = W.tabs.get(W.active); if (!t) return;
  const web = isWeb(t.url), r = t.tr || trNew(), hlN = web ? hlLive(t.url).length : 0, priv = W.incognito;
  Menu.buildFromTemplate([
    { label: t.readerOn ? '읽기 모드 끄기' : '읽기 모드', accelerator: 'F9', enabled: web || !!t.readerOn, click: () => toggleReader(W, t) },
    { label: r.state === 'done' || r.state === 'busy' ? '원문 보기 (번역 끄기)' : '한국어로 번역', enabled: web, click: () => trToggle(W, t) },
    { type: 'separator' },
    { label: inReadlist(t.url) ? '읽기 목록에서 빼기' : '읽기 목록에 넣기', enabled: web && !priv, click: () => rlToggle(W, t) },
    { label: hlN ? '형광펜 · 메모 (' + hlN + ')' : '형광펜 · 메모', enabled: web && !priv, click: () => send(W, 'hl-open') },
    { type: 'separator' },
    { label: '보내기', enabled: web, submenu: [
      { label: '휴대폰으로 (QR)', click: () => send(W, 'share-open', { tab: 'qr' }) },
      { label: 'Chat Space 로', enabled: !priv, click: () => send(W, 'share-open', { tab: 'space' }) },
      { label: 'Bang 메모로', enabled: !priv, click: () => send(W, 'share-open', { tab: 'bang' }) },
      { label: 'PersonChat 대화로', enabled: !priv, click: () => PCHAT.share(t.url) },
      { type: 'separator' },
      { label: '주소 복사', click: () => { clipboard.writeText(t.url); send(W, 'toast', '주소를 복사했어요.'); } },
    ] },
    captureMenu(W, t),
    { label: TG.host && TG.host.t === t ? '화면 공유 관리' : '이 탭 화면 공유', enabled: web && !priv && !TG.guest && (!TG.host || TG.host.t === t), click: () => (TG.host ? tgMenu(W, pos) : tgStart(W, t)) },
    { type: 'separator' },
    { label: '이 사이트를 앱으로 설치', enabled: web && !priv, click: () => appInstall(W, t) },
    { label: '웹 패널로 넣기', enabled: web && !priv, click: () => webPanelAdd(W, t) },
    { label: '사이트 정보 · 권한', enabled: web, click: () => send(W, 'site-open') },
    { type: 'separator' },
    { label: '요소 숨기기 (마우스로 고르기)', enabled: web, click: () => fdevPick(W, t) },
    { label: '이 사이트 모양 바꾸기', enabled: web, click: () => fdevFocusSite(t) },
    { label: '페이지 글자 직접 고치기', enabled: web, click: () => pageEdit(W, t) },
    { label: 'fDevelop 검사 도구 (반응형 · 접근성 · 디자인 · 성능)', accelerator: 'CmdOrCtrl+Shift+U', enabled: web, click: () => devkitOpen(W, t) },
    ...(((h) => fdevChain(h).some(x => DB.fdevLocal.siteCss[x]) || (DB.fdevLocal.hide[h] || []).length ? [{ label: '이 사이트에 내 CSS · 숨기기 적용', type: 'checkbox', checked: !DB.fdevLocal.offSites.includes(h), click: () => { const L = DB.fdevLocal; L.offSites = L.offSites.includes(h) ? L.offSites.filter(x => x !== h) : L.offSites.concat(h); saveDB(); fdevLocalApply(h); } }] : [])(fdevHostOf(t.url))),
    ...((DB.fdevLocal.hide[fdevHostOf(t.url)] || []).length ? [{ label: `이 사이트에서 숨긴 것 다시 보이기 (${DB.fdevLocal.hide[fdevHostOf(t.url)].length})`, click: () => { delete DB.fdevLocal.hide[fdevHostOf(t.url)]; saveDB(); fdevLocalApply(fdevHostOf(t.url)); send(W, 'toast', '숨긴 것을 모두 다시 보이게 했어요.'); } }] : []),
  ]).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || TOP) });
}
function splitMenu(W) {
  const n = W.split ? W.split.ids.length : 1, m = W.split ? W.split.mode : 'auto';
  return [
    { label: '2칸', type: 'radio', checked: n === 2, click: () => splitStart(W, 2) },
    { label: '3칸', type: 'radio', checked: n === 3, click: () => splitStart(W, 3) },
    { label: '4칸', type: 'radio', checked: n === 4, click: () => splitStart(W, 4) },
    { type: 'separator' },
    ...(n === 2 ? [{ label: '좌우로', type: 'radio', checked: m !== 'rows', click: () => splitMode(W, 'auto') }, { label: '위아래로', type: 'radio', checked: m === 'rows', click: () => splitMode(W, 'rows') }] : []),
    ...(n === 3 ? [{ label: '왼쪽 크게', type: 'radio', checked: m !== 'cols', click: () => splitMode(W, 'auto') }, { label: '세 줄로', type: 'radio', checked: m === 'cols', click: () => splitMode(W, 'cols') }] : []),
    ...(n > 1 ? [{ label: '칸 자리 돌리기', click: () => splitSwap(W) }, { label: '화면 분할 끝내기', click: () => endSplit(W) }] : []),
  ];
}
/* 여러 탭 고르기: '탭 여러 개 고르기'를 고르면 시작한다. 그 뒤로는 탭을 왼쪽 클릭하거나 (아직 안 고른 탭을) 오른쪽 클릭해서 더하고,
   고른 탭을 오른쪽 클릭하면 한꺼번에 닫기 · 그룹 · 탭 서랍 메뉴가 열린다. Ctrl+클릭으로도 시작할 수 있고, Esc 로 끝낸다. */
function selClear(W) { W.sel = new Set(); W.selMode = false; sendTabs(W); }
function selToggle(W, id) {
  if (!W.tabs.has(id)) return;
  if (!W.sel) W.sel = new Set();
  if (W.sel.has(id)) W.sel.delete(id); else W.sel.add(id);
  W.selMode = W.sel.size > 0; sendTabs(W);
}
function selStart(W, id) {
  W.sel = new Set(W.tabs.has(id) ? [id] : []); W.selMode = W.sel.size > 0;
  send(W, 'toast', '탭을 눌러서 더 고르고, 고른 탭을 오른쪽 클릭하면 한꺼번에 처리할 수 있어요. (끝내기: Esc)');
  sendTabs(W);
}
function selMenu(W, pos) {
  const ids = [...(W.sel || [])].filter(x => W.tabs.has(x)); if (!ids.length) return;
  const n = ids.length, webs = ids.filter(x => isWeb(W.tabs.get(x).lazy || W.tabs.get(x).url));
  const grouped = ids.filter(x => W.tabs.get(x).group);
  const free = ids.filter(x => !W.tabs.get(x).pinned);
  const after = fn => () => { fn(); selClear(W); };
  Menu.buildFromTemplate([
    { label: `고른 탭 ${n}개`, enabled: false },
    { type: 'separator' },
    { label: '새 그룹으로 묶기', enabled: free.length > 0, click: after(() => groupNew(W, free)) },
    ...(W.groups.size ? [{ label: '그룹에 추가', enabled: free.length > 0, submenu: [...W.groups.values()].map(g => ({ label: (g.name || '이름 없는 그룹') + ' · ' + ((GCOLORS.find(c => c.k === g.color) || {}).n || ''), click: after(() => free.forEach(x => groupAdd(W, x, g.id))) })) }] : []),
    { label: '그룹에서 빼기', enabled: grouped.length > 0, click: after(() => grouped.forEach(x => groupRemove(W, x))) },
    { label: '탭 서랍에 넣기', enabled: !W.incognito && webs.length > 0, click: after(() => toDrawer(W, webs)) },
    { type: 'separator' },
    { label: `고른 탭 ${n}개 닫기`, click: () => { const act = ids.includes(W.active); closeMany(W, ids); if (act && W.tabs.size && !W.tabs.has(W.active)) { const f = W.order[0]; if (f) activateTab(W, f); } selClear(W); } },
    { type: 'separator' },
    { label: '모든 탭 고르기', click: () => { W.sel = new Set(W.order); W.selMode = true; sendTabs(W); } },
    { label: '고르기 끝내기', accelerator: 'Esc', click: () => selClear(W) },
  ]).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || 40) });
}
ipcMain.on('finder:sel', (e, d) => {
  const W = winOf(e); if (!W || !d) return;
  const act = String(d.act || '');
  if (act === 'toggle') selToggle(W, +d.id);
  else if (act === 'clear') selClear(W);
  else if (act === 'menu') selMenu(W, { x: d.x, y: (+d.y || 0) + vtOff(W, e) });
});
const { tabShareText } = require('./tab-share-text');
function tabMenu(W, id, pos) {
  const t = W.tabs.get(id); if (!t) return;
  const i = W.order.indexOf(id), wc = t.view.webContents;
  const shareText = W.incognito ? '' : tabShareText(t);
  const right = W.order.slice(i + 1).filter(x => !W.tabs.get(x).pinned);
  const others = W.order.filter(x => x !== id && !W.tabs.get(x).pinned);
  Menu.buildFromTemplate([
    { label: '탭 여러 개 고르기', click: () => selStart(W, id) },
    { type: 'separator' },
    { label: '오른쪽에 새 탭', click: () => newTab(W, newTabUrl(), true, id) },
    { label: '새로고침', click: () => { if (t.lazy) activateTab(W, id); else wc.reload(); } },
    { label: '탭 복제', enabled: isWeb(t.lazy || t.url), click: () => duplicateTab(W, id) },
    { label: '제목과 링크 복사', enabled: !!shareText, click: async () => {
      if (!shareText || W.incognito || W.win.isDestroyed() || W.tabs.get(id) !== t || tabShareText(t) !== shareText) return;
      try { await clipboard.writeText(shareText); send(W, 'toast', '제목과 링크를 복사했어요.'); }
      catch { send(W, 'toast', '클립보드에 복사하지 못했어요.'); }
    } },
    ...(W.incognito ? [] : [PLUS.sendTabsMenu(W, W.order.slice(), '이 창의 탭 모두 다른 기기로')]),
    ...(t.pinned ? [] : [
      { label: '새 그룹에 추가', click: () => groupNew(W, [id]) },
      ...(W.groups.size && [...W.groups.keys()].some(g => g !== t.group) ? [{ label: '그룹에 추가', submenu: [...W.groups.values()].filter(g => g.id !== t.group).map(g => ({ label: (g.name || '이름 없는 그룹') + ' · ' + ((GCOLORS.find(c => c.k === g.color) || {}).n || ''), click: () => groupAdd(W, id, g.id) })) }] : []),
      ...(t.group ? [{ label: '그룹에서 빼기', click: () => groupRemove(W, id) }] : []),
    ]),
    { label: '탭 서랍에 넣기', enabled: !W.incognito && !t.pinned && isWeb(t.lazy || t.url), click: () => toDrawer(W, [id]) },
      { label: '탭 정리 (같은 사이트 묶기 · 오래 안 본 탭)', enabled: !W.incognito, click: () => TABKIT.tidy(W) },
    { label: '나중에 다시 열기', enabled: !W.incognito && isWeb(t.lazy || t.url), submenu: snoozeChoices().map(c => ({ label: c.label + '  (' + snoozeWhen(c.at) + ')', click: () => snoozeTab(W, id, c.at) })) },
    ...(DB.snoozed.length ? [{ label: '나중에 열 탭 (' + DB.snoozed.length + ')', submenu: snoozeList(W) }] : []),
    { label: '탭 잠재우기 (메모리 아끼기)', enabled: canSleep(W, t), click: () => { if (sleepTab(W, t)) sendTabs(W); } },
    { label: t.pinned ? '고정 해제' : '탭 고정', click: () => setPinned(W, id, !t.pinned) },
    ...(inSplit(W, id)
      ? [{ label: '분할 화면에서 빼기', click: () => splitRemove(W, id) }, { label: '화면 분할 끝내기', click: () => endSplit(W) }]
      : [{ label: inSplit(W, W.active) ? '분할 화면에 추가 (최대 4칸)' : '지금 탭과 화면 분할', enabled: id !== W.active && !(inSplit(W, W.active) && W.split.ids.length >= 4), click: () => splitWith(W, id) }]),
    { label: wc.isAudioMuted() ? '사이트 소리 켜기' : '사이트 소리 끄기', click: () => { wc.setAudioMuted(!wc.isAudioMuted()); sendTabs(W); } },
    { type: 'separator' },
    { label: '탭을 새 창으로 옮기기', enabled: W.order.length > 1, click: () => moveTabToNewWindow(W, id) },
    { label: '다른 스페이스에서 열기', enabled: !W.incognito && isWeb(t.lazy || t.url), submenu: spaceItems(null, t.lazy || t.url).filter(x => !x.label || !/스페이스 관리/.test(x.label)) },
    { label: '탭을 다른 창으로 옮기기', enabled: otherWindows(W).length > 0, submenu: otherWindows(W).map(X => ({ label: winTitle(X), click: () => moveTabToWindow(W, id, X) })) },
    { type: 'separator' },
    { label: TG.host && TG.host.t === t ? '화면 공유 관리' : '이 탭 화면 공유 시작', enabled: !W.incognito && isWeb(t.lazy || t.url) && !TG.guest && (!TG.host || TG.host.t === t), click: () => (TG.host ? tgMenu(W, pos) : tgStart(W, t)) },
    { label: '탭 닫기', accelerator: 'CmdOrCtrl+W', click: () => closeTab(W, id) },
    { label: '다른 탭 닫기', enabled: others.length > 0, click: () => { if (W.active !== id) activateTab(W, id); closeMany(W, others); } },
    { label: '오른쪽 탭 닫기', enabled: right.length > 0, click: () => { if (right.includes(W.active)) activateTab(W, id); closeMany(W, right); } },
    { type: 'separator' },
    { label: '닫은 탭 다시 열기', accelerator: 'CmdOrCtrl+Shift+T', enabled: W.closed.length > 0, click: () => reopenTab(W) },
  ]).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || 40) });
}

/* 탭 아이콘: 저장해 둔 사이트 아이콘(그림 그대로 저장한 것)을 먼저 쓴다.
   잠든 탭·복원한 탭처럼 아직 페이지를 안 연 탭이나, 아이콘을 늦게 알려 주는 사이트도 아이콘이 바로 보이게 */
function favOf(t) {
  const u = t.lazy || t.url;
  if (t.favicon && /^data:image\//.test(t.favicon)) return t.favicon;
  const c = DB.icons[iconHost(u)];
  if (c && c.d) return c.d;
  return t.favicon || '';
}
function tabState(t) {
  const wc = t.view.webContents;
  let canBack = false, canFwd = false, zoom = 1;
  try { canBack = wc.navigationHistory.canGoBack(); canFwd = wc.navigationHistory.canGoForward(); zoom = wc.getZoomFactor(); } catch (e) {}
  const sp = W_of(t) && W_of(t).split, si = sp ? sp.ids.indexOf(t.id) : -1;
  return { id: t.id, title: t.title, url: t.lazy || t.url, split: si >= 0 ? String(si + 1) : '', reader: !!t.readerOn, tr: (() => { const r = t.tr || trNew(); return { state: r.state, n: r.n, total: r.total, en: r.en, src: r.src || '', local: !!r.local, never: isWeb(t.url) && noTr(t.url), dl: TR.dl ? { got: TR.dl.got, total: TR.dl.total } : null }; })(), favicon: favOf(t), bookmarked: isBookmarked(t.lazy || t.url), pinned: !!t.pinned, hl: isWeb(t.url) ? hlLive(t.url).length : 0, rl: inReadlist(t.lazy || t.url), rec: !!t.rec, recN: t.rec ? t.rec.steps.length : 0, macro: t.macro || '', group: t.group || 0, media: !!t.media, playing: !!t.playing, sleeping: !!(t.sleeping && t.lazy), blocked: t.blocked || 0,
    shield: !adEngine ? 'none' : !DB.ad.on ? 'off' : adAllowed(t.lazy || t.url) ? 'allow' : 'on', loading: t.loading, canBack, canFwd, error: t.error || null, crashed: t.crashed, zoom, muted: wc.isAudioMuted(), audible: wc.isCurrentlyAudible() };
}
function W_of(t) { if (t && t.W && t.W.tabs.get(t.id) === t) return t.W; for (const W of wins.values()) if (W.tabs.get(t.id) === t) return W; return null; }
function sendTabs(W) {
  if (!W || !W.win || W.win.isDestroyed()) return;   // 창을 닫는 중에 늦게 온 탭 이벤트는 무시
  if (W.sel) { for (const x of [...W.sel]) if (!W.tabs.has(x)) W.sel.delete(x); if (!W.sel.size) W.selMode = false; }
  send(W, 'tabs', { tabs: W.order.map(id => tabState(W.tabs.get(id))), groups: [...W.groups.values()].map(g => ({ ...g })), active: W.active, sel: [...(W.sel || [])], selMode: !!W.selMode, incognito: W.incognito, side: !!(W.side && W.side.open), split: !!W.split, vt: !!DB.settings.vtabs, vtn: !!DB.settings.vtNarrow, space: (() => { const x = spaceOf(W.space); return x ? { name: x.name, color: x.color, focus: !!x.focus } : null; })(), spaceId: W.space || '', spaceCanAdd: DB.spaces.length < SPACE_MAX, spacePresets: DB.spaces.length ? [] : SPACE_PRESETS, spaces: W.incognito ? [] : [{ id: '', name: '기본', color: 'gray' }].concat(DB.spaces).map(x => ({ id: x.id, name: x.name, color: x.color, focus: !!x.focus, sep: !!x.sep, n: spaceTabCount(W, x.id) })), focus: focusOn() ? DB.focus.until : 0, dark: !!DB.settings.darkSites, trAuto: !!DB.settings.trAuto, trMode: DB.settings.trMode === 'local' ? 'local' : 'online', tg: TG.host ? { code: TG.host.code, n: [...TG.host.peers.values()].filter(p => p.ok).length, mine: TG.host.t.W === W, tab: TG.host.t.id, ctrl: [...TG.host.peers.values()].some(p => p.ok && p.mode === 'ctrl') } : null });
  if (!W.incognito) saveSession();
  const t = W.tabs.get(W.active);
  if (t) { const x = spaceOf(W.space); W.win.setTitle((t.title || 'Paticle Finder') + (W.incognito ? ' (시크릿)' : x ? ' (' + x.name + ')' : '') + ' - Paticle Finder'); }
}
function send(W, ch, data) {
  try { if (!W.ui.webContents.isDestroyed()) W.ui.webContents.send('finder:' + ch, data); } catch (e) {}
  if (W.vt && (ch === 'tabs' || ch === 'theme' || ch === 'group-rename')) { try { if (!W.vt.webContents.isDestroyed()) W.vt.webContents.send('finder:' + ch, data); } catch (e) {} }
}

/* 웹 페이지가 다른 프로그램을 여는 주소(mailto:, tel:, zoommtg: 같은 앱 실행 주소)는 물어보고 연다.
   - 공격에 쓰인 적 있는 위험한 Windows 주소(ms-msdt: 'Follina', search-ms:, ms-officecmd:, file: 등)는 묻지도 않고 막는다
   - 사이트가 확인 창을 계속 띄워 괴롭히지 못하게, 창마다 한 번에 하나만 묻고, '취소'한 주소는 잠시 다시 묻지 않는다 */
const EXT_BLOCK = /^(file|ms-msdt|search-ms|search|ms-officecmd|ms-word|ms-excel|ms-powerpoint|ms-visio|ms-access|ms-project|ms-publisher|ms-spd|ms-infopath|ms-cxh|ms-cxh-full|ms-appinstaller|ms-help|hcp|its|ms-its|mk|mhtml|res|shell|vbscript|javascript|jar|jnlp|ldap|ms-search|ms-rd|ms-msdt-|ms-diagnostics|ms-windows-store-launch|microsoft-edge|wscript|cscript|hta|scf|lnk|url):/i;
const extAsk = { open: new WeakSet(), muted: new Map() };
function openExternal(W, u) {
  u = String(u || '');
  let scheme = ''; try { scheme = new URL(u).protocol.toLowerCase(); } catch (e) { return; }
  if (!scheme || EXT_BLOCK.test(scheme)) { send(W, 'toast', '안전하지 않은 주소(' + scheme.replace(/:$/, '') + ')라서 열지 않았어요.'); return; }
  if (extAsk.open.has(W)) return;                                   // 이미 묻고 있으면 또 띄우지 않는다
  const key = scheme + (() => { try { return new URL(W.tabs.get(W.active).url).host; } catch (e) { return ''; } })();
  if ((extAsk.muted.get(key) || 0) > Date.now()) return;            // 방금 '취소'한 것은 30초 동안 다시 묻지 않는다
  extAsk.open.add(W);
  dialog.showMessageBox(W.win, { type: 'question', buttons: ['열기', '취소'], defaultId: 1, cancelId: 1, title: '외부 프로그램 열기', message: '이 주소를 컴퓨터의 다른 프로그램으로 열까요?', detail: u.slice(0, 300) })
    .then(r => { if (r.response === 0) shell.openExternal(u).catch(() => {}); else extAsk.muted.set(key, Date.now() + 30000); })
    .finally(() => extAsk.open.delete(W));
}

/* ---------------- 오른쪽 클릭 메뉴 ---------------- */
function contextMenu(W, t, p) {
  if (Date.now() - (t.gestureAt || 0) < 700) return;   // 마우스 제스처를 그은 오른쪽 클릭이면 메뉴를 띄우지 않는다
  const wc = t.view.webContents;
  const items = [];
  if (p.isEditable) items.push({ label: '실행 취소', enabled: p.editFlags.canUndo, click: () => wc.undo() }, { label: '잘라내기', enabled: p.editFlags.canCut, click: () => wc.cut() }, { label: '복사', enabled: p.editFlags.canCopy, click: () => wc.copy() }, { label: '붙여넣기', enabled: p.editFlags.canPaste, click: () => wc.paste() }, { label: '모두 선택', click: () => wc.selectAll() }, { type: 'separator' });
  else if (p.selectionText) items.push({ label: '복사', click: () => wc.copy() }, { type: 'separator' });
  if (p.linkURL && /^https?:/i.test(p.linkURL)) {
    items.push({ label: '새 탭에서 링크 열기', click: () => newTab(W, p.linkURL, false, t.id) },
      { label: '링크 주소 복사', click: () => clipboard.writeText(p.linkURL) });
    if (!W.incognito) items.push({ label: '다른 스페이스에서 링크 열기', submenu: spaceItems(null, p.linkURL).filter(x => !x.label || !/스페이스 관리|새 스페이스/.test(x.label)).filter((x, i, a) => !(x.type === 'separator' && i === a.length - 1)) });
    items.push({ type: 'separator' });
  }
  if (p.selectionText && p.selectionText.trim() && isWeb(t.url) && !W.incognito) items.push({
    label: '글자 강조',
    submenu: [
      { label: '강조만 하기', submenu: Object.entries(HL_COLORS).map(([k, n]) => ({ label: n, click: () => hlAdd(W, t, k, '') })) },
      { label: '강조하고 메모 남기기', click: () => { W.ui.webContents.focus(); send(W, 'hl-note', { quote: p.selectionText.slice(0, 200) }); } }
    ]
  });
  TABKIT.clipMenu(W, t, p, items);
  try { BOOST.ctxItems(W, t, p, items); } catch (e) {}
  if (p.selectionText && p.selectionText.trim() && !W.incognito) items.push(PLUS.sendTextMenu(W, p.selectionText));
  if (p.selectionText && p.selectionText.trim()) items.push({ label: '선택한 글 읽어 주기', click: () => readAloud(W, t) }, { type: 'separator' });
  if (p.linkURL && /^https?:/i.test(p.linkURL) && !W.incognito) items.push({ label: '링크를 읽기 목록에 넣기', click: () => { if (!inReadlist(p.linkURL)) { DB.readlist.unshift({ url: p.linkURL, title: p.linkText || p.linkURL, ts: Date.now(), added: Date.now(), read: false }); saveDB(); syncSoon(); } send(W, 'toast', '읽기 목록에 넣었어요.'); } });
  if (p.linkURL && /^https?:/i.test(p.linkURL) && !W.incognito) items.push({ ...PLUS.sendMenu(W, p.linkURL, p.linkText || p.linkURL), label: '링크를 다른 기기로 보내기' });
  if (!p.isEditable && isWeb(t.url) && !W.incognito) items.push(PLUS.sendMenu(W, t.url, t.title), { label: '이 페이지 AI 요약 (리노드)', click: () => PLUS.summarize(W, t) });
  if (!p.isEditable && isWeb(t.url) && !W.incognito) items.push({ label: '이 페이지를 읽기 목록에 넣기 / 빼기', click: () => rlToggle(W, t) }, {
    label: '사이트 변경시 알려주기',
    submenu: [
      { label: '선택한 부분', click: () => watchAdd(W, t, p.x, p.y) },
      { label: '페이지 전체', click: () => watchAdd(W, t) }
    ]
  }, { type: 'separator' });
  if (p.mediaType === 'video' || p.mediaType === 'audio') {
    items.push({ label: '재생 / 멈춤', click: () => mediaAct(W, t.id, 'toggle') });
    if (p.mediaType === 'video') items.push({ label: '화면 속 화면 (작은 창으로)', click: () => mediaAct(W, t.id, 'pip') });
    items.push({ label: '재생 속도', submenu: RATES.map(r => ({ label: r + '배', click: () => mediaAct(W, t.id, 'rate', r) })) }, { type: 'separator' });
  }
  if (p.hasImageContents && p.srcURL && /^https?:/i.test(p.srcURL)) {
    items.push({ label: '새 탭에서 이미지 열기', click: () => newTab(W, p.srcURL, false, t.id) },
      { label: '이미지 저장', click: () => wc.downloadURL(p.srcURL) },
      { label: '이미지 주소 복사', click: () => clipboard.writeText(p.srcURL) }, { type: 'separator' });
  }
  if (!p.isEditable && p.selectionText) {
    const q = p.selectionText.trim().slice(0, 200);
    items.push({ label: `${(ENGINES[DB.settings.search] || ENGINES.paticle).name}에서 "${q.length > 20 ? q.slice(0, 20) + '…' : q}" 검색`, click: () => newTab(W, SEARCH(q), true, t.id) }, { type: 'separator' });
  }
  if (isWeb(t.url) || t.readerOn) items.push({ label: t.readerOn ? '읽기 모드 끄기' : '읽기 모드로 보기', click: () => toggleReader(W, t) }, { type: 'separator' });
  if (DB.settings.darkSites && isWeb(t.url)) items.push({ label: noDark(t.url) ? '이 사이트도 어둡게 하기' : '이 사이트는 어둡게 하지 않기', click: () => darkSiteToggle(t) }, { type: 'separator' });
  if (isWeb(t.url) && !p.isEditable) items.push({ label: t.tr && (t.tr.state === 'done' || t.tr.state === 'busy') ? '원문 보기 (번역 끄기)' : '한국어로 번역', click: () => trToggle(W, t) }, { type: 'separator' });
  items.push(
    { label: '뒤로', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
    { label: '앞으로', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
    { label: '새로고침', click: () => wc.reload() },
    { type: 'separator' },
    { label: '페이지 주소 복사', click: () => clipboard.writeText(wc.getURL()) },
    { label: '다른 이름으로 페이지 저장', click: () => savePage(W, t) },
    { label: '인쇄', click: () => wc.print() },
    captureMenu(W, t),
    { type: 'separator' },
    { label: '검사 (개발자 도구)', click: () => wc.inspectElement(p.x, p.y) },
  );
  Menu.buildFromTemplate(items).popup({ window: W.win });
}

function savePage(W, t) {
  const wc = t.view.webContents;
  const name = (t.title || 'page').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) + '.html';
  dialog.showSaveDialog(W.win, { defaultPath: path.join(app.getPath('downloads'), name), filters: [{ name: '웹 페이지', extensions: ['html'] }] })
    .then(r => { if (!r.canceled && r.filePath) wc.savePage(r.filePath, 'HTMLComplete').catch(() => {}); });
}

/* ---------------- 단축키 ---------------- */
function onKey(W, e, input, t) {
  if (input.type !== 'keyDown') return;
  const c = input.control || input.meta, k = String(input.key || '').toLowerCase();
  const cur = W.tabs.get(W.active);
  const wc = cur && cur.view.webContents;
  let hit = true;
  if (c && !input.shift && !input.alt && k === 'k') openPalette(W, 'all');
  else if (c && input.alt && !input.shift && /^[1-9]$/.test(k)) { if (!W.incognito) { const all = [''].concat(DB.spaces.map(x => x.id)), id = all[+k - 1]; if (id !== undefined) spaceSwitch(W, id); } }
  else if (input.alt && !c && k === 'p') { if (cur) mediaAct(W, cur.id, 'pip'); }
  else if (input.alt && !c && k === 'r') readAloud(W, cur);
  else if (input.alt && !c && (k === '.' || k === '>')) rateStep(W, cur, 1);
  else if (input.alt && !c && (k === ',' || k === '<')) rateStep(W, cur, -1);
  else if (c && input.shift && k === 'a') openPalette(W, 'tabs');
  else if (c && input.shift && k === 'm') PCHAT.open();
  else if (c && input.shift && k === 'u') devkitOpen(W, cur);
  else if (c && !input.shift && k === 't') newTab(W, newTabUrl(), true);
  else if (c && input.shift && k === 't') reopenTab(W);
  else if (c && !input.shift && k === 'd') { if (cur) toggleBookmark(W, cur); }
  else if (c && input.shift && k === 'n') SECRET.open(W, { url: NEWTAB });
  else if (c && !input.shift && k === 'n') createWindow({ url: newTabUrl() });
  else if (c && k === 'w') { if (cur) closeTab(W, cur.id); }
  else if (c && !input.shift && k === 'j') send(W, 'dl-open');
  else if (c && !input.shift && k === 'h') openInternal(W, 'library', 'history');
  else if (c && input.shift && k === 'o') openInternal(W, 'library', 'bookmarks');
  else if (c && k === ',') openInternal(W, 'settings');
  else if (input.shift && !c && k === 'escape') openInternal(W, 'tasks');
  else if (k === 'f9') { if (cur) toggleReader(W, cur); }
  else if (c && input.shift && k === 'b') { if (W.side && W.side.open) closeSide(W); else openSide(W, 'home'); }
  else if (!t && c && !input.alt && ['c', 'x', 'v', 'a', 'z', 'y'].includes(k)) {   // 겉 화면(주소창): 복사·붙여넣기를 직접 처리
    const u = W.ui.webContents;
    if (k === 'c') u.copy(); else if (k === 'x') u.cut(); else if (k === 'v') u.paste(); else if (k === 'a') u.selectAll(); else if (k === 'z') (input.shift ? u.redo() : u.undo()); else u.redo();
  }
  else if ((c && k === 'l') || (input.alt && k === 'd') || k === 'f6') { send(W, 'focus-address'); W.ui.webContents.focus(); }
  else if ((c && k === 'r') || k === 'f5') { if (cur && (cur.error || cur.crashed)) loadUrl(cur, cur.url); else if (wc) (input.shift ? wc.reloadIgnoringCache() : wc.reload()); }   // 0.7.4: 오류 화면에서 F5 는 원래 주소로 다시 시도
  else if (input.alt && k === 'arrowleft') { if (wc && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
  else if (input.alt && k === 'arrowright') { if (wc && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }
  else if (input.alt && k === 'home') { if (cur) loadUrl(cur, homeUrl()); }
  else if (c && k === 'tab') { const i = W.order.indexOf(W.active), n = W.order.length; activateTab(W, W.order[(i + (input.shift ? n - 1 : 1)) % n]); }
  else if (c && /^[1-9]$/.test(k)) { const i = k === '9' ? W.order.length - 1 : +k - 1; if (W.order[i]) activateTab(W, W.order[i]); }
  else if (c && (k === '=' || k === '+')) { if (cur) zoomBy(W, cur, 0.1); }
  else if (c && k === '-') { if (cur) zoomBy(W, cur, -0.1); }
  else if (c && k === '0') { if (cur) zoomBy(W, cur, 0); }
  else if (c && k === 'f') { send(W, 'find-open'); W.ui.webContents.focus(); }
  else if (k === 'f12' || (c && input.shift && k === 'i')) { if (wc) wc.toggleDevTools(); }
  else if (c && k === 'p') { if (wc) wc.print(); }
  else if (c && input.shift && k === 's') { const T = W.tabs.get(W.active); if (T) capturePageTo(W, T, 'view', 'save'); }
  else if (c && input.shift && k === 'e') { const T = W.tabs.get(W.active); if (T) capturePageTo(W, T, 'view', 'edit'); }
  else if (c && k === 's') { if (cur) savePage(W, cur); }
  else if (k === 'escape' && t && t.loading) { wc.stop(); }
  else hit = false;
  if (hit) e.preventDefault();
}

function reopenTab(W) {
  const c = W.closed.pop();
  if (!c) { send(W, 'toast', '다시 열 탭이 없어요.'); return; }
  const t = newTab(W, c.url, true);
  moveTab(W, t.id, c.at);
}
function toggleBookmark(W, t) {
  if (W.incognito) { send(W, 'toast', '시크릿 창에서는 북마크를 저장하지 않아요.'); return; }
  if (!isWeb(t.url)) return;
  const i = DB.bookmarks.findIndex(b => b.url === t.url);
  if (i >= 0) { DB.bookmarks.splice(i, 1); bmTomb(t.url); send(W, 'toast', '북마크에서 뺐어요.'); }
  else { DB.bookmarks.unshift({ url: t.url, title: t.title || t.url, ts: Date.now() }); DB.bmDel = DB.bmDel.filter(x => x.url !== t.url); send(W, 'toast', '북마크에 추가했어요. (메뉴 → 북마크)'); }
  saveDB(); syncSoon();
  for (const X of wins.values()) sendTabs(X);
}
/* ---------------- 화면 속 화면 · 미디어 제어 · 재생 속도 ----------------
   페이지 안의 영상·소리(video/audio)를 페이지 스크립트와 분리된 곳에서 다룬다. 다른 사이트 틀(iframe) 안의 영상은 닿지 않는다. */
const MEDIA_JS = {
  state: `(()=>{const m=[...document.querySelectorAll('video,audio')].filter(x=>x.duration>0||!x.paused);const v=m.sort((a,b)=>(b.offsetWidth*b.offsetHeight)-(a.offsetWidth*a.offsetHeight))[0];if(!v)return null;return{paused:v.paused,rate:v.playbackRate,video:v.tagName==='VIDEO',pip:!!document.pictureInPictureElement,t:Math.round(v.currentTime),d:isFinite(v.duration)?Math.round(v.duration):0};})()`,
  toggle: `(()=>{const m=[...document.querySelectorAll('video,audio')].filter(x=>x.duration>0||!x.paused);const v=m.find(x=>!x.paused)||m.sort((a,b)=>(b.offsetWidth*b.offsetHeight)-(a.offsetWidth*a.offsetHeight))[0];if(!v)return false;if(v.paused)v.play();else v.pause();return true;})()`,
  pip: `(async()=>{if(document.pictureInPictureElement){await document.exitPictureInPicture();return 'off';}const v=[...document.querySelectorAll('video')].filter(x=>x.readyState>0&&!x.disablePictureInPicture).sort((a,b)=>(b.offsetWidth*b.offsetHeight)-(a.offsetWidth*a.offsetHeight))[0];if(!v)return 'none';await v.requestPictureInPicture();return 'on';})()`,
  rate: r => `(()=>{const m=[...document.querySelectorAll('video,audio')];m.forEach(x=>{x.playbackRate=${r};x.defaultPlaybackRate=${r};});return m.length;})()`,
  seek: s => `(()=>{const m=[...document.querySelectorAll('video,audio')].filter(x=>x.duration>0);const v=m.find(x=>!x.paused)||m[0];if(!v)return false;v.currentTime=Math.max(0,Math.min(v.duration||1e9,v.currentTime+(${s})));return true;})()`,
};
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3];
const runMedia = (t, code, gesture) => t && !t.lazy ? t.view.webContents.executeJavaScriptInIsolatedWorld(1002, [{ code }], !!gesture).catch(() => null) : Promise.resolve(null);
async function mediaList(W) {
  const out = [];
  for (const id of W.order) {
    const t = W.tabs.get(id); if (!t || t.lazy || !(t.media || t.view.webContents.isCurrentlyAudible())) continue;
    const st = await runMedia(t, MEDIA_JS.state);
    out.push({ id, title: t.title || t.url, fav: t.favicon || '', muted: t.view.webContents.isAudioMuted(), audible: t.view.webContents.isCurrentlyAudible(), st });
  }
  return out;
}
async function mediaAct(W, id, act, v) {
  const t = W.tabs.get(+id); if (!t) return;
  if (act === 'toggle') await runMedia(t, MEDIA_JS.toggle, true);
  else if (act === 'pip') { const r = await runMedia(t, MEDIA_JS.pip, true); if (r === 'none') send(W, 'toast', '이 탭에서 작은 화면으로 띄울 영상을 찾지 못했어요. (다른 사이트 영상을 넣은 페이지는 영상 쪽에서 직접 눌러 주세요)'); }
  else if (act === 'rate') { const r = RATES.includes(+v) ? +v : 1; const n = await runMedia(t, MEDIA_JS.rate(r)); if (n) send(W, 'toast', `재생 속도 ${r}배`); else send(W, 'toast', '속도를 바꿀 영상·소리를 찾지 못했어요.'); }
  else if (act === 'seek') await runMedia(t, MEDIA_JS.seek(+v || 0), true);
  else if (act === 'mute') { const wc = t.view.webContents; wc.setAudioMuted(!wc.isAudioMuted()); }
  else if (act === 'go') activateTab(W, t.id);
  setTimeout(() => sendTabs(W), 150);
}
async function rateStep(W, t, dir) {
  if (!t) return; const st = await runMedia(t, MEDIA_JS.state); if (!st) { send(W, 'toast', '이 탭에 재생 중인 영상이 없어요.'); return; }
  const i = RATES.indexOf(RATES.reduce((p, c) => Math.abs(c - st.rate) < Math.abs(p - st.rate) ? c : p, 1));
  mediaAct(W, t.id, 'rate', RATES[Math.max(0, Math.min(RATES.length - 1, i + dir))]);
}
ipcMain.handle('finder:media', e => { const W = winOf(e); return W ? TABKIT.mediaAll(W) : []; });   // 0.7: 모든 창의 영상 · 소리
ipcMain.on('finder:media-act', (e, d) => { const W = winOf(e); if (W && d) TABKIT.mediaDo(W, d); });

/* ---------------- 휴대폰으로 보내기 (QR 코드) ----------------
   지금 페이지 주소를 QR 코드로 보여 준다. 그림은 이 PC 에서 만들고 어디에도 보내지 않는다. */
let QR = null;
async function qrFor(W) {
  const t = W.tabs.get(W.active); const u = t && (t.lazy || t.url);
  if (!t || !isWeb(u) || String(u).startsWith(ERR_PREFIX)) return { ok: false, msg: '웹 페이지에서만 보낼 수 있어요.' };
  if (u.length > 1800) return { ok: false, msg: '주소가 너무 길어서 QR 코드로 만들 수 없어요.' };
  try { QR = QR || require('qrcode'); } catch (e) { return { ok: false, msg: 'QR 코드를 만들 수 없어요.' }; }
  const svg = await QR.toString(u, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } });
  return { ok: true, url: u, title: t.title || '', img: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') };
}
ipcMain.handle('finder:qr', e => { const W = winOf(e); return W ? qrFor(W) : { ok: false }; });
ipcMain.on('finder:mc-stop', (e, discard) => { const W = winOf(e), t = W && W.tabs.get(W.active); if (t) recStop(W, t, !!discard); });
ipcMain.on('finder:copy-url', e => { const W = winOf(e), t = W && W.tabs.get(W.active); if (t && isWeb(t.lazy || t.url)) { clipboard.writeText(t.lazy || t.url); send(W, 'toast', '주소를 복사했어요.'); } });

/* ---------------- 탭 미리보기 ----------------
   보던 탭에서 다른 탭으로 넘어갈 때 그 화면을 작게 찍어 둔다 (메모리에만, 저장하지 않음). 탭에 마우스를 올리면 보여 준다. */
/* 0.8: 찍은 미리보기는 파일로도 남겨서, 다시 켠 뒤 아직 안 연 탭(쉬는 탭)도 미리보기가 보이게 한다 (시크릿 창 제외, 200장까지) */
const THUMB_DIR = () => path.join(app.getPath('userData'), 'thumbs');
const thumbFile = u => path.join(THUMB_DIR(), require('crypto').createHash('sha1').update(String(u)).digest('hex').slice(0, 20) + '.jpg');
function thumbSave(t) {
  const u = t.lazy || t.url; if (!t.thumb || !isWeb(u) || (t.W && t.W.incognito)) return;
  fs.promises.mkdir(THUMB_DIR(), { recursive: true }).then(() => fs.promises.writeFile(thumbFile(u), t.thumb)).then(() => {
    if (++thumbSave.n % 20) return;
    fs.promises.readdir(THUMB_DIR()).then(L => { if (L.length <= 250) return; const st = L.map(f => { try { return [f, fs.statSync(path.join(THUMB_DIR(), f)).mtimeMs]; } catch (e) { return [f, 0]; } }).sort((a, b) => a[1] - b[1]); for (const [f] of st.slice(0, L.length - 200)) fs.promises.unlink(path.join(THUMB_DIR(), f)).catch(() => {}); }).catch(() => {});
  }).catch(() => {});
}
thumbSave.n = 0;
function thumbLoad(t) { if (t.thumb) return; try { const f = thumbFile(t.lazy || t.url); if (fs.existsSync(f)) t.thumb = fs.readFileSync(f); } catch (e) {} }
function snapThumb(t) {
  if (!t || t.lazy || t.loading || !t.view) return;
  try { t.view.webContents.capturePage().then(img => { if (!img || img.isEmpty()) return; const s = img.getSize(); t.thumb = img.resize({ width: 320, height: Math.max(1, Math.round(320 * s.height / Math.max(1, s.width))), quality: 'good' }).toJPEG(72); t.thumbAt = Date.now(); thumbSave(t); }).catch(() => {}); } catch (e) {}
}
function memOf(wc) {
  try { const pid = wc.getOSProcessId(); const m = app.getAppMetrics().find(x => x.pid === pid); return m && m.memory ? Math.round((m.memory.privateBytes || m.memory.workingSetSize || 0) / 1024) : 0; } catch (e) { return 0; }
}
ipcMain.handle('finder:preview', (e, id) => {
  const W = winOf(e); const t = W && W.tabs.get(+id); if (!t) return null;
  const u = t.lazy || t.url;
  if (!t.thumb && !W.incognito) thumbLoad(t);
  return { id: t.id, title: t.title || u, url: u, sleeping: !!(t.sleeping && t.lazy), mem: t.lazy ? 0 : memOf(t.view.webContents),
    img: t.id === W.active || !t.thumb ? '' : 'data:image/jpeg;base64,' + t.thumb.toString('base64') };
});

/* ---------------- 마우스 제스처 ----------------
   오른쪽 단추를 누른 채 긋기: ← 뒤로, → 앞으로, ↑ 새 탭, ↓ 아래쪽 탭 메뉴 없음, ↑↓ 새로고침, ↓→ 탭 닫기, ←↑ 닫은 탭 다시 열기.
   웹 페이지 preload 가 방향만 알려 준다. 긋고 나면 그 오른쪽 클릭 메뉴는 띄우지 않는다. */
const GESTURES = { L: ['뒤로', (W, t) => { const wc = t.view.webContents; if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }],
  R: ['앞으로', (W, t) => { const wc = t.view.webContents; if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }],
  U: ['새 탭', W => newTab(W, newTabUrl(), true)],
  UD: ['새로고침', (W, t) => t.view.webContents.reload()],
  DR: ['탭 닫기', (W, t) => closeTab(W, t.id)],
  LU: ['닫은 탭 다시 열기', W => reopenTab(W)],
  D: ['아래 끝으로', (W, t) => t.view.webContents.executeJavaScriptInIsolatedWorld(1003, [{ code: 'window.scrollTo({top:document.documentElement.scrollHeight,behavior:"smooth"})' }]).catch(() => {})],
  DU: ['맨 위로', (W, t) => t.view.webContents.executeJavaScriptInIsolatedWorld(1003, [{ code: 'window.scrollTo({top:0,behavior:"smooth"})' }]).catch(() => {})],
};
ipcMain.handle('gs:on', () => !!DB.settings.gestures);
ipcMain.on('gs:do', (e, g) => {
  if (!DB.settings.gestures) return;
  const T = tabByWc(e.sender); if (!T || e.senderFrame !== e.sender.mainFrame) return;
  T.t.gestureAt = Date.now();
  const G = GESTURES[String(g || '')]; if (!G) return;
  send(T.W, 'toast', '제스처: ' + G[0]);
  try { G[1](T.W, T.t); } catch (x) {}
});

/* ---------------- 중복 탭 정리 · 탭 서랍 ----------------
   탭 서랍: 당장 안 보는 탭을 닫아 두고 목록으로 보관한다 (이 PC에만). 새 탭 화면·명령 팔레트에서 다시 연다.
   설정에서 며칠 동안 안 본 탭을 자동으로 서랍에 넣게 할 수 있다 (고정 탭·소리 나는 탭은 제외). */
function closeDuplicates(W) {
  const seen = new Map(), dup = [];
  for (const id of W.order) { const t = W.tabs.get(id), u = (t.lazy || t.url || '').replace(/#.*$/, ''); if (!isWeb(u)) continue; if (seen.has(u)) dup.push(id === W.active ? seen.get(u) : id); else seen.set(u, id); }
  const ids = [...new Set(dup)].filter(x => W.tabs.has(x));
  closeMany(W, ids);
  send(W, 'toast', ids.length ? `같은 주소 탭 ${ids.length}개를 닫았어요.` : '같은 주소로 열린 탭이 없어요.');
}
/* 0.7.4: 나중에 다시 열기. 탭을 닫아 두었다가 정한 때에 다시 연다 (안드로이드 Finder 와 같은 기능) */
function snoozeChoices(now = new Date()) {
  const at = (d, h) => { const x = new Date(now); x.setDate(x.getDate() + d); x.setHours(h, 0, 0, 0); return x.getTime(); };
  const evening = now.getHours() < 18 ? at(0, 18) : at(1, 18);
  const nextMon = (() => { const x = new Date(now); let add = ((8 - x.getDay()) % 7) || 7; if (add < 2) add += 7; x.setDate(x.getDate() + add); x.setHours(9, 0, 0, 0); return x.getTime(); })();
  return [
    { label: '1시간 뒤', at: now.getTime() + 3600000 },
    { label: now.getHours() < 18 ? '오늘 저녁' : '내일 저녁', at: evening },
    { label: '내일 아침', at: at(1, 9) },
    { label: '다음 주 월요일', at: nextMon },
  ];
}
function snoozeWhen(ms) {
  const d = new Date(ms), n = new Date();
  const hm = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(n).setHours(0, 0, 0, 0)) / 86400000);
  return (days === 0 ? '오늘 ' : days === 1 ? '내일 ' : (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ') + hm;
}
function snoozeTab(W, id, at) {
  const t = W.tabs.get(id); if (!t || W.incognito) return;
  const u = t.lazy || t.url; if (!isWeb(u)) return;
  DB.snoozed = DB.snoozed.filter(x => x.url !== u);
  DB.snoozed.push({ url: u, title: (t.title || u).slice(0, 200), at, space: W.space || '', ts: Date.now() });
  DB.snoozed.sort((a, b) => a.at - b.at); DB.snoozed = DB.snoozed.slice(0, 300); saveDB();
  closeTab(W, id);
  send(W, 'toast', snoozeWhen(at) + '에 다시 열어 드릴게요.');
}
function snoozeList(W) {
  return DB.snoozed.slice(0, 20).map(x => ({ label: (x.title || x.url).slice(0, 40) + '  ·  ' + snoozeWhen(x.at), submenu: [
    { label: '지금 열기', click: () => { DB.snoozed = DB.snoozed.filter(y => y !== x); saveDB(); newTab(W, x.url, true); } },
    { label: '취소', click: () => { DB.snoozed = DB.snoozed.filter(y => y !== x); saveDB(); } },
  ] }));
}
function snoozeWake() {
  const now = Date.now(), due = DB.snoozed.filter(x => x.at <= now); if (!due.length) return;
  const all = [...wins.values()].filter(W => !W.incognito && !W.win.isDestroyed()); if (!all.length) return;
  DB.snoozed = DB.snoozed.filter(x => x.at > now); saveDB();
  for (const x of due.slice(0, 20)) {
    const W = all.find(X => (X.space || '') === x.space) || all[0];
    try { newTab(W, x.url, false); send(W, 'toast', '다시 열었어요: ' + (x.title || x.url).slice(0, 60)); } catch (e) { errLog('snooze', e); }
  }
}
setInterval(snoozeWake, 60000);

function toDrawer(W, ids, why) {
  if (W.incognito) { send(W, 'toast', '시크릿 창의 탭은 서랍에 넣지 않아요.'); return 0; }
  let n = 0; const now = Date.now();
  for (const id of ids) {
    const t = W.tabs.get(id); if (!t || t.pinned) continue; const u = t.lazy || t.url; if (!isWeb(u)) continue;
    const g = t.group && W.groups.get(t.group);
    DB.drawer = DB.drawer.filter(x => x.url !== u); DB.drawer.unshift({ url: u, title: t.title || u, ts: now, group: g ? (g.name || '') : '', why: why || '' }); n++;
  }
  DB.drawer = DB.drawer.slice(0, 500); saveDB();
  const close = ids.filter(id => W.tabs.has(id) && !W.tabs.get(id).pinned && isWeb(W.tabs.get(id).lazy || W.tabs.get(id).url));
  if (close.length >= W.order.length) newTab(W, newTabUrl(), true);
  closeMany(W, close);
  return n;
}
setInterval(() => {
  const days = DB.settings.drawerDays; if (!days) return;
  const limit = Date.now() - days * 864e5;
  for (const W of wins.values()) {
    if (W.incognito) continue;
    const old = W.order.filter(id => { const t = W.tabs.get(id); return t && !t.pinned && id !== W.active && (t.seen || 0) < limit && !(t.view && t.view.webContents.isCurrentlyAudible()); });
    if (old.length) { const n = toDrawer(W, old, 'auto'); if (n) send(W, 'toast', `${days}일 동안 안 본 탭 ${n}개를 탭 서랍에 넣었어요.`); }
  }
}, 10 * 60000);
/* ---- 0.6 Aurora: 보관함 (북마크 · 읽기 목록 · 형광펜 · 방문 기록 · 다운로드를 한 화면에서) ---- */
intHandle('lib-readlist', () => DB.readlist.slice(0, 500).map(x => ({ url: x.url, title: x.title || x.url, read: !!x.read, ts: x.added || x.ts || 0 })));
intHandle('lib-hl', () => Object.entries(DB.hl).map(([url, list]) => {
  const L = (list || []).filter(h => h && !h.del); if (!L.length || !isWeb(url)) return null;
  return { url, title: (L.find(h => h.title) || {}).title || url, ts: Math.max(...L.map(h => h.ts || 0)), items: L.map(h => ({ id: h.id, quote: h.quote, note: h.note || '', color: h.color })) };
}).filter(Boolean).sort((a, b) => b.ts - a.ts).slice(0, 500));
intHandle('lib-hl-del', (T, url, id) => {
  const list = DB.hl[hlKey(String(url))]; const h = list && list.find(x => x.id === id); if (!h) return false;
  h.del = true; h.quote = String(h.quote || '').slice(0, 40); h.note = ''; h.ts = Date.now(); saveDB(); syncSoon();
  for (const W of wins.values()) for (const t of W.tabs.values()) if (hlKey(t.url) === hlKey(String(url))) { hlPush(t); sendTabs(W); }
  return true;
});
intHandle('lib-dl', () => DB.downloads.filter(d => !d.incog).slice(0, 300).map(d => ({ id: d.id, name: d.name, url: d.url, state: d.state, total: d.total, received: d.received, ts: d.ts, exists: !!(d.path && fs.existsSync(d.path)) })));
intHandle('lib-dl-act', (T, id, act) => {
  if (!['open', 'show', 'retry', 'remove'].includes(act)) return false;
  if (act === 'remove') { DB.downloads = DB.downloads.filter(d => d.id !== +id || d.state === 'progressing'); dlSave(); dlBroadcast(); return true; }
  const W = T.W || [...wins.values()].find(X => !X.incognito); if (W) { dlAction(W, +id, act); dlSave(); dlBroadcast(); }
  return true;
});
intHandle('drawer', () => DB.drawer.slice(0, 200));
intHandle('drawer-open', (T, url) => { const i = DB.drawer.findIndex(x => x.url === url); if (i < 0 || !isWeb(url)) return false; DB.drawer.splice(i, 1); saveDB(); if (T.W) newTab(T.W, url, true); return true; });
intHandle('drawer-remove', (T, url) => { DB.drawer = DB.drawer.filter(x => x.url !== url); saveDB(); return true; });
intHandle('drawer-clear', () => { DB.drawer = []; saveDB(); return true; });

/* ---------------- 글 읽어 주기 ----------------
   Windows 에 들어 있는 음성(Web Speech, 서버 없음)으로 고른 글이나 본문을 읽는다. 한 번 더 누르면 멈춘다. */
const TTS_JS = `(()=>{const S=window.speechSynthesis;if(!S)return 'nosupport';if(S.speaking||S.pending){S.cancel();return 'stop';}
let txt=String(getSelection()||'').trim();
if(!txt){const a=document.querySelector('article')||document.querySelector('main')||document.querySelector('[role=main]')||document.body;txt=a?a.innerText:'';}
txt=txt.replace(/\\s+/g,' ').trim().slice(0,30000);if(!txt)return 'none';
const lang=(document.documentElement.lang||'ko-KR');const vs=S.getVoices();
const v=vs.find(x=>x.lang&&x.lang.toLowerCase().startsWith(lang.slice(0,2).toLowerCase()))||vs.find(x=>/^ko/i.test(x.lang))||null;
const parts=txt.match(/[^.!?。\\n]{1,240}[.!?。]?/g)||[txt];
parts.forEach(p=>{const u=new SpeechSynthesisUtterance(p);if(v)u.voice=v;u.lang=v?v.lang:lang;u.rate=1;S.speak(u);});return 'start';})()`;
async function readAloud(W, t) {
  if (!t || t.lazy) return;
  const r = await t.view.webContents.executeJavaScriptInIsolatedWorld(1004, [{ code: TTS_JS }], true).catch(() => 'err');
  send(W, 'toast', r === 'start' ? '읽어 주는 중이에요. 다시 누르면 멈춰요.' : r === 'stop' ? '읽기를 멈췄어요.' : r === 'none' ? '읽을 글이 없어요.' : '이 페이지는 읽어 줄 수 없어요.');
}

/* ================= 도구함: 페이지 감시 · 동작 기록·재생 · 저장한 세션 ================= */
// 페이지 안의 한 부분을 다시 찾을 수 있는 CSS 선택자를 만든다 (격리된 세계에서 실행)
const SEL_FN = `function __fsel(el){if(!el||el.nodeType!==1)return '';if(el.id&&/^[A-Za-z][\\w-]{0,60}$/.test(el.id)&&document.querySelectorAll('#'+el.id).length===1)return '#'+el.id;const parts=[];let n=el;while(n&&n.nodeType===1&&n!==document.documentElement){if(n.id&&/^[A-Za-z][\\w-]{0,60}$/.test(n.id)&&document.querySelectorAll('#'+n.id).length===1){parts.unshift('#'+n.id);break;}let i=1,s=n;while((s=s.previousElementSibling))if(s.tagName===n.tagName)i++;parts.unshift(n.tagName.toLowerCase()+':nth-of-type('+i+')');n=n.parentElement;}return parts.join(' > ');}`;
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();

/* ---------- 페이지 감시: 고른 부분(또는 페이지 본문)이 바뀌면 알림 ----------
   Finder 가 보이지 않는 화면으로 그 주소를 정해진 간격마다 열어 보고 글자를 비교한다 (이 PC 의 로그인 상태 그대로).
   방문 기록에는 남기지 않는다. 비밀번호 칸 등은 읽지 않고, 고른 부분의 글자만 이 PC 에 저장한다. */
const WATCH_EVERY = [15, 30, 60, 180, 720, 1440];
const WQ = { busy: false, view: null };
const numOf = s => { const m = String(s || '').replace(/\s/g, '').match(/-?\d[\d,]*(\.\d+)?/); return m ? parseFloat(m[0].replace(/,/g, '')) : null; };
function watchDiff(a, b) {
  const x = numOf(a), y = numOf(b);
  if (x !== null && y !== null && x !== y && String(a).length < 80 && String(b).length < 80) { const d = y - x; return (d < 0 ? '내려감 ' : '올라감 ') + Math.abs(d).toLocaleString('ko-KR') + ' (' + (x ? (d / x * 100).toFixed(1) : '0') + '%)'; }
  return '';
}
async function watchAdd(W, t, x, y) {
  if (!t || t.lazy || !isWeb(t.url) || W.incognito) { send(W, 'toast', W.incognito ? '시크릿 창에서는 감시할 수 없어요.' : '웹 페이지에서만 감시할 수 있어요.'); return; }
  const wc = t.view.webContents, z = wc.getZoomFactor() || 1;
  const code = x === undefined ? `(()=>{const a=document.querySelector('article')||document.querySelector('main')||document.body;return {sel:'',text:(a?a.innerText:'').replace(/\\s+/g,' ').trim().slice(0,20000)};})()`
    : `(()=>{${SEL_FN};let el=document.elementFromPoint(${Math.round(x / z)},${Math.round(y / z)});if(!el)return null;
      while(el.parentElement&&el.parentElement!==document.body&&(el.innerText||'').trim().length<2)el=el.parentElement;
      if((el.innerText||'').trim().length>600){}const t=(el.innerText||'').replace(/\\s+/g,' ').trim();if(!t)return null;return {sel:__fsel(el),text:t.slice(0,2000)};})()`;
  const r = await wc.executeJavaScriptInIsolatedWorld(1010, [{ code }]).catch(() => null);
  if (!r || !r.text) { send(W, 'toast', '감시할 글자를 찾지 못했어요. 글자가 있는 곳에서 다시 해 보세요.'); return; }
  const w = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), url: t.url, title: t.title || t.url, sel: r.sel, label: r.sel ? clean(r.text).slice(0, 60) : (t.title || '페이지 전체'), last: r.text, prev: '', every: 60, at: Date.now(), checkedAt: Date.now(), changedAt: 0, unread: false, err: '' };
  DB.watch.unshift(w); DB.watch = DB.watch.slice(0, 100); saveDB(); toolsBroadcast();
  send(W, 'toast', `감시를 시작했어요: "${w.label.slice(0, 24)}" · 1시간마다 확인해요 (도구함에서 바꿔요)`);
}
function watchView() {
  if (WQ.view) return WQ.view;
  const v = new WebContentsView({ webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, images: false } });
  v.webContents.setAudioMuted(true);
  v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  v.webContents.on('will-navigate', (e, u) => { if (!isWeb(u)) e.preventDefault(); });
  WQ.view = v; return v;
}
function closeWatchView() { if (WQ.view) { try { WQ.view.webContents.close(); } catch (e) {} WQ.view = null; } }
const loadIn = (wc, url, ms) => new Promise(res => {
  let done = false; const fin = ok => { if (done) return; done = true; clearTimeout(to); wc.removeListener('did-finish-load', okF); wc.removeListener('did-fail-load', failF); res(ok); };
  const okF = () => fin(true), failF = (_e, code, d, u, main) => { if (main && code !== -3) fin(false); };
  const to = setTimeout(() => fin(true), ms || 30000);
  wc.on('did-finish-load', okF); wc.on('did-fail-load', failF);
  wc.loadURL(url).catch(() => {});
});
async function watchCheck(w) {
  const wc = watchView().webContents;
  const ok = await loadIn(wc, w.url, 30000);
  if (!ok) return { err: '페이지를 열지 못했어요' };
  const grab = `(()=>{const S=${JSON.stringify(w.sel)};const e=S?document.querySelector(S):(document.querySelector('article')||document.querySelector('main')||document.body);return e?(e.innerText||'').replace(/\\s+/g,' ').trim().slice(0,${w.sel ? 2000 : 20000}):null;})()`;
  for (let i = 0; i < 4; i++) {   // 늦게 그려지는 사이트를 위해 몇 번 기다려 본다
    await new Promise(r => setTimeout(r, 1500 + i * 1500));
    const v = await wc.executeJavaScriptInIsolatedWorld(1011, [{ code: grab }]).catch(() => null);
    if (v) return { text: v };
  }
  return { err: w.sel ? '고른 부분을 찾지 못했어요 (사이트 모양이 바뀌었을 수 있어요)' : '글자를 읽지 못했어요' };
}
function watchNotify(w, diff) {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: '바뀌었어요: ' + (w.label || w.title).slice(0, 40), body: (diff ? diff + '\n' : '') + clean(w.last).slice(0, 120), icon: path.join(__dirname, 'finder-icon.png') });
    n.on('click', () => { const W = [...wins.values()].find(X => !X.incognito); if (W) { newTab(W, w.url, true); try { W.win.focus(); } catch (e) {} } else createWindow({ url: w.url }); w.unread = false; saveDB(); });
    n.show();
  } catch (e) {}
}
async function watchRun(force) {
  if (WQ.busy || !app.isReady()) return;
  const now = Date.now();
  const due = DB.watch.filter(w => w.paused !== true && (force === w.id || force === 'all' || now - (w.checkedAt || 0) >= (w.every || 60) * 60000));
  if (!due.length) return;
  WQ.busy = true;
  try {
    for (const w of due) {
      const r = await watchCheck(w);
      w.checkedAt = Date.now();
      if (r.err) { w.err = r.err; continue; }
      w.err = '';
      if (clean(r.text) !== clean(w.last)) {
        const diff = watchDiff(clean(w.last), clean(r.text));
        w.prev = w.last; w.last = r.text; w.changedAt = Date.now(); w.unread = true; w.diff = diff;
        watchNotify(w, diff);
        for (const W of wins.values()) send(W, 'toast', '페이지 감시: "' + (w.label || '').slice(0, 20) + '" 이(가) 바뀌었어요' + (diff ? ' · ' + diff : ''));
      }
    }
  } finally { WQ.busy = false; closeWatchView(); saveDB(); toolsBroadcast(); }
}
setInterval(() => watchRun(), 60000);

/* ---------- 동작 기록·재생 (매크로) ----------
   기록: 웹 페이지 preload 가 클릭·글자 입력·Enter 를 알려 주고, 주소 이동은 Finder 가 기록한다.
   비밀번호 칸, 숨은 칸, 파일 칸은 기록하지 않는다. 재생은 새 탭에서 눈에 보이게 한 단계씩 한다. */
function recStart(W, t) {
  if (!t || t.lazy || !isWeb(t.url) || W.incognito) { send(W, 'toast', W.incognito ? '시크릿 창에서는 기록할 수 없어요.' : '웹 페이지에서만 기록할 수 있어요.'); return; }
  t.rec = { start: t.url, title: t.title || t.url, steps: [], lastAt: Date.now() };
  try { t.view.webContents.send('mc:rec', true); } catch (e) {}
  sendTabs(W);
  send(W, 'toast', '동작을 기록하고 있어요. 다 했으면 주소창의 "기록 끝내기"를 누르세요. (비밀번호는 기록하지 않아요)');
}
function recStop(W, t, discard) {
  if (!t || !t.rec) return;
  const r = t.rec; t.rec = null;
  try { t.view.webContents.send('mc:rec', false); } catch (e) {}
  sendTabs(W);
  if (discard || !r.steps.length) { send(W, 'toast', r.steps.length ? '기록을 버렸어요.' : '기록된 동작이 없어요.'); return; }
  const host = (() => { try { return new URL(r.start).hostname.replace(/^www\./, ''); } catch (e) { return ''; } })();
  const m = { id: Date.now().toString(36), name: host + ' 자동 실행', start: r.start, steps: r.steps.slice(0, 200), at: Date.now(), daily: '', lastRun: 0, lastOk: null, lastErr: '' };
  DB.macros.unshift(m); DB.macros = DB.macros.slice(0, 100); saveDB(); toolsBroadcast();
  send(W, 'toast', `동작 ${m.steps.length}개를 저장했어요. 도구함이나 Ctrl+K 에서 다시 실행할 수 있어요.`);
}
ipcMain.handle('mc:state', e => { const T = tabByWc(e.sender); return !!(T && T.t.rec && e.senderFrame === e.sender.mainFrame); });
ipcMain.on('mc:step', (e, s) => {
  const T = tabByWc(e.sender); if (!T || !T.t.rec || e.senderFrame !== e.sender.mainFrame || !s) return;
  const st = { t: String(s.t || ''), sel: String(s.sel || '').slice(0, 600), v: typeof s.v === 'boolean' ? s.v : String(s.v == null ? '' : s.v).slice(0, 2000), text: String(s.text || '').slice(0, 60) };
  if (!['click', 'input', 'check', 'enter', 'select'].includes(st.t) || !st.sel) return;
  const steps = T.t.rec.steps, last = steps[steps.length - 1];
  if (last && (st.t === 'input' || st.t === 'select') && last.t === st.t && last.sel === st.sel) steps[steps.length - 1] = st;   // 같은 칸에 이어 쓴 글은 하나로
  else steps.push(st);
  T.t.rec.lastAt = Date.now();
});
function recOnNavigate(t, url) {
  if (!t.rec || !isWeb(url)) return;
  const steps = t.rec.steps, user = Date.now() - (t.rec.lastAt || 0) > 2500;   // 바로 앞의 클릭·Enter 때문이 아니면 직접 이동한 것
  steps.push({ t: 'load', url, user });
  t.rec.lastAt = Date.now();
  setTimeout(() => { try { t.view.webContents.send('mc:rec', true); } catch (e) {} }, 300);
}
const STEP_JS = (s) => `(async()=>{${SEL_FN};const S=${JSON.stringify(s.sel)};let e=null;
  for(let i=0;i<40&&!(e=document.querySelector(S));i++)await new Promise(r=>setTimeout(r,250));
  if(!e)return 'nofind';
  if(e.tagName==='INPUT'&&/^(password|file|hidden)$/i.test(e.type))return 'blocked';
  try{e.scrollIntoView({block:'center'});}catch(x){}
  const T=${JSON.stringify(s.t)},V=${JSON.stringify(s.v)};
  if(T==='click'){e.focus&&e.focus();e.click();return 'ok';}
  if(T==='input'||T==='select'){const p=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;const d=Object.getOwnPropertyDescriptor(p,'value');e.focus&&e.focus();if(e.isContentEditable){e.textContent=V;}else d.set.call(e,V);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return 'ok';}
  if(T==='check'){if(!!e.checked!==!!V)e.click();return 'ok';}
  if(T==='enter'){e.focus&&e.focus();const o={key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true};e.dispatchEvent(new KeyboardEvent('keydown',o));e.dispatchEvent(new KeyboardEvent('keypress',o));e.dispatchEvent(new KeyboardEvent('keyup',o));if(e.form){try{e.form.requestSubmit();}catch(x){}}return 'ok';}
  return 'skip';})()`;
const RUNNING = new Set();
async function runMacro(id, W0) {
  const m = DB.macros.find(x => x.id === id); if (!m || RUNNING.has(id)) return;
  let W = W0 && !W0.incognito ? W0 : [...wins.values()].find(X => !X.incognito);
  if (!W) { W = createWindow({}); await new Promise(r => setTimeout(r, 1500)); }
  RUNNING.add(id);
  const t = newTab(W, m.start, true); t.macro = m.name;
  const wc = t.view.webContents;
  EXT.activated(W);
  const waitLoad = ms => new Promise(res => { let d = false; const f = () => { if (d) return; d = true; clearTimeout(to); wc.removeListener('did-stop-loading', f); setTimeout(res, 600); }; const to = setTimeout(f, ms); wc.on('did-stop-loading', f); });
  send(W, 'toast', `"${m.name}" 실행 중… (${m.steps.length}단계)`);
  let err = '', i = 0;
  try {
    await waitLoad(20000);
    { const cnd = BOOST.macroCond(m.id); if (cnd && !wc.isDestroyed()) { const seen = await wc.executeJavaScriptInIsolatedWorld(1012, [{ code: 'document.body?document.body.innerText.includes(' + JSON.stringify(cnd) + '):false' }], true).catch(() => false); if (!seen) { err = '시작 페이지에 "' + cnd + '" 이(가) 없어 이번에는 건너뛰었어요'; i = m.steps.length; setTimeout(() => { try { closeTab(W, t.id); } catch (e) {} }, 300); } } }
    for (; i < m.steps.length; i++) {
      if (wc.isDestroyed()) { err = '탭이 닫혀서 멈췄어요'; break; }
      const s = m.steps[i];
      if (s.t === 'load') { if (s.user) { wc.loadURL(s.url).catch(() => {}); await waitLoad(20000); } else if (wc.isLoading()) await waitLoad(20000); else await new Promise(r => setTimeout(r, 800)); continue; }
      const r = await wc.executeJavaScriptInIsolatedWorld(1012, [{ code: STEP_JS(s) }], true).catch(() => 'error');
      if (r === 'nofind') { err = `${i + 1}번째 단계에서 누를 곳을 찾지 못했어요` + (s.text ? ` ("${s.text}")` : ''); break; }
      if (r === 'blocked') { err = `${i + 1}번째 단계가 비밀번호·파일 칸이라 멈췄어요`; break; }
      if (r === 'error') { err = `${i + 1}번째 단계를 실행하지 못했어요`; break; }
      await new Promise(r2 => setTimeout(r2, 450));
      if (wc.isLoading()) await waitLoad(15000);
    }
  } finally {
    RUNNING.delete(id);
    m.lastRun = Date.now(); m.lastOk = !err; m.lastErr = err; saveDB(); toolsBroadcast();
    send(W, 'toast', err ? `"${m.name}": ${err}` : `"${m.name}" 을(를) 끝까지 실행했어요.`);
  }
}
setInterval(() => {   // 매일 정한 시각에 실행 (Finder 가 켜져 있을 때)
  const d = new Date(), hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), today = dayKey(d);
  for (const m of DB.macros) if (m.daily && m.daily === hm && m.ranDay !== today) { m.ranDay = today; saveDB(); runMacro(m.id); }
}, 20000);

/* ---------- 저장한 세션: 지금 창의 탭들을 이름 붙여 저장하고 나중에 새 창으로 열기 ---------- */
function sessionSave(W) {
  const tabs = W.order.map(id => W.tabs.get(id)).filter(t => isWeb(t.lazy || t.url)).map(t => ({ url: t.lazy || t.url, title: t.title || '' }));
  if (!tabs.length) { send(W, 'toast', '저장할 웹 페이지 탭이 없어요.'); return; }
  const d = new Date();
  const s = { id: Date.now().toString(36), name: `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} · 탭 ${tabs.length}개`, ts: Date.now(), tabs: tabs.slice(0, 100) };
  DB.sessions.unshift(s); DB.sessions = DB.sessions.slice(0, 50); saveDB(); toolsBroadcast();
  send(W, 'toast', `세션을 저장했어요 (탭 ${tabs.length}개). Ctrl+K 나 도구함에서 다시 열어요.`);
}
function sessionOpen(id) {
  const s = DB.sessions.find(x => x.id === id); if (!s) return;
  createWindow({ restore: { tabs: s.tabs.map(t => ({ url: t.url, title: t.title })), active: 0 } });
}

/* ---------- 도구함 화면 (finder://tools) ---------- */
function toolsBroadcast() { for (const w of webContents.getAllWebContents()) { try { if (!w.isDestroyed() && /^finder:\/\/tools\//i.test(w.getURL())) w.send('fi-ev:icons'); } catch (e) {} } }
intHandle('tools', () => ({
  watch: DB.watch.map(w => ({ id: w.id, url: w.url, title: w.title, label: w.label, last: clean(w.last).slice(0, 300), prev: clean(w.prev).slice(0, 300), every: w.every, checkedAt: w.checkedAt, changedAt: w.changedAt, unread: !!w.unread, err: w.err, diff: w.diff || '', paused: !!w.paused, whole: !w.sel })),
  macros: DB.macros.map(m => ({ id: m.id, name: m.name, start: m.start, n: m.steps.length, daily: m.daily, lastRun: m.lastRun, lastOk: m.lastOk, lastErr: m.lastErr, running: RUNNING.has(m.id), steps: m.steps.slice(0, 60).map(s => s.t === 'load' ? { t: 'load', d: (s.user ? '주소로 이동 ' : '페이지 열림 ') + s.url.slice(0, 80) } : { t: s.t, d: s.t === 'input' ? `글자 입력 "${String(s.v).slice(0, 30)}"` : s.t === 'check' ? (s.v ? '체크' : '체크 해제') : s.t === 'enter' ? 'Enter' : s.t === 'select' ? `고르기 "${String(s.v).slice(0, 20)}"` : `누르기${s.text ? ' "' + s.text + '"' : ''}` }) })),
  sessions: DB.sessions.map(s => ({ id: s.id, name: s.name, ts: s.ts, n: s.tabs.length, sample: s.tabs.slice(0, 4).map(t => t.title || t.url) })),
  every: WATCH_EVERY,
}));
intHandle('watch-set', (T, id, patch) => {
  const w = DB.watch.find(x => x.id === id); if (!w || !patch) return false;
  if ('every' in patch && WATCH_EVERY.includes(+patch.every)) w.every = +patch.every;
  if ('paused' in patch) w.paused = !!patch.paused;
  if ('read' in patch) w.unread = false;
  if ('label' in patch) w.label = String(patch.label || '').slice(0, 60) || w.label;
  saveDB(); return true;
});
intHandle('watch-del', (T, id) => { DB.watch = DB.watch.filter(x => x.id !== id); saveDB(); return true; });
intHandle('watch-now', (T, id) => { watchRun(id || 'all'); return true; });
intHandle('macro-run', (T, id) => { runMacro(String(id), T.W); return true; });
intHandle('macro-set', (T, id, patch) => {
  const m = DB.macros.find(x => x.id === id); if (!m || !patch) return false;
  if ('name' in patch) m.name = String(patch.name || '').slice(0, 60) || m.name;
  if ('daily' in patch) m.daily = /^([01]\d|2[0-3]):[0-5]\d$/.test(patch.daily || '') ? patch.daily : '';
  saveDB(); return true;
});
intHandle('macro-del', (T, id) => { DB.macros = DB.macros.filter(x => x.id !== id); saveDB(); return true; });
intHandle('session-open', (T, id) => { sessionOpen(String(id)); return true; });
intHandle('session-save', T => { if (T.W) sessionSave(T.W); return true; });
intHandle('session-del', (T, id) => { DB.sessions = DB.sessions.filter(x => x.id !== id); saveDB(); return true; });

/* ================= Paticle 연결 작업 (보내기 · 알림 센터) =================
   Finder 는 Paticle 로그인 정보를 갖지 않는다. 로그인된 paticle.com 화면(탭, 또는 잠깐 여는 보이지 않는 화면)에
   정해진 작업만 부탁하고 결과를 받는다. 그 화면이 자기 로그인으로 서버(RLS)에 요청한다. */
const PJ = { seq: 0, wait: new Map(), ready: new Set(), view: null, idleT: 0 };
const PJ_TYPES = new Set(['ai-ask', 'error-report', 'ping-send', 'ping-listen', 'whoami', 'spaces', 'space-share', 'bang-note', 'notifs', 'tg-create', 'tg-lookup', 'tg-open', 'tg-send', 'tg-close']);
ipcMain.on('fs:ready', e => { if (fromPaticle(e)) { if (/[?&]finder-together=1/.test(e.sender.getURL()) && TG.bview && e.sender === TG.bview.webContents) tgBridgeReady(e.sender); PJ.ready.add(e.sender); e.sender.once('destroyed', () => PJ.ready.delete(e.sender)); e.sender.once('did-start-navigation', () => PJ.ready.delete(e.sender)); flushJobs(); } });
ipcMain.on('fs:job-done', (e, id, r) => { if (!fromPaticle(e)) return; const w = PJ.wait.get(+id); if (!w) return; PJ.wait.delete(+id); clearTimeout(w.to); w.res(r && typeof r === 'object' ? JSON.parse(JSON.stringify(r)) : { ok: false }); idleBridge(); });
function bridgeWc(allowHidden) {
  const sides = new Set([...wins.values()].map(X => X.side && X.side.view && X.side.view.webContents).filter(Boolean));
  for (const w of PJ.ready) { try { if (!w.isDestroyed() && !sides.has(w) && w.session === session.fromPartition(PARTITION)) return w; } catch (e) {} }
  if (!allowHidden) return null;
  if (!PJ.view) {
    const v = new WebContentsView({ webPreferences: { partition: PARTITION, preload: path.join(__dirname, 'internal-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
    v.webContents.setAudioMuted(true); v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    v.webContents.loadURL(PATICLE + '/?finder-bridge=1').catch(() => {});
    PJ.view = v;
  }
  return null;
}
function idleBridge() { clearTimeout(PJ.idleT); PJ.idleT = setTimeout(() => { if (PJ.view && !PJ.wait.size && !PJ.keep) { try { PJ.view.webContents.close(); } catch (e) {} PJ.view = null; } }, 60000); }
function flushJobs() { for (const [id, j] of PJ.wait) if (!j.sent) { if (j.wc && j.wc.isDestroyed()) { PJ.wait.delete(id); clearTimeout(j.to); j.res({ ok: false, msg: 'Paticle 연결이 끊겼어요.' }); continue; } const w = j.wc || bridgeWc(false); if (!w) { if (j.wc) continue; return; } j.sent = true; try { w.send('fs:job', id, j.type, j.payload); } catch (e) {} } }
function paticleJob(type, payload, opts = {}) {
  items.push(...EXT.contextItems(W, t, p));
  if (!PJ_TYPES.has(type)) return Promise.resolve({ ok: false, msg: 'unknown' });
  return new Promise(res => {
    const id = ++PJ.seq;
    const to = setTimeout(() => { PJ.wait.delete(id); res({ ok: false, msg: 'Paticle 에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.' }); idleBridge(); }, opts.timeout || 40000);
    PJ.wait.set(id, { type, payload: JSON.parse(JSON.stringify(payload || {})), res, to, sent: false, wc: opts.wc || null });
    if (opts.wc || bridgeWc(opts.hidden !== false)) flushJobs();
  });
}
ipcMain.handle('finder:pjob', (e, type, payload) => { const W = winOf(e); if (!W || W.incognito) return { ok: false, msg: '시크릿 창에서는 쓸 수 없어요.' }; if (!['spaces', 'space-share', 'bang-note', 'notifs', 'whoami'].includes(type)) return { ok: false }; return paticleJob(type, payload); });

/* 알림 센터: 웨어메일 안 읽은 메일 · 메신저·Chat Space 의 최근 메시지 (24시간). 열려 있는 Paticle 화면이 있을 때 10분마다 배지만 새로 고친다 */
/* ================= 화면 공유 · 같이 조작 (0.5.1 4차) =================
   호스트가 탭 하나를 공유하면, 참가자는 그 화면을 보고(보기만) 허락받으면 클릭·입력·파일 올리기까지 함께 한다(같이 조작).
   - 연결 신호(누가 들어오는지, WebRTC 연결 정보)는 Paticle 로그인 화면(숨겨 둔 paticle.com)이 Supabase Realtime 으로 주고받는다.
     Finder 는 로그인 정보(토큰)를 받지 않는다.
   - 화면과 입력은 WebRTC 로 컴퓨터끼리 바로 주고받는다 (서버를 거치지 않음).
   - 안전: 들어올 때마다 호스트가 허락, 비밀번호·카드 번호 칸은 참가자가 못 씀, 비밀번호를 칠 때 화면 가림,
     복사·붙여넣기는 각자 클립보드, 탭 닫기 같은 브라우저 단축키는 막음, 언제든 내보내기·끝내기. */
const TG = { bw: null, bview: null, waiters: [], host: null, guest: null, seqPid: 0 };
const TG_MAX = 4;   // 호스트 말고 최대 4명
const TG_COLORS = ['#ef4444', '#22a55a', '#f97316', '#8b5cf6', '#0ea5b7', '#ec4899'];
const tgHex = n => require('crypto').randomBytes(n).toString('hex');

/* 신호용 Paticle 화면 (화면 공유 동안만 숨겨서 띄워 둔다) */
function tgBridge() {
  return new Promise(res => {
    if (TG.bw && !TG.bw.isDestroyed()) return res(TG.bw);
    TG.waiters.push(res);
    if (!TG.bview) {
      const v = new WebContentsView({ webPreferences: { partition: PARTITION, preload: path.join(__dirname, 'internal-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
      v.webContents.setAudioMuted(true); v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      v.webContents.on('destroyed', () => { if (TG.bview === v) { TG.bview = null; TG.bw = null; } });
      v.webContents.loadURL(PATICLE + '/?finder-together=1').catch(() => {});
      TG.bview = v;
      setTimeout(() => { if (!TG.bw) for (const f of TG.waiters.splice(0)) f(null); }, 30000);
    }
  });
}
function tgBridgeReady(wc) { TG.bw = wc; for (const f of TG.waiters.splice(0)) f(wc); }
function tgBridgeClose() { if (TG.host || TG.guest) return; if (TG.bview) { try { TG.bview.webContents.close(); } catch (e) {} } TG.bview = null; TG.bw = null; }
async function tgJob(type, payload, timeout) {
  const bw = await tgBridge();
  if (!bw) return { ok: false, msg: 'Paticle 에 연결하지 못했어요. 인터넷 연결과 로그인을 확인해 주세요.' };
  return paticleJob(type, payload, { wc: bw, timeout: timeout || 20000 });
}
const tgSend = (id, msg) => tgJob('tg-send', { id, msg });

/* ---------- 호스트 ---------- */
function tgEngine(H) {
  const v = new WebContentsView({ webPreferences: { partition: PARTITION, preload: path.join(__dirname, 'internal-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  v.webContents.setAudioMuted(true); v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  v.webContents.loadURL('finder://together/?host=1').catch(() => {});
  H.engine = v;
}
const tgEng = (H, m) => { try { if (H.engine && !H.engine.webContents.isDestroyed()) H.engine.webContents.send('fi-ev:tg', m); } catch (e) {} };
const tgWinOf = H => (H.t && W_of(H.t)) || H.W;
function tgPeersInfo(H) { return [...H.peers.values()].filter(p => p.ok).map(p => ({ pid: p.pid, name: p.name, mode: p.mode, color: p.color })); }
function tgBroadcastUi() { for (const W of wins.values()) sendTabs(W); }
function tgPushState(H) {
  const b = H.t.view.getBounds();
  tgEng(H, { k: 'state', away: !!H.away, privacy: !!H.privacy, w: b.width, h: b.height, host: H.me.name, title: H.t.title || '', url: H.t.url || '', peers: tgPeersInfo(H) });
}
async function tgStart(W, t) {
  if (W.incognito) { send(W, 'toast', '시크릿 창에서는 화면 공유를 할 수 없어요.'); return; }
  if (!t || !isWeb(t.url)) { send(W, 'toast', '웹 페이지 탭에서만 화면 공유를 시작할 수 있어요.'); return; }
  if (TG.host) { activateTab(tgWinOf(TG.host), TG.host.t.id); send(W, 'toast', '이미 화면 공유 중이에요. 코드: ' + TG.host.code); return; }
  if (TG.guest) { send(W, 'toast', '다른 사람의 화면 공유에 참가 중이에요. 먼저 나와 주세요.'); return; }
  send(W, 'toast', '화면 공유를 준비하고 있어요…');
  const r = await tgJob('tg-create', { title: String(t.title || '').slice(0, 200) });
  if (!r || !r.ok) { send(W, 'toast', (r && r.msg) || '화면 공유를 만들지 못했어요.'); tgBridgeClose(); return; }
  const H = { id: r.id, code: r.code, me: { uid: r.uid, name: r.name || '호스트' }, W, t, peers: new Map(), away: false, privacy: false, lastActor: 'host', lastAt: 0, inj: false, files: [], started: Date.now() };
  TG.host = H;
  const o = await tgJob('tg-open', { id: H.id, role: 'host' });
  if (!o || !o.ok) { send(W, 'toast', (o && o.msg) || '연결하지 못했어요.'); TG.host = null; tgJob('tg-close', { id: H.id, end: true }); tgBridgeClose(); return; }
  tgEngine(H);
  tgFrames(H);
  tgDebugger(H);
  H.tick = setInterval(() => tgTick(H), 800);
  H.limitT = setTimeout(() => tgEnd('time'), 6 * 3600e3);
  try { clipboard.writeText(H.code); } catch (e) {}
  tgBroadcastUi();
  send(W, 'toast', `화면 공유를 시작했어요. 참가 코드 ${H.code} 를 복사했어요. 들어오는 사람마다 허락을 물어봐요.`);
  tgQr(W);   // 코드 · QR 을 바로 보여 준다 (휴대폰은 QR 을 찍으면 paticle.com 에서 참여)
}
function tgFrames(H) {
  const wc = H.t.view.webContents;
  let last = 0, pend = null, pendT = 0;
  const push = img => {
    if (TG.host !== H || H.away || H.privacy) return;
    try {
      let im = img; const sz = im.getSize(); if (!sz.width || !sz.height) return;
      if (sz.width > 1600) im = im.resize({ width: 1600 });
      const buf = im.toJPEG(72); H.lastFrame = Date.now();
      if (H.engine && !H.engine.webContents.isDestroyed()) H.engine.webContents.send('fi-ev:tgframe', buf);
    } catch (e) {}
  };
  H.frameFn = img => {
    const now = Date.now();
    if (now - last >= 70) { last = now; push(img); return; }
    pend = img; if (!pendT) pendT = setTimeout(() => { pendT = 0; if (pend) { last = Date.now(); push(pend); pend = null; } }, 70);
  };
  try { wc.beginFrameSubscription(false, H.frameFn); H.frameWc = wc; } catch (e) {}
}
function tgFramesStop(H) { try { if (H.frameWc && !H.frameWc.isDestroyed()) H.frameWc.endFrameSubscription(); } catch (e) {} H.frameWc = null; }
async function tgSnap(H) { try { const img = await H.t.view.webContents.capturePage(); if (img && !img.isEmpty()) H.frameFn(img); } catch (e) {} }
const TG_PRIV_JS = `(()=>{const a=document.activeElement;return !!(a&&(String(a.type||'').toLowerCase()==='password'||/^cc-/i.test(a.getAttribute&&a.getAttribute('autocomplete')||'')))})()`;
async function tgTick(H) {
  if (TG.host !== H) return;
  const t = H.t, W = tgWinOf(H);
  if (!W || !W.tabs.has(t.id)) { tgEnd('closed'); return; }
  if (t.view.webContents !== H.frameWc) { tgFramesStop(H); tgFrames(H); tgDebugger(H); }   // 탭 절전에서 깨어나 화면이 새로 만들어진 경우
  const away = !W.shown.has(t.view) || W.win.isMinimized() || !isWeb(t.url);
  let priv = false;
  if (!away) { try { priv = !!(await t.view.webContents.executeJavaScriptInIsolatedWorld(1040, [{ code: TG_PRIV_JS }])); } catch (e) {} }
  const ch = away !== H.away || priv !== H.privacy;
  H.away = away; H.privacy = priv;
  if (ch) { tgPushState(H); if (!away && !priv) tgSnap(H); }
  else if (!away && !priv && Date.now() - (H.lastFrame || 0) > 2500) tgSnap(H);   // 화면이 멈춰 있어도 가끔 다시 보내서 새로 들어온 사람도 보이게
  const b = t.view.getBounds(); if (b.width !== H.bw || b.height !== H.bh) { H.bw = b.width; H.bh = b.height; tgPushState(H); }
}
async function tgAsk(H, from, pid) {
  const W = tgWinOf(H);
  const r = await dialog.showMessageBox(W.win, { type: 'question', buttons: ['같이 조작 허용', '보기만 허용', '거절'], defaultId: 1, cancelId: 2, noLink: true, title: '화면 공유',
    message: `${from.name || '이름 없는 사람'} 님이 화면 공유에 들어오려고 해요.`,
    detail: `공유하는 탭: ${H.t.title || H.t.url}\n\n· 보기만: 이 탭 화면만 봐요.\n· 같이 조작: 이 탭에서 클릭·입력·파일 올리기를 할 수 있어요. 비밀번호·카드 번호 칸에는 못 쓰고, 내 클립보드는 못 봐요.\n언제든 주소창 옆 '함께' 단추에서 바꾸거나 내보낼 수 있어요.` });
  return r.response === 0 ? 'ctrl' : r.response === 1 ? 'view' : '';
}
async function tgHostSignal(H, m) {
  const pid = String(m.pid || ''); if (!/^[0-9a-f]{12}$/.test(pid)) return;
  const from = { uid: String(m.from && m.from.uid || ''), name: String(m.from && m.from.name || '').slice(0, 40) };
  if (m.k === 'join') {
    if (H.peers.has(pid)) return;
    if ([...H.peers.values()].filter(p => p.ok).length >= TG_MAX) { tgSend(H.id, { k: 'deny', to: pid, why: 'full' }); return; }
    const p = { pid, uid: from.uid, name: from.name || '참가자', mode: '', ok: false, color: TG_COLORS[(TG.seqPid++) % TG_COLORS.length] };
    H.peers.set(pid, p);
    const mode = await tgAsk(H, from, pid);
    if (TG.host !== H || H.peers.get(pid) !== p) return;
    if (!mode) { H.peers.delete(pid); tgSend(H.id, { k: 'deny', to: pid }); return; }
    p.mode = mode; p.ok = true;
    await tgSend(H.id, { k: 'approved', to: pid, mode, host: H.me.name, title: H.t.title || '' });
    tgEng(H, { k: 'peer-add', pid, name: p.name, mode, color: p.color });
    tgPushState(H); tgSnap(H); tgBroadcastUi();
    send(tgWinOf(H), 'toast', `${p.name} 님이 들어왔어요 (${mode === 'ctrl' ? '같이 조작' : '보기만'}).`);
    return;
  }
  const p = H.peers.get(pid); if (!p) return;
  if (m.k === 'answer' || m.k === 'ice') { if (p.ok) tgEng(H, { k: 'sig', pid, m: { k: m.k, sdp: m.sdp, cand: m.cand } }); }
  else if (m.k === 'leave') { tgDrop(H, pid, false); }
  else if (m.k === 'ctrl-req' && p.ok && p.mode === 'view' && !p.asking) {
    p.asking = true;
    const r = await dialog.showMessageBox(tgWinOf(H).win, { type: 'question', buttons: ['허용', '거절'], defaultId: 1, cancelId: 1, title: '같이 조작', message: `${p.name} 님이 이 탭을 함께 조작하고 싶어 해요.`, detail: '허용하면 클릭·입력·파일 올리기를 할 수 있어요. 비밀번호·카드 번호 칸에는 못 써요.' });
    p.asking = false;
    if (r.response === 0 && H.peers.get(pid) === p) tgMode(H, pid, 'ctrl'); else tgSend(H.id, { k: 'mode', to: pid, mode: p.mode, denied: true });
  }
}
function tgMode(H, pid, mode) {
  const p = H.peers.get(pid); if (!p || !p.ok) return;
  p.mode = mode === 'ctrl' ? 'ctrl' : 'view';
  tgSend(H.id, { k: 'mode', to: pid, mode: p.mode });
  tgEng(H, { k: 'peer-mode', pid, mode: p.mode });
  tgPushState(H); tgBroadcastUi();
  if (p.mode === 'view') tgCursor(H, pid, null);
}
function tgDrop(H, pid, kick) {
  const p = H.peers.get(pid); if (!p) return;
  H.peers.delete(pid);
  if (kick) tgSend(H.id, { k: 'kick', to: pid });
  tgEng(H, { k: 'peer-del', pid });
  tgCursor(H, pid, null);
  tgPushState(H); tgBroadcastUi();
  if (p.ok) send(tgWinOf(H), 'toast', `${p.name} 님이 ${kick ? '나갔어요 (내보냄)' : '나갔어요'}.`);
}
async function tgEnd(why) {
  const H = TG.host; if (!H) return;
  TG.host = null;
  clearInterval(H.tick); clearTimeout(H.limitT); clearTimeout(H.restoreT);
  tgFramesStop(H);
  try { const d = H.t.view.webContents.debugger; if (H.dbgFn) d.removeListener('message', H.dbgFn); if (H.dbgOwn && d.isAttached()) d.detach(); } catch (e) {}
  try { H.t.view.webContents.executeJavaScriptInIsolatedWorld(1040, [{ code: `(()=>{const h=document.getElementById('__finder_tg');if(h)h.remove();window.__tgF={};})()` }]).catch(() => {}); } catch (e) {}
  await tgSend(H.id, { k: 'end' }).catch(() => {});
  tgJob('tg-close', { id: H.id, end: true }).finally(() => setTimeout(tgBridgeClose, 1500));
  try { if (H.engine) H.engine.webContents.close(); } catch (e) {}
  for (const f of H.files) { try { fs.rmSync(f, { recursive: true, force: true }); } catch (e) {} }
  tgBroadcastUi();
  const W = tgWinOf(H); if (W && W.win && !W.win.isDestroyed()) send(W, 'toast', why === 'closed' ? '공유하던 탭을 닫아서 화면 공유를 끝냈어요.' : why === 'time' ? '6시간이 지나 화면 공유를 끝냈어요.' : '화면 공유를 끝냈어요.');
}

/* 참가자 입력을 호스트 탭에 넣는다 (같이 조작인 사람만) */
const TG_KEYS = new Set(['Enter', 'Backspace', 'Delete', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Space']);
const TG_KEYCODE = { Space: ' ', Enter: 'Return' };
async function tgGuard(H, pid) {
  const code = `(()=>{const M=window.__tgF||(window.__tgF={});const e=M[${JSON.stringify(pid)}];if(e&&e.isConnected&&document.activeElement!==e){try{e.focus({preventScroll:true})}catch(x){}}return ${TG_PRIV_JS};})()`;
  try { return !(await H.t.view.webContents.executeJavaScriptInIsolatedWorld(1040, [{ code }])); } catch (e) { return false; }
}
const tgRemember = (H, who) => setTimeout(() => { try { H.t.view.webContents.executeJavaScriptInIsolatedWorld(1040, [{ code: `((window.__tgF||(window.__tgF={}))[${JSON.stringify(who)}]=document.activeElement,0)` }]).catch(() => {}); } catch (e) {} }, 60);
function tgRestoreHostSoon(H) {
  clearTimeout(H.restoreT);
  H.restoreT = setTimeout(() => { if (TG.host !== H) return; H.lastActor = 'host'; try { H.t.view.webContents.executeJavaScriptInIsolatedWorld(1040, [{ code: `(()=>{const e=(window.__tgF||{}).host;if(e&&e.isConnected&&document.activeElement!==e)try{e.focus({preventScroll:true})}catch(x){}})()` }]).catch(() => {}); } catch (e) {} }, 1500);
}
function tgInject(H, ev) { H.injAt = Date.now(); H.inj = true; try { H.t.view.webContents.sendInputEvent(ev); } catch (e) {} H.inj = false; }
const tgDeny = (H, pid, msg) => tgEng(H, { k: 'notice', pid, msg });
async function tgInput(H, pid, e) {
  const p = H.peers.get(pid);
  if (!p || !p.ok || !e || typeof e !== 'object') return;
  const b = H.t.view.getBounds(), z = (() => { try { return H.t.view.webContents.getZoomFactor(); } catch (x) { return 1; } })();
  const x = Math.round(Math.max(0, Math.min(1, +e.x || 0)) * b.width), y = Math.round(Math.max(0, Math.min(1, +e.y || 0)) * b.height);
  if (e.t === 'move' || e.t === 'cursor') { tgCursor(H, pid, { x: x / z, y: y / z }); if (p.mode !== 'ctrl' || e.t === 'cursor' || H.away) return; }
  if (p.mode !== 'ctrl') return;
  if (H.away) { if (e.t !== 'move') tgDeny(H, pid, '호스트가 다른 탭을 보고 있어서 잠시 조작할 수 없어요.'); return; }
  if (H.privacy && (e.t === 'key' || e.t === 'text')) { tgDeny(H, pid, '비밀번호 칸이 선택돼 있어서 입력할 수 없어요. 다른 곳을 눌러 주세요.'); return; }   // 화면이 가려져도 클릭은 돼서 비밀번호 칸에서 빠져나올 수 있다
  const mods = []; if (e.shift) mods.push('shift');
  if (e.t === 'move') tgInject(H, { type: 'mouseMove', x, y, modifiers: mods });
  else if (e.t === 'down' || e.t === 'up') {
    if (e.t === 'down') { H.lastActor = pid; H.lastAt = Date.now(); }
    tgInject(H, { type: e.t === 'down' ? 'mouseDown' : 'mouseUp', x, y, button: 'left', clickCount: Math.max(1, Math.min(3, e.n | 0 || 1)), modifiers: mods });
    if (e.t === 'up') tgRemember(H, pid);
    tgRestoreHostSoon(H);
  } else if (e.t === 'wheel') {
    tgInject(H, { type: 'mouseWheel', x, y, deltaX: -Math.max(-2000, Math.min(2000, +e.dx || 0)), deltaY: -Math.max(-2000, Math.min(2000, +e.dy || 0)), canScroll: true });
  } else if (e.t === 'key') {
    const k = String(e.key || '');
    const ctrl = !!e.ctrl && ['a', 'z', 'y'].includes(k.toLowerCase());
    if (!TG_KEYS.has(k) && !ctrl) return;   // 브라우저 단축키(탭 닫기 등)·복사·붙여넣기는 넘기지 않는다
    H.lastActor = pid; H.lastAt = Date.now();
    if (!(await tgGuard(H, pid))) { tgDeny(H, pid, '비밀번호·카드 번호 칸에는 참가자가 입력할 수 없어요.'); return; }
    if (ctrl) mods.push('control');
    const kc = TG_KEYCODE[k] || k;
    tgInject(H, { type: 'keyDown', keyCode: kc, modifiers: mods });
    if (k === 'Enter') tgInject(H, { type: 'char', keyCode: '\r', modifiers: mods });
    if (k === 'Space') tgInject(H, { type: 'char', keyCode: ' ', modifiers: mods });
    tgInject(H, { type: 'keyUp', keyCode: kc, modifiers: mods });
    tgRestoreHostSoon(H);
  } else if (e.t === 'text') {
    const s = String(e.s || '').slice(0, 4000); if (!s) return;
    H.lastActor = pid; H.lastAt = Date.now();
    if (!(await tgGuard(H, pid))) { tgDeny(H, pid, '비밀번호·카드 번호 칸에는 참가자가 입력할 수 없어요.'); return; }
    try { await H.t.view.webContents.insertText(s); } catch (x) {}
    tgRestoreHostSoon(H);
  }
}
/* 참가자 커서를 호스트 탭 위에 그린다 (페이지와 따로 노는 그림자 상자, 클릭을 막지 않음) */
function tgCursor(H, pid, pos) {
  const p = H.peers.get(pid);
  const now = Date.now(); if (pos && p && now - (p.curAt || 0) < 50) return; if (p) p.curAt = now;
  const d = pos && p ? JSON.stringify({ id: pid, x: Math.round(pos.x), y: Math.round(pos.y), n: p.name, c: p.color }) : JSON.stringify({ id: pid, del: 1 });
  const code = `(()=>{const d=${d};let h=document.getElementById('__finder_tg');if(!h){if(d.del)return;h=document.createElement('div');h.id='__finder_tg';h.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147483647';h.attachShadow({mode:'open'});(document.body||document.documentElement).appendChild(h);}
const r=h.shadowRoot;let c=r.getElementById('c'+d.id);if(d.del){if(c)c.remove();return;}
if(!c){c=document.createElement('div');c.id='c'+d.id;c.style.cssText='position:fixed;left:0;top:0;transition:transform .06s linear;font:600 11px system-ui,sans-serif';c.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24"><path d="M4 3l7 17 2.5-7L21 10z" stroke="#fff" stroke-width="1.5"/></svg><span></span>';r.appendChild(c);}
c.querySelector('path').setAttribute('fill',d.c);const s=c.querySelector('span');s.textContent=d.n;s.style.cssText='display:inline-block;margin-left:2px;padding:1px 6px;border-radius:8px;color:#fff;background:'+d.c;c.style.transform='translate('+d.x+'px,'+d.y+'px)';})()`;
  try { H.t.view.webContents.executeJavaScriptInIsolatedWorld(1041, [{ code }]).catch(() => {}); } catch (e) {}
}
/* 파일 고르기 창을 가로채서, 누른 사람이 참가자면 그 사람 컴퓨터에서 고르게 한다 */
function tgDebugger(H) {
  const wc = H.t.view.webContents, d = wc.debugger;
  try { if (!d.isAttached()) { d.attach('1.3'); H.dbgOwn = true; } } catch (e) { return; }
  if (H.dbgFn) { try { d.removeListener('message', H.dbgFn); } catch (e) {} }
  H.dbgFn = (_e, method, params) => { if (method === 'Page.fileChooserOpened') tgChooser(H, params || {}); };
  d.on('message', H.dbgFn);
  if (H.inWc !== wc) { H.inWc = wc; wc.on('input-event', (_e, ev) => { if (TG.host !== H || !ev || ev.type !== 'mouseDown' || Date.now() - (H.injAt || 0) < 200) return; H.lastActor = 'host'; H.lastAt = Date.now(); tgRemember(H, 'host'); }); }
  d.sendCommand('Page.enable').then(() => d.sendCommand('Page.setInterceptFileChooserDialog', { enabled: true })).catch(() => {});
}
async function tgChooser(H, prm) {
  const multi = prm.mode === 'selectMultiple', fid = prm.backendNodeId;
  const who = H.lastActor !== 'host' && Date.now() - H.lastAt < 3000 && H.peers.get(H.lastActor) && H.peers.get(H.lastActor).mode === 'ctrl' ? H.lastActor : 'host';
  if (who === 'host') {
    const r = await dialog.showOpenDialog(tgWinOf(H).win, { properties: multi ? ['openFile', 'multiSelections'] : ['openFile'] });
    if (!r.canceled && r.filePaths.length) tgSetFiles(H, fid, r.filePaths);
    return;
  }
  tgEng(H, { k: 'file-req', pid: who, fid, multi });
  send(tgWinOf(H), 'toast', `${H.peers.get(who).name} 님이 자기 컴퓨터에서 파일을 고르고 있어요.`);
}
function tgSetFiles(H, fid, files) {
  const d = H.t.view.webContents.debugger;
  if (!fid || !d.isAttached()) return Promise.resolve(false);
  return d.sendCommand('DOM.setFileInputFiles', { files, backendNodeId: fid }).then(() => true).catch(() => false);
}
const TG_FILE_MAX = 25 * 1024 * 1024;
async function tgFiles(H, pid, fid, list) {
  const p = H.peers.get(pid); if (!p || p.mode !== 'ctrl' || !Array.isArray(list) || !list.length) return false;
  const dir = path.join(app.getPath('temp'), 'finder-together', tgHex(6));
  fs.mkdirSync(dir, { recursive: true }); H.files.push(dir);
  const out = [];
  for (const f of list.slice(0, 10)) {
    const buf = f && f.data ? Buffer.from(f.data) : null;
    if (!buf || buf.length > TG_FILE_MAX) continue;
    const name = path.basename(String(f.name || 'file')).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').slice(0, 120) || 'file';
    const sub = path.join(dir, String(out.length)); fs.mkdirSync(sub, { recursive: true });   // 사이트에는 원래 파일 이름 그대로 올라가게 파일마다 폴더를 따로
    const fp = path.join(sub, name); fs.writeFileSync(fp, buf); out.push(fp);
  }
  if (!out.length) return false;
  const ok = await tgSetFiles(H, +fid, out);
  if (ok) send(tgWinOf(H), 'toast', `${p.name} 님이 파일 ${out.length}개를 넣었어요.`);
  return ok;
}
/* 휴대폰 · 다른 브라우저에서는 paticle.com 이 참가자 화면이 된다 (Paticle 로그인 필요, 호스트가 허락해야 보임) */
const tgJoinUrl = code => PATICLE_HOME.replace(/\/?$/, '/') + '?join=' + encodeURIComponent(code);
async function tgQr(W) {
  const H = TG.host; if (!H) return;
  try { QR = QR || require('qrcode'); } catch (e) { send(W, 'toast', 'QR 코드를 만들 수 없어요.'); return; }
  const u = tgJoinUrl(H.code);
  const svg = await QR.toString(u, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } });
  send(W, 'tg-qr', { code: H.code, url: u, img: 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') });
}
function tgMenu(W, pos) {
  const H = TG.host; if (!H) return;
  const peers = [...H.peers.values()].filter(p => p.ok);
  Menu.buildFromTemplate([
    { label: `참가 코드 ${H.code} 복사`, click: () => { clipboard.writeText(H.code); send(W, 'toast', '참가 코드를 복사했어요.'); } },
    { label: '휴대폰으로 참여 (QR 코드)', click: () => tgQr(W) },
    { label: '참여 링크 복사', click: () => { clipboard.writeText(tgJoinUrl(H.code)); send(W, 'toast', '참여 링크를 복사했어요. 휴대폰 · 다른 브라우저에서 열면 바로 참여할 수 있어요.'); } },
    { label: '공유 중인 탭으로 가기', click: () => { const X = tgWinOf(H); activateTab(X, H.t.id); X.win.focus(); } },
    { type: 'separator' },
    ...(peers.length ? peers.map(p => ({ label: `${p.name} · ${p.mode === 'ctrl' ? '같이 조작' : '보기만'}`, submenu: [
      { label: '같이 조작 (클릭 · 입력 허용)', type: 'radio', checked: p.mode === 'ctrl', click: () => tgMode(H, p.pid, 'ctrl') },
      { label: '보기만', type: 'radio', checked: p.mode === 'view', click: () => tgMode(H, p.pid, 'view') },
      { type: 'separator' }, { label: '내보내기', click: () => tgDrop(H, p.pid, true) },
    ] })) : [{ label: '아직 들어온 사람이 없어요', enabled: false }]),
    { type: 'separator' },
    { label: '모두 보기만으로', enabled: peers.some(p => p.mode === 'ctrl'), click: () => peers.forEach(p => tgMode(H, p.pid, 'view')) },
    { label: '화면 공유 끝내기', click: () => tgEnd('stop') },
  ]).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || TOP) });
}

/* ---------- 참가자 ---------- */
function tgOpenViewer(W, code) { const u = 'finder://together/' + (code ? '#' + String(code).toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 6) : ''); newTab(W, u, true); }
async function tgJoin(wc, code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z2-9]/g, '');
  if (code.length !== 6) return { ok: false, msg: '참가 코드 6자리를 넣어 주세요.' };
  if (TG.host) return { ok: false, msg: '화면 공유를 공유하는 중에는 참가할 수 없어요.' };
  if (TG.guest && TG.guest.wc !== wc) return { ok: false, msg: '이미 다른 화면 공유에 참가 중이에요.' };
  const T = tabByWc(wc); if (!T || T.W.incognito) return { ok: false, msg: '시크릿 창에서는 참가할 수 없어요.' };
  const r = await tgJob('tg-lookup', { code });
  if (!r || !r.ok) { tgBridgeClose(); return { ok: false, msg: (r && r.msg) || '그 코드의 화면 공유를 찾지 못했어요.' }; }
  const G = { id: r.id, code, pid: tgHex(6), wc, host: r.host_name || '호스트', title: r.title || '' };
  TG.guest = G;
  const o = await tgJob('tg-open', { id: G.id, role: 'guest' });
  if (!o || !o.ok) { TG.guest = null; tgBridgeClose(); return { ok: false, msg: (o && o.msg) || '연결하지 못했어요.' }; }
  wc.once('destroyed', () => tgLeave(wc));
  wc.once('did-start-navigation', () => tgLeave(wc));
  await tgSend(G.id, { k: 'join', to: 'host', pid: G.pid });
  return { ok: true, host: G.host, title: G.title, pid: G.pid, me: o.name || '' };
}
function tgLeave(wc) {
  const G = TG.guest; if (!G || (wc && G.wc !== wc)) return;
  TG.guest = null;
  tgSend(G.id, { k: 'leave', to: 'host', pid: G.pid }).catch(() => {}).finally(() => { tgJob('tg-close', { id: G.id }); setTimeout(tgBridgeClose, 1500); });
}
function tgGuestSignal(G, m) {
  if (m.k !== 'end' && m.to !== G.pid) return;
  try { if (!G.wc.isDestroyed()) G.wc.send('fi-ev:tg', { k: m.k, mode: m.mode, sdp: m.sdp, cand: m.cand, why: m.why, host: m.host, title: m.title, denied: !!m.denied }); } catch (e) {}
  if (m.k === 'end' || m.k === 'kick' || m.k === 'deny') { TG.guest = null; tgJob('tg-close', { id: G.id }); setTimeout(tgBridgeClose, 1500); }
}
function tgOnSignal(id, m) {
  if (!m || typeof m !== 'object') return;
  if (TG.host && TG.host.id === id) { if (m.to === 'host') tgHostSignal(TG.host, m); return; }
  if (TG.guest && TG.guest.id === id) tgGuestSignal(TG.guest, m);
}

/* together 화면(호스트 엔진 · 참가자 화면)이 부르는 기능 */
function tgIpc(ch, fn) {
  ipcMain.handle('fi:' + ch, async (e, ...a) => {
    const f = e.senderFrame; if (!f || f.parent || !/^finder:\/\/together\//i.test(f.url || '')) throw new Error('denied');
    return fn(e.sender, ...a);
  });
}
tgIpc('tg-role', wc => {
  if (TG.host && TG.host.engine && TG.host.engine.webContents === wc) return { role: 'host', me: TG.host.me.name, code: TG.host.code };
  return { role: 'viewer', busy: !!(TG.guest && TG.guest.wc !== wc), hosting: !!TG.host };
});
tgIpc('tg-join', (wc, code) => tgJoin(wc, code));
tgIpc('tg-leave', wc => { tgLeave(wc); return true; });
tgIpc('tg-signal', (wc, m) => {
  if (!m || typeof m !== 'object') return false;
  const H = TG.host, G = TG.guest;
  const msg = { k: String(m.k || ''), sdp: typeof m.sdp === 'string' ? m.sdp.slice(0, 20000) : undefined, cand: m.cand && typeof m.cand === 'object' ? m.cand : undefined };
  if (!['offer', 'answer', 'ice', 'ctrl-req'].includes(msg.k)) return false;
  if (H && H.engine && H.engine.webContents === wc) { const pid = String(m.to || ''); if (!H.peers.has(pid) || !['offer', 'ice'].includes(msg.k)) return false; tgSend(H.id, { ...msg, to: pid }); return true; }
  if (G && G.wc === wc) { if (!['answer', 'ice', 'ctrl-req'].includes(msg.k)) return false; tgSend(G.id, { ...msg, to: 'host', pid: G.pid }); return true; }
  return false;
});
tgIpc('tg-input', (wc, pid, ev) => { const H = TG.host; if (H && H.engine && H.engine.webContents === wc) tgInput(H, String(pid), ev); return true; });
tgIpc('tg-files', (wc, pid, fid, list) => { const H = TG.host; if (!(H && H.engine && H.engine.webContents === wc)) return false; return tgFiles(H, String(pid), fid, list); });
tgIpc('tg-peer-down', (wc, pid) => { const H = TG.host; if (H && H.engine && H.engine.webContents === wc) tgDrop(H, String(pid), false); return true; });
ipcMain.on('fs:tg-event', (e, id, m) => { if (String(id) === 'finder-ping') { if (fromPaticle(e)) { try { PLUS.onPing(m); } catch (x) {} } return; } if (TG.bw && e.sender === TG.bw && fromPaticle(e)) tgOnSignal(String(id), m); });
ipcMain.on('finder:tg-menu', (e, pos) => { const W = winOf(e); if (W) tgMenu(W, pos); });

let NOTIF = { at: 0, data: null };
async function notifRefresh(hidden) {
  const r = await paticleJob('notifs', {}, { hidden: !!hidden, timeout: hidden ? 40000 : 15000 });
  if (r && r.ok) { NOTIF = { at: Date.now(), data: r }; for (const W of wins.values()) if (!W.incognito) send(W, 'notifs', r); }
  return r;
}
setInterval(() => { if (bridgeWc(false)) notifRefresh(false); }, 10 * 60000);
ipcMain.handle('finder:notifs', (e, fresh) => { const W = winOf(e); if (!W || W.incognito) return { ok: false }; if (!fresh && NOTIF.data && Date.now() - NOTIF.at < 60000) return NOTIF.data; return notifRefresh(true); });

/* ================= 읽기 목록 (나중에 읽기) ================= */
function rlToggle(W, t) {
  if (!t || W.incognito) { send(W, 'toast', '시크릿 창에서는 읽기 목록에 넣지 않아요.'); return; }
  const u = t.lazy || t.url; if (!isWeb(u)) return;
  const i = DB.readlist.findIndex(x => x.url === u);
  if (i >= 0) { DB.readlist.splice(i, 1); DB.rlDel = DB.rlDel.filter(x => x.url !== u).concat({ url: u, ts: Date.now() }).slice(-500); send(W, 'toast', '읽기 목록에서 뺐어요.'); }
  else { DB.readlist.unshift({ url: u, title: t.title || u, ts: Date.now(), added: Date.now(), read: false }); DB.rlDel = DB.rlDel.filter(x => x.url !== u); send(W, 'toast', '읽기 목록에 넣었어요. 인터넷이 없어도 읽을 수 있게 글을 저장해 둘게요.'); try { PLUS.onReadlistAdd(t); } catch (e) {} }
  DB.readlist = DB.readlist.slice(0, 1000); saveDB(); syncSoon(); for (const X of wins.values()) sendTabs(X);
}
function rlMark(url, read) { const x = DB.readlist.find(r => r.url === url); if (x) { x.read = !!read; x.ts = Date.now(); saveDB(); syncSoon(); } }
const inReadlist = u => DB.readlist.some(x => x.url === u);
intHandle('readlist', () => DB.readlist.slice(0, 200));
intHandle('rl-open', (T, url) => { if (!isWeb(url)) return false; rlMark(url, true); if (T.W) { if (T.t && /^finder:\/\/newtab/i.test(T.t.url)) loadUrl(T.t, url); else newTab(T.W, url, true); } return true; });
intHandle('rl-mark', (T, url, read) => { rlMark(url, read); return true; });
intHandle('rl-remove', (T, url) => { DB.readlist = DB.readlist.filter(x => x.url !== url); DB.rlDel = DB.rlDel.concat({ url, ts: Date.now() }).slice(-500); saveDB(); syncSoon(); return true; });

/* ================= 하이라이트 · 메모 =================
   글을 고른 뒤 형광펜을 칠하면 그 글자와 앞뒤 몇 글자를 저장해 두었다가, 다음에 그 페이지를 열면 다시 칠한다
   (페이지 글자를 바꾸지 않고 브라우저의 하이라이트 기능으로만 칠함). 이 PC 에 저장하고, 동기화를 켜면 다른 PC 와 맞춘다. */
const HL_COLORS = { yellow: '노랑', green: '초록', pink: '분홍', blue: '파랑' };
const hlKey = u => { try { const x = new URL(u); x.hash = ''; return x.href; } catch (e) { return ''; } };
const hlClean = h => ({ id: String(h.id).slice(0, 40), quote: String(h.quote).slice(0, 2000), pre: String(h.pre || '').slice(0, 64), suf: String(h.suf || '').slice(0, 64), color: HL_COLORS[h.color] ? h.color : 'yellow', note: String(h.note || '').slice(0, 1000), ts: +h.ts || Date.now(), del: !!h.del, title: String(h.title || '').slice(0, 200) });
function hlForSync() { const out = {}; let n = 0; for (const [u, l] of Object.entries(DB.hl)) { if (n++ > 2000) break; out[u] = l.slice(0, 200); } return out; }
const hlLive = u => (DB.hl[hlKey(u)] || []).filter(h => !h.del);
ipcMain.handle('hl:list', e => { const T = tabByWc(e.sender); if (!T || e.senderFrame !== e.sender.mainFrame) return []; return hlLive(e.sender.getURL()).map(h => ({ id: h.id, quote: h.quote, pre: h.pre, suf: h.suf, color: h.color, note: h.note })); });
function hlPush(t) { try { t.view.webContents.send('hl:set', hlLive(t.url).map(h => ({ id: h.id, quote: h.quote, pre: h.pre, suf: h.suf, color: h.color, note: h.note }))); } catch (e) {} }
async function hlAdd(W, t, color, note) {
  if (!t || W.incognito || !isWeb(t.url)) { send(W, 'toast', W.incognito ? '시크릿 창에서는 하이라이트를 저장하지 않아요.' : '웹 페이지에서만 쓸 수 있어요.'); return; }
  const r = await t.view.webContents.executeJavaScriptInIsolatedWorld(1020, [{ code: `(()=>{const s=getSelection();if(!s||!s.rangeCount||s.isCollapsed)return null;const q=String(s).replace(/\\s+/g,' ').trim();if(!q)return null;const r=s.getRangeAt(0);const all=(document.body.innerText||'').replace(/\\s+/g,' ');const i=all.indexOf(q);return {quote:q.slice(0,2000),pre:i>0?all.slice(Math.max(0,i-32),i):'',suf:i>=0?all.slice(i+q.length,i+q.length+32):''};})()` }]).catch(() => null);
  if (!r) { send(W, 'toast', '칠할 글을 먼저 드래그해서 골라 주세요.'); return; }
  const k = hlKey(t.url);
  const h = hlClean({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...r, color, note, ts: Date.now(), title: t.title });
  DB.hl[k] = (DB.hl[k] || []).concat(h).slice(-200);
  const keys = Object.keys(DB.hl); if (keys.length > 3000) delete DB.hl[keys[0]];
  saveDB(); syncSoon(); hlPush(t); sendTabs(W);
  send(W, 'toast', note ? '메모와 함께 칠했어요.' : '형광펜으로 칠했어요. 주소창의 형광펜 단추에서 모아 볼 수 있어요.');
}
function hlEdit(W, t, id, patch) {
  const list = DB.hl[hlKey(t.url)] || []; const h = list.find(x => x.id === id); if (!h) return;
  if ('note' in patch) h.note = String(patch.note || '').slice(0, 1000);
  if ('color' in patch && HL_COLORS[patch.color]) h.color = patch.color;
  if (patch.del) { h.del = true; h.quote = h.quote.slice(0, 40); h.note = ''; }
  h.ts = Date.now(); saveDB(); syncSoon(); hlPush(t); sendTabs(W);
}
ipcMain.handle('finder:hl', e => { const W = winOf(e), t = W && W.tabs.get(W.active); if (!t) return []; return hlLive(t.url).map(h => ({ id: h.id, quote: h.quote, color: h.color, note: h.note, ts: h.ts })); });
ipcMain.on('finder:hl-act', (e, d) => {
  const W = winOf(e), t = W && W.tabs.get(W.active); if (!t || !d) return;
  if (d.act === 'add') hlAdd(W, t, HL_COLORS[d.color] ? d.color : 'yellow', String(d.note || ''));
  else if (d.act === 'go') { try { t.view.webContents.send('hl:go', String(d.id)); } catch (x) {} }
  else if (d.act === 'note') hlEdit(W, t, String(d.id), { note: d.note });
  else if (d.act === 'color') hlEdit(W, t, String(d.id), { color: d.color });
  else if (d.act === 'del') hlEdit(W, t, String(d.id), { del: true });
});
ipcMain.on('finder:rl-toggle', e => { const W = winOf(e); if (W) rlToggle(W, W.tabs.get(W.active)); });

/* ---------------- 명령 팔레트 (Ctrl+K) · 탭 검색 (Ctrl+Shift+A) ----------------
   열린 탭(모든 일반 창), 최근에 닫은 탭, 북마크, 방문 기록, Finder 기능을 한 칸에서 찾아 실행한다. */
/* ================= 0.5.0 3차: 스페이스 · 집중 모드 · 모든 사이트 어둡게 · 웹 패널 · 앱으로 설치 · 캡처 편집 ================= */

/* ---- 스페이스: 로그인·쿠키·사이트 저장공간을 따로 쓰는 창 (북마크·방문 기록은 같이 쓴다) ---- */
const SPACE_MAX = 8;
// sep: 로그인 따로 쓰기 (끄면 기본 스페이스와 로그인을 같이 쓰는, 탭 묶음만 다른 스페이스)
const spacePart = id => { const x = spaceOf(id); return x && x.sep ? 'persist:finder-sp-' + id : PARTITION; };
const spaceOf = id => (id && DB.spaces.find(s => s.id === id)) || null;
const spaceColor = c => (GCOLORS.some(g => g.k === c) ? c : 'blue');
function spaceAdd(name, color, o = {}) {
  if (DB.spaces.length >= SPACE_MAX) return null;
  const used = new Set(DB.spaces.map(s => s.color));
  const s = { id: require('crypto').randomBytes(4).toString('hex'), name: String(name || '').trim().slice(0, 24) || '스페이스 ' + (DB.spaces.length + 1),
    color: GCOLORS.some(g => g.k === color) ? color : (GCOLORS.find(g => !used.has(g.k)) || GCOLORS[0]).k,
    sep: !!o.sep, focus: !!o.focus, start: spaceStartOk(o.start) };
  DB.spaces.push(s); saveDB(); return s;
}
/* 스페이스를 열 때 처음 띄울 페이지: Paticle 홈 / 새 탭 / 직접 입력한 주소 */
function spaceStartOk(v) { v = String(v || ''); return v === 'home' || v === 'newtab' || (isWeb(v) && v.length < 2000) ? v : 'home'; }
function spaceStartUrl(id) { const x = spaceOf(id), v = x ? x.start : (DB.settings.newtab === 'home' ? 'home' : 'newtab'); return v === 'newtab' ? NEWTAB : v === 'home' ? homeUrl() : v; }
const SPACE_PRESETS = [
  { name: '업무', color: 'blue', sep: true, focus: false },
  { name: '공부', color: 'green', sep: false, focus: true },
  { name: '개인', color: 'pink', sep: false, focus: false },
];

/* ---- 같은 창에서 스페이스 바꾸기: 창마다 스페이스별 탭 묶음을 따로 갖고 있다가 갈아 끼운다 ---- */
const BUCKET_KEYS = ['order', 'active', 'split', 'closed', 'groups', 'gseq'];
const spaceTabCount = (W, id) => (W.space || '') === id ? W.order.length : ((W.buckets && W.buckets[id] && W.buckets[id].order.length) || (W.pend && W.pend[id] && W.pend[id].tabs.length) || 0);
function spaceSwitch(W, id, url) {
  if (!W || W.incognito || W.win.isDestroyed()) return;
  id = spaceOf(id) ? id : '';
  if ((W.space || '') === id) { if (url) newTab(W, url, true); return; }
  if (TG.host && TG.host.t && TG.host.t.W === W && W.order.includes(TG.host.t.id)) { send(W, 'toast', '화면 공유 중에는 스페이스를 바꿀 수 없어요.'); return; }
  W.splitWant = 0; send(W, 'split-pick', null);
  W.buckets = W.buckets || {};
  { const b = {}; BUCKET_KEYS.forEach(k => { b[k] = W[k]; }); W.buckets[W.space || ''] = b; }
  for (const v of [...W.shown]) { try { W.win.contentView.removeChildView(v); } catch (e) {} W.shown.delete(v); }
  const nb = W.buckets[id]; delete W.buckets[id];
  W.space = id; W.partition = spacePart(id);
  setupSession(session.fromPartition(W.partition), W.partition);
  if (nb) BUCKET_KEYS.forEach(k => { W[k] = nb[k]; });
  else { W.order = []; W.active = 0; W.split = null; W.closed = []; W.groups = new Map(); W.gseq = 0; }
  const sp = spaceOf(id);
  try { W.win.setTitle(sp ? 'Paticle Finder (' + sp.name + ')' : 'Paticle Finder'); } catch (e) {}
  if (!W.order.length) {
    const P = W.pend && W.pend[id];
    if (P) { delete W.pend[id]; restoreTabs(W, P); }
    else newTab(W, url || spaceStartUrl(id), true);
    if (P && url) newTab(W, url, true);
  } else {
    // 이 스페이스가 집중 스페이스면, 바꾸는 순간 막을 사이트를 막는다
    for (const tid of W.order) { const t = W.tabs.get(tid); if (t && !t.lazy && !t.focusHeld && focusBlocked(t.url, t)) { t.focusHeld = true; t.view.webContents.loadURL(focusPage(t.url, t)).catch(() => {}); } }
    activateTab(W, W.order.includes(W.active) ? W.active : W.order[0]);
    if (url) newTab(W, url, true);
  }
  W.layout(); sendTabs(W); saveSession(); fdevApply();
  send(W, 'toast', (sp ? sp.name : '기본') + ' 스페이스' + (sp && sp.focus ? ' · 집중 스페이스예요' : ''));
}
function restoreTabs(W, R) {
  const gmap = new Map();
  for (const g of (Array.isArray(R.groups) ? R.groups : [])) { if (!g || !g.id) continue; const gid = ++W.gseq; gmap.set(g.id, gid); W.groups.set(gid, { id: gid, name: String(g.name || '').slice(0, 40), color: GCOLORS.some(c => c.k === g.color) ? g.color : 'blue', collapsed: !!g.collapsed }); }
  const act = Math.min(Math.max(0, R.active | 0), R.tabs.length - 1);
  const made = R.tabs.map((x, i) => TABKIT.seenFrom(newTab(W, x.url, false, 0, { lazy: i !== act, title: x.title, pinned: !!x.pinned, group: gmap.get(x.g) || 0 }), x));
  cleanGroups(W);
  if (made[act]) activateTab(W, made[act].id);
}
/** 창이 닫히기 직전처럼, 지금 스페이스에 탭이 하나도 없을 때 다른 스페이스로 넘어간다 */
function spaceFallback(W) {
  const ids = Object.keys(W.buckets || {}).filter(k => W.buckets[k] && W.buckets[k].order.length).concat(Object.keys(W.pend || {}));
  if (!ids.length) return false;
  spaceSwitchEmpty(W, ids.includes('') ? '' : ids[0]);
  return true;
}
function spaceSwitchEmpty(W, id) {
  const before = W.space || '';
  spaceSwitch(W, id);
  if (W.buckets) delete W.buckets[before];
}
function spaceSet(id, patch) {
  const s = spaceOf(id); if (!s || !patch) return false;
  if (typeof patch.name === 'string') s.name = patch.name.trim().slice(0, 24) || s.name;
  if (patch.color) s.color = spaceColor(patch.color);
  if (typeof patch.sep === 'boolean') s.sep = patch.sep;
  if (patch.start !== undefined) s.start = spaceStartOk(patch.start);
  if (typeof patch.focus === 'boolean' && patch.focus !== s.focus) {
    s.focus = patch.focus;
    for (const W of wins.values()) for (const t of W.tabs.values()) {
      if (t.space !== id || t.lazy) continue;
      if (s.focus && !t.focusHeld && focusBlocked(t.url, t)) { t.focusHeld = true; t.view.webContents.loadURL(focusPage(t.url, t)).catch(() => {}); }
      else if (!s.focus && t.focusHeld && !focusBlocked(t.url, t)) { t.focusHeld = false; loadUrl(t, t.url); }
    }
  }
  saveDB();
  for (const W of wins.values()) { if (W.space === id) { try { W.win.setTitle('Paticle Finder (' + s.name + ')'); } catch (e) {} } sendTabs(W); }
  return true;
}
async function spaceDel(id, parentWin) {
  const s = spaceOf(id); if (!s) return false;
  const opts = { type: 'warning', buttons: ['삭제', '취소'], defaultId: 1, cancelId: 1, title: '스페이스 삭제', message: `'${s.name}' 스페이스를 지울까요?`, detail: '이 스페이스의 창을 닫고, 이 스페이스에 남은 로그인·쿠키·사이트 데이터를 모두 지워요. 북마크와 방문 기록은 그대로예요.' };
  const r = await (parentWin ? dialog.showMessageBox(parentWin, opts) : dialog.showMessageBox(opts));
  if (r.response !== 0) return false;
  const part = s.sep ? spacePart(id) : '';
  for (const W of [...wins.values()]) {
    if (W.buckets && W.buckets[id]) { for (const tid of W.buckets[id].order) { const t = W.tabs.get(tid); if (t) { W.tabs.delete(tid); try { t.view.webContents.close(); } catch (e) {} } } delete W.buckets[id]; }
    if (W.pend) delete W.pend[id];
    if (W.space === id) {
      const others = Object.keys(W.buckets || {}).filter(k => W.buckets[k].order.length);
      if (others.length) { const old = W.order.slice(); spaceSwitch(W, others.includes('') ? '' : others[0]); if (W.buckets) delete W.buckets[id]; for (const tid of old) { const t = W.tabs.get(tid); if (t) { W.tabs.delete(tid); try { t.view.webContents.close(); } catch (e) {} } } }
      else { try { W.win.close(); } catch (e) {} }
    }
  }
  for (const a of DB.apps) if (a.space === id) a.space = '';
  DB.spaces = DB.spaces.filter(x => x.id !== id); saveDB();
  for (const W of wins.values()) sendTabs(W);
  if (part) { try { const ses = session.fromPartition(part); await ses.clearStorageData(); await ses.clearCache(); } catch (e) {} }
  return true;
}
/** 그 스페이스의 창이 있으면 새 탭으로, 없으면 새 창으로 연다 */
function spaceOpen(id, url, W) {
  id = spaceOf(id) ? id : '';
  W = W && !W.incognito ? W : ([...wins.values()].filter(X => !X.incognito && !X.win.isDestroyed()).sort((a, b) => (b.win.isFocused() ? 1 : 0) - (a.win.isFocused() ? 1 : 0))[0]);
  if (!W) return createWindow({ space: id, url: url || spaceStartUrl(id) });
  spaceSwitch(W, id, url);
  if (W.win.isMinimized()) W.win.restore(); W.win.focus();
  return W;
}
function spaceNewWindow(id, url) { id = spaceOf(id) ? id : ''; return createWindow({ space: id, url: url || spaceStartUrl(id) }); }
function spaceItems(W, url) {
  const cur = W ? W.space || '' : null;
  const go = id => () => spaceOpen(id, url, W);
  const all = [{ id: '', name: '기본' }].concat(DB.spaces);
  return [
    ...all.map(s => ({ label: s.name + (s.focus ? ' · 집중' : '') + (s.sep ? ' · 로그인 따로' : ''), type: 'radio', checked: cur === s.id, click: go(s.id) })),
    { type: 'separator' },
    { label: '새 창으로 열기', submenu: all.map(s => ({ label: s.name, click: () => spaceNewWindow(s.id, url) })) },
    { label: '새 스페이스 만들기', enabled: DB.spaces.length < SPACE_MAX, click: () => { const s = spaceAdd(); if (s) spaceOpen(s.id, url, W); } },
    { label: '스페이스 관리', click: () => { const X = W || [...wins.values()][0]; if (X) openInternal(X, 'settings'); } },
  ];
}
function spaceMenu(W, pos) {
  Menu.buildFromTemplate(spaceItems(W, null)).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || TOP) });
}

/* ---- 집중 모드: 정한 시간 동안 딴짓 사이트를 막는다 ---- */
const FOCUS_DEF = ['youtube.com', 'instagram.com', 'tiktok.com', 'x.com', 'twitter.com', 'facebook.com', 'threads.net', 'netflix.com', 'twitch.tv', 'reddit.com', 'chzzk.naver.com', 'sooplive.co.kr', 'afreecatv.com', 'tving.com', 'wavve.com', 'coupangplay.com', 'disneyplus.com', 'comic.naver.com', 'webtoon.kakao.com'];
const FOCUS_PREFIX = 'data:text/html;charset=utf-8,%3C!--finder-focus';
const focusOn = () => DB.focus.until > Date.now();
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (e) { return ''; } };
function focusSpaceOf(t) { const x = t && t.W && !t.W.incognito ? spaceOf(t.space) : null; return x && x.focus ? x : null; }
function focusBlocked(u, t) {
  if (!(focusOn() || focusSpaceOf(t)) || !isWeb(u)) return false;
  const h = hostOf(u); return !!h && DB.focus.block.some(b => h === b || h.endsWith('.' + b));
}
function focusPage(u, t) {
  const esc = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fs_ = !focusOn() && focusSpaceOf(t);
  const d = new Date(DB.focus.until), end = fs_ ? null : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const html = `<!--finder-focus--><!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>집중하는 중</title><style>body{font-family:system-ui,'Malgun Gothic',sans-serif;background:#0f1115;color:#e8eaed;display:flex;align-items:center;justify-content:center;min-height:92vh;margin:0}.b{max-width:520px;padding:28px;text-align:center}.r{width:72px;height:72px;margin:0 auto 18px;border-radius:50%;border:6px solid #3b82f6;border-right-color:transparent;transform:rotate(-45deg)}h1{font-size:24px;margin:0 0 10px}p{color:#9aa0a6;line-height:1.7;margin:0}b{color:#e8eaed}</style></head><body><div class="b"><div class="r"></div>${fs_ ? `<h1>${esc(fs_.name)} 스페이스는 집중 스페이스예요</h1><p><b>${esc(hostOf(u))}</b> 는 이 스페이스에서 열지 않아요.<br>다른 스페이스로 바꾸면 열 수 있어요. 막을 사이트는 설정 → 스페이스에서 고칠 수 있어요.</p>` : `<h1>지금은 집중하는 시간이에요</h1><p><b>${esc(hostOf(u))}</b> 는 집중 모드가 끝나는 <b>${end}</b> 까지 쉬어 가요.<br>끝나면 이 탭이 원래 페이지로 돌아가요. 일찍 끝내려면 주소창 오른쪽의 집중 단추를 누르세요.</p>`}</div></body></html>`;
  return FOCUS_PREFIX + encodeURIComponent(html.slice('<!--finder-focus'.length));
}
let focusT = 0;
function focusSchedule() { clearTimeout(focusT); if (focusOn()) focusT = setTimeout(() => focusStop(true), Math.min(DB.focus.until - Date.now(), 2 ** 31 - 1)); }
function focusBroadcast() { for (const W of wins.values()) sendTabs(W); }
function focusStart(mins) {
  mins = Math.max(5, Math.min(480, Math.round(+mins || 25)));
  DB.focus.until = Date.now() + mins * 60000; DB.focus.mins = mins; saveDB();
  focusSchedule();
  for (const W of wins.values()) for (const t of W.tabs.values()) if (!t.lazy && focusBlocked(t.url, t)) { t.focusHeld = true; t.view.webContents.loadURL(focusPage(t.url, t)).catch(() => {}); }
  focusBroadcast();
}
function focusStop(done) {
  DB.focus.until = 0; saveDB(); clearTimeout(focusT);
  for (const W of wins.values()) for (const t of W.tabs.values()) if (t.focusHeld && !focusSpaceOf(t)) { t.focusHeld = false; loadUrl(t, t.url); }
  focusBroadcast();
  if (done) { try { if (Notification.isSupported()) new Notification({ title: '집중 시간이 끝났어요', body: '수고했어요. 막아 두었던 사이트를 다시 열 수 있어요.', icon: path.join(__dirname, 'finder-icon.png') }).show(); } catch (e) {} }
}
function focusAdd(mins) { if (!focusOn()) return; DB.focus.until += mins * 60000; saveDB(); focusSchedule(); focusBroadcast(); }
async function focusMenu(W, pos) {
  const items = focusOn() ? [
    { label: '10분 더', click: () => focusAdd(10) },
    { label: '30분 더', click: () => focusAdd(30) },
    { type: 'separator' },
    { label: '지금 끝내기', click: async () => { const r = await dialog.showMessageBox(W.win, { type: 'question', buttons: ['끝내기', '계속 집중'], defaultId: 1, cancelId: 1, title: '집중 모드', message: '집중 모드를 지금 끝낼까요?' }); if (r.response === 0) focusStop(false); } },
  ] : [
    ...[[25, '25분 (뽀모도로)'], [50, '50분'], [90, '1시간 30분'], [120, '2시간']].map(([m, n]) => ({ label: n + ' 집중하기', click: () => focusStart(m) })),
  ];
  items.push({ type: 'separator' }, { label: '막을 사이트 고치기', click: () => openInternal(W, 'settings') });
  Menu.buildFromTemplate(items).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || TOP) });
}

/* ---- 모든 사이트 어둡게: 밝은 사이트만 색을 뒤집는다 (이미 어두운 사이트·사진·영상은 그대로) ---- */
const DARK_CSS = 'html{filter:invert(.9) hue-rotate(180deg)!important;background:#fff!important}img,video,picture,canvas,embed,object,iframe,svg image,[style*="background-image"]{filter:invert(1) hue-rotate(180deg)!important}';
const DARK_PROBE = `(()=>{const c=e=>{if(!e)return null;const m=getComputedStyle(e).backgroundColor.match(/[\\d.]+/g);if(!m)return null;if(m.length>3&&+m[3]<0.1)return null;return (0.299*m[0]+0.587*m[1]+0.114*m[2])/255;};let v=c(document.body);if(v===null)v=c(document.documentElement);const meta=(document.querySelector('meta[name="color-scheme"]')||{}).content||'';return {lum:v===null?1:v,dark:/dark/.test(meta)&&!/light/.test(meta)};})()`;
const noDark = u => !!(DB.site[siteKey(u)] || {}).nodark;
async function darkApply(t) {
  let wc; try { wc = t.view.webContents; if (wc.isDestroyed()) return; } catch (e) { return; }
  const want = DB.settings.darkSites && isWeb(t.url) && !noDark(t.url) && !t.readerOn;
  if (!want) { if (t.darkKey) { const k = t.darkKey; t.darkKey = null; wc.removeInsertedCSS(k).catch(() => {}); } return; }
  if (t.darkKey || t.darkBusy) return;
  t.darkBusy = true;
  try {
    const r = await wc.executeJavaScriptInIsolatedWorld(1030, [{ code: DARK_PROBE }]);
    if (r && r.lum >= 0.45 && !r.dark && !t.darkKey) t.darkKey = await wc.insertCSS(DARK_CSS);
  } catch (e) {} finally { t.darkBusy = false; }
}
function darkAll() { for (const W of wins.values()) for (const t of W.tabs.values()) if (!t.lazy) darkApply(t); }
function darkToggle(on) { DB.settings.darkSites = !!on; DB.setT = Date.now(); saveDB(); darkAll(); }
function darkSiteToggle(t) { siteSet(siteKey(t.url), { nodark: !noDark(t.url) }); for (const W of wins.values()) for (const x of W.tabs.values()) if (!x.lazy && siteKey(x.url) === siteKey(t.url)) darkApply(x); }

/* ---- 웹 패널: 아무 사이트나 옆 칸에 띄워 둔다 (휴대폰 화면으로) ---- */
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + process.versions.chrome + ' Mobile Safari/537.36';
const webPanelOf = key => (/^w:/.test(key || '') && DB.webPanels.find(p => 'w:' + p.id === key)) || null;
function webPanelAdd(W, t) {
  if (!t || !isWeb(t.url)) return;
  if (DB.webPanels.length >= 12) { send(W, 'toast', '웹 패널은 12개까지 둘 수 있어요.'); return; }
  let p = DB.webPanels.find(x => x.url === t.url);
  if (!p) { p = { id: require('crypto').randomBytes(4).toString('hex'), url: t.url, title: String(t.title || hostOf(t.url)).slice(0, 40) }; DB.webPanels.push(p); saveDB(); }
  openSide(W, 'w:' + p.id);
  send(W, 'toast', '웹 패널에 넣었어요. 사이드바 단추로 언제든 열 수 있어요.');
}
function webPanelDel(W, id) {
  DB.webPanels = DB.webPanels.filter(p => p.id !== id); saveDB();
  for (const X of wins.values()) if (X.side && X.side.panel === 'w:' + id) { X.side.panel = ''; closeSide(X); }
}

/* ---- 앱으로 설치: 사이트를 탭·주소창 없는 창으로 (Windows 시작 메뉴·바탕 화면 바로 가기) ---- */
const APP_WINS = new Map();
const appOf = id => DB.apps.find(a => a.id === id) || null;
const regDom = h => { const p = String(h || '').split('.'); return p.length > 2 && /^(co|or|go|ne|ac|re|pe|com|net|org)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? p.slice(-3).join('.') : p.slice(-2).join('.'); };
const sameSite = (a, b) => { const x = hostOf(a), y = hostOf(b); return !!x && regDom(x) === regDom(y); };
function appIconImage(a) {
  try { if (a.icon && /^data:image\//.test(a.icon)) { const im = nativeImage.createFromDataURL(a.icon); if (!im.isEmpty()) return im; } } catch (e) {}
  return nativeImage.createFromPath(path.join(__dirname, 'finder-icon.png'));
}
function pngToIco(img) {
  const p = img.resize({ width: 64, height: 64, quality: 'best' }).toPNG();
  const h = Buffer.alloc(22);
  h.writeUInt16LE(0, 0); h.writeUInt16LE(1, 2); h.writeUInt16LE(1, 4);
  h[6] = 64; h[7] = 64; h[8] = 0; h[9] = 0; h.writeUInt16LE(1, 10); h.writeUInt16LE(32, 12); h.writeUInt32LE(p.length, 14); h.writeUInt32LE(22, 18);
  return Buffer.concat([h, p]);
}
const appDir = () => path.join(app.getPath('userData'), 'apps');
const lnkName = a => String(a.name || '앱').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || '앱';
const lnkPaths = a => { try { return [path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', lnkName(a) + '.lnk'), path.join(app.getPath('desktop'), lnkName(a) + '.lnk')]; } catch (e) { return []; } };
const canShortcut = () => process.platform === 'win32' && !process.windowsStore && app.isPackaged;
function appShortcut(a) {
  if (!canShortcut()) return false;
  try {
    fs.mkdirSync(appDir(), { recursive: true });
    const ico = path.join(appDir(), a.id + '.ico'); fs.writeFileSync(ico, pngToIco(appIconImage(a)));
    let ok = false;
    for (const f of lnkPaths(a)) { try { ok = shell.writeShortcutLink(f, 'create', { target: process.execPath, args: '--finder-app=' + a.id, icon: ico, iconIndex: 0, description: a.name + ' (Paticle Finder 앱)', appUserModelId: 'com.paticle.finder.app.' + a.id }) || ok; } catch (e) {} }
    return ok;
  } catch (e) { return false; }
}
function openInBrowser(u, space) {
  const W = [...wins.values()].find(X => !X.incognito && (X.space || '') === (space || '') && !X.win.isDestroyed());
  if (W) { newTab(W, u, true); if (W.win.isMinimized()) W.win.restore(); W.win.focus(); } else createWindow({ url: u, space: space || '' });
}
function appInstall(W, t) {
  if (!t || !isWeb(t.url)) return;
  let a = DB.apps.find(x => sameSite(x.url, t.url) && (x.space || '') === (W.space || ''));
  if (!a) {
    if (DB.apps.length >= 40) { send(W, 'toast', '앱은 40개까지 설치할 수 있어요.'); return; }
    const ic = DB.icons[iconHost(t.url)];
    a = { id: require('crypto').randomBytes(4).toString('hex'), url: t.url, name: String(t.title || hostOf(t.url)).split(/\s[-|·–—]\s/)[0].trim().slice(0, 40) || hostOf(t.url), icon: ic && ic.d || (/^data:image\//.test(t.favicon || '') ? t.favicon : ''), space: W.space || '', ts: Date.now() };
    DB.apps.push(a); saveDB();
  }
  const sc = appShortcut(a);
  appOpen(a.id);
  send(W, 'toast', sc ? `'${a.name}' 앱을 설치했어요. 시작 메뉴와 바탕 화면에서도 열 수 있어요.` : `'${a.name}' 앱을 설치했어요. 메뉴의 '설치한 앱'에서 열 수 있어요.`);
}
function appRemove(id) {
  const a = appOf(id); if (!a) return false;
  const w = APP_WINS.get(id); if (w && !w.isDestroyed()) w.close();
  for (const f of lnkPaths(a)) { try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (e) {} }
  try { fs.unlinkSync(path.join(appDir(), id + '.ico')); } catch (e) {}
  DB.apps = DB.apps.filter(x => x.id !== id); saveDB(); return true;
}
function appOpen(id) {
  const a = appOf(id); if (!a) return null;
  const ex = APP_WINS.get(id);
  if (ex && !ex.isDestroyed()) { if (ex.isMinimized()) ex.restore(); ex.focus(); return ex; }
  const part = spacePart(spaceOf(a.space) ? a.space : '');
  setupSession(session.fromPartition(part), part);
  const fb = fitBounds(a.bounds) || {};
  const w = new BrowserWindow({ width: fb.width || 1100, height: fb.height || 760, x: fb.x, y: fb.y, minWidth: 360, minHeight: 300, title: a.name, icon: appIconImage(a), autoHideMenuBar: true, backgroundColor: '#ffffff',
    webPreferences: { partition: part, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, safeDialogs: true, spellcheck: true } });
  w.removeMenu();
  if (canShortcut() && typeof w.setAppDetails === 'function') { try { w.setAppDetails({ appId: 'com.paticle.finder.app.' + id, appIconPath: path.join(appDir(), id + '.ico'), relaunchCommand: `"${process.execPath}" --finder-app=${id}`, relaunchDisplayName: a.name }); } catch (e) {} }
  APP_WINS.set(id, w);
  const wc = w.webContents;
  wc.on('page-title-updated', (e, title) => { e.preventDefault(); w.setTitle(title && title !== a.name ? a.name + ': ' + title : a.name); });
  wc.on('will-navigate', (e, u) => {
    if (/^https?:/i.test(u)) { if (!sameSite(u, a.url)) { e.preventDefault(); openInBrowser(u, a.space); } }
    else if (!/^(about|data|blob):/i.test(u)) { e.preventDefault(); if (/^(mailto|tel):/i.test(u)) shell.openExternal(u).catch(() => {}); }
  });
  wc.setWindowOpenHandler(({ url: u, disposition }) => {
    if (disposition === 'new-window' && (/^https?:/i.test(u) || u === 'about:blank')) return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, autoHideMenuBar: true, webPreferences: { partition: part, contextIsolation: true, nodeIntegration: false, sandbox: true } } };
    if (/^https?:/i.test(u)) openInBrowser(u, a.space);
    return { action: 'deny' };
  });
  wc.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    const c = i.control || i.meta, k = String(i.key).toLowerCase();
    if (k === 'f5' || (c && k === 'r')) { e.preventDefault(); wc.reload(); }
    else if (i.alt && k === 'arrowleft') { e.preventDefault(); if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
    else if (i.alt && k === 'arrowright') { e.preventDefault(); if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }
    else if (c && k === 'w') { e.preventDefault(); w.close(); }
    else if (c && (k === '=' || k === '+')) { e.preventDefault(); wc.setZoomFactor(Math.min(3, wc.getZoomFactor() + 0.1)); }
    else if (c && k === '-') { e.preventDefault(); wc.setZoomFactor(Math.max(0.3, wc.getZoomFactor() - 0.1)); }
    else if (c && k === '0') { e.preventDefault(); wc.setZoomFactor(1); }
    else if (k === 'f12') { e.preventDefault(); wc.toggleDevTools(); }
  });
  wc.on('context-menu', (_e, p) => {
    const items = [];
    if (p.linkURL && /^https?:/i.test(p.linkURL)) items.push({ label: 'Finder 에서 링크 열기', click: () => openInBrowser(p.linkURL, a.space) }, { label: '링크 주소 복사', click: () => clipboard.writeText(p.linkURL) }, { type: 'separator' });
    if (p.isEditable) items.push({ label: '잘라내기', enabled: p.editFlags.canCut, click: () => wc.cut() }, { label: '복사', enabled: p.editFlags.canCopy, click: () => wc.copy() }, { label: '붙여넣기', enabled: p.editFlags.canPaste, click: () => wc.paste() }, { type: 'separator' });
    else if (p.selectionText) items.push({ label: '복사', click: () => wc.copy() }, { type: 'separator' });
    items.push({ label: '뒤로', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() }, { label: '앞으로', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() }, { label: '새로고침', click: () => wc.reload() },
      { type: 'separator' }, { label: 'Finder 에서 이 페이지 열기', click: () => openInBrowser(wc.getURL(), a.space) }, { label: '주소 복사', click: () => clipboard.writeText(wc.getURL()) });
    Menu.buildFromTemplate(items).popup({ window: w });
  });
  const at = { view: { webContents: wc }, url: '' };
  wc.on('dom-ready', () => { at.darkKey = null; at.url = wc.getURL(); if (DB.settings.darkSites) darkApply(at); });
  w.on('close', () => { try { a.bounds = w.getNormalBounds(); saveDB(); } catch (e) {} });
  w.on('closed', () => { if (APP_WINS.get(id) === w) APP_WINS.delete(id); });
  wc.loadURL(a.url).catch(() => {});
  return w;
}
function appsItems(W, t) {
  return [
    { label: '이 사이트를 앱으로 설치', enabled: !!(t && isWeb(t.url) && !W.incognito), click: () => appInstall(W, t) },
    ...(DB.apps.length ? [{ type: 'separator' }, ...DB.apps.slice(0, 30).map(a => ({ label: a.name, click: () => appOpen(a.id) }))] : []),
    ...(DB.apps.length ? [{ type: 'separator' }, { label: '설치한 앱 관리', click: () => openInternal(W, 'settings') }] : []),
  ];
}
const argApp = argv => { for (const a of (argv || [])) { const m = /^--finder-app=([0-9a-f]{8})$/.exec(a); if (m) return m[1]; } return ''; };

/* ---- 캡처 편집: 찍은 그림을 새 탭의 편집기로 (펜 · 형광펜 · 네모 · 화살표 · 글자 · 모자이크 · 자르기) ---- */
const CAPS = new Map(); let capSeq = 0;
function capEdit(W, t, png) {
  const id = ++capSeq; CAPS.set(id, { png, title: t && t.title || '', url: t && t.url || '' });
  while (CAPS.size > 6) CAPS.delete(CAPS.keys().next().value);
  newTab(W, 'finder://capture/#' + id, true, t ? t.id : 0);
}

/* ================= 페이지 번역 (영어 → 한국어, 이 컴퓨터 안에서) =================
   - 번역 엔진(finder-translate.exe)은 설치 파일 안에 들어 있고, 모델(약 250MB)은 처음 번역할 때
     이 저장소의 Release "translate-model-1" 에서 한 번 받아 사용자 폴더에 풀어 둔다. 그 뒤로는 인터넷 없이 번역한다.
   - 페이지의 글은 이 컴퓨터 밖으로 나가지 않는다. 같은 문장은 기억해 두고 다시 번역하지 않는다.
   - 크롬처럼: 영어 페이지를 열면 주소창에 번역 단추가 생기고, 사이트마다 한 번 "번역할까요?"를 물어본다. */
const TR_REL = process.env.FINDER_TR_BASE || 'https://github.com/rookieboys1219/Paticle-Finder/releases/download/translate-model-1/';
const TR_ZIP = 'finder-translate-model.zip';
const TR = { proc: null, readyP: null, seq: 0, wait: new Map(), idleT: 0, dl: null, dlP: null, cache: null, cacheT: 0, offered: new Set(), pushT: 0 };
const trExe = () => path.join(app.isPackaged ? process.resourcesPath : __dirname, 'local-translation', 'finder-translate', process.platform === 'win32' ? 'finder-translate.exe' : 'finder-translate');
const trModelDir = () => path.join(app.getPath('userData'), 'translate-model');
const trHasEngine = () => { try { return fs.existsSync(trExe()); } catch (e) { return false; } };
const trHasModel = () => { try { return fs.existsSync(path.join(trModelDir(), 'manifest.json')) && fs.existsSync(path.join(trModelDir(), 'model.bin')); } catch (e) { return false; } };
function trModelInfo() {
  if (!trHasModel()) return null;
  let size = 0, man = {};
  try { for (const n of fs.readdirSync(trModelDir())) { try { size += fs.statSync(path.join(trModelDir(), n)).size; } catch (e) {} } } catch (e) {}
  try { man = JSON.parse(fs.readFileSync(path.join(trModelDir(), 'manifest.json'), 'utf8')); } catch (e) {}
  return { size, model: String(man.model || ''), license: String(man.license || ''), by: String(man.by || '') };
}
const noTr = u => !!(DB.site[siteKey(u)] || {}).notr;
function trPush() { if (TR.pushT) return; TR.pushT = setTimeout(() => { TR.pushT = 0; for (const W of wins.values()) sendTabs(W); }, 200); }

/* 번역 기억 (같은 문장은 다시 번역하지 않는다). 최대 2만 문장, 사용자 폴더에 저장 */
const trCacheFile = () => path.join(app.getPath('userData'), 'translate-cache.json');
function trCache() {
  if (TR.cache) return TR.cache;
  TR.cache = new Map();
  try { const j = JSON.parse(fs.readFileSync(trCacheFile(), 'utf8')); if (Array.isArray(j)) for (const [k, v] of j.slice(-20000)) if (typeof k === 'string' && typeof v === 'string') TR.cache.set(k, v); } catch (e) {}
  return TR.cache;
}
function trCachePut(k, v) {
  const c = trCache(); c.delete(k); c.set(k, v);
  while (c.size > 20000) c.delete(c.keys().next().value);
  clearTimeout(TR.cacheT); TR.cacheT = setTimeout(() => { try { fs.writeFileSync(trCacheFile(), JSON.stringify([...c])); } catch (e) {} }, 3000);
}

/* 모델 받기: Release 의 zip 을 받아(해시 확인) 사용자 폴더에 푼다. 진행률은 탭 상태로 화면에 보인다 */
function trDownload() {
  if (TR.dlP) return TR.dlP;
  TR.dl = { got: 0, total: 0 }; trPush();
  TR.dlP = (async () => {
    const ses = session.fromPartition(PARTITION);
    let want = '';
    try { const h = await ses.fetch(TR_REL + TR_ZIP + '.sha256', { cache: 'no-store' }); if (h.ok) want = (await h.text()).trim().split(/\s+/)[0].toLowerCase(); } catch (e) {}
    const r = await ses.fetch(TR_REL + TR_ZIP, { cache: 'no-store' });
    if (!r.ok || !r.body) throw new Error(r.status === 404 ? 'NOMODEL' : 'HTTP ' + r.status);
    const total = +r.headers.get('content-length') || 0;
    const tmp = path.join(app.getPath('temp'), 'finder-translate-' + Date.now() + '.zip');
    const hash = require('crypto').createHash('sha256'), out = fs.createWriteStream(tmp);
    const reader = r.body.getReader(); let got = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        const b = Buffer.from(value); got += b.length; hash.update(b);
        if (!out.write(b)) await new Promise(res => out.once('drain', res));
        TR.dl = { got, total }; trPush();
      }
      await new Promise((res, rej) => out.end(err => (err ? rej(err) : res())));
      if (want && hash.digest('hex') !== want) throw new Error('HASH');
      const dest = trModelDir(), stage = dest + '-new';
      fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
      const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'unzip';
      const args = process.platform === 'win32' ? ['-xf', tmp, '-C', stage] : ['-q', tmp, '-d', stage];
      await new Promise((res, rej) => execFile(tar, args, { windowsHide: true }, e => (e ? rej(e) : res())));
      let root = stage;
      if (!fs.existsSync(path.join(root, 'manifest.json'))) { const sub = fs.readdirSync(stage).map(n => path.join(stage, n)).find(p => fs.existsSync(path.join(p, 'manifest.json'))); if (!sub) throw new Error('BADZIP'); root = sub; }
      trStop();
      fs.rmSync(dest, { recursive: true, force: true });
      fs.renameSync(root, dest);
      fs.rmSync(stage, { recursive: true, force: true });
    } finally { try { fs.rmSync(tmp, { force: true }); } catch (e) {} }
  })().finally(() => { TR.dl = null; TR.dlP = null; trPush(); });
  return TR.dlP;
}

/* 엔진 프로세스: 필요할 때 켜고, 3분 동안 안 쓰면 끈다 */
function trStart() {
  if (TR.proc && TR.readyP) return TR.readyP;
  const child = require('child_process').spawn(trExe(), [trModelDir()], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  TR.proc = child;
  let ok, fail; TR.readyP = new Promise((a, b) => { ok = a; fail = b; }); TR.readyP.catch(() => {});
  const rl = require('readline').createInterface({ input: child.stdout });
  rl.on('line', line => {
    let m; try { m = JSON.parse(line); } catch (e) { return; }
    if ('ready' in m) { m.ready ? ok() : fail(new Error('MODEL ' + (m.error || ''))); return; }
    const w = TR.wait.get(m.id); if (!w) return;
    TR.wait.delete(m.id); clearTimeout(w.to);
    m.error ? w.rej(new Error(m.error)) : w.res(Array.isArray(m.out) ? m.out : []);
  });
  const dead = () => {
    if (TR.proc === child) { TR.proc = null; TR.readyP = null; }
    fail(new Error('ENGINE'));
    for (const w of TR.wait.values()) { clearTimeout(w.to); w.rej(new Error('ENGINE')); }
    TR.wait.clear();
  };
  child.on('exit', dead); child.on('error', dead); child.stdin.on('error', () => {});
  return TR.readyP;
}
function trStop() { const p = TR.proc; TR.proc = null; TR.readyP = null; if (p) { try { p.kill(); } catch (e) {} } }
async function trLocal(texts, keep) {   // PC 안의 모델로 번역 (keep: 번역 기억에 남길지)
  const c = trCache(), out = new Array(texts.length), need = [], at = [];
  texts.forEach((t, i) => { const v = c.get(t); if (v != null) out[i] = v; else { need.push(t); at.push(i); } });
  if (need.length) {
    await trStart();
    const id = ++TR.seq;
    const res = await new Promise((resolve, reject) => {
      const to = setTimeout(() => { TR.wait.delete(id); reject(new Error('TIMEOUT')); }, 180000);
      TR.wait.set(id, { res: resolve, rej: reject, to });
      try { TR.proc.stdin.write(JSON.stringify({ id, texts: need }) + '\n'); } catch (e) { clearTimeout(to); TR.wait.delete(id); reject(e); }
    });
    res.forEach((v, k) => { out[at[k]] = v; if (v && keep) trCachePut(need[k], v); });
  }
  clearTimeout(TR.idleT); TR.idleT = setTimeout(trStop, 3 * 60000);
  return out;
}

/* 0.8.1 온라인 번역: 크롬과 같은 구글 번역 서버로 번역해서 정확하고, 영어 말고 일본어 · 중국어 같은 다른 언어도 번역한다.
   설정에서 "이 컴퓨터 안에서만" 을 고르거나 시크릿 창이면 예전처럼 PC 안의 모델로 번역한다.
   온라인 번역이 안 되면 (인터넷 끊김 등) PC 모델이 있을 때 그걸로 이어서 번역한다. */
const TR_GKEY = 'AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520';
const trOnlineOn = W => DB.settings.trMode !== 'local' && !(W && W.incognito);
const trLocalReady = () => trHasEngine() && trHasModel();
const trEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const trUnesc = s => String(s == null ? '' : s).replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
async function trFetch(url, opt, ms) {
  const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), ms || 20000);
  try { return await session.fromPartition(PARTITION).fetch(url, { ...opt, signal: ctrl.signal, cache: 'no-store' }); }
  catch (e) { throw new Error(ctrl.signal.aborted ? 'ONLINE_TIMEOUT' : 'ONLINE'); }
  finally { clearTimeout(to); }
}
async function trPaBatch(texts) {   // 여러 문단을 한 번에 (크롬 번역과 같은 서버)
  const r = await trFetch('https://translate-pa.googleapis.com/v1/translateHtml', { method: 'POST', headers: { 'Content-Type': 'application/json+protobuf', 'X-Goog-API-Key': TR_GKEY }, body: JSON.stringify([[texts.map(trEsc), 'auto', 'ko'], 'te_lib']) });
  if (!r.ok) throw new Error(r.status === 429 ? 'ONLINE_BUSY' : 'ONLINE_HTTP ' + r.status);
  const j = await r.json();
  if (!Array.isArray(j) || !Array.isArray(j[0]) || j[0].length !== texts.length) throw new Error('ONLINE_BAD');
  return { out: j[0].map(trUnesc), langs: Array.isArray(j[1]) ? j[1] : [] };
}
async function trGtxOne(text) {     // 예비 서버: 한 문단씩
  const q = 'client=gtx&sl=auto&tl=ko&dt=t&q=' + encodeURIComponent(text);
  const r = text.length < 1500 ? await trFetch('https://translate.googleapis.com/translate_a/single?' + q, {}, 15000)
    : await trFetch('https://translate.googleapis.com/translate_a/single', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: q }, 15000);
  if (!r.ok) throw new Error(r.status === 429 ? 'ONLINE_BUSY' : 'ONLINE_HTTP ' + r.status);
  const j = await r.json();
  return { out: (Array.isArray(j[0]) ? j[0] : []).map(x => (x && x[0]) || '').join(''), lang: typeof j[2] === 'string' ? j[2] : '' };
}
async function trOnline(texts) {
  const batches = []; let cur = [], len = 0;
  texts.forEach((t, i) => { if (cur.length && (cur.length >= 40 || len + t.length > 4500)) { batches.push(cur); cur = []; len = 0; } cur.push(i); len += t.length; });
  if (cur.length) batches.push(cur);
  const out = new Array(texts.length).fill(''), langs = [];
  let next = 0;
  const work = async () => {
    while (next < batches.length) {
      const b = batches[next++], part = b.map(i => texts[i]);
      let res;
      try { res = await trPaBatch(part); }
      catch (e) {   // 큰 서버가 안 되면 예비 서버로 한 문단씩
        if (e.message === 'ONLINE' || e.message === 'ONLINE_TIMEOUT') throw e;
        res = { out: [], langs: [] };
        for (let k = 0; k < part.length; k += 4) {
          const got = await Promise.all(part.slice(k, k + 4).map(trGtxOne));
          got.forEach(g => { res.out.push(g.out); res.langs.push(g.lang); });
        }
      }
      b.forEach((i, k) => { out[i] = res.out[k] || ''; if (res.langs[k]) langs.push(res.langs[k]); });
    }
  };
  await Promise.all([work(), work(), work()].slice(0, Math.min(3, batches.length)));
  return { out, langs };
}
/** 번역하기. keep=false (시크릿 창) 이면 번역 기억에 남기지 않고 PC 안에서만 번역한다 */
async function trTranslate(texts, keep, info) {
  const online = DB.settings.trMode !== 'local' && keep !== false;
  if (online) {
    const c = trCache(), out = new Array(texts.length), need = [], at = [];
    texts.forEach((t, i) => { const v = c.get('g\u0001' + t); if (v != null) out[i] = v; else { need.push(t); at.push(i); } });
    if (!need.length) return out;
    try {
      const r = await trOnline(need);
      r.out.forEach((v, k) => { out[at[k]] = v; if (v) trCachePut('g\u0001' + need[k], v); });
      if (info) info.langs = (info.langs || []).concat(r.langs);
      return out;
    } catch (e) {
      if (!trLocalReady()) throw e;
      if (info) info.fell = true;   // 인터넷이 안 되면 PC 모델로 이어서 번역
    }
  }
  if (!trHasEngine()) throw new Error('NOENGINE');
  if (!trHasModel()) throw new Error('NOLOCALMODEL');
  return trLocal(texts, keep);
}
const TR_LANG = { en: '영어', ja: '일본어', zh: '중국어', 'zh-CN': '중국어', 'zh-TW': '중국어(번체)', es: '스페인어', fr: '프랑스어', de: '독일어', ru: '러시아어', vi: '베트남어', th: '태국어', it: '이탈리아어', pt: '포르투갈어', id: '인도네시아어', ar: '아랍어', tr: '튀르키예어', nl: '네덜란드어', pl: '폴란드어', uk: '우크라이나어', hi: '힌디어', ms: '말레이어', tl: '필리핀어', sv: '스웨덴어' };
const trLangName = langs => { const n = {}; for (const l of langs || []) if (l && l !== 'ko' && l !== 'und') n[l] = (n[l] || 0) + 1; const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0]; return top ? (TR_LANG[top[0]] || TR_LANG[top[0].split('-')[0]] || top[0]) : ''; };

/* 페이지 안에서 하는 일 (Finder 전용 격리 공간 1052, 사이트 스크립트와 따로 논다) */
const TR_DETECT_ANY = `(()=>{const l=(document.documentElement.lang||'').toLowerCase();if(/^ko/.test(l))return false;
let s='';try{s=(document.body&&document.body.innerText||'').slice(0,6000)}catch(e){}
const L=(s.match(/\\p{L}/gu)||[]).length,ko=(s.match(/[\uac00-\ud7af]/g)||[]).length;
return L>=40&&ko<L*0.05})()`;
const TR_DETECT = `(()=>{const l=(document.documentElement.lang||'').toLowerCase();if(/^ko/.test(l))return false;
let s='';try{s=(document.body&&document.body.innerText||'').slice(0,6000)}catch(e){}
const lat=(s.match(/[A-Za-z]/g)||[]).length,ko=(s.match(/[\\uac00-\\ud7af]/g)||[]).length,cjk=(s.match(/[\\u3040-\\u30ff\\u4e00-\\u9fff]/g)||[]).length;
if(/^en/.test(l))return lat>40&&ko<lat*0.05;
return lat>300&&ko<lat*0.02&&cjk<lat*0.02&&/\\b(the|and|of|to|is|for|with)\\b/i.test(s)})()`;
// 0.6 Aurora: 문단 단위 번역 — 같은 문단(p · li · 제목 · 표 칸 …) 안의 글 조각을 한 문장으로 이어서 번역한다.
// 링크 · 굵게 같은 인라인 태그 때문에 문장이 끊겨 번역되던 문제를 없앤다. 번역은 문단의 첫 글 조각에 넣고, 나머지 일반 글 조각은 비운다.
// 링크 글은 지우지 않고 남겨서 계속 누를 수 있게 한다 (문단이 거의 링크 하나뿐이면 링크 안에 번역을 넣는다).
const TR_COLLECT = (key, any) => `(()=>{const RX=${any ? '/\\p{L}{2}/u' : '/[A-Za-z]{2}/'};const SKIP='pre,code,kbd,samp,script,style,noscript,textarea,input,select,option,svg,math,[contenteditable=""],[contenteditable=true],[translate=no],.notranslate,[aria-hidden=true]';
const BLOCK='p,li,h1,h2,h3,h4,h5,h6,td,th,dd,dt,blockquote,figcaption,caption,summary,label,legend,button,article,section,aside,header,footer,nav,main,div';
const LINK='a,button,[role=button],[role=link]';
const units=new Map(),order=[];const w=document.createTreeWalker(document.body||document.documentElement,NodeFilter.SHOW_TEXT);let n;const vh=innerHeight;
while((n=w.nextNode())){const t=n.data;if(!t.trim())continue;const el=n.parentElement;if(!el||el.closest(SKIP))continue;
if(!${any ? 1 : 0}){const lang=(el.closest('[lang]')||{}).lang||'';if(lang&&!/^en/i.test(lang)&&lang!==document.documentElement.lang)continue;}
const blk=el.closest(BLOCK)||el;let u=units.get(blk);if(!u){u={b:blk,ns:[]};units.set(blk,u);order.push(u);}u.ns.push(n);}
const rows=[];
for(const u of order){let ns=u.ns;const full=ns.map(x=>x.data).join('');
if(full.length<2||!RX.test(full)||/[\\uac00-\\ud7af]/.test(full))continue;
let r=null;try{r=u.b.getBoundingClientRect()}catch(e){};if(r&&r.width===0&&r.height===0&&!u.b.offsetParent)continue;
const top=r?r.top:1e9,d=top<-200?1e6-top:top>vh?top:-1e6+top;
const groups=full.length>1500?ns.map(x=>[x]):[ns];
for(const g of groups){const o=g.map(x=>x.data).join(' ');if(o.trim().length<2||!RX.test(o))continue;
const inL=g.map(x=>!!(x.parentElement&&x.parentElement.closest(LINK)&&u.b.contains(x.parentElement.closest(LINK))&&x.parentElement.closest(LINK)!==u.b));
const lch=g.reduce((s,x,i)=>s+(inL[i]?x.data.trim().length:0),0),mostly=lch>=o.trim().length*0.6;
rows.push({ns:g,os:g.map(x=>x.data),inL,mostly,o,d});}}
rows.sort((a,b)=>a.d-b.d);window.__ftr={key:${JSON.stringify(key)},rows};return rows.length})()`;
// 문단마다 [문단 전체, 링크 글 …] 을 돌려준다. 링크 글의 번역을 문단 번역 안에서 찾아 그 자리에 링크를 둔다
const TR_READ = (key, start, n) => `(()=>{const s=window.__ftr;if(!s||s.key!==${JSON.stringify(key)})return null;const c=x=>x.replace(/\\s+/g,' ').trim();
return s.rows.slice(${start},${start + n}).map(r=>[c(r.o)].concat(r.mostly?[]:r.ns.map((x,k)=>r.inL[k]&&c(x.data).length>1?c(x.data):'').filter((x,k)=>r.inL[k])))})()`;
const TR_APPLY = (key, start, texts) => `(()=>{const s=window.__ftr;if(!s||s.key!==${JSON.stringify(key)})return false;const T=${JSON.stringify(texts)};
T.forEach((parts,i)=>{const r=s.rows[${start}+i];if(!r||!parts||!parts[0])return;if(r.ns.some((x,k)=>!x.isConnected||x.data!==r.os[k]))return;
const P=parts[0],N=r.ns.length,out=new Array(N).fill(null);
const lead=(r.os[0].match(/^\\s*/)||[''])[0],trail=(r.os[N-1].match(/\\s*$/)||[''])[0];
if(r.mostly){out[0]=P;}
else{const links=[];r.ns.forEach((x,k)=>{if(r.inL[k])links.push(k);});
let pos=0,prev=-1;const put=(k,t)=>{out[k]=(out[k]||'')+t;};
const words=[];P.replace(/\\S+/g,(w,at)=>{words.push([at,at+w.length]);return w;});
const bg=x=>{const z=x.replace(/\\s+/g,''),o=new Map();for(let q=0;q<z.length-1;q++){const g=z.slice(q,q+2);o.set(g,(o.get(g)||0)+1);}return [o,Math.max(1,z.length-1)];};
const dice=(A,B)=>{let c=0;for(const [g,v] of A[0])c+=Math.min(v,B[0].get(g)||0);return (3*c/A[1]+c/B[1])/4;};
const PART=/(으로|에서|에게|까지|부터|처럼|이나|으로써|을|를|이|가|은|는|에|의|와|과|로|도|만)$/;
const find=(lt,from)=>{const L=bg(lt),nw=lt.split(/\\s+/).length;let best=null,bs=0.5;
for(let w0=0;w0<words.length;w0++){if(words[w0][0]<from)continue;for(let w1=w0;w1<Math.min(words.length,w0+nw+2);w1++){
let st=words[w0][0],en=words[w1][1];const seg=P.slice(st,en).replace(/[.,!?。]+$/,'');const m=seg.match(PART);const core=m&&seg.length-m[0].length>=2?seg.slice(0,seg.length-m[0].length):seg;
const sc=dice(L,bg(core));if(sc>bs){bs=sc;best=[st,st+core.length];}}}return best;};
r.lt=parts.slice(1);
links.forEach((k,j)=>{const lt=String(parts[1+j]||'').replace(/[.。!]+$/,'').trim();const m=find(lt,pos);
if(!m){out[k]=' '+r.os[k].trim()+' ';return;}const at=m[0];
const before=P.slice(pos,at);let tg=-1;for(let q=k-1;q>prev;q--)if(!r.inL[q]){tg=q;break;}
if(before){if(tg>=0)put(tg,before);else put(k,before);}
put(k,P.slice(at,m[1]));pos=m[1];prev=k;});
const rest=P.slice(pos);let tg=-1;for(let q=prev+1;q<N;q++)if(!r.inL[q]){tg=q;break;}
if(rest){if(tg>=0)put(tg,rest);else{let q=N-1;while(q>0&&r.inL[q]&&out[q]&&out[q].trim()===r.os[q].trim())q--;put(q,rest);}}}
r.ns.forEach((x,k)=>{let t=out[k]==null?'':out[k];if(k===0&&t)t=lead+t.replace(/^\\s+/,'');if(k===N-1)t=t.replace(/\\s+$/,'')+trail;x.data=t;});
r.after=r.ns.map(x=>x.data);try{const pe=r.ns[0].parentElement;if(pe&&!pe.hasAttribute('title')){pe.setAttribute('title','원문: '+r.os.join('').replace(/\\s+/g,' ').trim().slice(0,600));pe.setAttribute('data-ftr-t','1');}}catch(e){}});return true})()`;
const TR_RESTORE = key => `(()=>{const s=window.__ftr;if(!s||s.key!==${JSON.stringify(key)})return;for(const r of s.rows)if(r.after)r.ns.forEach((x,k)=>{if(x.isConnected&&x.data===r.after[k])x.data=r.os[k];});document.querySelectorAll('[data-ftr-t]').forEach(e=>{e.removeAttribute('title');e.removeAttribute('data-ftr-t');});delete window.__ftr})()`;
const trJS = (t, code) => t.view.webContents.executeJavaScriptInIsolatedWorld(1052, [{ code }]);
const trNew = () => ({ state: 'idle', n: 0, total: 0, en: false, key: '', err: '', src: '', local: false });

/** 번역 시작 · 원문으로 되돌리기 · 진행 중이면 멈추기 */
async function trToggle(W, t, mode) {
  if (!t || t.lazy || !isWeb(t.url)) return;
  if (!t.tr) t.tr = trNew();
  const s = t.tr;
  if (s.state === 'busy' || s.state === 'done') { if (mode === 'on') return; const k = s.key; t.tr = { ...trNew(), en: s.en }; trPush(); try { await trJS(t, TR_RESTORE(k)); } catch (e) {} return; }
  if (mode === 'off') return;
  const online = trOnlineOn(W);
  if (!online && !trHasEngine()) { send(W, 'toast', '이 Finder 에는 PC 번역 엔진이 들어 있지 않아요. 설정에서 온라인 번역을 켜 주세요.'); return; }
  const key = require('crypto').randomUUID();
  t.tr = { ...trNew(), en: s.en, state: 'busy', key }; trPush();
  const alive = () => t.tr && t.tr.key === key && !t.view.webContents.isDestroyed();
  try {
    if (!online && !trHasModel()) { send(W, 'toast', '처음 한 번만 번역 모델(약 250MB)을 받고 있어요. 다 받으면 바로 번역해요.'); await trDownload(); if (!alive()) return; }
    const total = await trJS(t, TR_COLLECT(key, online));
    if (!alive()) return;
    if (!total) { t.tr = { ...trNew(), en: s.en }; trPush(); send(W, 'toast', online ? '번역할 외국어 글을 찾지 못했어요.' : '번역할 영어 글을 찾지 못했어요. (이 컴퓨터 안에서 번역할 때는 영어만 돼요)'); return; }
    t.tr.total = total; trPush();
    const STEP = online ? 60 : 12, info = { langs: [] };
    for (let i = 0; i < total; i += STEP) {
      const groups = await trJS(t, TR_READ(key, i, STEP));
      if (!alive() || !groups) return;
      const flat = [].concat(...groups.map(g => g.map(x => String(x || '').slice(0, 4000))));
      const want = flat.filter(Boolean), got = want.length ? await trTranslate(want, !W.incognito, info) : [];
      if (alive()) { const nm = trLangName(info.langs); if (nm && t.tr.src !== nm) t.tr.src = nm; if (info.fell && !t.tr.local) { t.tr.local = true; send(W, 'toast', '인터넷 번역이 안 돼서 이 컴퓨터 안의 모델로 이어서 번역해요.'); } }
      if (!alive()) return;
      let p = 0; const out = groups.map(g => g.map(x => (x ? got[p++] || '' : '')));
      await trJS(t, TR_APPLY(key, i, out));
      t.tr.n = Math.min(total, i + STEP); trPush();
    }
    if (alive()) { t.tr.state = 'done'; trPush(); }
  } catch (e) {
    if (!alive()) return;
    try { await trJS(t, TR_RESTORE(key)); } catch (x) {}
    t.tr = { ...trNew(), en: s.en, err: String(e && e.message || e) }; trPush();
    const m = String(e && e.message || '');
    send(W, 'toast', /^ONLINE_BUSY/.test(m) ? '번역 요청이 잠깐 많았어요. 조금 뒤에 다시 해 주세요.'
      : /^ONLINE/.test(m) ? '번역 서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.'
      : m === 'NOLOCALMODEL' ? '인터넷 번역이 안 되고, PC 번역 모델도 아직 없어요. 인터넷 연결을 확인해 주세요.'
      : m === 'NOMODEL' ? '번역 모델이 아직 준비되지 않았어요. (저장소에서 "번역 모델 만들기"를 먼저 실행해야 해요)'
      : /^HTTP|fetch|net::/i.test(m) ? '번역 모델을 받지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.'
      : m === 'HASH' || m === 'BADZIP' ? '받은 번역 모델 파일이 올바르지 않아요. 다시 해 주세요.'
      : '번역하지 못했어요. 다시 해 주세요.');
  }
}
/** 페이지를 다 불러오면: 영어인지 보고, 자동 번역이 켜져 있으면 번역, 아니면 사이트마다 한 번 물어본다 */
async function trOnLoaded(t) {
  if (!t.tr) t.tr = trNew();
  if (t.tr.state !== 'idle' || !isWeb(t.url)) return;
  let en = false; try { en = !!(await trJS(t, trOnlineOn(W_of(t)) ? TR_DETECT_ANY : TR_DETECT)); } catch (e) {}
  if (!t.tr || t.tr.state !== 'idle') return;
  if (en !== t.tr.en) { t.tr.en = en; trPush(); }
  if (!en || noTr(t.url)) return;
  const X = W_of(t); if (!X) return;
  if (BOOST.trAlways(t.url)) { trToggle(X, t, 'on'); return; }
  if (DB.settings.trAuto) { trToggle(X, t, 'on'); return; }
  const h = siteKey(t.url);
  if (X.active === t.id && !TR.offered.has(h)) { TR.offered.add(h); send(X, 'tr-offer'); }
}
function trSetNever(t, on) {
  const h = siteKey(t.url); if (!h) return;
  siteSet(h, { notr: !!on });
  if (on && t.tr && (t.tr.state === 'busy' || t.tr.state === 'done')) trToggle(W_of(t), t, 'off');
  trPush();
}

function openPalette(W, mode) { W.ui.webContents.focus(); send(W, 'palette', { mode: mode === 'tabs' ? 'tabs' : 'all' }); }
const COMMANDS = [
  ['new-tab', '새 탭', 'Ctrl+T', W => newTab(W, newTabUrl(), true)],
  ['new-window', '새 창', 'Ctrl+N', () => createWindow({ url: newTabUrl() })],
  ['incognito', '새 시크릿 창', 'Ctrl+Shift+N', W => SECRET.open(W, { url: NEWTAB })],
  ['reopen', '닫은 탭 다시 열기', 'Ctrl+Shift+T', W => reopenTab(W)],
  ['bookmark', '이 페이지 북마크하기 / 빼기', 'Ctrl+D', (W, t) => t && toggleBookmark(W, t)],
  ['duplicate', '탭 복제', '', (W, t) => t && duplicateTab(W, t.id)],
  ['pin', '탭 고정 / 고정 해제', '', (W, t) => t && setPinned(W, t.id, !t.pinned)],
  ['mute', '탭 소리 끄기 / 켜기', '', (W, t) => { if (t) { const wc = t.view.webContents; wc.setAudioMuted(!wc.isAudioMuted()); sendTabs(W); } }],
  ['group', '탭을 새 그룹에 넣기', '', (W, t) => t && groupNew(W, [t.id])],
  ['sleep', '다른 탭 모두 잠재우기 (메모리 아끼기)', '', W => { let n = 0; for (const x of W.tabs.values()) if (sleepTab(W, x)) n++; sendTabs(W); send(W, 'toast', n ? `탭 ${n}개를 잠재웠어요.` : '잠재울 탭이 없어요.'); }],
  ['readlist', '이 페이지를 읽기 목록에 넣기 / 빼기', '', (W, t) => rlToggle(W, t)],
  ['send-device', '이 페이지를 다른 기기로 보내기', '', W => PLUS.sendPick(W)],
  ['send-clip', '복사한 글을 다른 기기로 보내기', '', W => PLUS.sendPickText(W)],
  ['send-tabs', '이 창의 탭 모두 다른 기기로 보내기', '', W => PLUS.sendPickTabs(W)],
  ['ai-sum', '이 페이지 AI 요약 (리노드)', '', (W, t) => PLUS.summarize(W, t)],
  ['send', 'Chat Space · Bang 으로 보내기', '', W => send(W, 'share-open', { tab: 'space' })],
  ['notifs', '알림 센터 (메일 · 메신저)', '', W => send(W, 'notif-open')],
  ['personchat', 'Paticle PersonChat 열기 (메신저 · 메일 · 통화 · 회의)', 'Ctrl+Shift+M', () => PCHAT.open()],
  ['personchat-share', '이 페이지를 PersonChat 대화로 보내기', '', (W, t) => { if (t && isWeb(t.url) && !W.incognito) PCHAT.share(t.url); }],
  ['tools', '도구함 (페이지 감시 · 동작 기록 · 세션)', '', W => openInternal(W, 'tools')],
  ['watch-page', '이 페이지가 바뀌면 알려 주기 (페이지 감시)', '', (W, t) => watchAdd(W, t)],
  ['rec-start', '동작 기록 시작 (매크로)', '', (W, t) => recStart(W, t)],
  ['rec-stop', '동작 기록 끝내고 저장', '', (W, t) => recStop(W, t)],
  ['session-save', '지금 탭들을 세션으로 저장', '', W => sessionSave(W)],
  ['tidy', '탭 정리: 같은 사이트 묶기 · 오래 안 본 탭 · 중복 탭', '', W => TABKIT.tidy(W)],
  ['tidy-group', '같은 사이트 탭을 그룹으로 묶기', '', W => TABKIT.groupAll(W)],
  ['tidy-old', '오래 안 본 탭을 탭 서랍에 넣기', '', W => TABKIT.oldToDrawer(W)],
  ['clip-sel', '고른 글을 클립에 저장', '', (W, t) => TABKIT.clipSelection(W, t)],
  ['clips', '보관함: 클립 보기', '', W => openInternal(W, 'library', 'clips')],
  ['media-pause-all', '모든 창의 영상 · 소리 멈추기', '', W => TABKIT.mediaDo(W, { act: 'pause-all' })],
  ['split-even', '화면 분할 칸 크기 반반으로', '', W => { if (W.split) { W.split.rx = W.split.ry = 0.5; W.layout(); } }],
  ['dedupe', '중복 탭 닫기 (같은 주소)', '', W => closeDuplicates(W)],
  ['drawer-this', '이 탭을 탭 서랍에 넣기', '', (W, t) => { if (t && toDrawer(W, [t.id])) send(W, 'toast', '탭 서랍에 넣었어요. 새 탭 화면에서 다시 열 수 있어요.'); }],
  ['drawer-others', '다른 탭 모두 탭 서랍에 넣기', '', W => { const n = toDrawer(W, W.order.filter(x => x !== W.active)); send(W, 'toast', n ? `탭 ${n}개를 탭 서랍에 넣었어요.` : '넣을 탭이 없어요.'); }],
  ['focus', '집중 모드 시작 (25분) / 남은 시간 메뉴', '', W => (focusOn() ? focusMenu(W, null) : focusStart(25))],
  ['dark', '모든 사이트 어둡게 켜기 / 끄기', '', () => darkToggle(!DB.settings.darkSites)],
  ['translate', '이 페이지 한국어로 번역 / 원문 보기', '', (W, t) => trToggle(W, t)],
  ['install', '이 사이트를 앱으로 설치', '', (W, t) => { if (!W.incognito) appInstall(W, t); }],
  ['webpanel', '지금 페이지를 웹 패널로 넣기', '', (W, t) => { if (!W.incognito) webPanelAdd(W, t); }],
  ['capedit', '화면 찍고 편집', 'Ctrl+Shift+E', (W, t) => capturePageTo(W, t, 'view', 'edit')],
  ['newspace', '새 스페이스 만들기 (로그인 따로 쓰기)', '', () => { const x = spaceAdd(); if (x) spaceOpen(x.id); }],
  ['together', '이 탭 화면 공유 (보기 · 같이 조작)', '', (W, t) => (TG.host ? tgMenu(W, null) : tgStart(W, t))],
  ['tgjoin', '화면 참여 (코드 입력)', '', W => tgOpenViewer(W)],
  ['split', '화면 분할 2칸', '', W => splitStart(W, 2)],
  ['split3', '화면 분할 3칸', '', W => splitStart(W, 3)],
  ['split4', '화면 분할 4칸', '', W => splitStart(W, 4)],
  ['splitoff', '화면 분할 끝내기', '', W => endSplit(W)],
  ['move-new-window', '탭을 새 창으로 옮기기', '', (W, t) => t && moveTabToNewWindow(W, t.id)],
  ['reader', '읽기 모드', 'F9', (W, t) => t && toggleReader(W, t)],
  ['sidebar', 'Paticle 사이드바 열기 / 닫기', 'Ctrl+Shift+B', W => (W.side && W.side.open ? closeSide(W) : openSide(W, 'home'))],
  ['find', '페이지에서 찾기', 'Ctrl+F', W => { send(W, 'find-open'); }],
  ['capture-view', '보이는 화면 캡처 저장', 'Ctrl+Shift+S', (W, t) => t && capturePageTo(W, t, 'view', 'save')],
  ['capture-full', '페이지 전체 캡처 저장', '', (W, t) => t && capturePageTo(W, t, 'full', 'save')],
  ['capture-copy', '보이는 화면 캡처 복사', '', (W, t) => t && capturePageTo(W, t, 'view', 'copy')],
  ['print', '인쇄', 'Ctrl+P', (W, t) => t && t.view.webContents.print()],
  ['save', '다른 이름으로 페이지 저장', 'Ctrl+S', (W, t) => t && savePage(W, t)],
  ['downloads', '다운로드 목록', 'Ctrl+J', W => send(W, 'dl-open')],
  ['history', '방문 기록', 'Ctrl+H', W => openInternal(W, 'library', 'history')],
  ['tasks', '작업 관리자 (메모리·CPU)', 'Shift+Esc', W => openInternal(W, 'tasks')],
  ['fdevelop', 'Paticle fDevelop: 테마, 단추, 홈 화면 꾸미기', '', () => fdevOpen()],
  ['inspect', 'fDevelop 검사 도구: 반응형, 접근성, 디자인, 성능, 네트워크', 'Ctrl+Shift+U', (W, t) => devkitOpen(W, t)],
  ['hide-el', '요소 숨기기: 페이지에서 마우스로 골라 숨기기', '', (W, t) => fdevPick(W, t)],
  ['fdev-styles', 'fDevelop 스타일 둘러보기 (웹 아이디어스)', '', W => newTab(W, fstOrigin() + '/styles.html', true)],
  ['site-look', '이 사이트 모양 바꾸기: 글자 크기, 글꼴, 색', '', (W, t) => fdevFocusSite(t)],
  ['edit-page', '페이지 글자 직접 고치기 (임시)', '', (W, t) => pageEdit(W, t)],
  ['bookmarks', '북마크 관리', 'Ctrl+Shift+O', W => openInternal(W, 'library', 'bookmarks')],
  ['settings', '설정', 'Ctrl+,', W => openInternal(W, 'settings')],
  ['vtabs', '세로 탭 켜기 / 끄기', '', () => { DB.settings.vtabs = !DB.settings.vtabs; DB.setT = Date.now(); saveDB(); vtApplyAll(); }],
  ['qr', '휴대폰으로 보내기 (QR 코드)', '', W => send(W, 'share-open')],
  ['tts', '글 읽어 주기 / 멈추기', 'Alt+R', (W, t) => readAloud(W, t)],
  ['pip', '영상을 작은 화면으로 (화면 속 화면)', 'Alt+P', (W, t) => t && mediaAct(W, t.id, 'pip')],
  ['media-toggle', '영상·소리 재생 / 멈춤', '', (W, t) => t && mediaAct(W, t.id, 'toggle')],
  ['speed-up', '재생 속도 빠르게', 'Alt+.', (W, t) => rateStep(W, t, 1)],
  ['speed-down', '재생 속도 느리게', 'Alt+,', (W, t) => rateStep(W, t, -1)],
  ['speed-reset', '재생 속도 원래대로 (1배)', '', (W, t) => t && mediaAct(W, t.id, 'rate', 1)],
  ['theme', '밝게 / 어둡게 바꾸기', '', W => { DB.settings.theme = darkNow() ? 'light' : 'dark'; DB.setT = Date.now(); saveDB(); applyTheme(); }],
  ['ad', '광고·추적 차단 켜기 / 끄기', '', W => adToggleAll(W)],
  ['clear', '인터넷 사용 기록 삭제', '', W => clearData(W)],
  ['zoom-reset', '확대/축소 원래대로', 'Ctrl+0', (W, t) => { if (t) zoomBy(W, t, 0); }],
  ['devtools', '개발자 도구', 'F12', (W, t) => t && t.view.webContents.toggleDevTools()],
  ['remote-tabs', '다른 기기의 탭 (이어 보기)', '', W => openInternal(W, 'library', 'devices')],
  ['update', '업데이트 확인', '', W => checkUpdatesNow(W)],
];
/** 팔레트 계산기: 숫자와 + - * / % ^ ( ) 만 받는다 (eval 을 쓰지 않음) */
function calc(q) {
  const src = String(q).replace(/\s+/g, '').replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/,/g, '');
  if (!/^[\d.+\-*/%^()]+$/.test(src) || !/\d[+\-*/%^]|\)[+\-*/%^(]|[+\-*/%^]\(|\d\(/.test(src) || src.length > 120) return null;
  let i = 0;
  const num = () => { const m = /^\d+(\.\d+)?|^\.\d+/.exec(src.slice(i)); if (!m) throw 0; i += m[0].length; return parseFloat(m[0]); };
  const atom = () => { if (src[i] === '(') { i++; const v = expr(); if (src[i++] !== ')') throw 0; return v; } if (src[i] === '-') { i++; return -atom(); } if (src[i] === '+') { i++; return atom(); } return num(); };
  const pow = () => { let v = atom(); while (src[i] === '%') { i++; v = v / 100; } if (src[i] === '^') { i++; v = Math.pow(v, pow()); } return v; };
  const term = () => { let v = pow(); while (src[i] === '*' || src[i] === '/' || (src[i] === '(')) { const o = src[i] === '(' ? '*' : src[i++]; const r = pow(); v = o === '*' ? v * r : v / r; } return v; };
  const expr = () => { let v = term(); while (src[i] === '+' || src[i] === '-') { const o = src[i++]; const r = term(); v = o === '+' ? v + r : v - r; } return v; };
  try { const v = expr(); if (i !== src.length || !isFinite(v)) return null; return +v.toPrecision(12) + ''; } catch (e) { return null; }
}
const norm = s => String(s || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '');
function score(q, ...fields) {
  let best = 0;
  for (const f of fields) {
    const v = norm(f); if (!v) continue;
    if (v === q) best = Math.max(best, 100);
    else if (v.startsWith(q)) best = Math.max(best, 80);
    else if (v.includes(' ' + q) || v.includes('.' + q) || v.includes('/' + q)) best = Math.max(best, 60);
    else if (v.includes(q)) best = Math.max(best, 40);
    else if (q.split(/\s+/).filter(Boolean).every(w => v.includes(w))) best = Math.max(best, 30);
  }
  return best;
}
function paletteResults(W, q, mode) {
  q = norm(String(q || '').trim().slice(0, 200));
  const out = [];
  const add = (it, s) => { if (s > 0 || !q) out.push({ ...it, s: s + (it.boost || 0) }); };
  // 열린 탭: 지금 창 먼저, 그다음 다른 일반 창 (시크릿 창은 자기 창 탭만)
  const winsList = [W, ...[...wins.values()].filter(X => X !== W && !X.incognito && !W.incognito)];
  winsList.forEach((X, wi) => X.order.forEach(id => {
    const t = X.tabs.get(id), u = t.lazy || t.url;
    add({ k: 'tab', win: X.win.id, id, title: t.title || u, url: u, fav: t.favicon || '', sub: (wi ? '다른 창 · ' : '') + (t.sleeping ? '잠든 탭 · ' : '') + (id === X.active && X === W ? '지금 보는 탭' : 'Enter 로 이동'), boost: wi ? 0 : 5 }, score(q, t.title, u));
  }));
  if (q) { const c = calc(q); if (c !== null) out.push({ k: 'calc', title: '= ' + c, sub: 'Enter 로 결과 복사', v: c, s: 500 }); }
  if (q) { const u = BOOST.unit(q); if (u) out.push({ k: 'calc', title: '= ' + u.text, sub: u.sub, v: u.text, s: 490 }); }
  if (mode !== 'tabs') {
    DB.macros.forEach(m => add({ k: 'macro', id: m.id, title: '실행: ' + m.name, sub: `동작 ${m.steps.length}개${m.daily ? ' · 매일 ' + m.daily : ''}`, boost: q ? 4 : -30 }, score(q, m.name, m.start, '자동 실행 매크로')));
    DB.apps.forEach(a => add({ k: 'app', id: a.id, title: '앱 열기: ' + a.name, sub: hostOf(a.url), boost: q ? 4 : -40 }, score(q, a.name, '앱', a.url)));
    if (!W.incognito) DB.spaces.forEach(x => add({ k: 'space', id: x.id, title: '스페이스 바꾸기: ' + x.name, sub: x.focus ? '집중 스페이스' : '스페이스', boost: q ? 2 : -45 }, score(q, x.name, '스페이스')));
    DB.sessions.forEach(s => add({ k: 'sess', id: s.id, title: '세션 열기: ' + s.name, sub: s.tabs.slice(0, 2).map(t => t.title || t.url).join(', '), boost: q ? 3 : -35 }, score(q, s.name, '세션', ...s.tabs.slice(0, 20).map(t => t.title))));
  }
  if (!W.incognito && mode !== 'tabs') DB.readlist.slice(0, 300).forEach(r => add({ k: 'rl', url: r.url, title: r.title || r.url, sub: '읽기 목록' + (r.read ? ' · 읽음' : ''), boost: q ? -2 : (r.read ? -45 : -25) }, score(q, r.title, r.url, '읽기 목록')));
  if (!W.incognito) DB.drawer.slice(0, 200).forEach(d => add({ k: 'drawer', url: d.url, title: d.title || d.url, sub: '탭 서랍' + (d.group ? ' · ' + d.group : ''), boost: q ? -6 : -40 }, score(q, d.title, d.url, d.group)));
  if (!W.incognito) W.closed.slice().reverse().slice(0, 10).forEach((c, i) => add({ k: 'closed', url: c.url, title: c.title || c.url, sub: '최근에 닫은 탭', i, boost: -10 }, score(q, c.title, c.url)));
  if (mode !== 'tabs') {
    COMMANDS.forEach(([id, title, key]) => add({ k: 'cmd', id, title, sub: key, boost: q ? 8 : -20 }, score(q, title, id)));
    if (q && !W.incognito) {
      DB.bookmarks.slice(0, 2000).forEach(b => add({ k: 'bm', url: b.url, title: b.title || b.url, sub: '북마크' }, score(q, b.title, b.url)));
      const seen = new Set();
      DB.history.slice(0, 3000).forEach(h => { if (seen.has(h.url)) return; seen.add(h.url); const s = score(q, h.title, h.url); if (s) add({ k: 'hist', url: h.url, title: h.title || h.url, sub: '방문 기록', boost: -5 }, s); });
    }
  }
  out.sort((a, b) => b.s - a.s);
  return out.slice(0, q ? 40 : 60).map(({ s, boost, ...x }) => x);
}
ipcMain.handle('finder:palette', (e, q, mode) => { const W = winOf(e); return W ? paletteResults(W, q, mode) : []; });
ipcMain.on('finder:fdev-link', (e, i) => {   // 툴바에 단 내 링크 단추 (스타일에 적힌 주소만 연다)
  const W = winOf(e), p = W && fdevFor(W), l = p && (p.toolbar.links || [])[i | 0];
  if (l && isWeb(l.url)) newTab(W, l.url, true);
});
ipcMain.on('finder:tour-done', () => { if (DB.tour !== TOUR_V) { DB.tour = TOUR_V; saveDB(); } });
ipcMain.on('finder:page-menu', (e, pos) => { const W = winOf(e); if (W) pageMenu(W, pos); });
ipcMain.on('finder:split-add', (e, d) => { const W = winOf(e); if (W) splitAdd(W, d); });
ipcMain.on('finder:tr', (e, d) => {
  const W = winOf(e); if (!W || !d) return; const t = W.tabs.get(W.active);
  if (d.act === 'run') trToggle(W, t);
  else if (d.act === 'auto') { DB.settings.trAuto = !!d.on; DB.setT = Date.now(); saveDB(); syncSoon(); trPush(); if (d.on && t && t.tr && t.tr.en && t.tr.state === 'idle' && !noTr(t.url)) trToggle(W, t, 'on'); }
  else if (d.act === 'never' && t) trSetNever(t, !!d.on);
});
intHandle('tr-mode', (T, m) => { DB.settings.trMode = m === 'local' ? 'local' : 'online'; DB.setT = Date.now(); saveDB(); syncSoon(); trPush(); return true; });
intHandle('tr-state', () => ({ mode: DB.settings.trMode === 'local' ? 'local' : 'online', engine: trHasEngine(), model: trModelInfo(), dl: TR.dl, auto: !!DB.settings.trAuto, never: Object.entries(DB.site).filter(([, v]) => v && v.notr).map(([h]) => h) }));
intHandle('tr-model-get', async () => { try { await trDownload(); return { ok: true }; } catch (e) { return { ok: false, msg: String(e && e.message || e) }; } });
intHandle('tr-model-del', () => { trStop(); try { fs.rmSync(trModelDir(), { recursive: true, force: true }); } catch (e) {} return true; });
intHandle('tr-never-del', (T, h) => { h = String(h || ''); if (DB.site[h]) siteSet(h, { notr: false }); trPush(); return true; });
intHandle('tr-auto', (T, on) => { DB.settings.trAuto = !!on; DB.setT = Date.now(); saveDB(); syncSoon(); trPush(); return true; });
ipcMain.on('finder:space-go', (e, d) => {
  const W = winOf(e); if (!W || W.incognito || !d || typeof d !== 'object') return;
  if (d.manage) { openInternal(W, 'settings', 'spaces'); return; }
  if (d.create || Number.isInteger(d.preset)) {
    const p = Number.isInteger(d.preset) && SPACE_PRESETS[d.preset];
    const x = p ? spaceAdd(p.name, p.color, p) : spaceAdd();
    if (!x) { send(W, 'toast', '스페이스는 ' + SPACE_MAX + '개까지 만들 수 있어요.'); return; }
    spaceSwitch(W, x.id);
    if (!p) openInternal(W, 'settings', 'spaces');
    return;
  }
  const id = String(d.id || '');
  if (id && !spaceOf(id)) return;
  if (d.win) spaceNewWindow(id); else spaceSwitch(W, id);
});
ipcMain.on('finder:space-menu', (e, pos) => { const W = winOf(e); if (W && !W.incognito) spaceMenu(W, pos); });
ipcMain.on('finder:focus-menu', (e, pos) => { const W = winOf(e); if (W) focusMenu(W, pos); });
intHandle('b3-state', () => ({
  spaces: DB.spaces.map(x => ({ ...x })), spaceMax: SPACE_MAX, colors: GCOLORS.map(c => ({ k: c.k, n: c.n })),
  focus: { on: focusOn(), until: DB.focus.until, block: DB.focus.block.slice(), def: FOCUS_DEF.slice() },
  dark: !!DB.settings.darkSites, noDark: Object.entries(DB.site).filter(([, v]) => v && v.nodark).map(([h]) => h),
  webPanels: DB.webPanels.map(p => ({ ...p })),
  apps: DB.apps.map(a => ({ id: a.id, name: a.name, url: a.url, icon: a.icon, space: (spaceOf(a.space) || {}).name || '' })), shortcuts: canShortcut(),
}));
intHandle('space-add', () => { const x = spaceAdd(); return x ? { ...x } : null; });
intHandle('space-set', (T, id, patch) => spaceSet(String(id), patch && typeof patch === 'object' ? { name: patch.name, color: patch.color, sep: typeof patch.sep === 'boolean' ? patch.sep : undefined, focus: typeof patch.focus === 'boolean' ? patch.focus : undefined, start: patch.start } : null));
intHandle('space-del', (T, id) => spaceDel(String(id), T.W && T.W.win));
intHandle('space-open', (T, id) => { spaceOpen(String(id), null, T.W); return true; });
intHandle('focus-set', (T, list) => { if (Array.isArray(list)) { DB.focus.block = [...new Set(list.map(h => hostOf('https://' + String(h).trim().replace(/^https?:\/\//i, ''))).filter(h => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(h)))].slice(0, 200); saveDB(); } return DB.focus.block.slice(); });
intHandle('focus-start', (T, m) => { focusStart(m); return DB.focus.until; });
intHandle('focus-stop', () => { focusStop(false); return true; });
intHandle('dark-set', (T, on) => { darkToggle(!!on); return !!DB.settings.darkSites; });
intHandle('dark-site', (T, h) => { h = String(h || ''); if (DB.site[h]) { DB.site[h].nodark = false; saveDB(); darkAll(); } return true; });
intHandle('wp-del', (T, id) => { webPanelDel(T.W, String(id)); return true; });
intHandle('wp-add', (T, url) => { url = String(url || '').trim(); if (!/^https?:\/\//i.test(url)) url = 'https://' + url; if (!isWeb(url) || DB.webPanels.length >= 12) return false; DB.webPanels.push({ id: require('crypto').randomBytes(4).toString('hex'), url, title: hostOf(url) }); saveDB(); return true; });
intHandle('app-open', (T, id) => { appOpen(String(id)); return true; });
intHandle('app-remove', (T, id) => appRemove(String(id)));
intHandle('app-rename', (T, id, name) => { const a = appOf(String(id)); if (!a) return false; a.name = String(name || '').trim().slice(0, 40) || a.name; saveDB(); const w = APP_WINS.get(a.id); if (w && !w.isDestroyed()) w.setTitle(a.name); appShortcut(a); return true; });
intHandle('cap-get', (T, id) => { const c = CAPS.get(+id); return c ? { src: 'data:image/png;base64,' + c.png.toString('base64'), title: c.title, url: c.url } : null; });
const capBuf = d => (typeof d === 'string' && /^data:image\/png;base64,/.test(d) ? Buffer.from(d.slice(22), 'base64') : null);
intHandle('cap-save', async (T, d) => {
  const png = capBuf(d); if (!png) return false;
  let dir; try { dir = app.getPath('pictures'); } catch (e) { dir = app.getPath('downloads'); }
  const r = await dialog.showSaveDialog(T.W.win, { title: '캡처 저장', defaultPath: path.join(dir, capName()), filters: [{ name: 'PNG 그림', extensions: ['png'] }] });
  if (r.canceled || !r.filePath) return false;
  try { fs.writeFileSync(r.filePath, png); return true; } catch (e) { return false; }
});
intHandle('cap-copy', async (T, d) => { const png = capBuf(d); if (!png) return false; try { await copyPng(png); return true; } catch (e) { return false; } });
ipcMain.on('finder:palette-go', (e, it) => {
  const W = winOf(e); if (!W || !it) return;
  const cur = W.tabs.get(W.active);
  if (it.k === 'tab') {
    const X = [...wins.values()].find(x => x.win.id === +it.win) || W; if (X !== W && (X.incognito || W.incognito)) return;
    if (X.tabs.has(+it.id)) { activateTab(X, +it.id); try { if (X.win.isMinimized()) X.win.restore(); X.win.focus(); } catch (x) {} }
  } else if (it.k === 'closed') {
    const i = W.closed.findIndex(c => c.url === it.url); if (i < 0) return;
    const c = W.closed.splice(i, 1)[0]; newTab(W, c.url, true, W.order[Math.min(c.at, W.order.length) - 1] || 0);
  } else if (it.k === 'calc') { clipboard.writeText(String(it.v)); send(W, 'toast', '결과를 복사했어요: ' + it.v); }
  else if (it.k === 'macro') runMacro(String(it.id), W);
  else if (it.k === 'rl') { if (isWeb(it.url)) { rlMark(it.url, true); if (cur && /^finder:\/\/newtab/i.test(cur.url)) loadUrl(cur, it.url); else newTab(W, it.url, true); } }
  else if (it.k === 'sess') sessionOpen(String(it.id));
  else if (it.k === 'app') appOpen(String(it.id));
  else if (it.k === 'space') { if (!W.incognito) spaceOpen(String(it.id), null, W); }
  else if (it.k === 'drawer') { const i = DB.drawer.findIndex(x => x.url === it.url); if (i >= 0 && isWeb(it.url)) { DB.drawer.splice(i, 1); saveDB(); newTab(W, it.url, true); } }
  else if (it.k === 'bm' || it.k === 'hist') { if (isWeb(it.url)) { if (cur && /^finder:\/\/newtab/i.test(cur.url)) loadUrl(cur, it.url); else newTab(W, it.url, true); } }
  else if (it.k === 'cmd') { const c = COMMANDS.find(x => x[0] === it.id); if (c) { try { c[3](W, cur); } catch (x) {} } }
});

/* ---------------- Paticle 계정 동기화 (북마크 · 설정 · fDevelop · 열린 탭) ----------------
   Finder 는 로그인 정보(토큰)를 직접 다루지 않는다. Paticle 웹(https://paticle.com, Finder 안에서 로그인된 화면)이
   자기 로그인으로 서버(finder_sync 표, 본인만 읽고 쓰기)와 주고받고, Finder 는 합치기만 한다.
   웹은 Finder 가 합친 결과를 통째로 저장하므로, 항목을 늘려도 웹을 고칠 필요가 없다.
   - 올리는 것(항목마다 끌 수 있다): 북마크(지운 기록 포함), 설정, 광고 차단 예외 사이트, 읽기 목록, 형광펜 · 메모,
     fDevelop 스타일 팩(검색 단축어 포함, 사진 제외, 지운 팩 기록), 열린 탭(창마다 주소와 제목, 기기 이름)
   - 올리지 않는 것: 방문 기록, 비밀번호, 다운로드, 사이트 권한, 시크릿 창, fDevelop 의 이 컴퓨터 전용 CSS · 숨긴 요소
   - 끈 항목과 이 버전이 모르는 항목은 서버에 있던 것을 그대로 돌려준다 (다른 기기 것을 지우지 않게)
   - 설정에서 켜야만 동작한다 (기본은 꺼짐). */
const SYNC_KEYS = ['search', 'newtab', 'home', 'startup', 'sleep', 'adKr', 'adCookie', 'theme', 'accent', 'gestures', 'trAuto', 'trMode'];
const SYNC_WHAT = { bm: '북마크', set: '설정 (검색 엔진, 새 탭, 테마 등)', ad: '광고 차단 예외 사이트', rl: '읽기 목록', hl: '형광펜 · 메모', fdev: 'fDevelop 스타일과 검색 단축어', tabs: '열린 탭 (다른 기기에서 이어 보기)' };
const SYNC_TABS_KEEP = 30 * 864e5;   // 30일 동안 소식이 없는 기기의 탭 목록은 지운다
let SYNC_REMOTE = null, SYNC_TABS_H = '';
function bmTomb(url) { DB.bmDel = DB.bmDel.filter(x => x.url !== url).concat({ url, ts: Date.now() }).slice(-500); }
function syncFix() {
  const s = DB.sync;
  if (!s.what || typeof s.what !== 'object') s.what = {};
  for (const k of Object.keys(SYNC_WHAT)) s.what[k] = s.what[k] !== false;
  for (const k of Object.keys(s.what)) if (!(k in SYNC_WHAT)) delete s.what[k];
  if (!Array.isArray(s.devices)) s.devices = [];
  if (!Array.isArray(s.fdevDel)) s.fdevDel = [];
  if (!Array.isArray(s.fdevKnown)) s.fdevKnown = null;
  if (!s.device || !/^[0-9a-f]{12}$/.test(String(s.device.id || ''))) s.device = { id: require('crypto').randomBytes(6).toString('hex'), name: deviceNameDefault() };
  s.device.name = String(s.device.name || '').trim().slice(0, 40) || deviceNameDefault();
  return s;
}
function deviceNameDefault() { try { return String(require('os').hostname() || '').slice(0, 40) || '내 컴퓨터'; } catch (e) { return '내 컴퓨터'; } }
const syncWhat = k => syncFix().what[k] !== false;
/* 스타일 팩을 올릴 때는 이 컴퓨터에만 있는 사진을 뺀다 (.fdev 내보내기와 같다) */
function fdevForSync(p) {
  const o = JSON.parse(JSON.stringify(p)), local = v => typeof v === 'string' && v !== '' && !/^https?:\/\//i.test(v);
  try { if (o.home && o.home.bg) o.home.bg.img = ''; } catch (e) {}
  try { for (const w of (o.home && Array.isArray(o.home.widgets) ? o.home.widgets : [])) if (local(w.img)) w.img = ''; } catch (e) {}
  try { for (const x of (o.home && Array.isArray(o.home.stickers) ? o.home.stickers : [])) if (local(x.img)) x.img = ''; } catch (e) {}
  return o;
}
/* 지금 열린 탭 (시크릿 창 제외, 창 10개 · 창마다 탭 100개까지) */
function syncMyTabs() {
  const out = [];
  for (const W of wins.values()) {
    if (W.incognito) continue;
    const L = [];
    for (const id of W.order) { const t = W.tabs.get(id), u = t && (t.lazy || t.url); if (!isWeb(u) || u.length > 2000) continue; L.push({ u, t: String(t.title || '').slice(0, 200) }); if (L.length >= 100) break; }
    if (L.length) out.push(L); if (out.length >= 10) break;
  }
  return out;
}
/* 서버에 있는 기기별 탭 목록을 검사해서 읽는다 (내 기기는 뺀다) */
function syncDevicesFrom(R, myId) {
  const t = R && R.tabs, out = [];
  if (!t || typeof t !== 'object' || Array.isArray(t)) return out;
  for (const [id, d] of Object.entries(t).slice(0, 30)) {
    if (!/^[0-9a-f]{12}$/.test(id) || id === myId || !d || typeof d !== 'object') continue;
    const ts = +d.ts || 0; if (!ts || Date.now() - ts > SYNC_TABS_KEEP) continue;
    const wl = (Array.isArray(d.wins) ? d.wins : []).slice(0, 10).map(L => (Array.isArray(L) ? L : []).slice(0, 100).filter(x => x && typeof x.u === 'string' && isWeb(x.u) && x.u.length <= 2000).map(x => ({ u: x.u, t: String(x.t || '').slice(0, 200) }))).filter(L => L.length);
    const c = d.cur && typeof d.cur === 'object' && typeof d.cur.u === 'string' && isWeb(d.cur.u) && d.cur.u.length <= 2000 ? { u: d.cur.u, t: String(d.cur.t || '').slice(0, 200), y: Math.max(0, Math.min(1, +d.cur.y || 0)), ts: Math.min(+d.cur.ts || 0, Date.now()) } : null;   // 0.8 이어 보기
    out.push(c ? { id, name: String(d.name || '다른 기기').slice(0, 40), ts: Math.min(ts, Date.now()), wins: wl, cur: c } : { id, name: String(d.name || '다른 기기').slice(0, 40), ts: Math.min(ts, Date.now()), wins: wl });
  }
  return out.sort((a, b) => b.ts - a.ts).slice(0, 8);
}
function syncPayload() {
  const S = syncFix(), R = SYNC_REMOTE && SYNC_REMOTE.v === 1 ? SYNC_REMOTE : {}, out = {};
  for (const [k, v] of Object.entries(R)) if (!['__proto__', 'constructor', 'prototype'].includes(k)) out[k] = v;   // 끈 항목 · 모르는 항목은 서버 것 그대로
  out.v = 1;
  if (syncWhat('bm')) { out.bookmarks = DB.bookmarks.slice(0, 5000).map(b => ({ url: b.url, title: String(b.title || '').slice(0, 300), ts: +b.ts || 0 })); out.bmDel = DB.bmDel.slice(-500); }
  if (syncWhat('set')) { const st = {}; for (const k of SYNC_KEYS) st[k] = DB.settings[k]; out.settings = st; out.setT = DB.setT || 0; }
  if (syncWhat('ad')) { out.adAllow = DB.ad.allow.slice(0, 500); out.adT = DB.ad.t || 0; }
  if (syncWhat('rl')) { out.readlist = DB.readlist.slice(0, 1000); out.rlDel = DB.rlDel.slice(-500); }
  if (syncWhat('hl')) out.hl = hlForSync();
  if (syncWhat('fdev')) out.fdev = { packs: DB.fdev.packs.slice(0, FDEV_MAX).map(fdevForSync), del: S.fdevDel.slice(-200) };
  const tabs = {};
  for (const d of syncDevicesFrom(R, S.device.id)) tabs[d.id] = d.cur ? { name: d.name, ts: d.ts, wins: d.wins, cur: d.cur } : { name: d.name, ts: d.ts, wins: d.wins };
  if (syncWhat('tabs')) { const mine = syncMyTabs(); SYNC_TABS_H = JSON.stringify(mine); tabs[S.device.id] = { name: S.device.name, ts: Date.now(), wins: mine }; }
  out.tabs = tabs;   // 열린 탭을 끄면 이 기기 줄은 서버에서 빠진다
  try { PLUS.payload(out, R); } catch (e) { errLog('plus payload', e); }
  return out;
}
/* fDevelop 스타일 팩 합치기: id 기준, 나중에 고친 쪽. 지운 팩은 지운 시각으로 비교한다.
   이 컴퓨터에서 지운 것은 "지난번에 맞출 때 있었는데 지금 없는 팩" 으로 알아낸다 (fDevelop 코드를 건드리지 않으려고) */
function fdevSyncMerge(RF) {
  const S = syncFix(), now = Date.now(), have = new Set(DB.fdev.packs.map(p => p.id));
  if (Array.isArray(S.fdevKnown)) for (const id of S.fdevKnown) if (!have.has(id)) S.fdevDel.push({ id, ts: now });
  const del = new Map();
  for (const x of S.fdevDel.concat(RF && Array.isArray(RF.del) ? RF.del : [])) if (x && /^[0-9a-f]{8}$/.test(String(x.id)) && +x.ts > 0) del.set(x.id, Math.max(del.get(x.id) || 0, Math.min(+x.ts, now)));
  let changed = false;
  for (const r of (RF && Array.isArray(RF.packs) ? RF.packs : []).slice(0, 60)) {
    if (!r || !/^[0-9a-f]{8}$/.test(String(r.id))) continue;
    const rt = Math.min(+r.ts || 0, now); if ((del.get(r.id) || 0) >= rt) continue;
    let p; try { p = fdevClean(r, r.id); } catch (e) { p = null; } if (!p) continue;
    p.ts = rt;
    const i = DB.fdev.packs.findIndex(x => x.id === p.id);
    if (i < 0) { if (DB.fdev.packs.length >= FDEV_MAX) continue; DB.fdev.packs.push(p); changed = true; }
    else if (rt > (+DB.fdev.packs[i].ts || 0)) {
      const mine = DB.fdev.packs[i];
      try { if (mine.home && mine.home.bg && mine.home.bg.img && p.home && p.home.bg && !p.home.bg.img) p.home.bg.img = mine.home.bg.img; } catch (e) {}   // 이 컴퓨터의 배경 사진은 지키기
      DB.fdev.packs[i] = p; changed = true;
    }
  }
  const before = DB.fdev.packs.length;
  DB.fdev.packs = DB.fdev.packs.filter(p => !((del.get(p.id) || 0) >= (+p.ts || 0)));
  if (DB.fdev.packs.length !== before) changed = true;
  if (DB.fdev.active && !DB.fdev.packs.some(p => p.id === DB.fdev.active)) { DB.fdev.active = ''; changed = true; }
  for (const sp of DB.spaces) if (sp.fdev && !DB.fdev.packs.some(p => p.id === sp.fdev)) sp.fdev = '';
  for (const id of Object.keys(DB.fdevHist)) if (!DB.fdev.packs.some(p => p.id === id)) delete DB.fdevHist[id];
  S.fdevDel = [...del.entries()].map(([id, ts]) => ({ id, ts })).filter(x => now - x.ts < 180 * 864e5).sort((a, b) => a.ts - b.ts).slice(-200);
  S.fdevKnown = DB.fdev.packs.map(p => p.id);
  if (changed) { try { fdevApply(); } catch (e) {} }
}
function syncMerge(R) {
  try { PLUS.mergeStart(); } catch (e) {}
  if (!R || typeof R !== 'object' || R.v !== 1) { SYNC_REMOTE = null; if (syncWhat('fdev')) fdevSyncMerge(null); try { PLUS.merge(null); } catch (e) { errLog('plus merge', e); } return; }   // 서버에 아직 없거나 모르는 형식: 내 것을 그대로 올린다
  SYNC_REMOTE = R;
  const okUrl = u => typeof u === 'string' && isWeb(u) && u.length <= 2000;
  if (syncWhat('bm')) {
    // 북마크: 주소 기준으로 합치고, 더 늦게 지운 것은 지운다. 같은 주소는 더 최근에 고친 제목을 쓴다
    const del = new Map();
    for (const x of DB.bmDel.concat(Array.isArray(R.bmDel) ? R.bmDel : [])) if (x && okUrl(x.url)) del.set(x.url, Math.max(del.get(x.url) || 0, +x.ts || 0));
    const byUrl = new Map(DB.bookmarks.map(b => [b.url, b]));
    const order = DB.bookmarks.map(b => b.url);
    for (const r of (Array.isArray(R.bookmarks) ? R.bookmarks : []).slice(0, 5000)) {
      if (!r || !okUrl(r.url)) continue;
      const mine = byUrl.get(r.url), rt = +r.ts || 0;
      if (!mine) { byUrl.set(r.url, { url: r.url, title: String(r.title || r.url).slice(0, 300), ts: rt }); order.push(r.url); }
      else if (rt > (+mine.ts || 0)) { mine.title = String(r.title || mine.title).slice(0, 300); mine.ts = rt; }
    }
    DB.bookmarks = order.map(u => byUrl.get(u)).filter(b => !(del.has(b.url) && del.get(b.url) >= (+b.ts || 0)));
    DB.bmDel = [...del.entries()].map(([url, ts]) => ({ url, ts })).filter(x => Date.now() - x.ts < 180 * 864e5).sort((a, b) => a.ts - b.ts).slice(-500);
  }
  // 설정: 더 나중에 바꾼 쪽
  if (syncWhat('set') && (+R.setT || 0) > (DB.setT || 0) && R.settings && typeof R.settings === 'object') {
    const before = DB.settings.adKr;
    const pick = {}; for (const k of SYNC_KEYS) if (k in R.settings) pick[k] = R.settings[k];
    DB.settings = cleanSettings({ ...DB.settings, ...pick }); DB.setT = +R.setT;
    if (before !== DB.settings.adKr) rebuildAdblock();
    setTimeout(applyTheme, 0);   // 다른 PC 에서 바꾼 테마 · 강조색도 바로 적용
  }
  // 읽기 목록: 주소 기준, 더 늦게 바뀐 쪽 (읽음 표시 포함). 지운 기록이 더 나중이면 지운다
  if (syncWhat('rl')) { const del = new Map(); for (const x of DB.rlDel.concat(Array.isArray(R.rlDel) ? R.rlDel : [])) if (x && okUrl(x.url)) del.set(x.url, Math.max(del.get(x.url) || 0, +x.ts || 0));
    const m = new Map(DB.readlist.map(x => [x.url, x]));
    for (const r of (Array.isArray(R.readlist) ? R.readlist : []).slice(0, 1000)) { if (!r || !okUrl(r.url)) continue; const mine = m.get(r.url); if (!mine || (+r.ts || 0) > (+mine.ts || 0)) m.set(r.url, { url: r.url, title: String(r.title || r.url).slice(0, 300), ts: +r.ts || 0, added: +r.added || +r.ts || 0, read: !!r.read }); }
    DB.readlist = [...m.values()].filter(x => !(del.has(x.url) && del.get(x.url) >= (+x.ts || 0))).sort((a, b) => (b.added || 0) - (a.added || 0)).slice(0, 1000);
    DB.rlDel = [...del.entries()].map(([url, ts]) => ({ url, ts })).filter(x => Date.now() - x.ts < 180 * 864e5).slice(-500); }
  // 하이라이트: 페이지마다 id 기준으로 합친다 (지운 것은 del 표시로)
  if (syncWhat('hl') && R.hl && typeof R.hl === 'object') for (const [u, list] of Object.entries(R.hl).slice(0, 3000)) {
    if (!okUrl(u) || !Array.isArray(list)) continue;
    const m = new Map((DB.hl[u] || []).map(h => [h.id, h]));
    for (const h of list.slice(0, 200)) { if (!h || typeof h.id !== 'string' || typeof h.quote !== 'string') continue; const mine = m.get(h.id); if (!mine || (+h.ts || 0) > (+mine.ts || 0)) m.set(h.id, hlClean(h)); }
    DB.hl[u] = [...m.values()];
  }
  if (syncWhat('ad') && (+R.adT || 0) > (DB.ad.t || 0) && Array.isArray(R.adAllow)) { DB.ad.allow = R.adAllow.filter(x => typeof x === 'string' && x.length <= 253).slice(0, 500); DB.ad.t = +R.adT; }
  if (syncWhat('fdev')) fdevSyncMerge(R.fdev);
  // 다른 기기의 열린 탭 (이어 보기)
  const S = syncFix(); S.devices = syncDevicesFrom(R, S.device.id);
  try { PLUS.merge(R); } catch (e) { errLog('plus merge', e); }
}
// 열린 탭이 바뀌었으면 10분마다 한 번 맞춘다
setInterval(() => { try { if (DB.sync.on && syncWhat('tabs') && JSON.stringify(syncMyTabs()) !== SYNC_TABS_H) syncNow(); } catch (e) {} }, 10 * 60000);
const PATICLE = 'https://paticle.com';
/* fDevelop: paticle.com 검색 결과 화면에 스타일 값을 건넨다 (값만, 코드 아님). 이 탭이 있는 창의 스타일을 쓴다 */
function fdevSearchFor(W) {
  const p = fdevResolve(fdevFor(W)); if (!p) return null;
  const base = p.theme.mode === 'dark' || (p.theme.mode === 'auto' && darkNow()) ? FDEV_DARK : FDEV_LIGHT;
  return { ...p.search, colors: { ...base, ...p.theme.colors }, radius: p.theme.radius, font: p.theme.font };
}
ipcMain.handle('fs:fdev-search', e => { if (!fromPaticle(e)) return null; const T = tabByWc(e.sender); return T ? fdevSearchFor(T.W) : null; });
const fromPaticle = e => { try { const f = e.senderFrame; return !!f && f === e.sender.mainFrame && new URL(f.url).origin === PATICLE; } catch (x) { return false; } };
const SYNC = { view: null, timer: 0, soonT: 0, busy: false, killT: 0 };
ipcMain.handle('fs:state', e => fromPaticle(e) && DB.sync.on ? { enabled: true, last: DB.sync.last || 0 } : { enabled: false });
ipcMain.handle('fs:merge', async (e, remote, info) => {
  if (!fromPaticle(e) || !DB.sync.on) return null;
  try { syncMerge(remote); } catch (x) { return null; }
  DB.sync.account = String(info && info.email || '').slice(0, 200);
  saveDB(); for (const X of wins.values()) sendTabs(X);
  try { await PLUS.captureCur(); } catch (x) {}
  return syncPayload();
});
ipcMain.on('fs:report', (e, r) => {
  if (!fromPaticle(e)) return;
  r = r || {};
  if (r.ok) { DB.sync.last = Date.now(); DB.sync.err = ''; }
  else DB.sync.err = r.reason === 'login' ? 'login' : String(r.msg || '동기화하지 못했어요').slice(0, 200);
  saveDB();
  try { PLUS.report(r); } catch (x) {}
  if (SYNC.view && e.sender === SYNC.view.webContents) closeSyncView();
});
function closeSyncView() { clearTimeout(SYNC.killT); if (SYNC.view) { try { SYNC.view.webContents.close(); } catch (x) {} SYNC.view = null; } }
/** 지금 동기화: 열려 있는 Paticle 화면이 있으면 그 화면에 부탁하고, 없으면 보이지 않는 Paticle 화면을 잠깐 열어 맡긴다 */
function syncNow() {
  if (!DB.sync.on || !app.isReady()) return;
  const sides = new Set([...wins.values()].map(X => X.side && X.side.view && X.side.view.webContents).filter(Boolean));
  const open = webContents.getAllWebContents().filter(w => { try { return !w.isDestroyed() && !sides.has(w) && w.session === session.fromPartition(PARTITION) && new URL(w.getURL()).origin === PATICLE && !w.isLoading(); } catch (x) { return false; } });
  if (open.length) { open[0].send('fs:run'); return; }
  if (SYNC.view) return;
  const v = new WebContentsView({ webPreferences: { partition: PARTITION, preload: path.join(__dirname, 'internal-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  SYNC.view = v;
  v.webContents.setAudioMuted(true);
  v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  v.webContents.loadURL(PATICLE + '/?finder-sync=1').catch(() => {});
  SYNC.killT = setTimeout(() => { if (!DB.sync.last || Date.now() - DB.sync.last > 60000) { DB.sync.err = DB.sync.err || '시간 안에 끝내지 못했어요. 인터넷 연결을 확인해 주세요.'; saveDB(); } closeSyncView(); }, 90000);
}
function syncSoon() { if (!DB.sync.on) return; clearTimeout(SYNC.soonT); SYNC.soonT = setTimeout(syncNow, 15000); }
function syncStart(now) { clearInterval(SYNC.timer); if (!DB.sync.on) return; SYNC.timer = setInterval(syncNow, 30 * 60000); if (now) syncNow(); else setTimeout(syncNow, 8000); }
intHandle('sync-state', () => { const S = syncFix(); return { on: S.on, last: S.last, account: S.account, err: S.err, busy: !!SYNC.view, what: { ...S.what }, labels: SYNC_WHAT, device: S.device.name, devices: S.devices.length }; });
intHandle('sync-what', (T, k, on) => { const S = syncFix(); if (!(k in SYNC_WHAT)) return false; S.what[k] = !!on; if (k === 'fdev' && on) S.fdevKnown = null; saveDB(); syncSoon(); return true; });
intHandle('sync-device', (T, name) => { const S = syncFix(); S.device.name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || deviceNameDefault(); saveDB(); syncSoon(); return S.device.name; });
intHandle('remote-tabs', () => { const S = syncFix(); return { on: !!S.on, tabsOn: S.what.tabs !== false, last: S.last, me: S.device.name, devices: S.devices.map(d => ({ id: d.id, name: d.name, ts: d.ts, wins: d.wins })) }; });
intHandle('sync-set', (T, on) => { DB.sync.on = !!on; if (!on) { DB.sync.err = ''; closeSyncView(); clearInterval(SYNC.timer); } saveDB(); if (on) syncStart(true); return true; });
intHandle('sync-now', () => { DB.sync.err = ''; syncNow(); return true; });

/* ---------------- 자동 업데이트 (GitHub Releases) ----------------
 * 설치된 Finder 만: 켤 때와 4시간마다 새 버전을 확인해서 조용히 받아 두고,
 * 다 받으면 주소창 옆에 "업데이트" 단추를 띄운다. 누르거나 Finder 를 끄면 새 버전으로 바뀐다. */
const UPD = { state: 'idle', version: '', percent: 0, manual: false };
// 업데이트 기록: 무엇 때문에 실패했는지 사용자도 볼 수 있게 파일로 남긴다 (최근 200줄)
function updLog(line) {
  try {
    const f = path.join(app.getPath('userData'), 'update-log.txt');
    let old = ''; try { old = fs.readFileSync(f, 'utf8'); } catch (e) {}
    const lines = (old + new Date().toISOString() + ' v' + app.getVersion() + ' ' + line + '\n').split('\n').slice(-200);
    fs.writeFileSync(f, lines.join('\n'));
  } catch (e) {}
}
function updBroadcast() { for (const W of wins.values()) send(W, 'update', { state: UPD.state, version: UPD.version, percent: UPD.percent }); }
function updToast(msg) { for (const W of wins.values()) send(W, 'toast', msg); }
function setupUpdates() {
  if (!autoUpdater || !app.isPackaged || process.windowsStore) return;   // Microsoft Store 판은 Store 가 업데이트한다
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('checking-for-update', () => { if (UPD.state !== 'ready') { UPD.state = 'checking'; updBroadcast(); } });
  autoUpdater.on('update-available', info => { UPD.state = 'downloading'; UPD.version = info.version; UPD.percent = 0; updBroadcast(); if (UPD.manual) updToast('새 버전 ' + info.version + ' 을 받고 있어요.'); });
  autoUpdater.on('download-progress', p => { UPD.percent = Math.round(p.percent || 0); updBroadcast(); });
  autoUpdater.on('update-not-available', () => { UPD.state = 'idle'; updBroadcast(); if (UPD.manual) updToast('지금 최신 버전(' + app.getVersion() + ')이에요.'); UPD.manual = false; });
  autoUpdater.on('update-downloaded', info => { UPD.state = 'ready'; UPD.version = info.version; UPD.manual = false; updBroadcast(); updToast('새 버전 ' + info.version + ' 이 준비됐어요. 주소창 옆 "업데이트"를 누르면 바로 바뀌어요.'); });
  autoUpdater.on('error', err => {
    const msg = String(err && (err.message || err) || '').split('\n')[0].slice(0, 300), code = (err && err.code) || '';
    updLog('오류 ' + code + ' ' + msg);
    if (UPD.state !== 'ready') { UPD.state = 'idle'; updBroadcast(); }
    if (UPD.manual) updToast('업데이트를 확인하지 못했어요' + (code ? ' (' + code + ')' : '') + '. 잠시 뒤 다시 해 보거나, 메뉴 → 업데이트 기록 보기를 확인해 주세요.');
    UPD.manual = false;
  });
  autoUpdater.on('update-available', info => updLog('새 버전 발견 ' + info.version));
  autoUpdater.on('update-not-available', info => updLog('최신 버전 ' + (info && info.version)));
  setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 8000);
  setInterval(() => { if (UPD.state !== 'ready') autoUpdater.checkForUpdates().catch(() => {}); }, 4 * 60 * 60 * 1000);
}
function checkUpdatesNow(W) {
  if (process.windowsStore) { send(W, 'toast', 'Microsoft Store 에서 설치한 Finder 는 Store 가 자동으로 업데이트해요.'); return; }
  if (!autoUpdater || !app.isPackaged) { send(W, 'toast', '설치한 Finder 에서만 업데이트를 확인할 수 있어요. (지금은 npm start 로 실행 중)'); return; }
  if (UPD.state === 'ready') { send(W, 'toast', '새 버전 ' + UPD.version + ' 이 이미 준비돼 있어요.'); return; }
  if (UPD.state === 'downloading') { send(W, 'toast', '새 버전을 받는 중이에요. (' + UPD.percent + '%)'); return; }
  UPD.manual = true; send(W, 'toast', '업데이트를 확인하고 있어요…');
  autoUpdater.checkForUpdates().catch(() => {});
}
function installUpdate() {
  if (!autoUpdater || UPD.state !== 'ready') return;
  setImmediate(() => autoUpdater.quitAndInstall(false, true));   // 조용히 설치하고 다시 켠다
}

const short = s => { s = String(s || ''); return s.length > 48 ? s.slice(0, 47) + '…' : s; };

/* ---------------- 겉 화면(ui.html)에서 오는 요청 ---------------- */
const winOf = e => { for (const W of wins.values()) if (W.ui.webContents === e.sender || (W.vt && W.vt.webContents === e.sender)) return W; return null; };
const tabOf = (W, id) => W && W.tabs.get(+id || W.active);
ipcMain.on('finder:navigate', (e, { id, input, raw }) => { const W = winOf(e), t = tabOf(W, id); if (t) { loadUrl(t, (!raw && fdevKeyword(W, input)) || toUrl(input)); t.view.webContents.focus(); } });
ipcMain.on('finder:back', e => { const W = winOf(e), t = tabOf(W); if (t && t.view.webContents.navigationHistory.canGoBack()) t.view.webContents.navigationHistory.goBack(); });
ipcMain.on('finder:forward', e => { const W = winOf(e), t = tabOf(W); if (t && t.view.webContents.navigationHistory.canGoForward()) t.view.webContents.navigationHistory.goForward(); });
ipcMain.on('finder:reload', (e, hard) => { const W = winOf(e), t = tabOf(W); if (!t) return; if (t.crashed || t.error) loadUrl(t, t.url); else if (hard) t.view.webContents.reloadIgnoringCache(); else t.view.webContents.reload(); });
ipcMain.on('finder:stop', e => { const W = winOf(e), t = tabOf(W); if (t) t.view.webContents.stop(); });
ipcMain.on('finder:home', e => { const W = winOf(e), t = tabOf(W); if (t) loadUrl(t, homeUrl()); });
ipcMain.on('finder:new-tab', (e, url) => { const W = winOf(e); if (W) newTab(W, url ? toUrl(url) : newTabUrl(), true); });
ipcMain.on('finder:close-tab', (e, id) => { const W = winOf(e); if (W) closeTab(W, +id); });
ipcMain.on('finder:activate', (e, id) => { const W = winOf(e); if (W) activateTab(W, +id); });
ipcMain.on('finder:move-tab', (e, { id, to }) => { const W = winOf(e); if (W) moveTab(W, +id, +to); });
ipcMain.on('finder:mute', (e, id) => { const W = winOf(e), t = tabOf(W, id); if (t) { const wc = t.view.webContents; wc.setAudioMuted(!wc.isAudioMuted()); sendTabs(W); } });
ipcMain.on('finder:zoom', (e, v) => { const W = winOf(e), t = tabOf(W); if (t) zoomBy(W, t, +v || 0); });
ipcMain.on('finder:find', (e, { text, forward, findNext }) => { const W = winOf(e), t = tabOf(W); if (t && text) t.view.webContents.findInPage(text, { forward: forward !== false, findNext: !!findNext }); });
ipcMain.on('finder:find-stop', e => { const W = winOf(e), t = tabOf(W); if (t) t.view.webContents.stopFindInPage('keepSelection'); });
ipcMain.on('finder:menu', (e, pos) => {
  const W = winOf(e); if (!W) return;
  const t = tabOf(W), wc = t && t.view.webContents, z = wc ? Math.round(wc.getZoomFactor() * 100) : 100;
  const zoom = v => { if (t) zoomBy(W, t, v); };
  const mark = (t && isWeb(t.url) && !W.incognito ? [{ label: isBookmarked(t.url) ? '이 페이지 북마크 빼기' : '이 페이지 북마크하기', accelerator: 'CmdOrCtrl+D', click: () => toggleBookmark(W, t) }, { type: 'separator' }] : []);
  // 0.6 Aurora: 자주 쓰는 것만 맨 위에 두고, 나머지는 '도구' · '도움말' 안으로 모았다
  Menu.buildFromTemplate([
    { label: '새 탭', accelerator: 'CmdOrCtrl+T', click: () => newTab(W, newTabUrl(), true) },
    { label: '새 창', accelerator: 'CmdOrCtrl+N', click: () => createWindow({ space: W.space }) },
    { label: '새 시크릿 창', accelerator: 'CmdOrCtrl+Shift+N', click: () => SECRET.open(W) },
    { label: '닫은 탭 다시 열기', accelerator: 'CmdOrCtrl+Shift+T', enabled: W.closed.length > 0, click: () => reopenTab(W) },
    { type: 'separator' },
    { label: '북마크', submenu: mark.concat(DB.bookmarks.length ? DB.bookmarks.slice(0, 40).map(b => ({ label: short(b.title || b.url), click: () => newTab(W, b.url, true) })) : [{ label: '북마크가 없어요', enabled: false }])
        .concat([{ type: 'separator' }, { label: '보관함에서 정리하기', click: () => openInternal(W, 'library', 'bookmarks') }]) },
    { label: '방문 기록', enabled: !W.incognito, submenu: (DB.history.length ? DB.history.slice(0, 20).map(h => ({ label: short(h.title || h.url), click: () => newTab(W, h.url, true) })) : [{ label: '방문 기록이 없어요', enabled: false }])
        .concat([{ type: 'separator' }, { label: '방문 기록 전체 보기', accelerator: 'CmdOrCtrl+H', click: () => openInternal(W, 'library', 'history') }, { label: '인터넷 사용 기록 삭제', click: () => clearData(W) }]) },
    { label: '다운로드', accelerator: 'CmdOrCtrl+J', click: () => send(W, 'dl-open') },
    { label: '보관함', accelerator: 'CmdOrCtrl+Shift+O', click: () => openInternal(W, 'library', 'bookmarks') },
    { type: 'separator' },
    { label: `확대/축소 (${z}%)`, submenu: [{ label: '확대', accelerator: 'CmdOrCtrl+=', click: () => zoom(0.1) }, { label: '축소', accelerator: 'CmdOrCtrl+-', click: () => zoom(-0.1) }, { label: '원래 크기', accelerator: 'CmdOrCtrl+0', click: () => zoom(0) }] },
    { label: '페이지에서 찾기', accelerator: 'CmdOrCtrl+F', click: () => { send(W, 'find-open'); W.ui.webContents.focus(); } },
    { label: '인쇄', accelerator: 'CmdOrCtrl+P', click: () => wc && wc.print() },
    { label: '다른 이름으로 페이지 저장', accelerator: 'CmdOrCtrl+S', click: () => t && savePage(W, t) },
    { type: 'separator' },
    { label: 'Paticle PersonChat', accelerator: 'CmdOrCtrl+Shift+M', enabled: !W.incognito, click: () => PCHAT.open() },
    { label: '스마트 컨버전', enabled: !W.incognito, submenu: CONV.menu(W) },
    { label: '화면 분할', submenu: splitMenu(W) },
    { label: '사이드바', accelerator: 'CmdOrCtrl+Shift+B', enabled: !W.incognito, click: () => (W.side && W.side.open ? closeSide(W) : openSide(W, 'home')) },
    { label: '세로 탭', type: 'checkbox', checked: !!DB.settings.vtabs, click: () => { DB.settings.vtabs = !DB.settings.vtabs; DB.setT = Date.now(); saveDB(); vtApplyAll(); } },
    { label: 'Save Computer 베타 (받은 파일 지키기)', click: () => openInternal(W, 'safe') },
    { label: '확장 프로그램', enabled: !W.incognito, click: () => openInternal(W, 'extensions') },
    { label: '스페이스', enabled: !W.incognito, submenu: spaceItems(W, null) },
    { type: 'separator' },
    { label: '도구', submenu: [
      captureMenu(W, t),
      { label: '화면 공유', enabled: !W.incognito, submenu: TG.host ? [{ label: '화면 공유 관리 (코드 ' + TG.host.code + ')', click: () => tgMenu(W, pos) }, { label: '화면 공유 끝내기', click: () => tgEnd('stop') }]
        : [{ label: '이 탭 화면 공유', enabled: !!(t && isWeb(t.url)) && !TG.guest, click: () => tgStart(W, t) }, { label: '화면 참여 (코드 입력)', click: () => tgOpenViewer(W) }] },
      { label: '페이지 번역', submenu: [
        { label: t && t.tr && (t.tr.state === 'done' || t.tr.state === 'busy') ? '원문 보기' : '이 페이지 한국어로 번역', enabled: !!(t && isWeb(t.url)), click: () => trToggle(W, t) },
        { label: '이 컴퓨터 안에서만 번역 (영어만, 정확도 낮음)', type: 'checkbox', checked: DB.settings.trMode === 'local', click: () => { DB.settings.trMode = DB.settings.trMode === 'local' ? 'online' : 'local'; DB.setT = Date.now(); saveDB(); syncSoon(); trPush(); } },
        { label: '외국어 페이지는 항상 번역', type: 'checkbox', checked: !!DB.settings.trAuto, click: () => { DB.settings.trAuto = !DB.settings.trAuto; DB.setT = Date.now(); saveDB(); syncSoon(); trPush(); } },
      ] },
      { label: focusOn() ? '집중 모드 (켜짐)' : '집중 모드', submenu: [{ label: focusOn() ? '남은 시간 · 끝내기' : '25분 집중하기', click: () => (focusOn() ? focusMenu(W, pos) : focusStart(25)) }, { label: '50분 집중하기', enabled: !focusOn(), click: () => focusStart(50) }, { label: '막을 사이트 고치기', click: () => openInternal(W, 'settings') }] },
      { label: '모든 사이트 어둡게', type: 'checkbox', checked: !!DB.settings.darkSites, click: () => darkToggle(!DB.settings.darkSites) },
      { label: '설치한 앱', submenu: appsItems(W, t) },
      { type: 'separator' },
      { label: '도구함 (페이지 감시 · 동작 기록 · 세션)', click: () => openInternal(W, 'tools') },
      t && t.rec ? { label: '동작 기록 끝내고 저장', click: () => recStop(W, t) } : { label: '동작 기록 시작 (매크로)', enabled: !!(t && isWeb(t.url) && !W.incognito), click: () => recStart(W, t) },
      { label: '작업 관리자', accelerator: 'Shift+Esc', click: () => openInternal(W, 'tasks') },
      { type: 'separator' },
      { label: '광고·추적 차단', type: 'checkbox', checked: DB.ad.on, click: () => adToggleAll(W) },
      { label: '개발자 도구', accelerator: 'F12', click: () => wc && wc.toggleDevTools() },
    ] },
    { type: 'separator' },
    { label: 'Paticle fDevelop', submenu: [
      { label: 'fDevelop 열기', click: () => fdevOpen() },
      { type: 'separator' },
      { label: '스타일 끄기 (기본 모습)', type: 'radio', checked: !DB.fdev.active, click: () => fdevActivate('') },
      ...DB.fdev.packs.slice(0, 20).map(p => ({ label: p.name, type: 'radio', checked: DB.fdev.active === p.id, click: () => fdevActivate(p.id) })),
    ] },
    { label: '설정', accelerator: 'CmdOrCtrl+,', click: () => openInternal(W, 'settings') },
    { label: UPD.state === 'ready' ? '업데이트하고 다시 시작 (' + UPD.version + ')' : '도움말 · 업데이트', ...(UPD.state === 'ready' ? { click: () => installUpdate() } : { submenu: [
      { label: '업데이트 확인', click: () => checkUpdatesNow(W) },
      { label: '새 기능 둘러보기', click: () => send(W, 'tour') },
      { label: '업데이트 기록 보기', click: () => shell.openPath(path.join(app.getPath('userData'), 'update-log.txt')).then(r => { if (r) send(W, 'toast', '아직 업데이트 기록이 없어요.'); }) },
      { label: 'Paticle Finder 정보', click: () => dialog.showMessageBox(W.win, { type: 'info', title: 'Paticle Finder', message: 'Paticle Finder ' + app.getVersion() + ' Aurora', detail: 'Breaks Ideas Corp.\n크롬 엔진 ' + process.versions.chrome + ' · Electron ' + process.versions.electron, buttons: ['확인'] }) },
    ] }) },
  ]).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || TOP) });
});
ipcMain.on('finder:install-update', () => installUpdate());
ipcMain.handle('finder:site', e => { const W = winOf(e); return W ? siteInfo(W) : null; });
ipcMain.on('finder:site-perm', (e, d) => { const W = winOf(e); if (!W || W.incognito || !d) return; permSet(String(d.origin || ''), String(d.k || ''), d.v); });
ipcMain.on('finder:site-clear', async (e, origin) => {
  const W = winOf(e); if (!W || !/^https?:\/\/[^/]+$/i.test(origin || '')) return;
  const r = await dialog.showMessageBox(W.win, { type: 'warning', buttons: ['삭제', '취소'], defaultId: 1, cancelId: 1, title: '사이트 데이터 삭제', message: origin + ' 의 쿠키와 사이트 데이터를 지울까요?', detail: '이 사이트에서 로그아웃될 수 있어요.' });
  if (r.response !== 0) return;
  await session.fromPartition(W.partition).clearStorageData({ origin });
  delete DB.perms[origin]; saveDB();
  send(W, 'toast', '사이트 데이터를 지웠어요.'); const t = W.tabs.get(W.active); if (t) t.view.webContents.reload();
});
ipcMain.on('finder:open-internal', (e, name) => { const W = winOf(e); if (!W) return; if (/^(history|bookmarks|readlist|highlights|downloads|clips)$/.test(name)) openInternal(W, 'library', name); else if (/^(settings|library|tasks|tools)$/.test(name)) openInternal(W, name); });
ipcMain.on('finder:reader', e => { const W = winOf(e); if (W) toggleReader(W, W.tabs.get(W.active)); });
ipcMain.on('finder:ext-menu', (e, pos) => { const W = winOf(e); if (W) EXT.menu(W, pos); });
ipcMain.on('finder:side', (e, pos) => { const W = winOf(e); if (W) sideMenu(W, pos); });
// 주소창 오른쪽 클릭 메뉴
// Electron 45 에서는 clipboard.readText() 가 Promise 를 돌려준다 (예전 버전은 문자열). 둘 다 받도록 기다린다
const readClip = async () => { try { return String((await clipboard.readText()) || '').trim(); } catch (e) { return ''; } };
ipcMain.on('finder:edit-menu', async (e, d) => {
  const W = winOf(e); if (!W) return; const u = W.ui.webContents;
  const clip = await readClip();
  if (W.win.isDestroyed()) return;
  Menu.buildFromTemplate([
    { label: '실행 취소', click: () => u.undo() }, { type: 'separator' },
    { label: '잘라내기', enabled: !!(d && d.sel), click: () => u.cut() },
    { label: '복사', enabled: !!(d && d.sel), click: () => u.copy() },
    { label: '붙여넣기', enabled: !!clip, click: () => u.paste() },
    { label: '붙여넣고 이동', enabled: !!clip && !!(d && d.addr), click: () => { const t = W.tabs.get(W.active); if (t) { loadUrl(t, toUrl(clip.slice(0, 2000))); t.view.webContents.focus(); } } },
    { type: 'separator' }, { label: '모두 선택', click: () => u.selectAll() },
  ]).popup({ window: W.win, x: Math.round(d && d.x || 0), y: Math.round(d && d.y || 0) });
});
const vtOff = (W, e) => (W.vt && e.sender === W.vt.webContents ? TOP : 0);   // 세로 탭 칸은 창 위에서 TOP 만큼 아래에 있다
ipcMain.on('finder:tab-menu', (e, d) => { const W = winOf(e); if (W && d) tabMenu(W, +d.id, { x: d.x, y: (+d.y || 0) + vtOff(W, e) }); });
ipcMain.on('finder:vtabs', (e, d) => {
  const W = winOf(e); if (!W || !d) return;
  if (d.act === 'narrow') DB.settings.vtNarrow = !DB.settings.vtNarrow;
  else if (d.act === 'off') DB.settings.vtabs = false;
  else if (d.act === 'on') DB.settings.vtabs = true;
  DB.setT = Date.now(); saveDB(); vtApplyAll();
});
ipcMain.on('finder:group', (e, d) => {
  const W = winOf(e); if (!W || !d) return; const gid = +d.gid, g = W.groups.get(gid); if (!g) return;
  if (d.act === 'toggle') groupToggle(W, gid);
  else if (d.act === 'menu') groupMenu(W, gid, { x: d.x, y: (+d.y || 0) + vtOff(W, e) });
  else if (d.act === 'rename') { g.name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 40); sendTabs(W); }
});
// 탭을 탭 줄 밖으로 끌어다 놓았을 때: 다른 Finder 창의 탭 줄 위면 그 창으로, 아니면 새 창으로
ipcMain.on('finder:tab-detach', (e, d) => {
  const W = winOf(e); if (!W || !d) return;
  const id = +d.id, pt = { x: +d.x || 0, y: +d.y || 0 };
  if (!W.tabs.has(id)) return;
  const target = otherWindows(W).find(X => { const b = X.win.getBounds(); return pt.x >= b.x && pt.x <= b.x + b.width && pt.y >= b.y && pt.y <= b.y + TOP; });
  if (target) moveTabToWindow(W, id, target);
  else moveTabToNewWindow(W, id, pt);
});
ipcMain.on('finder:shield', (e, pos) => { const W = winOf(e); if (W) shieldMenu(W, pos); });
ipcMain.on('finder:dl', (e, d) => { const W = winOf(e); if (W && d) dlAction(W, +d.id, String(d.act || '')); });
ipcMain.on('finder:dl-clear', e => { const W = winOf(e); DB.downloads = DB.downloads.filter(d => d.state === 'progressing' || (W && !W.incognito && d.incog)); dlSave(); dlBroadcast(); });
ipcMain.on('finder:check-update', e => { const W = winOf(e); if (W) checkUpdatesNow(W); });
ipcMain.on('finder:bookmark', e => { const W = winOf(e), t = tabOf(W); if (t) toggleBookmark(W, t); });
ipcMain.on('finder:reopen', e => { const W = winOf(e); if (W) reopenTab(W); });
ipcMain.handle('finder:suggest', (e, q) => { const W = winOf(e); return W && !W.incognito ? suggest(q) : []; });
// 자동 완성 목록을 펼칠 때만 겉 화면을 창 전체로 키워 웹 페이지 위에 올린다
ipcMain.on('finder:overlay', (e, on) => {
  const W = winOf(e); if (!W || W.overlay === !!on) return;
  W.overlay = !!on;
  W.layout();
});
ipcMain.on('finder:new-window', (e, incognito) => (incognito ? SECRET.open(winOf(e)) : createWindow({})));
ipcMain.on('finder:devtools', e => { const W = winOf(e), t = tabOf(W); if (t) t.view.webContents.toggleDevTools(); });
ipcMain.on('finder:print', e => { const W = winOf(e), t = tabOf(W); if (t) t.view.webContents.print(); });
ipcMain.on('finder:open-downloads', () => shell.openPath(app.getPath('downloads')));
ipcMain.on('finder:show-file', (_e, p) => { if (typeof p === 'string' && p) shell.showItemInFolder(p); });
ipcMain.on('finder:clear-data', e => { const W = winOf(e); if (W) clearData(W); });
async function clearData(W) {
  const r = await dialog.showMessageBox(W.win, { type: 'warning', buttons: ['지우기', '취소'], defaultId: 1, cancelId: 1, title: '인터넷 사용 기록 삭제', message: '방문 기록·쿠키·로그인·캐시·사이트 데이터를 모두 지울까요?', detail: '모든 사이트에서 로그아웃돼요. 되돌릴 수 없어요.' });
  if (r.response !== 0) return;
  DB.history = []; DB.icons = {}; iconsDirty = true; saveDB();
  const ses = session.fromPartition(W.partition);
  await ses.clearStorageData(); await ses.clearCache();
  send(W, 'toast', '인터넷 사용 기록을 지웠어요.');
}
// 탭 줄의 빈 곳이 차지하는 폭(윈도우 기본 버튼 자리)을 알려 준다
ipcMain.handle('finder:info', e => { const W = winOf(e); return { version: app.getVersion(), downloads: W ? dlList(W) : [], update: { state: UPD.state, version: UPD.version, percent: UPD.percent }, platform: process.platform, incognito: !!(W && W.incognito), home: homeUrl(), dark: nativeTheme.shouldUseDarkColors }; });

/* ---------------- Paticle PersonChat (0.7 Aurora 2) ----------------
   메신저 · 웨어메일 · 통화 · 회의 · 프로젝트를 한 창에서. 화면은 paticle.com/personchat.html, PC 에서만 되는 일은 personchat.js 가 맡는다. */
// 회의 받아쓰기: 엔진은 설치 파일 안(local-stt), 모델은 처음 쓸 때 Release "stt-model-1" 에서 받는다. 본체는 stt.js
const STT = require('./stt.js')({ PARTITION });
const PCHAT = require('./personchat.js')({ wins, PARTITION, setupSession, newTab, darkNow, createWindow, stt: STT });
// 시크릿 창은 SECRET.open 으로만 연다. createWindow 에 incognito 를 바로 넘기면 비밀번호를 거치지 않는다 (check-secret-lock.js 가 살핀다)
const SECRET = require('./secret-lock.js').createSecret({ createWindow, send, errLog });
intHandle('secret-state', () => SECRET.info());
intHandle('secret-pw', T => { SECRET.settings(T.W); return true; });

/* ---------------- fDevelop 검사 도구 (0.7 Aurora 2) ----------------
   웹 페이지 옆 칸에 finder://inspect/ 를 띄워 반응형 · 접근성 · 디자인 · 성능 · 네트워크 · 콘솔 · 측정을 본다. 본체는 devkit.js */
const DEVKIT = require('./devkit.js')({ intHandle, isWeb });
/* ---------------- fDevelop 스타일 공유 (0.7 Aurora 2, 웹 아이디어스) ----------------
   paticle.com/styles.html 이 그 페이지의 로그인으로 서버와 주고받고, Finder 는 값만 꺼내 주고 받아 넣는다.
   꺼낼 때와 넣을 때마다 사용자에게 묻고, 넣는 값은 fdevClean 으로 다시 검사한다. 사진(이 컴퓨터 파일)은 오가지 않는다. */
const FST_PAGE = /^\/styles(\.html)?$/;
const fstOrigin = () => (!app.isPackaged && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.PATICLE_STYLES_ORIGIN || '') ? process.env.PATICLE_STYLES_ORIGIN : 'https://paticle.com');
const fstFrom = e => { try { const f = e.senderFrame; if (!f || f !== e.sender.mainFrame) return false; const u = new URL(f.url); return u.origin === fstOrigin() && FST_PAGE.test(u.pathname); } catch (x) { return false; } };
const fstWin = e => { const T = tabByWc(e.sender); return T && T.W && !T.W.win.isDestroyed() ? T.W.win : undefined; };
let fstBusy = false;
intHandle('fdev-share-url', () => fstOrigin() + '/styles.html');
ipcMain.handle('fst:list', e => (fstFrom(e) ? DB.fdev.packs.map(p => ({ id: p.id, name: p.name, ts: p.ts, active: p.id === DB.fdev.active })) : null));
ipcMain.handle('fst:get', async (e, id) => {
  if (!fstFrom(e) || fstBusy) return null;
  const p = DB.fdev.packs.find(x => x.id === String(id || '')); if (!p) return null;
  fstBusy = true;
  try {
    const r = await dialog.showMessageBox(fstWin(e), { type: 'question', buttons: ['꺼내기', '취소'], defaultId: 0, cancelId: 1, title: '스타일 올리기', message: "'" + p.name + "' 스타일을 웹 아이디어스에 올릴 수 있게 꺼낼까요?", detail: '색, 배치, 위젯 같은 값만 나가요. 내 사진, 사이트 CSS, 숨긴 요소, Finder CSS 는 나가지 않아요.' });
    return r.response === 0 ? fdevShareable(p) : null;
  } finally { fstBusy = false; }
});
ipcMain.handle('fst:install', async (e, pack, meta) => {
  if (!fstFrom(e)) return { ok: false, msg: 'denied' };
  if (fstBusy) return { ok: false, msg: 'busy' };
  let x = null; try { x = pack && typeof pack === 'object' ? JSON.parse(JSON.stringify(pack)) : null; } catch (err) {}
  if (!x) return { ok: false, msg: 'bad' };
  delete x.id;
  const c = fdevClean(x); if (!c) return { ok: false, msg: 'bad' };
  const s = fdevShareable(c), who = fdevStr((meta && meta.author) || s.author, 40);
  if (who) s.author = who;
  if (DB.fdev.packs.length >= FDEV_MAX) return { ok: false, msg: 'full' };
  fstBusy = true;
  try {
    const r = await dialog.showMessageBox(fstWin(e), { type: 'question', buttons: ['넣고 바로 적용', '넣기만', '취소'], defaultId: 0, cancelId: 2, title: '스타일 받기', message: "'" + s.name + "' 스타일을 내 스타일에 넣을까요?", detail: (who ? '만든 사람: ' + who + '\n' : '') + '색과 배치 같은 값만 들어와요. 코드는 들어오지 않고, 언제든 fDevelop 에서 지울 수 있어요.' });
    if (r.response === 2) return { ok: false, msg: 'cancel' };
    const p = fdevSave(s); if (!p) return { ok: false, msg: 'full' };
    if (r.response === 0) fdevActivate(p.id);
    if (FDEV_WIN && !FDEV_WIN.isDestroyed()) FDEV_WIN.webContents.reload();
    return { ok: true, id: p.id, applied: r.response === 0 };
  } finally { fstBusy = false; }
});
/* ---------------- 0.7 기존 기능 강화 (boost.js): 고른 글 번역 · 탭 화면 녹화 · 단위 변환 · 보관함 검색과 태그 · 비밀번호 도구 · 다운로드 후 할 일 · 매크로 반복 ---------------- */
const SAFE = require('./safe.js').create({ db: () => DB, saveDB, dlSave, dlBroadcast, uniquePath, send, wins, dialog, shell, clipboard, execFile, errLog, intHandle });   // Save Computer
SAFE.page = (wc, picked) => { const T = tabByWc(wc); if (T && isWeb(T.t.url)) SAFE.clip(T.W, new URL(T.t.url).hostname, picked).catch(e => errLog('safe clip', e)); };
ipcMain.on('sc:copy', (e, picked) => setTimeout(() => SAFE.page(e.sender, String(picked || '').slice(0, 20000)), 60));
const EXT = require('./ext.js').create({ app, session, ipcMain, BrowserWindow, WebContentsView, Notification: electronMod.Notification, Menu, PARTITION, wins, db: () => DB, saveDB, isWeb, newTab, loadUrl, closeTab, activateTab, sendTabs, send, tabByWcId, groupNew, packGroup, cleanGroups, groupRemove, openInternal, intHandle, errLog });   // 확장 프로그램 (클로드, 챗지피티, 파티클 탭)
const BOOST = require('./boost.js')({ intHandle, isWeb, send, wins, db: () => DB, trTranslate, trReady: () => DB.settings.trMode !== 'local' || (trHasEngine() && trHasModel()), trToggle, newTab, runMacro, closeTab, dlDir, pwDec, siteKey, openLibrary: W => openInternal(W, 'library', 'search') });
{ const at = COMMANDS.findIndex(c => c[0] === 'capture-view'); COMMANDS.splice(at < 0 ? COMMANDS.length : at, 0, ...BOOST.COMMANDS); }
if (process.env.PATICLE_FINDER_TEST === '1') global.__BOOST = BOOST;
if (process.env.PATICLE_FINDER_TEST === '1') global.__PLUSTEST = () => ({ PLUS, openInternal, wins, DB, syncMerge, syncPayload, syncFix });   // 자동 시험에서만
/* 0.7 Aurora 2: 미디어 허브 · 스마트 탭 정리 · 페이지 클립 · 화면 분할 경계 끌기 (본체는 tabkit.js) */
const CONV = require('./conv.js')({ guard: d => SAFE.guard(d), db: () => DB, saveDB, intHandle, wins, send, newTab, PARTITION, PATICLE, uniquePath, dlDir, markFromWeb, dlSave, dlBroadcast, errLog });
const TABKIT = require('./tabkit.js')({ wins, db: () => DB, saveDB, intHandle, isWeb, send, sendTabs, activateTab, newTab, toDrawer, closeDuplicates, groupNew, splitRects, runMedia, MEDIA_JS, mediaAct, PCHAT, openInternal });
const PLUS = require('./plus.js')({ intHandle, isWeb, send, wins, db: () => DB, saveDB, syncNow, syncSoon, syncFix, paticleJob, newTab, openInternal, readabilitySrc, readerPage, READER_PREFIX, errFile: ERR_FILE, partition: PARTITION, keepBridge: on => { PJ.keep = !!on; if (on && !PJ.view) bridgeWc(true); if (!on) idleBridge(); } });   // 0.8: 기기로 보내기 · 이어 보기 · 오프라인 · AI 요약 기록
function devkitOpen(W, t) {
  if (!t || t.lazy || !isWeb(t.url)) { send(W, 'toast', '웹 페이지에서만 쓸 수 있어요.'); return; }
  const url = 'finder://inspect/#' + t.id;
  let it = null;
  for (const id of W.order) { const x = W.tabs.get(id); if (!x.lazy && (x.url || '') === url) { it = x; break; } }
  if (W.active !== t.id) activateTab(W, t.id);
  if (!it) it = newTab(W, url, false, t.id);
  if (!inSplit(W, it.id) || !inSplit(W, t.id)) splitWith(W, it.id);
}

/* ---------------- 시작 ---------------- */
app.whenReady().then(() => {
  setTimeout(() => { try { snoozeWake(); } catch (e) { errLog('snooze', e); } }, 5000);   // 꺼져 있던 동안 때가 지난 탭
  try { CONV.init(); } catch (e) { errLog('conv init', e); }
  Menu.setApplicationMenu(null);
  loadDB();
  setupUpdates();
  syncStart();
  try { nativeTheme.themeSource = DB.settings.theme || 'system'; } catch (e) {}
  nativeTheme.on('updated', () => applyTheme());
  const url = argUrl(process.argv), aid = argApp(process.argv);
  focusSchedule();
  if (aid && appOf(aid)) appOpen(aid);   // 시작 메뉴의 '앱' 바로 가기로 켰으면 그 앱 창만 띄운다
  else {
    const prev = DB.settings.startup === 'restore' ? loadSession() : [];
    if (prev.length) { prev.forEach((w, i) => createWindow({ restore: w, url: i === 0 ? url : undefined })); }
    else createWindow({ url });
  }
  // 무거운 준비(광고 차단 엔진 불러오기)는 첫 창을 띄운 다음에
  setTimeout(() => SAFE.start(), 1500);
  setTimeout(() => EXT.start(session.fromPartition(PARTITION)).catch(e => errLog('ext', e)), 0);
  setTimeout(loadAdblock, 50);
});
// 다른 프로그램에서 링크나 .html 파일을 Finder 로 열 때 넘어오는 주소
function argUrl(argv) {
  for (const a of (argv || []).slice(1)) {
    if (/^https?:\/\//i.test(a)) return a;
    if (/\.(html?|xhtml|pdf|svg)$/i.test(a) && !/^-/.test(a)) { try { if (fs.statSync(a).isFile()) return pathToFileURL(path.resolve(a)).toString(); } catch (e) {} }
  }
  return undefined;
}
app.on('second-instance', (_e, argv) => {
  const aid = argApp(argv); if (aid && appOf(aid)) { appOpen(aid); return; }
  const url = argUrl(argv);
  const W = [...wins.values()][0];
  if (W) { if (url) newTab(W, url, true); if (W.win.isMinimized()) W.win.restore(); W.win.focus(); }
  else createWindow({ url });
});
let tgQuitting = false;
app.on('before-quit', e => {   // 화면 공유 중이면 끝났다고(나간다고) 알리고 나서 끈다
  if (tgQuitting || (!TG.host && !TG.guest)) return;
  e.preventDefault(); tgQuitting = true;
  const jobs = []; if (TG.host) jobs.push(tgEnd('stop')); if (TG.guest) { const G = TG.guest; TG.guest = null; jobs.push(tgSend(G.id, { k: 'leave', to: 'host', pid: G.pid })); }
  Promise.race([Promise.allSettled(jobs), new Promise(r => setTimeout(r, 2500))]).then(() => app.quit());
});
app.on('will-quit', () => trStop());
app.on('before-quit', () => { try { CONV.stopAll(); } catch (e) {} if (!sessFrozen && [...wins.values()].some(W => !W.incognito)) { saveSession(true); sessFrozen = true; } saveDB(true); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (!wins.size && !APP_WINS.size) createWindow(); });
// 인증서 오류가 있는 사이트는 열지 않는다 (Electron 기본 동작 유지)
app.on('child-process-gone', (_e, d) => { if (d && d.reason !== 'clean-exit') errLog('process gone', new Error((d.type || '') + ' ' + d.reason + ' ' + (d.exitCode || '') + ' ' + (d.name || ''))); });
app.on('web-contents-created', (_e, wc) => {
  wc.on('preload-error', (_ev, p, err) => errLog('preload ' + path.basename(p || ''), err));
  wc.on('will-attach-webview', ev => ev.preventDefault());   // <webview> 태그는 쓰지 않는다
});
/* 리노드 '화면 제어하기' 칸의 진짜 사이트. 본체는 live-dock.js */
LDOCK = require('./live-dock.js')({ ipcMain, WebContentsView, session, PARTITION, setupSession, tabByWc, origin: fstOrigin, visible: (W, t) => visibleTabs(W).includes(t) });
