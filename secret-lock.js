'use strict';
/* 시크릿 창 비밀번호. 처음 열 때 만들고, 그 뒤로는 맞아야 시크릿 창이 만들어진다.
   - 비밀번호 원문은 저장하지도 기록하지도 않는다. 소금을 친 scrypt 해시만 이 PC 의 파일 하나(secret-lock.json)에 두고, 윈도우 계정 암호화(safeStorage)로 한 번 더 잠근다.
     설정 파일(finder-data.json)에 넣지 않는 까닭: 설정은 계정 동기화로 다른 PC 에 올라간다.
   - 파일이 깨졌거나 못 풀면 '없음'으로 보지 않는다. 새로 만들게 하면 파일만 망가뜨려 잠금을 지나갈 수 있다.
   - 틀린 횟수는 확인하기 전에 먼저 적는다. 앱을 껐다 켜도 이어지고, 기다리는 시간은 켠 때부터 다시 센다(PC 시계를 바꿔도 줄지 않는다). */
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const MIN = 4, MAX = 128, FREE = 5, WAITS = [30e3, 60e3, 5 * 60e3, 15 * 60e3];
const COST = { N: 1 << 17, r: 8, p: 1 };
const waitFor = fails => (fails < FREE ? 0 : WAITS[Math.min(fails - FREE, WAITS.length - 1)]);
const norm = s => (typeof s === 'string' ? s.normalize('NFC') : '');
const size = s => [...s].length;

function createLock({ file, seal, unseal, now = () => performance.now(), cost = COST }) {
  let rec = null, state = '', until = 0, line = Promise.resolve();
  const hash = (pw, salt, c) => new Promise((ok, no) => crypto.scrypt(Buffer.from(pw, 'utf8'), salt, 32, { N: c.N, r: c.r, p: c.p, maxmem: 256 * c.N * c.r }, (e, k) => (e ? no(e) : ok(k))));
  function load() {
    if (state) return;
    let raw; try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { state = e && e.code === 'ENOENT' ? 'none' : 'broken'; return; }
    try {
      const o = JSON.parse(raw), r = JSON.parse(o.sealed ? unseal(o.data) : o.data);
      if (r.v !== 1 || Buffer.from(r.salt, 'base64').length < 16 || Buffer.from(r.hash, 'base64').length !== 32 || !(r.N >= 1024 && r.r > 0 && r.p > 0) || !Number.isInteger(r.fails) || r.fails < 0) throw new Error('shape');
      rec = { ...r, sealed: !!o.sealed }; state = 'set'; until = now() + waitFor(rec.fails);
    } catch (e) { rec = null; state = 'broken'; }
  }
  function save(r) {
    const { sealed: _s, ...body } = r, text = JSON.stringify(body);
    let data = null; try { data = seal ? seal(text) : null; } catch (e) { data = null; }
    const tmp = file + '.tmp', fd = fs.openSync(tmp, 'w');
    try { fs.writeSync(fd, JSON.stringify(data ? { v: 1, sealed: true, data } : { v: 1, sealed: false, data: text })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file); r.sealed = !!data;
  }
  const left = () => Math.max(0, Math.ceil(until - now()));
  const bad = (a, b) => (size(a) < MIN ? 'short' : size(a) > MAX ? 'long' : a !== b ? 'differ' : '');
  async function put(pw) {
    const salt = crypto.randomBytes(16), k = await hash(pw, salt, cost), r = { v: 1, salt: salt.toString('base64'), hash: k.toString('base64'), ...cost, fails: 0 };
    try { save(r); } catch (e) { return { ok: false, why: 'save' }; }
    rec = r; state = 'set'; until = 0; return { ok: true };
  }
  async function test(pw) {
    if (state !== 'set') return { ok: false, why: state };
    if (left() > 0) return { ok: false, why: 'wait', wait: left() };
    pw = norm(pw); if (!pw) return { ok: false, why: 'empty' };
    const next = { ...rec, fails: rec.fails + 1 };
    try { save(next); } catch (e) { return { ok: false, why: 'save' }; }   // 횟수를 못 적으면 끝없이 넣어 볼 수 있으므로 확인하지 않는다
    rec = next;
    let k = null; try { k = await hash(pw, Buffer.from(rec.salt, 'base64'), rec); } catch (e) { return { ok: false, why: 'save' }; }
    if (crypto.timingSafeEqual(k, Buffer.from(rec.hash, 'base64'))) {
      const good = { ...rec, fails: 0 }; try { save(good); } catch (e) {} rec = good; until = 0; return { ok: true };
    }
    until = now() + waitFor(rec.fails);
    return { ok: false, why: 'wrong', wait: left(), tries: Math.max(0, FREE - rec.fails) };
  }
  // 한꺼번에 여러 개를 넣어 보지 못하게 하나씩 처리한다
  const turn = fn => { const p = line.then(() => { load(); return fn(); }); line = p.catch(() => {}); return p; };
  return {
    info() { load(); return { state, wait: state === 'set' ? left() : 0, sealed: !!(rec && rec.sealed), min: MIN, max: MAX }; },
    create: (pw, again) => turn(() => { if (state !== 'none') return { ok: false, why: state === 'set' ? 'exists' : state }; pw = norm(pw); const b = bad(pw, norm(again)); return b ? { ok: false, why: b } : put(pw); }),
    check: pw => turn(() => test(pw)),
    change: (old, pw, again) => turn(async () => { pw = norm(pw); const b = bad(pw, norm(again)); if (b) return { ok: false, why: b }; const r = await test(old); return r.ok ? put(pw) : r; }),
  };
}

/* 묻는 창. 한 번에 하나만 뜬다. 설정 화면이나 웹 페이지는 비밀번호를 만지지 않고 이 창만 만진다 */
function createSecret(ctx) {
  const { app, BrowserWindow, ipcMain, safeStorage } = require('electron');
  let lock = null, box = null;   // box: { win, mode, done }
  const L = () => lock || (lock = createLock({
    file: path.join(app.getPath('userData'), 'secret-lock.json'),
    seal: t => (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(t).toString('base64') : null),
    unseal: d => safeStorage.decryptString(Buffer.from(d, 'base64')),
  }));
  function ask(W, mode, done) {
    if (box && !box.win.isDestroyed()) {   // 이미 묻고 있으면 새로 띄우지 않고, 마지막에 누른 일을 한다
      if (box.mode === mode) { box.done = done; box.win.show(); box.win.focus(); return; }
      box.done = null; box.win.destroy();
    }
    const win = new BrowserWindow({
      width: 440, height: 400, useContentSize: true, parent: W && !W.win.isDestroyed() ? W.win : undefined, show: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      title: mode === 'open' ? '시크릿 창 열기' : '시크릿 창 비밀번호', icon: path.join(__dirname, 'finder-icon.png'), autoHideMenuBar: true, backgroundColor: '#202124',
      webPreferences: { partition: 'finder-lock', preload: path.join(__dirname, 'secret-lock-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, devTools: false },
    });
    const me = box = { win, mode, done };
    win.setMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    win.once('ready-to-show', () => { if (!win.isDestroyed()) win.show(); });
    win.on('closed', () => { if (box === me) box = null; });
    win.loadFile(path.join(__dirname, 'secret-lock.html')).catch(e => ctx.errLog('secret-lock', e));
  }
  const from = e => (box && !box.win.isDestroyed() && e.sender === box.win.webContents && e.senderFrame === e.sender.mainFrame ? box : null);
  ipcMain.handle('sl:info', e => { const b = from(e); if (!b) return null; const i = L().info(); return { ...i, mode: b.mode, store: !!process.windowsStore, file: process.windowsStore ? '' : path.join(app.getPath('userData'), 'secret-lock.json') }; });
  ipcMain.handle('sl:go', async (e, how, a, b2, c) => {
    const b = from(e); if (!b) return { ok: false, why: 'gone' };
    const r = how === 'create' ? await L().create(a, b2) : how === 'check' && b.mode === 'open' ? await L().check(a) : how === 'change' ? await L().change(a, b2, c) : { ok: false, why: 'gone' };
    if (!r.ok || box !== b || b.win.isDestroyed()) return r;   // 확인하는 사이에 창을 닫았으면 열지 않는다
    const done = b.done; b.done = null; b.win.destroy();
    if (done) try { done(how); } catch (x) { ctx.errLog('secret-lock', x); }
    return r;
  });
  ipcMain.on('sl:fit', (e, h) => { const b = from(e); if (b && Number.isFinite(h)) b.win.setContentSize(440, Math.round(Math.max(260, Math.min(720, h)))); });   // 글이 잘리지 않게 창 높이를 내용에 맞춘다
  ipcMain.on('sl:close', e => { const b = from(e); if (b) b.win.close(); });
  return {
    /** 시크릿 창은 이 함수로만 연다. 이미 연 시크릿 창 안에서는 다시 묻지 않는다 */
    open(W, opts = {}) {
      const go = () => ctx.createWindow({ ...opts, incognito: true });
      if (W && W.incognito && !W.win.isDestroyed()) return go();
      ask(W, 'open', go); return null;
    },
    settings(W) { ask(W, 'set', how => { if (W && !W.win.isDestroyed()) ctx.send(W, 'toast', how === 'create' ? '시크릿 창 비밀번호를 만들었어요.' : '시크릿 창 비밀번호를 바꿨어요.'); }); },
    info: () => { const { state, sealed } = L().info(); return { state, sealed }; },
  };
}
module.exports = { createLock, createSecret, waitFor };
