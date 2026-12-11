// Paticle Finder 0.8 (Android 1.1 과 같이 나오는 기능)
// 기기로 보내기 · 이어 보기 · 읽기 목록 오프라인 저장 · 리노드 AI 요약 기록 · 동기화 기록과 다시 시도 · 오류 기록 보내기
// 이 모듈의 데이터는 finder-plus.json 에 따로 둔다 (finder-data.json 형식을 바꾸지 않는다).
//
// 계정 동기화(finder_sync.data, v:1)에 더하는 항목. 모르는 항목은 서로 그대로 돌려주므로 옛 버전과 같이 써도 안전하다.
//   sends : [{ id, from, fromName, to, ts, k, u, t, c, L }]   to 는 기기 id 또는 '*'(모든 기기). 7일이 지나면 지운다
//           k: 'url'(페이지, u·t) · 'text'(글, c) · 'tabs'(탭 묶음, L: [{u,t}])
// 즉시 도착: 보낸 쪽이 동기화를 마치면 finder_pings 에 한 줄 넣고, 받는 쪽은 숨겨 둔 paticle.com 화면이 Realtime 으로 듣다가 바로 동기화한다
//   ai    : [{ url, title, text, ts }]               리노드 AI 요약 (50개까지)
//   aiDel : [{ url, ts }]                            지운 요약
//   tabs[기기].cur : { u, t, y, ts }                  그 기기에서 마지막으로 보던 페이지와 스크롤 위치(0~1)
'use strict';
const { app, Menu, Notification, WebContentsView, BrowserWindow, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const SEND_KEEP = 7 * 864e5, CUR_KEEP = 12 * 3600e3, AI_MAX = 50, AI_TEXT = 4000;

module.exports = function setupPlus(ctx) {
  // ctx: { intHandle, isWeb, send, wins, db, saveDB, syncNow, syncFix, paticleJob, newTab, openInternal, readabilitySrc, readerPage, READER_PREFIX, errFile, partition }
  const FILE = () => path.join(app.getPath('userData'), 'finder-plus.json');
  const OFF_DIR = () => path.join(app.getPath('userData'), 'offline');
  const DEF = { sendOut: [], sendSeen: [], inbox: [], ai: [], aiDel: [], log: [], curHide: '', myCur: null, cur: [], live: true };
  let P = { ...DEF };
  try { const j = JSON.parse(fs.readFileSync(FILE(), 'utf8')); for (const k of Object.keys(DEF)) if (k in j) P[k] = j[k]; } catch (e) {}
  for (const k of ['sendOut', 'sendSeen', 'inbox', 'ai', 'aiDel', 'log', 'cur']) if (!Array.isArray(P[k])) P[k] = [];
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { const f = FILE(), tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(P)); fs.renameSync(tmp, f); } catch (e) {} }, 300); };
  const toast = (W, m) => { try { ctx.send(W, 'toast', m); } catch (e) {} };
  const okUrl = u => typeof u === 'string' && u.length <= 2000 && ctx.isWeb(u);
  const rid = () => crypto.randomBytes(4).toString('hex');
  /** 보내기 한 건을 검사해서 깨끗한 모양으로 (모르는 것은 null) */
  function cleanSend(x) {
    if (!x || typeof x.id !== 'string' || !/^[0-9a-f]{8}$/.test(x.id)) return null;
    const k = x.k === 'text' || x.k === 'tabs' ? x.k : 'url';
    const o = { id: x.id, from: String(x.from || '').slice(0, 12), fromName: String(x.fromName || '').slice(0, 40), to: String(x.to || '*').slice(0, 12), ts: +x.ts || 0, k, u: '', t: String(x.t || '').slice(0, 200) };
    if (k === 'url') { if (!okUrl(x.u)) return null; o.u = x.u; }
    if (k === 'text') { if (typeof x.c !== 'string' || !x.c.trim()) return null; o.c = x.c.slice(0, 4000); }
    if (k === 'tabs') { const L = (Array.isArray(x.L) ? x.L : []).filter(y => y && okUrl(y.u)).slice(0, 50).map(y => ({ u: y.u, t: String(y.t || '').slice(0, 200) })); if (!L.length) return null; o.L = L; }
    return o;
  }
  const S = () => ctx.syncFix();
  const focusedW = () => { const bw = BrowserWindow.getFocusedWindow(); for (const W of ctx.wins.values()) if (W.win === bw && !W.incognito) return W; for (const W of ctx.wins.values()) if (!W.incognito) return W; return null; };
  const activeOf = W => W && W.tabs.get(W.active);

  /* ================= 동기화와 이어 붙이기 ================= */
  let pre = null, change = [], sentInPayload = [];
  function counts() {
    const D = ctx.db(); let hl = 0;
    for (const l of Object.values(D.hl || {})) hl += (l || []).filter(h => !h.del).length;
    return { bm: D.bookmarks.length, rl: D.readlist.length, hl, ai: P.ai.length };
  }
  /** main.js syncMerge 맨 앞에서 */
  function mergeStart() { pre = counts(); change = []; }
  /** main.js syncMerge 맨 뒤에서 (R: 서버 값) */
  function merge(R) {
    const me = S().device.id, now = Date.now();
    if (R && typeof R === 'object' && R.v === 1) {
      // 기기로 보내기: 나에게 온 것 받기
      const seen = new Set(P.sendSeen); let recv = 0;
      for (const raw of (Array.isArray(R.sends) ? R.sends : []).slice(0, 100)) {
        const x = cleanSend(raw);
        if (!x || seen.has(x.id)) continue;
        if (x.from === me || (x.to !== me && x.to !== '*')) continue;
        if (now - x.ts > SEND_KEEP) continue;
        seen.add(x.id); P.sendSeen.push(x.id);
        const item = { id: x.id, k: x.k, u: x.u, t: x.k === 'text' ? '보낸 글' : x.k === 'tabs' ? '탭 ' + x.L.length + '개' : (x.t || x.u), c: x.c, L: x.L, from: x.fromName || '다른 기기', ts: Math.min(x.ts || now, now) };
        P.inbox.unshift(item); recv++;
        notifyInbox(item);
      }
      if (recv) change.push('받은 것 ' + recv + '개');
      P.sendSeen = P.sendSeen.slice(-400); P.inbox = P.inbox.slice(0, 50);
      // AI 요약: 주소 기준, 더 나중 것. 지운 기록이 더 나중이면 지운다
      const del = new Map();
      for (const x of P.aiDel.concat(Array.isArray(R.aiDel) ? R.aiDel : [])) if (x && okUrl(x.url)) del.set(x.url, Math.max(del.get(x.url) || 0, +x.ts || 0));
      const m = new Map(P.ai.map(a => [a.url, a]));
      for (const a of (Array.isArray(R.ai) ? R.ai : []).slice(0, 100)) {
        if (!a || !okUrl(a.url) || typeof a.text !== 'string') continue;
        const mine = m.get(a.url);
        if (!mine || (+a.ts || 0) > (+mine.ts || 0)) m.set(a.url, { url: a.url, title: String(a.title || a.url).slice(0, 200), text: a.text.slice(0, AI_TEXT), ts: +a.ts || 0 });
      }
      P.ai = [...m.values()].filter(a => !(del.has(a.url) && del.get(a.url) >= a.ts)).sort((a, b) => b.ts - a.ts).slice(0, AI_MAX);
      P.aiDel = [...del.entries()].map(([url, ts]) => ({ url, ts })).filter(x => now - x.ts < 180 * 864e5).slice(-200);
      // 이어 보기: 다른 기기에서 마지막으로 보던 페이지
      const t = R.tabs && typeof R.tabs === 'object' && !Array.isArray(R.tabs) ? R.tabs : {};
      P.cur = Object.entries(t).slice(0, 30).filter(([id, d]) => /^[0-9a-f]{12}$/.test(id) && id !== me && d && d.cur && okUrl(d.cur.u) && now - (+d.cur.ts || 0) < CUR_KEEP)
        .map(([id, d]) => ({ dev: id, name: String(d.name || '다른 기기').slice(0, 40), u: d.cur.u, t: String(d.cur.t || '').slice(0, 200), y: Math.max(0, Math.min(1, +d.cur.y || 0)), ts: Math.min(+d.cur.ts, now) }))
        .sort((a, b) => b.ts - a.ts).slice(0, 4);
    }
    if (pre) {
      const c = counts(), names = { bm: '북마크', rl: '읽기 목록', hl: '형광펜', ai: 'AI 요약' };
      for (const k of Object.keys(names)) { const d = c[k] - pre[k]; if (d) change.push(names[k] + ' ' + (d > 0 ? '+' : '') + d); }
    }
    save();
  }
  /** 이어 보기: 지금 보는 페이지와 스크롤 위치를 잰다 (main.js fs:merge 에서 올리기 전에) */
  async function captureCur() {
    const W = focusedW(), t = activeOf(W);
    if (!t || !okUrl(t.url) || t.lazy) return;
    let y = 0;
    try { y = await t.view.webContents.executeJavaScript('(()=>{const h=document.documentElement,m=Math.max(1,h.scrollHeight-innerHeight);return Math.round(scrollY/m*1000)/1000})()', false); } catch (e) {}
    P.myCur = { u: t.url, t: String(t.title || '').slice(0, 200), y: Math.max(0, Math.min(1, +y || 0)), ts: Date.now() };
    save();
  }
  /** main.js syncPayload 맨 뒤에서 (out: 올릴 값, R: 서버 값) */
  function payload(out, R) {
    const me = S().device.id, now = Date.now(), seen = new Set(P.sendSeen), m = new Map();
    for (const raw of (R && Array.isArray(R.sends) ? R.sends : []).concat(P.sendOut)) {
      const x = cleanSend(raw);
      if (!x || now - x.ts > SEND_KEEP) continue;
      if (x.to === me && seen.has(x.id)) continue;   // 받은 것은 서버에서 지운다
      m.set(x.id, x);
    }
    out.sends = [...m.values()].sort((a, b) => b.ts - a.ts).slice(0, 50);
    sentInPayload = P.sendOut.map(x => x.id);
    out.ai = P.ai.slice(0, AI_MAX); out.aiDel = P.aiDel.slice(-200);
    if (out.tabs && out.tabs[me] && P.myCur && now - P.myCur.ts < CUR_KEEP) out.tabs[me].cur = P.myCur;
    return out;
  }
  /** 동기화 결과 (main.js fs:report 에서) */
  let retryT = 0;
  function report(r) {
    r = r || {};
    if (r.ok) {
      const done = new Set(sentInPayload), tos = [...new Set(P.sendOut.filter(x => done.has(x.id)).map(x => x.to))];
      P.sendOut = P.sendOut.filter(x => !done.has(x.id)); sentInPayload = []; clearTimeout(retryT); retryT = 0;
      // 받을 기기에 "지금 맞춰 주세요" 신호 (즉시 도착)
      const from = S().device.id;
      for (const to of tos.length > 1 ? ['*'] : tos) ctx.paticleJob('ping-send', { to, from }, { timeout: 30000 }).catch(() => {});
    }
    P.log.unshift({ ts: Date.now(), ok: !!r.ok, msg: r.ok ? (change.length ? change.join(', ') : '바뀐 것 없음') : (r.reason === 'login' ? '로그인이 필요해요' : String(r.msg || '동기화하지 못했어요').slice(0, 160)) });
    P.log = P.log.slice(0, 12); pre = null; change = [];
    save();
    // 실패하면 2분 뒤 한 번만 다시 해 본다 (로그인 문제는 다시 해도 안 되니 빼고)
    if (!r.ok && r.reason !== 'login' && !retryT) retryT = setTimeout(() => { retryT = -1; ctx.syncNow(); }, 120000);
  }
  // 창으로 돌아오면: 마지막 동기화가 3분보다 오래됐으면 맞춘다 (다른 기기가 보낸 페이지를 빨리 받으려고)
  let focusT = 0;
  app.on('browser-window-focus', () => {
    const st = S(); if (!st.on) return;
    const now = Date.now(); if (now - (st.last || 0) < 3 * 60000 || now - focusT < 3 * 60000) return;
    focusT = now; setTimeout(() => ctx.syncNow(), 1500);
  });

  /* ================= 기기로 보내기 ================= */
  function devices() { return (S().devices || []).map(d => ({ id: d.id, name: d.name })); }
  /** item: { k:'url', u, t } · { k:'text', c } · { k:'tabs', L } */
  function sendItem(W, item, to) {
    const st = S();
    if (!st.on) { toast(W, '설정의 계정 동기화를 켜야 다른 기기로 보낼 수 있어요.'); return; }
    const x = cleanSend({ ...item, id: rid(), from: st.device.id, fromName: st.device.name, to, ts: Date.now() });
    if (!x) { toast(W, item.k === 'text' ? '보낼 글이 없어요.' : '웹 페이지만 보낼 수 있어요.'); return; }
    const name = to === '*' ? '모든 기기' : ((devices().find(d => d.id === to) || {}).name || '그 기기');
    P.sendOut.push(x); P.sendOut = P.sendOut.slice(-30); save();
    ctx.syncNow();
    toast(W, name + '(으)로 ' + (x.k === 'text' ? '글을' : x.k === 'tabs' ? '탭 ' + x.L.length + '개를' : '') + ' 보냈어요.' + (P.live ? '' : ' 그 기기에서 Finder 를 열면 도착해요.'));
  }
  function sendTo(W, u, title, to) { sendItem(W, { k: 'url', u, t: String(title || u).slice(0, 200) }, to); }
  /** 오른쪽 클릭 메뉴에 넣을 항목 */
  function itemMenu(W, label, item) {
    const devs = devices();
    if (!S().on) return { label, click: () => toast(W, '설정의 계정 동기화를 켜야 다른 기기로 보낼 수 있어요.') };
    if (!devs.length) return { label, click: () => toast(W, '아직 받을 기기가 없어요. 휴대폰이나 다른 PC 의 Finder 에서도 동기화와 "열린 탭"을 켜 주세요.') };
    return { label, submenu: devs.map(d => ({ label: d.name, click: () => sendItem(W, item, d.id) })).concat({ type: 'separator' }, { label: '모든 기기', click: () => sendItem(W, item, '*') }) };
  }
  function sendMenu(W, u, title) { return itemMenu(W, '다른 기기로 보내기', { k: 'url', u, t: String(title || u).slice(0, 200) }); }
  function sendTextMenu(W, text) { return itemMenu(W, '고른 글을 다른 기기로 보내기', { k: 'text', c: String(text || '').slice(0, 4000) }); }
  function sendTabsMenu(W, ids, label) {
    const L = ids.map(id => W.tabs.get(id)).filter(Boolean).map(t => ({ u: t.lazy || t.url, t: t.title })).filter(x => okUrl(x.u));
    return itemMenu(W, label + ' (' + L.length + '개)', { k: 'tabs', L });
  }
  function popItem(W, it) { if (!it.submenu) { it.click(); return; } Menu.buildFromTemplate(it.submenu).popup({ window: W.win }); }
  function sendPick(W) {
    const t = activeOf(W); if (!t || !okUrl(t.url)) { toast(W, '웹 페이지에서만 보낼 수 있어요.'); return; }
    popItem(W, sendMenu(W, t.url, t.title));
  }
  function sendPickText(W) {
    const c = String(clipboard.readText() || '').trim();
    if (!c) { toast(W, '복사해 둔 글이 없어요.'); return; }
    popItem(W, itemMenu(W, '복사한 글 보내기', { k: 'text', c: c.slice(0, 4000) }));
  }
  function sendPickTabs(W) { popItem(W, sendTabsMenu(W, W.order.slice(), '이 창의 탭 모두 보내기')); }

  /* ================= 즉시 도착 (Realtime 신호) ================= */
  let pingT = 0, listenOk = false;
  function onPing(m) {
    const st = S(); if (!st.on || !m) return;
    if (String(m.from) === st.device.id || (String(m.to) !== st.device.id && String(m.to) !== '*')) return;
    if (Date.now() - pingT < 4000) return;
    pingT = Date.now(); setTimeout(() => ctx.syncNow(), 800);
  }
  async function listen() {
    const st = S(), want = st.on && P.live && devices().length > 0;
    ctx.keepBridge(want);
    if (!want) { listenOk = false; return; }
    const r = await ctx.paticleJob('ping-listen', {}, { timeout: 30000 }).catch(() => null);
    listenOk = !!(r && r.ok);
  }
  setTimeout(listen, 12000); setInterval(listen, 120000);
  function notifyInbox(x) {
    try {
      if (!Notification.isSupported()) return;
      const n = new Notification({ title: x.from + (x.k === 'text' ? '에서 보낸 글 (누르면 복사)' : x.k === 'tabs' ? '에서 보낸 탭 ' + x.L.length + '개' : '에서 보낸 페이지'), body: x.k === 'text' ? x.c.slice(0, 120) : x.k === 'tabs' ? x.L.slice(0, 3).map(y => y.t || y.u).join(', ') : x.t, silent: false });
      n.on('click', () => inboxAct(focusedW(), x));
      n.show();
    } catch (e) {}
    const W = focusedW(); if (W) toast(W, x.from + '에서 ' + (x.k === 'text' ? '글' : x.k === 'tabs' ? '탭 ' + x.L.length + '개' : '페이지') + '가 왔어요. 보관함 > 다른 기기에서 볼 수 있어요.');
  }
  /** 받은 것 열기: 페이지는 새 탭, 탭 묶음은 모두 열기, 글은 복사 */
  function inboxAct(W, x) {
    if (!x) return false;
    if (x.k === 'text') { clipboard.writeText(x.c || ''); if (W) toast(W, '받은 글을 복사했어요. Ctrl+V 로 붙여 넣으세요.'); return true; }
    if (!W) return false;
    if (x.k === 'tabs') for (const y of x.L || []) ctx.newTab(W, y.u, false); else ctx.newTab(W, x.u, true);
    try { W.win.show(); W.win.focus(); } catch (e) {}
    return true;
  }

  /* ================= 이어 보기 ================= */
  function contBest() {
    const open = new Set(); for (const W of ctx.wins.values()) for (const t of W.tabs.values()) open.add(t.lazy || t.url);
    return P.cur.find(c => c.u !== P.curHide && !open.has(c.u) && Date.now() - c.ts < CUR_KEEP) || null;
  }
  function contOpen(W, c) {
    if (!c || !okUrl(c.u)) return;
    const t = ctx.newTab(W, c.u, true);
    if (c.y > 0.02) {
      const wc = t.view.webContents;
      wc.once('did-finish-load', () => setTimeout(() => { wc.executeJavaScript(`(()=>{const h=document.documentElement;scrollTo(0,Math.round(${+c.y}*Math.max(0,h.scrollHeight-innerHeight)))})()`, false).catch(() => {}); }, 700));
    }
    P.curHide = c.u; save();
  }

  /* ================= 읽기 목록 오프라인 저장 ================= */
  const offFile = u => path.join(OFF_DIR(), crypto.createHash('sha1').update(u).digest('hex').slice(0, 20) + '.html');
  const offHas = u => { try { return fs.existsSync(offFile(u)); } catch (e) { return false; } };
  async function extract(wc) {
    const src = ctx.readabilitySrc(); if (!src) return null;
    try {
      return await wc.executeJavaScriptInIsolatedWorld(1031, [{ code: src + '\n;(function(){try{var d=document.cloneNode(true);var r=new Readability(d,{charThreshold:200}).parse();return r&&r.content?{title:r.title,byline:r.byline,site:r.siteName,content:r.content,lang:document.documentElement.lang||"",text:(r.textContent||"").slice(0,9000)}:null}catch(e){return null}})()' }]);
    } catch (e) { return null; }
  }
  async function offSave(wc, u) {
    if (!okUrl(u)) return false;
    const a = await extract(wc);
    if (!a || !a.content || a.content.length < 200) return false;
    try { fs.mkdirSync(OFF_DIR(), { recursive: true }); fs.writeFileSync(offFile(u), ctx.readerPage(a, u)); return true; } catch (e) { return false; }
  }
  /** 읽기 목록에 넣을 때 (main.js rlToggle 에서) */
  function onReadlistAdd(t) { if (t && t.view && !t.lazy) setTimeout(() => offSave(t.view.webContents, t.url).catch(() => {}), 300); }
  function offGc() {
    const keep = new Set(ctx.db().readlist.map(x => path.basename(offFile(x.url))));
    try { for (const f of fs.readdirSync(OFF_DIR())) if (!keep.has(f)) fs.unlinkSync(path.join(OFF_DIR(), f)); } catch (e) {}
  }
  function offOpen(W, u) {
    let html = ''; try { html = fs.readFileSync(offFile(u), 'utf8'); } catch (e) {}
    if (!html) { toast(W, '저장본이 없어요.'); return; }
    const t = ctx.newTab(W, 'about:blank', true);
    t.readerSrc = u;
    t.view.webContents.loadURL(ctx.READER_PREFIX + encodeURIComponent(html.replace(/^<!--finder-reader/, ''))).catch(() => {});
  }
  // 저장본이 없는 글을 보이지 않는 화면으로 하나씩 열어 저장한다 (한 번에 30개까지)
  let offBusy = false;
  async function offSaveAll(W) {
    if (offBusy) { toast(W, '이미 저장하는 중이에요.'); return; }
    const todo = ctx.db().readlist.filter(x => !x.read && okUrl(x.url) && !offHas(x.url)).slice(0, 30);
    if (!todo.length) { toast(W, '읽을 글은 모두 저장되어 있어요.'); return; }
    offBusy = true; toast(W, '읽을 글 ' + todo.length + '개를 저장하고 있어요. 다른 일을 해도 돼요.');
    let ok = 0;
    const v = new WebContentsView({ webPreferences: { partition: ctx.partition, contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: true, backgroundThrottling: false } });
    v.webContents.setAudioMuted(true); v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    try {
      for (const x of todo) {
        const loaded = new Promise(res => { const done = () => res(); v.webContents.once('did-finish-load', done); v.webContents.once('did-fail-load', done); setTimeout(done, 20000); });
        v.webContents.loadURL(x.url).catch(() => {});
        await loaded; await new Promise(r => setTimeout(r, 1200));
        if (await offSave(v.webContents, x.url)) ok++;
      }
    } finally { try { v.webContents.close(); } catch (e) {} offBusy = false; }
    toast(W, ok + '개를 저장했어요' + (ok < todo.length ? ' (' + (todo.length - ok) + '개는 본문을 찾지 못했어요)' : '') + '. 인터넷이 없어도 읽을 수 있어요.');
  }

  /* ================= 리노드 AI 요약 ================= */
  let aiBusy = false;
  async function summarize(W, t) {
    t = t || activeOf(W);
    if (!t || W.incognito || !okUrl(t.url)) { toast(W, W && W.incognito ? '시크릿 창에서는 쓸 수 없어요.' : '웹 페이지에서만 요약할 수 있어요.'); return; }
    let host = ''; try { host = new URL(t.url).hostname; } catch (e) {}
    if (/(^|\.)(search\.naver\.com|search\.daum\.net|search\.kakao\.com)$/.test(host)) { toast(W, '네이버·다음·카카오 검색 결과는 AI 로 보내지 않아요.'); return; }
    if (aiBusy) { toast(W, '이미 요약하는 중이에요.'); return; }
    aiBusy = true; toast(W, '리노드 AI 가 페이지를 읽고 요약하는 중이에요…');
    try {
      const a = await extract(t.view.webContents);
      let text = a && a.text;
      if (!text || text.length < 80) text = await t.view.webContents.executeJavaScript("(()=>{const b=document.querySelector('article,main')||document.body;return (b&&b.innerText||'').replace(/\\s+\\n/g,'\\n').slice(0,9000)})()", false).catch(() => '');
      if (!text || text.length < 80) { toast(W, '이 페이지에서 요약할 글을 찾지 못했어요.'); return; }
      const prompt = '다음 웹페이지 내용을 한국어로 핵심만 5줄 이내로 요약해 줘. 마지막 줄에 한 문장으로 결론을 써 줘.\n\n제목: ' + t.title + '\n주소: ' + t.url + '\n\n' + text;
      const r = await ctx.paticleJob('ai-ask', { model: 'vector-4-5', prompt }, { timeout: 90000 });
      if (!r || !r.ok) { toast(W, (r && r.msg) || '요약하지 못했어요.'); return; }
      const item = { url: t.url, title: String(t.title || t.url).slice(0, 200), text: String(r.text || '').slice(0, AI_TEXT), ts: Date.now() };
      P.ai = [item].concat(P.ai.filter(x => x.url !== item.url)).slice(0, AI_MAX); save(); ctx.syncSoon();
      ctx.openInternal(W, 'library', 'ai');
    } finally { aiBusy = false; }
  }

  /* ================= 오류 기록 보내기 ================= */
  async function errSend() {
    let txt = ''; try { txt = fs.readFileSync(ctx.errFile(), 'utf8'); } catch (e) {}
    const lines = txt.split('\n').filter(Boolean).slice(-150);
    const os = require('os');
    const head = 'Paticle Finder ' + app.getVersion() + (process.windowsStore ? ' (Microsoft Store)' : '') + ' · Electron ' + process.versions.electron + ' · ' + os.type() + ' ' + os.release() + ' ' + process.arch;
    const r = await ctx.paticleJob('error-report', { platform: 'pc', version: app.getVersion(), log: (head + '\n' + lines.join('\n')).slice(-48000) }, { timeout: 40000 });
    return { ok: !!(r && r.ok), msg: (r && r.msg) || '', count: lines.length };
  }

  /* ================= 내부 화면(보관함 · 설정 · 새 탭)에서 부르는 것 ================= */
  ctx.intHandle('plus-sync-log', () => P.log.slice(0, 12));
  ctx.intHandle('plus-err-send', () => errSend());
  ctx.intHandle('plus-inbox', () => P.inbox.slice(0, 50));
  ctx.intHandle('plus-inbox-open', (T, id) => inboxAct(T.W, P.inbox.find(i => i.id === id)));
  ctx.intHandle('plus-live', (T, on) => { if (typeof on === 'boolean') { P.live = on; save(); listen(); } return { live: P.live !== false, ok: listenOk }; });
  ctx.intHandle('plus-inbox-del', (T, id) => { P.inbox = P.inbox.filter(i => i.id !== id); save(); return true; });
  ctx.intHandle('plus-cont', () => { const c = contBest(); return c ? { u: c.u, t: c.t, name: c.name, ts: c.ts, y: c.y } : null; });
  ctx.intHandle('plus-cont-open', T => { contOpen(T.W, contBest()); return true; });
  ctx.intHandle('plus-cont-hide', () => { const c = contBest(); if (c) { P.curHide = c.u; save(); } return true; });
  ctx.intHandle('plus-off-list', () => { offGc(); return ctx.db().readlist.filter(x => offHas(x.url)).map(x => x.url); });
  ctx.intHandle('plus-off-open', (T, u) => { offOpen(T.W, String(u)); return true; });
  ctx.intHandle('plus-off-all', T => { offSaveAll(T.W); return true; });
  ctx.intHandle('plus-ai', () => P.ai.slice(0, AI_MAX));
  ctx.intHandle('plus-ai-del', (T, url) => { P.ai = P.ai.filter(a => a.url !== url); P.aiDel = P.aiDel.filter(x => x.url !== url).concat({ url, ts: Date.now() }).slice(-200); save(); ctx.syncSoon(); return true; });
  ctx.intHandle('plus-ai-copy', (T, url) => { const a = P.ai.find(x => x.url === url); if (a) clipboard.writeText(a.title + '\n' + a.url + '\n\n' + a.text); return !!a; });

  return { mergeStart, merge, payload, captureCur, report, sendMenu, sendTextMenu, sendTabsMenu, sendPick, sendPickText, sendPickTabs, onPing, summarize, onReadlistAdd, devices };
};
