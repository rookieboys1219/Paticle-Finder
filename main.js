// Paticle Finder — 메인 프로세스
// 겉 화면(탭·주소창)은 ui.html, 탭 안의 웹 페이지는 탭마다 따로 만든 WebContentsView(크롬 엔진)에 그린다.
// 보안: 웹 페이지에는 Node 기능을 주지 않고(nodeIntegration 끔), 겉 화면과 분리(contextIsolation)하고, 샌드박스를 켠다.
'use strict';
const { app, BaseWindow, WebContentsView, ipcMain, Menu, clipboard, dialog, shell, session, nativeTheme, screen, protocol, net, safeStorage, nativeImage } = require('electron');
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

/* ---------------- 북마크 · 방문 기록 (시크릿 창은 남기지 않는다) ---------------- */
const DATA_FILE = () => path.join(app.getPath('userData'), 'finder-data.json');
const DEF_SETTINGS = { startup: 'restore', home: '', search: 'paticle', dlDir: '', dlAsk: false, adKr: true, newtab: 'finder' };
let DB = { bookmarks: [], history: [], downloads: [], ad: { on: true, allow: [] }, settings: { ...DEF_SETTINGS }, perms: {}, ntHide: [], pw: [], pwNever: [], icons: {} }, saveT = 0;
function loadDB() {
  try {
    const j = JSON.parse(fs.readFileSync(DATA_FILE(), 'utf8'));
    DB.bookmarks = Array.isArray(j.bookmarks) ? j.bookmarks : [];
    DB.history = Array.isArray(j.history) ? j.history : [];
    DB.downloads = Array.isArray(j.downloads) ? j.downloads.slice(0, 100) : [];
    if (j.perms && typeof j.perms === 'object') DB.perms = j.perms;
    if (Array.isArray(j.ntHide)) DB.ntHide = j.ntHide.slice(-200);
    if (j.icons && typeof j.icons === 'object') for (const [h, v] of Object.entries(j.icons)) if (v && typeof v.d === 'string' && /^data:image\//.test(v.d)) DB.icons[h] = { d: v.d, t: +v.t || 0 };
    if (Array.isArray(j.pw)) DB.pw = j.pw.filter(x => x && typeof x.origin === 'string' && typeof x.enc === 'string').slice(0, 2000);
    if (Array.isArray(j.pwNever)) DB.pwNever = j.pwNever.slice(0, 500);
    if (j.settings && typeof j.settings === 'object') DB.settings = cleanSettings({ ...DEF_SETTINGS, ...j.settings });
    if (j.ad && typeof j.ad === 'object') DB.ad = { on: j.ad.on !== false, allow: Array.isArray(j.ad.allow) ? j.ad.allow.filter(x => typeof x === 'string').slice(0, 500) : [] };
  } catch (e) {}
}
function cleanSettings(x) {
  return {
    startup: x.startup === 'home' ? 'home' : 'restore',
    home: typeof x.home === 'string' && /^https?:\/\/\S+$/i.test(x.home) ? x.home.slice(0, 500) : '',
    search: ENGINES[x.search] ? x.search : 'paticle',
    dlDir: typeof x.dlDir === 'string' ? x.dlDir.slice(0, 500) : '',
    dlAsk: !!x.dlAsk,
    adKr: x.adKr !== false,
    newtab: x.newtab === 'home' ? 'home' : 'finder',
  };
}
function saveDB(now) {
  clearTimeout(saveT);
  const go = () => { try { fs.writeFileSync(DATA_FILE(), JSON.stringify({ ...DB, downloads: DB.downloads.filter(d => !d.incog).slice(0, 100) })); } catch (e) {} };
  if (now) go(); else saveT = setTimeout(go, 800);
}
const isWeb = u => /^https?:\/\//i.test(u || '');
const isRestorable = u => isWeb(u) || /^finder:\/\/(settings|history|bookmarks|newtab)\//i.test(u || '');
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
    DB.icons[host] = { d, t: Date.now() };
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
  saveIcon(host, origin.replace(/\/$/, '') + '/apple-touch-icon.png').then(ok => { if (!ok) return saveIcon(host, origin.replace(/\/$/, '') + '/favicon.ico'); });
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
    bounds: W.win.getNormalBounds(), max: W.win.isMaximized(),
    active: Math.max(0, W.order.indexOf(W.active)),
    tabs: W.order.map(id => { const t = W.tabs.get(id); return { url: t.lazy || t.url, title: t.title || '', pinned: !!t.pinned }; }),
  })).map(w => { const ok = w.tabs.map(x => isRestorable(x.url)); const act = w.tabs[w.active]; w.tabs = w.tabs.filter((x, i) => ok[i]); w.active = Math.max(0, w.tabs.indexOf(act)); return w; }).filter(w => w.tabs.length) };
}
function saveSession(now) {
  if (sessFrozen) return;
  clearTimeout(sessT);
  const go = () => { try { fs.writeFileSync(SESSION_FILE(), JSON.stringify(sessionSnapshot())); } catch (e) {} };
  if (now) go(); else sessT = setTimeout(go, 1200);
}
function loadSession() {
  try { const j = JSON.parse(fs.readFileSync(SESSION_FILE(), 'utf8')); return Array.isArray(j.windows) ? j.windows.filter(w => w && Array.isArray(w.tabs) && w.tabs.length).slice(0, 8) : []; } catch (e) { return []; }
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
const KR_LIST = 'https://raw.githubusercontent.com/yous/YousList/master/youslist.txt';   // 한국 사이트 광고 목록 (YousList)
async function buildAdEngine(lib, fresh) {
  const kr = DB.settings.adKr;
  const cache = path.join(app.getPath('userData'), kr ? 'adblock-engine-kr.bin' : 'adblock-engine.bin');
  try { const st = fs.statSync(cache); if (fresh || Date.now() - st.mtimeMs > 7 * 864e5) fs.unlinkSync(cache); } catch (e) {}   // 7일마다 목록을 새로 받는다
  const lists = lib.adsAndTrackingLists.concat(kr ? [KR_LIST] : []);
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
    if (r.redirect || r.match) { if (T) { T.t.blocked = (T.t.blocked || 0) + 1; sendTabsSoon(T.W); } }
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
  saveDB(); t.view.webContents.reload();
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
    id: d.id, name: d.name, url: d.url, total: d.total, received: d.received, state: d.state, paused: !!d.paused, ts: d.ts,
    missing: d.state === 'completed' && !fs.existsSync(d.path || ''),
  }));
}
function dlSave() { DB.downloads = DB.downloads.slice(0, 100); saveDB(); }
function dlBroadcast() { clearTimeout(dlT); dlT = 0; for (const W of wins.values()) send(W, 'downloads', dlList(W)); }
function dlBroadcastSoon() { if (!dlT) dlT = setTimeout(dlBroadcast, 250); }
function dlDir() { const d = DB.settings.dlDir; try { if (d && fs.statSync(d).isDirectory()) return d; } catch (e) {} return app.getPath('downloads'); }
function uniquePath(dir, name) {
  name = String(name || 'download').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 180) || 'download';
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  let p = path.join(dir, name), n = 1;
  while (fs.existsSync(p) || DB.downloads.some(d => d.state === 'progressing' && d.path === p)) p = path.join(dir, `${base} (${n++})${ext}`);
  return p;
}
function dlAction(W, id, act) {
  const i = DB.downloads.findIndex(d => d.id === id); if (i < 0) return;
  const d = DB.downloads[i], item = DL_LIVE.get(id);
  if (act === 'open' && d.state === 'completed' && fs.existsSync(d.path)) shell.openPath(d.path);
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
function siteInfo(W) {
  const t = W.tabs.get(W.active); if (!t) return null;
  let u; try { u = new URL(t.lazy || t.url); } catch (e) { return null; }
  const web = /^https?:$/.test(u.protocol);
  return {
    origin: web ? u.origin : '', host: u.hostname, secure: u.protocol === 'https:', internal: u.protocol === 'finder:', incognito: W.incognito,
    perms: web ? Object.entries(PERM_ASK).map(([k, label]) => ({ k, label, v: W.incognito ? '' : permGet(u.origin, k) })) : [],
    passwords: web ? DB.pw.filter(p => p.origin === u.origin).length : 0,
    adAllowed: adAllowed(u.href), adOn: DB.ad.on,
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
function sideUrl(panel) { const p = SIDE_PANELS[panel] ? SIDE_PANELS[panel][1] : ''; return 'https://paticle.com/' + (p ? '?panel=' + p : ''); }
function openSide(W, panel) {
  if (W.incognito) { send(W, 'toast', '시크릿 창에서는 Paticle 사이드바를 쓸 수 없어요.'); return; }
  panel = SIDE_PANELS[panel] ? panel : 'home';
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
  if (W.side.panel !== panel) { W.side.panel = panel; W.side.view.webContents.loadURL(sideUrl(panel)).catch(() => {}); }
  W.side.open = true; W.layout(); sendTabs(W);
}
function closeSide(W) { if (W.side) { W.side.open = false; W.layout(); sendTabs(W); } }
function sideMenu(W, pos) {
  const open = W.side && W.side.open;
  if (!open) { openSide(W, (W.side && W.side.panel) || 'home'); return; }
  Menu.buildFromTemplate(Object.entries(SIDE_PANELS).map(([k, v]) => ({ label: v[0], type: 'radio', checked: W.side.panel === k, click: () => openSide(W, k) }))
    .concat([{ type: 'separator' }, { label: '새로고침', click: () => W.side.view.webContents.reload() }, { label: '사이드바 닫기', accelerator: 'CmdOrCtrl+Shift+B', click: () => closeSide(W) }]))
    .popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || TOP) });
}

/* ---------------- Finder 안쪽 화면: finder://settings · history · bookmarks ---------------- */
const INTERNAL = { settings: 'settings.html', history: 'history.html', bookmarks: 'bookmarks.html', newtab: 'newtab.html' };
const INTERNAL_ASSETS = { '/internal.css': 'internal.css', '/internal.js': 'internal.js', '/finder-icon.png': 'finder-icon.png' };
const INTERNAL_TITLE = { settings: '설정', history: '방문 기록', bookmarks: '북마크', newtab: '새 탭' };
function serveInternal(req) {
  let u; try { u = new URL(req.url); } catch (e) { return new Response('', { status: 400 }); }
  const file = u.pathname === '/' ? INTERNAL[u.hostname] : (INTERNAL[u.hostname] && INTERNAL_ASSETS[u.pathname]);
  if (!file) return new Response('없는 화면이에요.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return net.fetch(pathToFileURL(path.join(__dirname, file)).toString());
}
function openInternal(W, name) {
  const url = 'finder://' + name + '/';
  for (const id of W.order) { const t = W.tabs.get(id); if ((t.lazy || t.url || '').startsWith(url)) { activateTab(W, id); return; } }
  const cur = W.tabs.get(W.active);
  const blank = cur && !cur.lazy && (cur.url === PATICLE_HOME || cur.url === homeUrl()) && !cur.view.webContents.navigationHistory.canGoBack();
  if (blank) loadUrl(cur, url); else newTab(W, url, true);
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
  if (!f || f.parent || !/^finder:\/\/(settings|history|bookmarks|newtab)\//i.test(f.url || '')) return null;
  const T = tabByWc(e.sender); return T || { W: [...wins.values()][0], t: null };
}
function intHandle(ch, fn) { ipcMain.handle('fi:' + ch, async (e, ...a) => { const T = intFrom(e); if (!T) throw new Error('denied'); return fn(T, ...a); }); }
intHandle('state', async () => ({
  version: app.getVersion(), settings: DB.settings, engines: Object.fromEntries(Object.entries(ENGINES).map(([k, v]) => [k, v.name])),
  downloadsDefault: app.getPath('downloads'), dlDir: dlDir(),
  ad: { on: DB.ad.on, allow: DB.ad.allow.slice(), ready: !!adEngine },
  defaultBrowser: await defaultBrowserState(), platform: process.platform,
  update: { state: UPD.state, version: UPD.version, packaged: app.isPackaged },
}));
intHandle('set', (T, key, value) => {
  const before = DB.settings.adKr;
  if (!(key in DEF_SETTINGS)) return DB.settings;
  DB.settings = cleanSettings({ ...DB.settings, [key]: value }); saveDB();
  if (key === 'adKr' && before !== DB.settings.adKr) rebuildAdblock();
  return DB.settings;
});
intHandle('pick-dl-dir', async T => {
  const r = await dialog.showOpenDialog(T.W.win, { title: '다운로드 폴더 고르기', defaultPath: dlDir(), properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return DB.settings;
  DB.settings = cleanSettings({ ...DB.settings, dlDir: r.filePaths[0] }); saveDB(); return DB.settings;
});
intHandle('ad-on', (T, on) => { DB.ad.on = !!on; saveDB(); for (const X of wins.values()) sendTabs(X); return DB.ad.on; });
intHandle('ad-allow-remove', (T, host) => { DB.ad.allow = DB.ad.allow.filter(h => h !== host); saveDB(); return DB.ad.allow.slice(); });
intHandle('ad-refresh', async () => { try { const lib = require('@ghostery/adblocker-electron'); adEngine = await buildAdEngine(lib, true); return true; } catch (e) { return false; } });
intHandle('clear-data', T => clearData(T.W));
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
  DB.history = []; DB.icons = {}; saveDB(); return true;
});
intHandle('bookmarks', () => DB.bookmarks.slice());
intHandle('bookmark-save', (T, url, title) => {
  const b = DB.bookmarks.find(x => x.url === url); if (!b) return false;
  b.title = String(title || '').trim().slice(0, 300) || b.title; saveDB(); for (const X of wins.values()) sendTabs(X); return true;
});
intHandle('bookmark-delete', (T, url) => { DB.bookmarks = DB.bookmarks.filter(x => x.url !== url); saveDB(); for (const X of wins.values()) sendTabs(X); return true; });
intHandle('bookmark-move', (T, url, dir) => {
  const i = DB.bookmarks.findIndex(x => x.url === url), j = i + (dir < 0 ? -1 : 1);
  if (i < 0 || j < 0 || j >= DB.bookmarks.length) return false;
  [DB.bookmarks[i], DB.bookmarks[j]] = [DB.bookmarks[j], DB.bookmarks[i]]; saveDB(); return true;
});
// 새 탭 화면: 자주 간 사이트(방문 기록에서 사이트별로 센 것) · 북마크
intHandle('passwords', () => ({ available: safeStorage.isEncryptionAvailable(), list: DB.pw.map(x => ({ id: x.ts + '|' + x.origin + '|' + x.username, origin: x.origin, username: x.username, ts: x.ts })), never: DB.pwNever.slice() }));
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
  if (/^finder:\/\/(settings|history|bookmarks|newtab)\/?$/i.test(t)) return t.toLowerCase().replace(/\/?$/, '/');
  if (/^localhost(:\d+)?(\/|$)/i.test(t)) return 'http://' + t;
  if (/^(\d{1,3}\.){3}\d{1,3}(:\d+)?([/?#].*)?$/.test(t)) return 'http://' + t;
  if (!/\s/.test(t) && /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.[\p{L}]{2,}(:\d+)?([/?#].*)?$/u.test(t)) return 'https://' + t;
  return SEARCH(t);
}

/* ---------------- 창 ---------------- */
function createWindow(opts = {}) {
  const incognito = !!opts.incognito;
  if (!incognito) sessFrozen = false;
  const fb = fitBounds(opts.restore && opts.restore.bounds) || {};
  const win = new BaseWindow({
    width: fb.width || 1280, height: fb.height || 820, x: fb.x, y: fb.y, minWidth: 520, minHeight: 360,
    title: incognito ? 'Paticle Finder (시크릿)' : 'Paticle Finder',
    icon: path.join(__dirname, 'finder-icon.png'),
    backgroundColor: incognito ? '#202124' : '#ffffff',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: incognito ? '#202124' : '#f1f3f8', symbolColor: incognito ? '#e8eaed' : '#3c4043', height: 40 },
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
    win, ui, incognito,
    partition: incognito ? 'finder-incognito-' + (++INCOG_N) : PARTITION,
    tabs: new Map(), order: [], active: 0, seq: 0, closed: [], overlay: false,
    shown: new Set(), split: null, side: null,
  };
  wins.set(win.id, W);
  setupSession(session.fromPartition(W.partition));

  const layout = () => {
    if (win.isDestroyed()) return;
    const b = win.getContentBounds(), h = Math.max(0, b.height - TOP);
    ui.setBounds({ x: 0, y: 0, width: b.width, height: W.overlay ? b.height : TOP });
    const sideW = W.side && W.side.open ? Math.min(420, Math.max(300, Math.round(b.width * 0.3))) : 0;
    const cw = b.width - (sideW ? sideW + 1 : 0);
    const vs = visibleTabs(W);
    const want = new Set(vs.map(t => t.view));
    for (const v of [...W.shown]) if (!want.has(v)) { try { win.contentView.removeChildView(v); } catch (e) {} W.shown.delete(v); }
    for (const t of vs) if (!W.shown.has(t.view)) { win.contentView.addChildView(t.view, 0); W.shown.add(t.view); }   // 웹 페이지는 맨 아래, 겉 화면(ui)은 맨 위
    if (vs.length === 2) {
      const lw = Math.floor((cw - 2) / 2);
      vs[0].view.setBounds({ x: 0, y: TOP, width: lw, height: h });
      vs[1].view.setBounds({ x: lw + 2, y: TOP, width: cw - lw - 2, height: h });
    } else if (vs[0]) vs[0].view.setBounds({ x: 0, y: TOP, width: cw, height: h });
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
    for (const t of W.tabs.values()) { try { t.view.webContents.close(); } catch (e) {} }
    if (W.side) { try { W.side.view.webContents.close(); } catch (e) {} }
    wins.delete(win.id);
    if (W.incognito && ![...wins.values()].some(X => X.incognito)) { DB.downloads = DB.downloads.filter(d => !d.incog); }
    saveSession();
  });
  win.on('moved', () => saveSession()); win.on('resized', () => saveSession());
  ui.webContents.once('did-finish-load', () => {
    layout();
    const R = opts.restore;
    if (R && R.tabs && R.tabs.length) {
      const act = Math.min(Math.max(0, R.active | 0), R.tabs.length - 1);
      const made = R.tabs.map((x, i) => newTab(W, x.url, false, 0, { lazy: i !== act, title: x.title, pinned: !!x.pinned }));
      activateTab(W, made[act].id);
      if (opts.url) newTab(W, opts.url, true);
    } else newTab(W, opts.url || homeUrl(), true);
  });
  ui.webContents.on('before-input-event', (e, input) => onKey(W, e, input, null));
  layout();
  return W;
}

/* ---------------- 세션: 권한·다운로드 ---------------- */
const sessionsReady = new WeakSet(); sessionsReady.list = [];
const permMemory = new Map(); // "partition|origin|permission" → true/false (이번 실행 동안만 기억)
function setupSession(ses) {
  if (sessionsReady.has(ses)) return;
  sessionsReady.add(ses); sessionsReady.list.push(ses);
  adSetupSession(ses);
  try { ses.protocol.handle('finder', serveInternal); } catch (e) {}
  ses.setUserAgent(ses.getUserAgent().replace(/Electron\/\S+\s?/, '').replace(/paticle-finder\/\S+\s?/i, '') + ' PaticleFinder/' + app.getVersion());
  // 카메라·마이크·위치·알림 같은 권한은 사이트마다 물어본다. 고른 것은 사이트별로 기억하고(시크릿 창은 이번만), 주소창 자물쇠에서 바꿀 수 있다
  const persistent = !/^finder-incognito-/.test(ses.__partition || '') && ses === session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    if (PERM_OK.has(permission)) return cb(true);
    if (!PERM_ASK[permission]) return cb(false);
    let origin = '';
    try { origin = new URL(details.requestingUrl || wc.getURL()).origin; } catch (e) { return cb(false); }
    const saved = persistent ? permGet(origin, permission) : '';
    if (saved) return cb(saved === 'allow');
    const key = ses.storagePath + '|' + origin + '|' + permission;
    if (permMemory.has(key)) return cb(permMemory.get(key));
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
    if (PERM_OK.has(permission)) return true;
    if (!PERM_ASK[permission]) return false;
    let o = ''; try { o = new URL(origin).origin; } catch (e) { return false; }
    if (persistent) return permGet(o, permission) === 'allow';
    return permMemory.get(ses.storagePath + '|' + o + '|' + permission) === true;
  });
  // 다운로드: 크롬처럼 '다운로드' 폴더에 바로 저장하고(같은 이름이 있으면 (1) 을 붙임) 목록에 보여 준다
  ses.on('will-download', (_e, item, wc) => {
    const W = findWinByContents(wc) || [...wins.values()][0];
    if (!DB.settings.dlAsk) item.setSavePath(uniquePath(dlDir(), item.getFilename()));
    const id = Date.now() * 10 + (++dlSeq % 10);
    const d = { id, name: path.basename(item.getSavePath() || item.getFilename()), url: item.getURL(), path: item.getSavePath(), total: item.getTotalBytes(), received: 0, state: 'progressing', paused: false, ts: Date.now(), incog: !!(W && W.incognito) };
    DB.downloads.unshift(d); DL_LIVE.set(id, item);
    item.on('updated', (_ev, state) => { if (!d.path || d.path !== item.getSavePath()) { d.path = item.getSavePath(); d.name = path.basename(d.path) || d.name; } d.received = item.getReceivedBytes(); d.total = item.getTotalBytes(); d.paused = item.isPaused(); d.state = state === 'interrupted' ? 'interrupted' : 'progressing'; dlBroadcastSoon(); });
    item.once('done', (_ev, state) => {
      d.path = item.getSavePath() || d.path; d.name = path.basename(d.path || '') || d.name;
      d.state = state; d.received = item.getReceivedBytes(); d.paused = false; DL_LIVE.delete(id);
      dlSave(); dlBroadcast();
      if (W) send(W, 'toast', state === 'completed' ? '다운로드 완료: ' + d.name : state === 'cancelled' ? '다운로드를 취소했어요: ' + d.name : '다운로드하지 못했어요: ' + d.name);
    });
    dlBroadcast();
    if (W) send(W, 'dl-open');
  });
}

function findWinByContents(wc) {
  for (const W of wins.values()) {
    if (W.ui.webContents === wc) return W;
    for (const t of W.tabs.values()) if (t.view.webContents === wc) return W;
  }
  return null;
}

/* ---------------- 탭 ---------------- */
function newTab(W, url, activate = true, afterId = 0, o = {}) {
  const id = ++W.seq;
  const view = new WebContentsView({
    webPreferences: { partition: W.partition, preload: path.join(__dirname, 'internal-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, safeDialogs: true, spellcheck: true },
  });
  view.setBackgroundColor('#ffffff');
  const t = { id, view, title: o.title || '새 탭', url: url, favicon: '', loading: !o.lazy, crashed: false, pinned: !!o.pinned, blocked: 0, lazy: o.lazy ? url : null };
  W.tabs.set(id, t);
  const pc = W.order.filter(x => W.tabs.get(x).pinned).length;
  let at = afterId ? W.order.indexOf(afterId) + 1 : W.order.length;
  if (at <= 0) at = W.order.length;
  at = t.pinned ? Math.min(at, pc) : Math.max(at, pc);
  W.order.splice(at, 0, id);
  const wc = view.webContents;
  // 웹 페이지가 '창 끌기 영역(-webkit-app-region: drag)'을 써도 Finder 창 끌기로 바뀌어 클릭이 먹히지 않는 일이 없게 막는다
  wc.on('dom-ready', () => { wc.insertCSS('*,*::before,*::after{-webkit-app-region:no-drag!important}', { cssOrigin: 'user' }).catch(() => {}); });
  const push = () => sendTabs(W);

  wc.on('page-title-updated', (_e, title) => { t.title = title; if (!W.incognito && DB.history[0] && DB.history[0].url === t.url) { DB.history[0].title = title; saveDB(); } push(); });
  wc.on('page-favicon-updated', (_e, favs) => { t.favicon = (favs || []).find(f => /^https?:|^data:image\//.test(f)) || ''; push();
    if (!W.incognito && /^https?:/.test(t.favicon)) saveIcon(iconHost(wc.getURL()), t.favicon); });
  wc.on('did-start-loading', () => { t.loading = true; t.crashed = false; push(); });
  wc.on('did-stop-loading', () => { t.loading = false; push(); });
  wc.on('did-start-navigation', ev => { try { if (ev.isMainFrame && !ev.isSameDocument) t.blocked = 0; } catch (e) {} });
  wc.on('did-navigate', (_e, u) => {
    if (String(u).startsWith(READER_PREFIX)) { t.readerOn = true; t.url = t.readerSrc || t.url; push(); return; }
    t.readerOn = false;
    if (String(u).startsWith(ERR_PREFIX)) return; t.url = u; t.favicon = t.favicon && sameHost(t.favicon, u) ? t.favicon : ''; if (!W.incognito) addHistory(u, ''); push(); });
  wc.on('did-navigate-in-page', (_e, u, main) => { if (main) { t.url = u; push(); } });
  wc.on('did-fail-load', (_e, code, desc, u, main) => {
    if (!main || code === -3 || String(u).startsWith(ERR_PREFIX)) return;   // -3: 사용자가 멈춤
    t.loading = false; t.error = { code, desc, url: u }; t.url = u; push();
    wc.loadURL(errorPage(code, desc, u)).catch(() => {});
  });
  wc.on('render-process-gone', (_e, d) => { t.crashed = true; t.loading = false; t.error = { code: 'CRASH', desc: d.reason }; push(); });
  wc.on('before-input-event', (e, input) => onKey(W, e, input, t));
  wc.on('focus', () => { if (W.active !== id && W.split && (W.split.a === id || W.split.b === id)) { W.active = id; sendTabs(W); } });
  wc.on('context-menu', (_e, p) => contextMenu(W, t, p));
  wc.on('found-in-page', (_e, r) => send(W, 'find-result', { id, active: r.activeMatchOrdinal, total: r.matches }));
  // 새 창으로 여는 링크(target=_blank, window.open)는 새 탭으로
  wc.setWindowOpenHandler(({ url: u, disposition }) => {
    // 사이트가 크기를 정해 여는 작은 창(로그인·결제 팝업)은 진짜 작은 창으로 연다. 끝나면 사이트가 스스로 닫는다
    if (disposition === 'new-window' && (/^https?:/i.test(u) || u === 'about:blank')) {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, parent: undefined, autoHideMenuBar: true, icon: path.join(__dirname, 'finder-icon.png'),
        webPreferences: { partition: W.partition, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false } } };
    }
    if (/^https?:/i.test(u)) newTab(W, u, disposition !== 'background-tab', id);
    else openExternal(W, u);
    return { action: 'deny' };
  });
  wc.on('did-create-window', child => {
    child.setMenuBarVisibility(false);
    child.webContents.setWindowOpenHandler(({ url: u2 }) => { if (/^https?:/i.test(u2)) newTab(W, u2, true, id); return { action: 'deny' }; });
    child.webContents.on('will-navigate', (e, u2) => { if (!/^(https?|about|data|blob):/i.test(u2)) { e.preventDefault(); openExternal(W, u2); } });
  });
  // http(s) 가 아닌 주소(mailto:, tel:, 앱 실행 주소)는 물어보고 운영체제에 넘긴다
  wc.on('will-navigate', (e, u) => {
    if (/^finder:/i.test(u)) { if (!/^finder:/i.test(wc.getURL())) e.preventDefault(); return; }   // 웹 페이지가 Finder 안쪽 화면으로 가지 못하게
    if (!/^(https?|about|data|blob|file|view-source):/i.test(u)) { e.preventDefault(); openExternal(W, u); }
  });
  wc.on('will-frame-navigate', e => { try { if (!e.isMainFrame && /^finder:/i.test(e.url)) e.preventDefault(); } catch (x) {} });

  { const m = /^finder:\/\/(\w+)/i.exec(url || ''); if (m && INTERNAL_TITLE[m[1]]) t.title = INTERNAL_TITLE[m[1]]; }
  if (!o.lazy) loadUrl(t, url);
  if (activate) activateTab(W, id); else push();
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

// 지금 보여 줄 탭: 화면 분할 중이면 두 개, 아니면 하나
function visibleTabs(W) {
  const t = W.tabs.get(W.active); if (!t) return [];
  const s = W.split;
  if (s && (s.a === W.active || s.b === W.active) && W.tabs.has(s.a) && W.tabs.has(s.b)) return [W.tabs.get(s.a), W.tabs.get(s.b)];
  return [t];
}
function splitWith(W, id) {
  if (!W.tabs.has(id) || id === W.active) return;
  const b = W.tabs.get(id); if (b.lazy) { const u = b.lazy; b.lazy = null; b.loading = true; loadUrl(b, u); }
  W.split = { a: W.active, b: id };
  W.layout(); sendTabs(W);
}
function endSplit(W) { if (!W.split) return; W.split = null; W.layout(); sendTabs(W); }
function activateTab(W, id) {
  const t = W.tabs.get(id); if (!t) return;
  W.active = id;
  if (t.lazy) { const u = t.lazy; t.lazy = null; t.loading = true; loadUrl(t, u); }
  W.layout();
  if (!t.error) t.view.webContents.focus();
  sendTabs(W);
}

function closeTab(W, id) {
  const t = W.tabs.get(id); if (!t) return;
  const i = W.order.indexOf(id);
  W.order.splice(i, 1);
  W.tabs.delete(id);
  if (!W.incognito && isWeb(t.url)) { W.closed.push({ url: t.url, at: i }); if (W.closed.length > 25) W.closed.shift(); }
  if (W.split && (W.split.a === id || W.split.b === id)) W.split = null;
  if (W.shown.has(t.view)) { try { W.win.contentView.removeChildView(t.view); } catch (e) {} W.shown.delete(t.view); }
  try { t.view.webContents.close(); } catch (e) {}
  if (!W.order.length) { W.win.close(); return; }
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
  sendTabs(W);
}
function setPinned(W, id, on) {
  const t = W.tabs.get(id); if (!t || !!t.pinned === !!on) return;
  W.order.splice(W.order.indexOf(id), 1);
  t.pinned = !!on;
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
function tabMenu(W, id, pos) {
  const t = W.tabs.get(id); if (!t) return;
  const i = W.order.indexOf(id), wc = t.view.webContents;
  const right = W.order.slice(i + 1).filter(x => !W.tabs.get(x).pinned);
  const others = W.order.filter(x => x !== id && !W.tabs.get(x).pinned);
  Menu.buildFromTemplate([
    { label: '오른쪽에 새 탭', click: () => newTab(W, newTabUrl(), true, id) },
    { label: '새로고침', click: () => { if (t.lazy) activateTab(W, id); else wc.reload(); } },
    { label: '탭 복제', enabled: isWeb(t.lazy || t.url), click: () => duplicateTab(W, id) },
    { label: t.pinned ? '고정 해제' : '탭 고정', click: () => setPinned(W, id, !t.pinned) },
    W.split && (W.split.a === id || W.split.b === id)
      ? { label: '화면 분할 끝내기', click: () => endSplit(W) }
      : { label: '지금 탭과 화면 분할', enabled: id !== W.active, click: () => splitWith(W, id) },
    { label: wc.isAudioMuted() ? '사이트 소리 켜기' : '사이트 소리 끄기', click: () => { wc.setAudioMuted(!wc.isAudioMuted()); sendTabs(W); } },
    { type: 'separator' },
    { label: '탭 닫기', accelerator: 'CmdOrCtrl+W', click: () => closeTab(W, id) },
    { label: '다른 탭 닫기', enabled: others.length > 0, click: () => { if (W.active !== id) activateTab(W, id); closeMany(W, others); } },
    { label: '오른쪽 탭 닫기', enabled: right.length > 0, click: () => { if (right.includes(W.active)) activateTab(W, id); closeMany(W, right); } },
    { type: 'separator' },
    { label: '닫은 탭 다시 열기', accelerator: 'CmdOrCtrl+Shift+T', enabled: W.closed.length > 0, click: () => reopenTab(W) },
  ]).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || 40) });
}

function tabState(t) {
  const wc = t.view.webContents;
  let canBack = false, canFwd = false, zoom = 1;
  try { canBack = wc.navigationHistory.canGoBack(); canFwd = wc.navigationHistory.canGoForward(); zoom = wc.getZoomFactor(); } catch (e) {}
  const sp = W_of(t) && W_of(t).split;
  return { id: t.id, title: t.title, url: t.lazy || t.url, split: sp && (sp.a === t.id || sp.b === t.id) ? (sp.a === t.id ? 'l' : 'r') : '', reader: !!t.readerOn, favicon: t.favicon, bookmarked: isBookmarked(t.lazy || t.url), pinned: !!t.pinned, blocked: t.blocked || 0,
    shield: !adEngine ? 'none' : !DB.ad.on ? 'off' : adAllowed(t.lazy || t.url) ? 'allow' : 'on', loading: t.loading, canBack, canFwd, error: t.error || null, crashed: t.crashed, zoom, muted: wc.isAudioMuted(), audible: wc.isCurrentlyAudible() };
}
function W_of(t) { for (const W of wins.values()) if (W.tabs.get(t.id) === t) return W; return null; }
function sendTabs(W) {
  send(W, 'tabs', { tabs: W.order.map(id => tabState(W.tabs.get(id))), active: W.active, incognito: W.incognito, side: !!(W.side && W.side.open), split: !!W.split });
  if (!W.incognito) saveSession();
  const t = W.tabs.get(W.active);
  if (t) W.win.setTitle((t.title || 'Paticle Finder') + (W.incognito ? ' — 시크릿' : '') + ' - Paticle Finder');
}
function send(W, ch, data) { try { if (!W.ui.webContents.isDestroyed()) W.ui.webContents.send('finder:' + ch, data); } catch (e) {} }

function openExternal(W, u) {
  dialog.showMessageBox(W.win, { type: 'question', buttons: ['열기', '취소'], defaultId: 1, cancelId: 1, title: '외부 프로그램 열기', message: '이 주소를 컴퓨터의 다른 프로그램으로 열까요?', detail: String(u).slice(0, 300) })
    .then(r => { if (r.response === 0) shell.openExternal(u).catch(() => {}); });
}

/* ---------------- 오른쪽 클릭 메뉴 ---------------- */
function contextMenu(W, t, p) {
  const wc = t.view.webContents;
  const items = [];
  if (p.linkURL && /^https?:/i.test(p.linkURL)) {
    items.push({ label: '새 탭에서 링크 열기', click: () => newTab(W, p.linkURL, false, t.id) },
      { label: '링크 주소 복사', click: () => clipboard.writeText(p.linkURL) }, { type: 'separator' });
  }
  if (p.hasImageContents && p.srcURL && /^https?:/i.test(p.srcURL)) {
    items.push({ label: '새 탭에서 이미지 열기', click: () => newTab(W, p.srcURL, false, t.id) },
      { label: '이미지 저장', click: () => wc.downloadURL(p.srcURL) },
      { label: '이미지 주소 복사', click: () => clipboard.writeText(p.srcURL) }, { type: 'separator' });
  }
  if (p.isEditable) items.push({ label: '실행 취소', enabled: p.editFlags.canUndo, click: () => wc.undo() }, { label: '잘라내기', enabled: p.editFlags.canCut, click: () => wc.cut() }, { label: '복사', enabled: p.editFlags.canCopy, click: () => wc.copy() }, { label: '붙여넣기', enabled: p.editFlags.canPaste, click: () => wc.paste() }, { label: '모두 선택', click: () => wc.selectAll() }, { type: 'separator' });
  else if (p.selectionText) {
    const q = p.selectionText.trim().slice(0, 200);
    items.push({ label: '복사', click: () => wc.copy() }, { label: `${(ENGINES[DB.settings.search] || ENGINES.paticle).name}에서 "${q.length > 20 ? q.slice(0, 20) + '…' : q}" 검색`, click: () => newTab(W, SEARCH(q), true, t.id) }, { type: 'separator' });
  }
  if (isWeb(t.url) || t.readerOn) items.push({ label: t.readerOn ? '읽기 모드 끄기' : '읽기 모드로 보기', click: () => toggleReader(W, t) }, { type: 'separator' });
  items.push(
    { label: '뒤로', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
    { label: '앞으로', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
    { label: '새로고침', click: () => wc.reload() },
    { type: 'separator' },
    { label: '페이지 주소 복사', click: () => clipboard.writeText(wc.getURL()) },
    { label: '다른 이름으로 페이지 저장', click: () => savePage(W, t) },
    { label: '인쇄', click: () => wc.print() },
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
  if (c && !input.shift && k === 't') newTab(W, newTabUrl(), true);
  else if (c && input.shift && k === 't') reopenTab(W);
  else if (c && !input.shift && k === 'd') { if (cur) toggleBookmark(W, cur); }
  else if (c && input.shift && k === 'n') createWindow({ incognito: true, url: NEWTAB });
  else if (c && !input.shift && k === 'n') createWindow({ url: newTabUrl() });
  else if (c && k === 'w') { if (cur) closeTab(W, cur.id); }
  else if (c && !input.shift && k === 'j') send(W, 'dl-open');
  else if (c && !input.shift && k === 'h') openInternal(W, 'history');
  else if (c && input.shift && k === 'o') openInternal(W, 'bookmarks');
  else if (c && k === ',') openInternal(W, 'settings');
  else if (k === 'f9') { if (cur) toggleReader(W, cur); }
  else if (c && input.shift && k === 'b') { if (W.side && W.side.open) closeSide(W); else openSide(W, 'home'); }
  else if (!t && c && !input.alt && ['c', 'x', 'v', 'a', 'z', 'y'].includes(k)) {   // 겉 화면(주소창): 복사·붙여넣기를 직접 처리
    const u = W.ui.webContents;
    if (k === 'c') u.copy(); else if (k === 'x') u.cut(); else if (k === 'v') u.paste(); else if (k === 'a') u.selectAll(); else if (k === 'z') (input.shift ? u.redo() : u.undo()); else u.redo();
  }
  else if ((c && k === 'l') || (input.alt && k === 'd') || k === 'f6') { send(W, 'focus-address'); W.ui.webContents.focus(); }
  else if ((c && k === 'r') || k === 'f5') { if (wc) (input.shift ? wc.reloadIgnoringCache() : wc.reload()); }
  else if (input.alt && k === 'arrowleft') { if (wc && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
  else if (input.alt && k === 'arrowright') { if (wc && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }
  else if (input.alt && k === 'home') { if (cur) loadUrl(cur, homeUrl()); }
  else if (c && k === 'tab') { const i = W.order.indexOf(W.active), n = W.order.length; activateTab(W, W.order[(i + (input.shift ? n - 1 : 1)) % n]); }
  else if (c && /^[1-9]$/.test(k)) { const i = k === '9' ? W.order.length - 1 : +k - 1; if (W.order[i]) activateTab(W, W.order[i]); }
  else if (c && (k === '=' || k === '+')) { if (wc) { wc.setZoomFactor(Math.min(3, +(wc.getZoomFactor() + 0.1).toFixed(2))); sendTabs(W); } }
  else if (c && k === '-') { if (wc) { wc.setZoomFactor(Math.max(0.3, +(wc.getZoomFactor() - 0.1).toFixed(2))); sendTabs(W); } }
  else if (c && k === '0') { if (wc) { wc.setZoomFactor(1); sendTabs(W); } }
  else if (c && k === 'f') { send(W, 'find-open'); W.ui.webContents.focus(); }
  else if (k === 'f12' || (c && input.shift && k === 'i')) { if (wc) wc.toggleDevTools(); }
  else if (c && k === 'p') { if (wc) wc.print(); }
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
  if (i >= 0) { DB.bookmarks.splice(i, 1); send(W, 'toast', '북마크에서 뺐어요.'); }
  else { DB.bookmarks.unshift({ url: t.url, title: t.title || t.url, ts: Date.now() }); send(W, 'toast', '북마크에 추가했어요. (메뉴 → 북마크)'); }
  saveDB();
  for (const X of wins.values()) sendTabs(X);
}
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
const winOf = e => { for (const W of wins.values()) if (W.ui.webContents === e.sender) return W; return null; };
const tabOf = (W, id) => W && W.tabs.get(+id || W.active);
ipcMain.on('finder:navigate', (e, { id, input }) => { const W = winOf(e), t = tabOf(W, id); if (t) { loadUrl(t, toUrl(input)); t.view.webContents.focus(); } });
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
ipcMain.on('finder:zoom', (e, v) => { const W = winOf(e), t = tabOf(W); if (t) { const wc = t.view.webContents; wc.setZoomFactor(v === 0 ? 1 : Math.max(0.3, Math.min(3, +(wc.getZoomFactor() + v).toFixed(2)))); sendTabs(W); } });
ipcMain.on('finder:find', (e, { text, forward, findNext }) => { const W = winOf(e), t = tabOf(W); if (t && text) t.view.webContents.findInPage(text, { forward: forward !== false, findNext: !!findNext }); });
ipcMain.on('finder:find-stop', e => { const W = winOf(e), t = tabOf(W); if (t) t.view.webContents.stopFindInPage('keepSelection'); });
ipcMain.on('finder:menu', (e, pos) => {
  const W = winOf(e); if (!W) return;
  const t = tabOf(W), wc = t && t.view.webContents, z = wc ? Math.round(wc.getZoomFactor() * 100) : 100;
  const zoom = v => { if (!wc) return; wc.setZoomFactor(v === 0 ? 1 : Math.max(0.3, Math.min(3, +(wc.getZoomFactor() + v).toFixed(2)))); sendTabs(W); };
  Menu.buildFromTemplate([
    { label: '새 탭', accelerator: 'CmdOrCtrl+T', click: () => newTab(W, newTabUrl(), true) },
    { label: '새 창', accelerator: 'CmdOrCtrl+N', click: () => createWindow() },
    { label: '새 시크릿 창', accelerator: 'CmdOrCtrl+Shift+N', click: () => createWindow({ incognito: true }) },
    { label: '닫은 탭 다시 열기', accelerator: 'CmdOrCtrl+Shift+T', enabled: W.closed.length > 0, click: () => reopenTab(W) },
    { type: 'separator' },
    { label: '북마크', submenu: (t && isWeb(t.url) && !W.incognito ? [{ label: isBookmarked(t.url) ? '이 페이지 북마크 빼기' : '이 페이지 북마크하기', accelerator: 'CmdOrCtrl+D', click: () => toggleBookmark(W, t) }, { type: 'separator' }] : [])
        .concat(DB.bookmarks.length ? DB.bookmarks.slice(0, 40).map(b => ({ label: short(b.title || b.url), click: () => newTab(W, b.url, true) })) : [{ label: '북마크가 없어요', enabled: false }]) },
    { label: '북마크 관리', accelerator: 'CmdOrCtrl+Shift+O', click: () => openInternal(W, 'bookmarks') },
    { label: '방문 기록', accelerator: 'CmdOrCtrl+H', enabled: !W.incognito, click: () => openInternal(W, 'history') },
    { label: '최근 방문', enabled: !W.incognito, submenu: (DB.history.length ? DB.history.slice(0, 25).map(h => ({ label: short(h.title || h.url), click: () => newTab(W, h.url, true) })) : [{ label: '방문 기록이 없어요', enabled: false }])
        .concat([{ type: 'separator' }, { label: '방문 기록 모두 지우기', enabled: DB.history.length > 0, click: () => { DB.history = []; DB.icons = {}; saveDB(); send(W, 'toast', '방문 기록을 지웠어요.'); } }]) },
    { type: 'separator' },
    { label: `확대/축소 (${z}%)`, submenu: [{ label: '확대', accelerator: 'CmdOrCtrl+=', click: () => zoom(0.1) }, { label: '축소', accelerator: 'CmdOrCtrl+-', click: () => zoom(-0.1) }, { label: '원래 크기', accelerator: 'CmdOrCtrl+0', click: () => zoom(0) }] },
    { label: '페이지에서 찾기', accelerator: 'CmdOrCtrl+F', click: () => { send(W, 'find-open'); W.ui.webContents.focus(); } },
    { label: '인쇄', accelerator: 'CmdOrCtrl+P', click: () => wc && wc.print() },
    { label: '다른 이름으로 페이지 저장', accelerator: 'CmdOrCtrl+S', click: () => t && savePage(W, t) },
    { type: 'separator' },
    { label: '다운로드', accelerator: 'CmdOrCtrl+J', click: () => send(W, 'dl-open') },
    { label: '광고·추적 차단', type: 'checkbox', checked: DB.ad.on, click: () => adToggleAll(W) },
    { label: '인터넷 사용 기록 삭제', enabled: !W.incognito, click: () => clearData(W) },
    { type: 'separator' },
    { label: '읽기 모드', accelerator: 'F9', enabled: !!(t && (isWeb(t.url) || t.readerOn)), click: () => toggleReader(W, t) },
    { label: 'Paticle 사이드바', accelerator: 'CmdOrCtrl+Shift+B', enabled: !W.incognito, click: () => (W.side && W.side.open ? closeSide(W) : openSide(W, 'home')) },
    W.split ? { label: '화면 분할 끝내기', click: () => endSplit(W) } : { label: '화면 분할 (다음 탭과)', enabled: W.order.length > 1, click: () => { const i = W.order.indexOf(W.active); splitWith(W, W.order[(i + 1) % W.order.length]); } },
    { type: 'separator' },
    { label: '설정', accelerator: 'CmdOrCtrl+,', click: () => openInternal(W, 'settings') },
    { label: '개발자 도구', accelerator: 'F12', click: () => wc && wc.toggleDevTools() },
    { label: UPD.state === 'ready' ? '업데이트하고 다시 시작 (' + UPD.version + ')' : '업데이트 확인', click: () => UPD.state === 'ready' ? installUpdate() : checkUpdatesNow(W) },
    { label: '업데이트 기록 보기', click: () => shell.openPath(path.join(app.getPath('userData'), 'update-log.txt')).then(r => { if (r) send(W, 'toast', '아직 업데이트 기록이 없어요.'); }) },
    { label: 'Paticle Finder 정보', click: () => dialog.showMessageBox(W.win, { type: 'info', title: 'Paticle Finder', message: 'Paticle Finder ' + app.getVersion(), detail: 'Breaks Ideas Corp.\n크롬 엔진 ' + process.versions.chrome + ' · Electron ' + process.versions.electron, buttons: ['확인'] }) },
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
ipcMain.on('finder:open-internal', (e, name) => { const W = winOf(e); if (W && /^(settings|history|bookmarks)$/.test(name)) openInternal(W, name); });
ipcMain.on('finder:reader', e => { const W = winOf(e); if (W) toggleReader(W, W.tabs.get(W.active)); });
ipcMain.on('finder:side', (e, pos) => { const W = winOf(e); if (W) sideMenu(W, pos); });
// 주소창 오른쪽 클릭 메뉴
ipcMain.on('finder:edit-menu', (e, d) => {
  const W = winOf(e); if (!W) return; const u = W.ui.webContents;
  const clip = clipboard.readText().trim();
  Menu.buildFromTemplate([
    { label: '실행 취소', click: () => u.undo() }, { type: 'separator' },
    { label: '잘라내기', enabled: !!(d && d.sel), click: () => u.cut() },
    { label: '복사', enabled: !!(d && d.sel), click: () => u.copy() },
    { label: '붙여넣기', enabled: !!clip, click: () => u.paste() },
    { label: '붙여넣고 이동', enabled: !!clip && !!(d && d.addr), click: () => { const t = W.tabs.get(W.active); if (t) { loadUrl(t, toUrl(clip.slice(0, 2000))); t.view.webContents.focus(); } } },
    { type: 'separator' }, { label: '모두 선택', click: () => u.selectAll() },
  ]).popup({ window: W.win, x: Math.round(d && d.x || 0), y: Math.round(d && d.y || 0) });
});
ipcMain.on('finder:tab-menu', (e, d) => { const W = winOf(e); if (W && d) tabMenu(W, +d.id, d); });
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
ipcMain.on('finder:new-window', (e, incognito) => createWindow({ incognito: !!incognito }));
ipcMain.on('finder:devtools', e => { const W = winOf(e), t = tabOf(W); if (t) t.view.webContents.toggleDevTools(); });
ipcMain.on('finder:print', e => { const W = winOf(e), t = tabOf(W); if (t) t.view.webContents.print(); });
ipcMain.on('finder:open-downloads', () => shell.openPath(app.getPath('downloads')));
ipcMain.on('finder:show-file', (_e, p) => { if (typeof p === 'string' && p) shell.showItemInFolder(p); });
ipcMain.on('finder:clear-data', e => { const W = winOf(e); if (W) clearData(W); });
async function clearData(W) {
  const r = await dialog.showMessageBox(W.win, { type: 'warning', buttons: ['지우기', '취소'], defaultId: 1, cancelId: 1, title: '인터넷 사용 기록 삭제', message: '방문 기록·쿠키·로그인·캐시·사이트 데이터를 모두 지울까요?', detail: '모든 사이트에서 로그아웃돼요. 되돌릴 수 없어요.' });
  if (r.response !== 0) return;
  DB.history = []; DB.icons = {}; saveDB();
  const ses = session.fromPartition(W.partition);
  await ses.clearStorageData(); await ses.clearCache();
  send(W, 'toast', '인터넷 사용 기록을 지웠어요.');
}
// 탭 줄의 빈 곳이 차지하는 폭(윈도우 기본 버튼 자리)을 알려 준다
ipcMain.handle('finder:info', e => { const W = winOf(e); return { version: app.getVersion(), downloads: W ? dlList(W) : [], update: { state: UPD.state, version: UPD.version, percent: UPD.percent }, platform: process.platform, incognito: !!(W && W.incognito), home: homeUrl(), dark: nativeTheme.shouldUseDarkColors }; });

/* ---------------- 시작 ---------------- */
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  loadDB();
  setupUpdates();
  loadAdblock();
  const url = argUrl(process.argv);
  const prev = DB.settings.startup === 'restore' ? loadSession() : [];
  if (prev.length) { prev.forEach((w, i) => createWindow({ restore: w, url: i === 0 ? url : undefined })); }
  else createWindow({ url });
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
  const url = argUrl(argv);
  const W = [...wins.values()][0];
  if (W) { if (url) newTab(W, url, true); if (W.win.isMinimized()) W.win.restore(); W.win.focus(); }
  else createWindow({ url });
});
app.on('before-quit', () => { if (!sessFrozen && [...wins.values()].some(W => !W.incognito)) { saveSession(true); sessFrozen = true; } saveDB(true); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (!wins.size) createWindow(); });
// 인증서 오류가 있는 사이트는 열지 않는다 (Electron 기본 동작 유지)
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', ev => ev.preventDefault());   // <webview> 태그는 쓰지 않는다
});
