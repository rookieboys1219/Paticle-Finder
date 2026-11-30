// Paticle Finder 0.7 Aurora 2: 기존 기능 강화 (메인 프로세스 쪽)
// 고른 글 번역 · 사이트마다 항상 번역 · 탭 화면 녹화 · 단위 변환 · 보관함 전체 검색과 북마크 태그
// 비밀번호 만들기 · 유출 확인(HIBP k-익명성) · 다운로드가 끝나면 할 일 · 매크로 반복 실행과 조건 실행
// 이 모듈의 설정은 finder-boost.json 에 따로 둔다 (finder-data.json 형식을 바꾸지 않는다).
'use strict';
const { app, BrowserWindow, ipcMain, clipboard, shell, net, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

module.exports = function setupBoost(ctx) {
  // ctx: { intHandle, isWeb, send, wins, db, trTranslate, trReady, trToggle, newTab, runMacro, closeTab, dlDir, pwDec, siteKey }
  const FILE = () => path.join(app.getPath('userData'), 'finder-boost.json');
  const DEF = { trSites: [], dlDone: 'none', tags: {}, macros: {} };
  let B = { ...DEF };
  try { const j = JSON.parse(fs.readFileSync(FILE(), 'utf8')); B = { ...DEF, ...j, tags: j.tags || {}, macros: j.macros || {} }; } catch (e) {}
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { const f = FILE(), tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(B)); fs.renameSync(tmp, f); } catch (e) {} }, 300); };
  const toast = (W, m) => { try { ctx.send(W, 'toast', m); } catch (e) {} };

  /* ================= 1. 번역 ================= */
  function trAlways(u) { const h = ctx.siteKey(u); return !!h && B.trSites.includes(h); }
  function trSiteToggle(W, t) {
    const h = ctx.siteKey(t.url); if (!h) return;
    const on = !B.trSites.includes(h);
    B.trSites = on ? B.trSites.concat(h).slice(-300) : B.trSites.filter(x => x !== h); save();
    toast(W, on ? h + ' 는 열 때마다 한국어로 번역해요.' : h + ' 자동 번역을 껐어요.');
    if (on && t.tr && t.tr.state === 'idle') ctx.trToggle(W, t, 'on');
  }
  // 고른 글 옆에 작은 말풍선으로 번역을 보여 준다 (격리된 world, 그림자 DOM 이라 페이지 모양에 섞이지 않는다)
  const BUBBLE = (text, state) => `(()=>{try{const old=document.getElementById('__fd_trb');if(old)old.remove();
const sel=getSelection();let r=null;try{r=sel&&sel.rangeCount?sel.getRangeAt(0).getBoundingClientRect():null}catch(e){}
const host=document.createElement('div');host.id='__fd_trb';const sh=host.attachShadow({mode:'closed'});
const box=document.createElement('div');const st=box.style;
st.cssText='position:fixed;z-index:2147483647;max-width:min(420px,90vw);background:#1c1d22;color:#f2f3f7;font:14px/1.55 system-ui,"Malgun Gothic",sans-serif;padding:10px 12px 8px;border-radius:6px;box-shadow:0 6px 22px rgba(0,0,0,.35);white-space:pre-wrap;word-break:break-word';
const t=document.createElement('div');t.textContent=${JSON.stringify(text)};box.appendChild(t);
const f=document.createElement('div');f.textContent=${JSON.stringify(state)};f.style.cssText='margin-top:6px;font-size:11px;color:#a0a3ad';box.appendChild(f);
sh.appendChild(box);document.documentElement.appendChild(host);
const W=innerWidth,H=innerHeight,bw=Math.min(420,W*.9);let x=r?r.left:20,y=r?r.bottom+8:20;x=Math.max(8,Math.min(x,W-bw-8));
st.left=x+'px';st.top=y+'px';requestAnimationFrame(()=>{const b=box.getBoundingClientRect();if(b.bottom>H-8&&r)st.top=Math.max(8,r.top-b.height-8)+'px';});
const close=e=>{if(e&&e.type==='mousedown'&&host.contains(e.target))return;host.remove();removeEventListener('mousedown',close,true);removeEventListener('keydown',k,true);removeEventListener('scroll',close,true)};
const k=e=>{if(e.key==='Escape')close()};setTimeout(()=>{addEventListener('mousedown',close,true);addEventListener('keydown',k,true);addEventListener('scroll',close,true)},50);return true}catch(e){return false}})()`;
  async function trSelection(W, t, text) {
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 2000); if (!text) return;
    const run = c => t.view.webContents.executeJavaScriptInIsolatedWorld(1071, [{ code: c }]).catch(() => false);
    if (!/[A-Za-z]{2}/.test(text)) { toast(W, '영어 글을 골라 주세요. 지금은 영어를 한국어로만 번역해요.'); return; }
    if (!ctx.trReady()) { toast(W, '번역 모델이 아직 없어요. 페이지 메뉴의 "한국어로 번역"을 한 번 실행하면 모델을 받아요.'); return; }
    await run(BUBBLE('번역하는 중이에요.', 'Paticle Finder 번역 · 이 컴퓨터 안에서'));
    try {
      const out = await ctx.trTranslate([text], !W.incognito);
      await run(BUBBLE(String(out[0] || '').trim() || '번역 결과가 비어 있어요.', '원문: ' + (text.length > 80 ? text.slice(0, 79) + '…' : text)));
    } catch (e) { await run(BUBBLE('번역하지 못했어요. 잠시 뒤 다시 해 주세요.', '')); }
  }

  /* ================= 2. 탭 화면 녹화 ================= */
  const REC_MAX = 10 * 60 * 1000;   // 최대 10분
  let REC = null;
  function dotIcon() {
    const n = 16, b = Buffer.alloc(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const d = Math.hypot(x - 7.5, y - 7.5), a = d < 6 ? 255 : d < 7 ? Math.round((7 - d) * 255) : 0, i = (y * n + x) * 4; b[i] = Math.round(60 * a / 255); b[i + 1] = Math.round(48 * a / 255); b[i + 2] = Math.round(220 * a / 255); b[i + 3] = a; }
    return nativeImage.createFromBitmap(b, { width: n, height: n });
  }
  const pad = v => String(v).padStart(2, '0');
  function recFile() {
    const d = new Date(), base = `화면 녹화 ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    let p = path.join(ctx.dlDir(), base + '.webm'), n = 1; while (fs.existsSync(p)) p = path.join(ctx.dlDir(), `${base} (${n++}).webm`); return p;
  }
  async function recStart(W, t) {
    if (REC) { recStop('user'); return; }
    if (!t || t.lazy || !ctx.isWeb(t.url)) { toast(W, '웹 페이지 탭에서만 녹화할 수 있어요.'); return; }
    const helper = new BrowserWindow({ show: false, width: 320, height: 200, webPreferences: { preload: path.join(__dirname, 'boost-rec-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
    const file = recFile();
    REC = { W, t, helper, file, stream: null, t0: 0, bytes: 0, timer: 0, done: false };
    helper.on('closed', () => { if (REC && REC.helper === helper && !REC.done) recFinish(false, '녹화 도우미가 닫혀서 멈췄어요.'); });
    try {
      await helper.loadFile(path.join(__dirname, 'boost-rec.html'));
      const id = t.view.webContents.getMediaSourceId(helper.webContents);
      REC.stream = fs.createWriteStream(file);
      helper.webContents.send('rec:start', { id, max: REC_MAX });
    } catch (e) { recFinish(false, '녹화를 시작하지 못했어요.'); }
  }
  function recStop(why) { if (!REC || !REC.helper || REC.helper.isDestroyed()) return; REC.why = why; recFramesOff(); try { REC.helper.webContents.send('rec:stop'); } catch (e) {} }
  // 탭 화면을 바로 받지 못하면: 탭이 새로 그린 화면을 JPEG 로 받아 도우미 캔버스에 그린다 (소리 없음)
  function recFrames() {
    const R = REC, wc = R.t.view.webContents, FPS = 20; let lastAt = 0;
    const b = R.t.view.getBounds(), sf = (() => { try { return require('electron').screen.getDisplayMatching(R.W.win.getBounds()).scaleFactor || 1; } catch (e) { return 1; } })();
    const w = Math.min(1920, Math.round(b.width * sf)) & ~1, h = Math.min(1200, Math.round(b.height * sf)) & ~1;
    R.helper.webContents.send('rec:frames-start', { w, h, fps: FPS, max: REC_MAX });
    const push = img => { const now = Date.now(); if (!REC || REC !== R || now - lastAt < 1000 / FPS) return; lastAt = now; try { R.helper.webContents.send('rec:frame', img.toJPEG(82)); } catch (e) {} };
    try { wc.beginFrameSubscription(false, push); R.frames = wc; } catch (e) { recFinish(false, '녹화를 시작하지 못했어요.'); return; }
    wc.capturePage().then(push).catch(() => {});
    try { wc.invalidate(); } catch (e) {}
  }
  function recFramesOff() { const R = REC; if (R && R.frames) { try { if (!R.frames.isDestroyed()) R.frames.endFrameSubscription(); } catch (e) {} R.frames = null; } }
  function recFinish(ok, msg) {
    recFramesOff(); const R = REC; if (!R || R.done) return; R.done = true; REC = null; clearTimeout(R.timer);
    try { R.W.win.setOverlayIcon(null, ''); } catch (e) {}
    const end = () => {
      let size = 0; try { size = fs.statSync(R.file).size; } catch (e) {}
      if (!ok || size < 1000) { try { fs.unlinkSync(R.file); } catch (e) {} toast(R.W, msg || '녹화한 내용이 없어요.'); }
      else { toast(R.W, (R.why === 'max' ? '최대 10분이 되어 멈췄어요. ' : '') + '녹화를 저장했어요: ' + path.basename(R.file)); if (process.env.PATICLE_FINDER_TEST !== '1') { try { shell.showItemInFolder(R.file); } catch (e) {} } }
      try { if (!R.helper.isDestroyed()) R.helper.destroy(); } catch (e) {}
    };
    if (R.stream) R.stream.end(end); else end();
  }
  const fromHelper = e => REC && REC.helper && !REC.helper.isDestroyed() && e.sender === REC.helper.webContents;
  ipcMain.on('rec:started', e => {
    if (!fromHelper(e)) return; REC.t0 = Date.now();
    try { REC.W.win.setOverlayIcon(dotIcon(), '화면 녹화 중'); } catch (x) {}
    toast(REC.W, '이 탭 화면을 녹화하고 있어요' + (REC.frames ? ' (소리 없이)' : '') + '. 멈추려면 Ctrl+K 에서 "녹화 멈추기" 나 페이지 오른쪽 클릭 메뉴를 쓰세요. (최대 10분)');
    REC.timer = setTimeout(() => recStop('max'), REC_MAX + 1500);
  });
  ipcMain.on('rec:chunk', (e, buf) => { if (!fromHelper(e) || !REC.stream || !(buf instanceof ArrayBuffer || ArrayBuffer.isView(buf))) return; const b = Buffer.from(buf instanceof ArrayBuffer ? buf : buf.buffer); REC.bytes += b.length; if (REC.bytes > 1.5 * 1024 * 1024 * 1024) { recStop('max'); return; } REC.stream.write(b); });
  ipcMain.on('rec:nocap', e => { if (!fromHelper(e)) return; recFrames(); });
  ipcMain.on('rec:done', (e, info) => { if (!fromHelper(e)) return; recFramesOff(); recFinish(!(info && info.err), info && info.err ? '녹화하지 못했어요: ' + String(info.err).slice(0, 120) : ''); });
  const recState = () => (REC ? { on: true, ms: REC.t0 ? Date.now() - REC.t0 : 0, tabId: REC.t.id } : { on: false });

  /* ================= 3. 단위 변환 (명령 팔레트) ================= */
  const U = {
    len: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, inch: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344, 밀리미터: 0.001, 센티미터: 0.01, 센티: 0.01, 미터: 1, 킬로미터: 1000, 킬로: 1000, 인치: 0.0254, 피트: 0.3048, 야드: 0.9144, 마일: 1609.344, 자: 0.30303, 리: 392.7 },
    mass: { mg: 0.001, g: 1, kg: 1000, t: 1e6, oz: 28.349523125, lb: 453.59237, lbs: 453.59237, 그램: 1, 킬로그램: 1000, 톤: 1e6, 온스: 28.349523125, 파운드: 453.59237, 근: 600, 돈: 3.75 },
    data: { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1048576, gib: 1073741824, tib: 1099511627776, 바이트: 1, 킬로바이트: 1e3, 메가바이트: 1e6, 기가바이트: 1e9, 테라바이트: 1e12, 메가: 1e6, 기가: 1e9, 테라: 1e12 },
    area: { 'm2': 1, '㎡': 1, 평: 3.305785, 'km2': 1e6, ha: 1e4, acre: 4046.8564224, 에이커: 4046.8564224, 헥타르: 1e4, 제곱미터: 1 },
  };
  const TEMP = { c: 'c', '°c': 'c', 섭씨: 'c', 도: 'c', f: 'f', '°f': 'f', 화씨: 'f', k: 'k', 켈빈: 'k' };
  const DEF_TO = { km: 'mi', mi: 'km', m: 'ft', ft: 'm', cm: 'in', in: 'cm', inch: 'cm', 인치: 'cm', kg: 'lb', lb: 'kg', lbs: 'kg', 파운드: 'kg', oz: 'g', g: 'oz', c: 'f', f: 'c', 화씨: 'c', 섭씨: 'f', 평: 'm2', m2: '평', '㎡': '평', 제곱미터: '평', gb: 'gib', gib: 'gb', mb: 'mib', tb: 'tib', 마일: 'km', 피트: 'm', 야드: 'm', 근: 'kg', 돈: 'g', 에이커: 'm2' };
  const fmt = v => { const a = Math.abs(v); if (a !== 0 && (a < 1e-4 || a >= 1e12)) return v.toExponential(4); return (+v.toPrecision(7)).toLocaleString('ko-KR', { maximumFractionDigits: 6 }); };
  function unit(q) {
    const m = /^(-?[\d.,]+)\s*([a-z°㎡2가-힣]+)\s*(?:to|in|->|→|=|에서|을|를|은|는|으로|로)?\s*([a-z°㎡2가-힣]*)\s*(?:로|으로)?$/i.exec(String(q || '').trim().toLowerCase());
    if (!m) return null; const v = parseFloat(m[1].replace(/,/g, '')); if (!isFinite(v)) return null;
    let a = m[2], b = m[3] || '';
    if (TEMP[a] && (!b || TEMP[b])) {
      const f = TEMP[a], to = TEMP[b] || DEF_TO[a] && TEMP[DEF_TO[a]] || (f === 'c' ? 'f' : 'c'); if (f === to) return null;
      const c = f === 'c' ? v : f === 'f' ? (v - 32) * 5 / 9 : v - 273.15, r = to === 'c' ? c : to === 'f' ? c * 9 / 5 + 32 : c + 273.15, N = { c: '°C', f: '°F', k: 'K' };
      return { text: fmt(r) + ' ' + N[to], sub: fmt(v) + ' ' + N[f] + ' 을(를) 바꾼 값 · Enter 로 복사' };
    }
    for (const [kind, T] of Object.entries(U)) {
      if (!(a in T)) continue; if (!b) b = DEF_TO[a] || ''; if (!(b in T) || a === b) { if (b) return null; continue; }
      const nm = x => (kind === 'data' && /^[a-z]+$/.test(x) ? x.toUpperCase().replace('IB', 'iB') : x === 'm2' ? '㎡' : x);
    return { text: fmt(v * T[a] / T[b]) + ' ' + nm(b), sub: fmt(v) + ' ' + nm(a) + ' 을(를) 바꾼 값 · Enter 로 복사', kind };
    }
    return null;
  }

  /* ================= 4. 보관함 전체 검색 · 북마크 태그 ================= */
  const cleanTag = s => String(s || '').replace(/^#/, '').replace(/[\s,]+/g, '').slice(0, 24);
  ctx.intHandle('bst-tags-set', (T, url, tags) => {
    url = String(url || ''); if (!ctx.isWeb(url) || !ctx.db().bookmarks.some(b => b.url === url)) return false;
    const L = [...new Set((Array.isArray(tags) ? tags : []).map(cleanTag).filter(Boolean))].slice(0, 12);
    if (L.length) B.tags[url] = L; else delete B.tags[url]; save(); return L;
  });
  ctx.intHandle('bst-lib-search', (T, q) => {
    const DB = ctx.db(); q = String(q || '').trim().toLowerCase().slice(0, 200);
    for (const u of Object.keys(B.tags)) if (!DB.bookmarks.some(b => b.url === u)) delete B.tags[u];   // 지운 북마크의 태그는 정리
    const allTags = {}; Object.values(B.tags).forEach(L => L.forEach(t => { allTags[t] = (allTags[t] || 0) + 1; }));
    const tagQ = (q.match(/#([^\s#]+)/g) || []).map(x => x.slice(1)), words = q.replace(/#[^\s#]+/g, ' ').split(/\s+/).filter(Boolean);
    const hit = (...f) => { const s = f.join(' ').toLowerCase(); return words.every(w => s.includes(w)); };
    const out = { tags: Object.entries(allTags).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([t, n]) => ({ t, n })), bm: [], rl: [], hl: [], hist: [] };
    if (!q) return out;
    out.bm = DB.bookmarks.filter(b => { const tg = B.tags[b.url] || []; return tagQ.every(t => tg.includes(t)) && hit(b.title, b.url, tg.join(' ')); }).slice(0, 60).map(b => ({ url: b.url, title: b.title || b.url, tags: B.tags[b.url] || [] }));
    if (tagQ.length) return out;
    out.rl = DB.readlist.filter(r => hit(r.title, r.url)).slice(0, 30).map(r => ({ url: r.url, title: r.title || r.url, read: !!r.read }));
    for (const [url, list] of Object.entries(DB.hl || {})) { const L = (Array.isArray(list) ? list : []).filter(h => h && !h.del), title = (L.find(h => h.title) || {}).title || url; for (const h of L) { if (hit(h.quote, h.note, title, url)) out.hl.push({ url, title, quote: String(h.quote || '').slice(0, 200), note: String(h.note || '').slice(0, 200) }); if (out.hl.length >= 40) break; } }
    const seen = new Set(); for (const h of DB.history) { if (out.hist.length >= 60) break; if (seen.has(h.url) || !hit(h.title, h.url)) continue; seen.add(h.url); out.hist.push({ url: h.url, title: h.title || h.url, ts: h.ts }); }
    return out;
  });
  ctx.intHandle('bst-open', (T, url) => { url = String(url || ''); if (!ctx.isWeb(url)) return false; ctx.newTab(T.W, url, true, T.t ? T.t.id : 0); return true; });

  /* ================= 5. 비밀번호 만들기 · 유출 확인 ================= */
  function pwGen(o) {
    o = o || {}; const len = Math.max(8, Math.min(64, +o.len || 16));
    const lower = 'abcdefghijkmnopqrstuvwxyz', upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ', digit = '23456789', sym = '!@#$%^&*-_=+?';
    const sets = [lower, upper, digit].concat(o.sym === false ? [] : [sym]), all = sets.join('');
    for (;;) {
      const p = Array.from({ length: len }, () => all[crypto.randomInt(all.length)]).join('');
      if (sets.every(s => [...p].some(c => s.includes(c)))) return p;
    }
  }
  ctx.intHandle('bst-pw-gen', (T, o) => pwGen(o));
  async function pwInsert(W, t) {
    const p = pwGen({ len: 16 });
    try { t.view.webContents.insertText(p); } catch (e) {}
    clipboard.writeText(p);
    setTimeout(() => { try { if (clipboard.readText() === p) clipboard.writeText(''); } catch (e) {} }, 60000);
    toast(W, '안전한 비밀번호를 넣고 복사해 두었어요. 1분 뒤 클립보드에서 지워요. 가입이 끝나면 비밀번호 저장을 눌러 주세요.');
  }
  // 유출 확인: 비밀번호의 SHA-1 앞 5글자만 보내고, 비슷한 해시 목록을 받아 이 컴퓨터에서 비교한다 (비밀번호 자체는 보내지 않는다)
  ctx.intHandle('bst-pw-breach', async () => {
    const DB = ctx.db(), cache = new Map(), out = [];
    for (const x of DB.pw.slice(0, 400)) {
      const plain = ctx.pwDec(x); if (plain == null) continue;
      const h = crypto.createHash('sha1').update(plain, 'utf8').digest('hex').toUpperCase(), pre = h.slice(0, 5), suf = h.slice(5);
      let body = cache.get(pre);
      if (body == null) {
        try { const r = await net.fetch('https://api.pwnedpasswords.com/range/' + pre, { headers: { 'Add-Padding': 'true', 'User-Agent': 'PaticleFinder' } }); if (!r.ok) throw new Error('HTTP ' + r.status); body = await r.text(); }
        catch (e) { return { ok: false, msg: '유출 확인 서버에 연결하지 못했어요.' }; }
        cache.set(pre, body);
      }
      const line = body.split(/\r?\n/).find(l => l.startsWith(suf + ':')), n = line ? parseInt(line.split(':')[1], 10) || 0 : 0;
      out.push({ id: x.ts + '|' + x.origin + '|' + x.username, origin: x.origin, username: x.username, count: n });
    }
    return { ok: true, total: out.length, leaked: out.filter(r => r.count > 0).sort((a, b) => b.count - a.count) };
  });

  /* ================= 6. 다운로드가 끝나면 ================= */
  const SAFE_OPEN = /\.(pdf|png|jpe?g|gif|webp|bmp|txt|md|csv|mp3|m4a|wav|mp4|webm|mov)$/i;
  function dlDone(d, state) {
    if (state !== 'completed' || d.incog || !d.path || !fs.existsSync(d.path)) return;
    if (B.dlDone === 'folder' || (B.dlDone === 'open' && !SAFE_OPEN.test(d.path))) shell.showItemInFolder(d.path);
    else if (B.dlDone === 'open') shell.openPath(d.path).catch(() => {});
  }

  /* ================= 7. 매크로: 반복 실행 · 조건 실행 ================= */
  const EVERY = [0, 15, 30, 60, 180, 360, 720, 1440];
  ctx.intHandle('bst-macros', () => ({ ...B.macros }));
  ctx.intHandle('bst-macro', (T, id, o) => {
    id = String(id || ''); if (!ctx.db().macros.some(m => m.id === id)) return false; o = o || {};
    const cur = B.macros[id] || { every: 0, cond: '' };
    if ('every' in o) cur.every = EVERY.includes(+o.every) ? +o.every : 0;
    if ('cond' in o) cur.cond = String(o.cond || '').trim().slice(0, 100);
    if (!cur.every && !cur.cond) delete B.macros[id]; else B.macros[id] = cur; save(); return cur;
  });
  const macroCond = id => (B.macros[id] && B.macros[id].cond) || '';
  setInterval(() => {
    const DB = ctx.db(), now = Date.now();
    for (const m of DB.macros) { const c = B.macros[m.id]; if (c && c.every && now - (m.lastRun || 0) >= c.every * 60000 - 5000 && now - (c.tried || 0) > 60000) { c.tried = now; ctx.runMacro(m.id); } }
  }, 30000);

  /* ================= 상태 · 설정 ================= */
  ctx.intHandle('bst-state', () => ({ dlDone: B.dlDone, trSites: B.trSites.slice(), rec: recState() }));
  ctx.intHandle('bst-set', (T, k, v) => {
    if (k === 'dlDone' && ['none', 'folder', 'open'].includes(v)) B.dlDone = v;
    else if (k === 'trSiteDel') B.trSites = B.trSites.filter(x => x !== String(v));
    else return false;
    save(); return true;
  });

  /* ================= 메뉴 ================= */
  function ctxItems(W, t, p, items) {
    const add = [], web = ctx.isWeb(t.url);
    if (p.selectionText && p.selectionText.trim() && web) add.push({ label: '고른 글 한국어로 번역', click: () => trSelection(W, t, p.selectionText) });
    if (p.isEditable && (p.formControlType === 'input-password' || p.inputFieldType === 'password')) add.push({ label: '안전한 비밀번호 만들어 넣기', click: () => pwInsert(W, t) });
    if (web && t.tr && t.tr.en && !p.isEditable) add.push({ label: '이 사이트는 항상 한국어로 번역', type: 'checkbox', checked: trAlways(t.url), click: () => trSiteToggle(W, t) });
    if (web && !p.isEditable) add.push(REC ? { label: '화면 녹화 멈추기', click: () => recStop('user') } : { label: '이 탭 화면 녹화 (최대 10분)', enabled: !W.incognito, click: () => recStart(W, t) });
    if (add.length) items.push(...add, { type: 'separator' });
  }
  const COMMANDS = [
    ['rec-tab', '이 탭 화면 녹화 시작 / 녹화 멈추기', '', (W, t) => (REC ? recStop('user') : recStart(W, t))],
    ['pw-make', '안전한 비밀번호 만들어 복사', '', W => { const p = pwGen({ len: 16 }); clipboard.writeText(p); setTimeout(() => { try { if (clipboard.readText() === p) clipboard.writeText(''); } catch (e) {} }, 60000); toast(W, '비밀번호를 만들어 복사했어요. 1분 뒤 클립보드에서 지워요.'); }],
    ['tr-site', '이 사이트는 항상 한국어로 번역 / 끄기', '', (W, t) => t && ctx.isWeb(t.url) && trSiteToggle(W, t)],
    ['lib-search', '보관함 전체 검색 (북마크 · 읽기 목록 · 형광펜 · 기록)', '', W => ctx.openLibrary(W)],
  ];
  return { trAlways, unit, dlDone, macroCond, ctxItems, COMMANDS, recState, _t: { recStart, recStop, trSelection, pwGen, trSiteToggle, wins: ctx.wins, db: ctx.db } };
};
