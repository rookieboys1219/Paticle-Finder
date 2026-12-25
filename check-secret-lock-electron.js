'use strict';
/* 실제 앱 창에서 시크릿 창 비밀번호를 본다: electron check-secret-lock-electron.js
   여는 길마다 묻는지, 취소하면 안 열리는지, 틀리면 안 열리는지, 원문이 파일에 안 남는지. 사용자 화면에 안 보이게 run-hidden.py 로 돌린다. */
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), Module = require('module');
const { app, Menu, BrowserWindow, ipcMain } = require('electron');
const UD = fs.mkdtempSync(path.join(os.tmpdir(), 'finder-pw-')); app.setPath('userData', UD); process.env.PATICLE_FINDER_TEST = '1';
const bad = []; let n = 0; const ok = (c, m) => { n++; if (!c) { bad.push(m); console.log('FAIL ' + m); } };
process.on('uncaughtException', e => ok(false, '오류 ' + e.stack)); process.on('unhandledRejection', e => { if (!/ERR_/.test(String(e && e.message))) ok(false, '약속 ' + (e && e.stack)); });
app.relaunch = () => {}; let menu = null; Menu.prototype.popup = function () { menu = this; };
const main = path.join(__dirname, 'main.js'), js = Module._extensions['.js'];
Module._extensions['.js'] = (m, f) => (f === main ? m._compile(fs.readFileSync(f, 'utf8') + '\n;global.__F={ev:x=>eval(x)};', f) : js(m, f));
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html;charset=utf-8'); r.end('<title>x</title>x'); });
srv.listen(0, '127.0.0.1', () => { require(main); setTimeout(() => run('http://127.0.0.1:' + srv.address().port + '/').catch(e => { ok(false, e.stack); end(); }), 2500); });
const wait = ms => new Promise(r => setTimeout(r, ms)), till = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms;) { const v = await f(); if (v) return v; await wait(40); } return null; };
const end = () => { console.log(bad.length ? '실패 ' + bad.length : '시크릿 비밀번호 창 검사 ' + n + '개 통과'); app.exit(bad.length ? 1 : 0); };
const PW = '첫비밀번호zq1', PW2 = '새비밀번호zq2';
async function run(U) {
  const ev = global.__F.ev, wins = ev('wins'), call = (f, ...a) => { global.__a = a; return ev(f + '(...__a)'); };
  const N = [...wins.values()][0]; call('newTab', N, U, true); await wait(300);
  const box = () => BrowserWindow.getAllWindows().find(w => /secret-lock\.html/.test(w.webContents.getURL())), secret = () => [...wins.values()].filter(W => W.incognito && !W.win.isDestroyed());
  const page = (w, code) => w.webContents.executeJavaScript(code), ready = () => till(async () => { const w = box(); return w && await page(w, "!!document.getElementById('t').textContent").catch(() => false) ? w : null; });
  const fill = (w, v) => page(w, `(()=>{const v=${JSON.stringify(v)};for(const k in v)document.getElementById(k).value=v[k];document.getElementById('f').requestSubmit()})()`), say = w => page(w, "document.getElementById('m').textContent"), title = w => page(w, "document.getElementById('t').textContent");
  const fromUi = v => ipcMain.listeners('finder:new-window').forEach(f => f({ sender: N.ui.webContents }, v));
  const key = () => call('onKey', N, { preventDefault() {} }, { type: 'keyDown', key: 'N', code: 'KeyN', control: true, shift: true, alt: false }, null);
  const palette = () => ipcMain.listeners('finder:palette-go').forEach(f => f({ sender: N.ui.webContents }, { k: 'cmd', id: 'incognito' }));   // 음성의 '시크릿 탭 열어 줘'도 이 길로 온다
  const mainMenu = async () => { menu = null; ipcMain.listeners('finder:menu').forEach(f => f({ sender: N.ui.webContents }, { x: 5, y: 5 })); await wait(50); const it = menu && menu.items.find(i => i.label === '새 시크릿 창'); if (!it) return ok(false, '메뉴에 새 시크릿 창이 없다'); it.click(); };
  const ways = [['겉 화면 신호', () => fromUi(true)], ['단축키', key], ['명령과 음성', palette], ['메뉴', mainMenu]];
  // 비밀번호가 없을 때: 어느 길로 와도 만들기 화면이고, 취소하면 열리지 않는다
  for (const [name, go] of ways) { await go(); const w = await ready(); ok(w && /만들기/.test(await title(w)), name + ': 처음에는 만들기'); ok(!secret().length, name + ': 묻는 동안 시크릿 창이 없다'); if (w) await page(w, "document.getElementById('no').click()").catch(() => {}); ok(await till(() => !box()), name + ': 취소하면 닫힌다'); await wait(150); ok(!secret().length, name + ': 취소하면 열리지 않는다'); }
  ok(!fs.existsSync(path.join(UD, 'secret-lock.json')), '취소하면 아무것도 저장하지 않는다');
  key(); let w = await ready(); await fill(w, { p: PW, a: PW + 'x' }); ok(await till(async () => /서로 달라요/.test(await say(w))), '두 번이 다르면 알린다'); ok(!secret().length, '다르면 안 열린다');
  key(); await wait(200); ok(BrowserWindow.getAllWindows().filter(x => /secret-lock/.test(x.webContents.getURL())).length === 1, '묻는 창은 하나만');
  await fill(w, { p: PW, a: PW }); ok(await till(() => secret().length === 1 && secret()[0].order.length), '만들면 열린다'); ok(!box(), '묻는 창이 닫힌다');
  // 시크릿 창 안에서 새 시크릿 창과 탭 떼어 내기는 다시 묻지 않는다
  const S = secret()[0]; call('SECRET.open', S, { url: U }); ok(await till(() => secret().length === 2 && secret()[1].order.length), '시크릿 창 안에서는 바로 열린다'); ok(!box(), '다시 묻지 않는다');
  call('newTab', S, U + 'a', true); await wait(200); call('moveTabToNewWindow', S, S.order[0]); ok(await till(() => secret().length === 3), '탭 떼어 내기');
  // 다른 시크릿 창이 열려 있어도 일반 창에서는 다시 묻는다
  for (const [name, go] of ways) { await go(); w = await ready(); ok(w && await title(w) === '시크릿 창 열기', name + ': 다음부터는 비밀번호'); if (w) w.close(); await till(() => !box()); ok(secret().length === 3, name + ': 닫으면 안 열린다'); }
  for (const W of secret()) W.win.destroy(); await wait(200);
  key(); w = await ready(); await fill(w, { p: '틀린것' }); ok(await till(async () => /맞지 않아요/.test(await say(w))), '틀리면 알린다'); ok(!secret().length, '틀리면 안 열린다');
  for (let i = 0; i < 4; i++) { await fill(w, { p: '틀린것' + i }); await till(async () => /번 더|뒤에/.test(await say(w)) && !(await page(w, 'busy'))); }
  ok(await till(async () => /초 뒤에 다시/.test(await say(w)) && await page(w, "document.getElementById('p').disabled")), '다섯 번 틀리면 기다린다');
  ok((await page(w, `lock.check(${JSON.stringify(PW)})`)).why === 'wait', '기다리는 동안은 맞아도 안 열린다'); ok(!secret().length, '기다리는 동안 안 열린다');
  // 다른 화면은 비밀번호 통로를 부를 수 없다
  const h = ipcMain._invokeHandlers && ipcMain._invokeHandlers.get('sl:go'); if (h) { const r = await h({ sender: N.ui.webContents, senderFrame: N.ui.webContents.mainFrame }, 'check', PW); ok(!r || r.ok !== true, '겉 화면은 부를 수 없다'); }
  ok(!secret().length, '여전히 안 열렸다'); for (const c of ['1', "document.getElementById('fg').open=true", "document.getElementById('ch').click()", "show('create')", "show('broken')"]) { await page(w, c + ';0'); ok(await till(async () => page(w, 'document.documentElement.scrollHeight <= innerHeight'), 2000), '글이 창을 넘친다 ' + c); } w.close(); await till(() => !box());
  // 바꾸기는 기다림이 풀린 잠금으로 본다 (파일을 새로 만들어 앱을 다시 켠 것과 같게)
  fs.rmSync(path.join(UD, 'secret-lock.json')); const { createSecret } = require('./secret-lock.js'); for (const c of ['sl:info', 'sl:go']) ipcMain.removeHandler(c); ipcMain.removeAllListeners('sl:close'); ipcMain.removeAllListeners('sl:fit'); global.__n = createSecret({ createWindow: ev('createWindow'), send: ev('send'), errLog: ev('errLog') });
  const X = global.__n; X.settings(N); w = await ready(); ok(/만들기/.test(await title(w)), '설정에서 만들기'); await fill(w, { p: PW, a: PW }); await till(() => !box()); await wait(200); ok(!secret().length, '설정에서 만들면 시크릿 창은 열지 않는다'); ok(X.info().state === 'set', '만들어졌다');
  X.settings(N); w = await ready(); ok(/바꾸기/.test(await title(w)), '설정에서 바꾸기'); await fill(w, { o: '틀림', p: PW2, a: PW2 }); ok(await till(async () => /맞지 않아요/.test(await say(w))), '지금 비밀번호가 틀리면 못 바꾼다'); await fill(w, { o: PW, p: PW2, a: PW2 }); ok(await till(() => !box()), '바뀐다');
  X.open(N, { url: U }); w = await ready(); await fill(w, { p: PW }); await till(async () => /맞지 않아요/.test(await say(w))); ok(!secret().length, '옛 비밀번호는 안 된다'); await fill(w, { p: PW2 }); ok(await till(() => secret().length === 1), '새 비밀번호로 열린다');
  // 확인하는 사이에 창을 닫으면 열리지 않는다
  for (const W of secret()) W.win.destroy(); X.open(N, { url: U }); w = await ready(); page(w, `lock.check(${JSON.stringify(PW2)});0`).catch(() => {}); await wait(5); w.destroy(); await wait(1500); ok(!secret().length, '확인 중에 닫으면 안 열린다');
  // 설정 화면의 카드
  const T = call('newTab', N, 'finder://settings/', true); ok(await till(async () => /잠겨 있어요/.test(await T.view.webContents.executeJavaScript("(document.getElementById('secretcard')||{}).textContent||''").catch(() => ''))), '설정에 상태가 보인다');
  // 깨진 파일: 만들기가 아니라 못 연다고 알린다
  fs.writeFileSync(path.join(UD, 'secret-lock.json'), '{'); for (const c of ['sl:info', 'sl:go']) ipcMain.removeHandler(c); ipcMain.removeAllListeners('sl:close'); ipcMain.removeAllListeners('sl:fit'); createSecret({ createWindow: ev('createWindow'), send: ev('send'), errLog: ev('errLog') }).open(N, {}); w = await ready(); ok(/열 수 없어요/.test(await title(w)), '깨진 파일'); w.close(); ok(!secret().length, '깨지면 안 열린다');
  // 원문이 어느 파일에도 없다
  ev('saveDB(true)'); await wait(800); const hit = [], walk = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else try { const b = fs.readFileSync(p); for (const s of [PW, PW2]) if (b.includes(s) || b.includes(Buffer.from(s, 'utf16le'))) hit.push(path.relative(UD, p)); } catch (e) {} } }; walk(UD); ok(!hit.length, '비밀번호 원문이 파일에 있다 ' + hit);
  end();
}
