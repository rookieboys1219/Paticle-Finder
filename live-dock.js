'use strict';
/* 리노드 '화면 제어하기' 칸 (paticle.com 의 리노드): 사용자가 고른 사이트의 진짜 화면을 그 자리에 붙인다.
   - paticle.com 의 정해진 화면(맨 바깥 창)만 부를 수 있고 http, https 주소만 연다. 시크릿 창에서는 안 된다.
   - 페이지는 주소, 제목, 뒤로 갈 수 있는지만 안다. 사이트 내용은 읽지 못하고, Finder 도 대신 누르지 않는다.
   - 자리는 그 탭 안으로 자르고, 탭이 바뀌거나 주소가 바뀌면 숨긴다.
   - 작은 화면(peek): 같은 사이트를 PC 크기 그대로 줄여 대화 카드에 보인다. 여기서는 눌리지 않고 소리도 안 난다. 눌렀다는 것만 페이지에 알린다. */
/** 페이지가 알려 준 자리를 탭 안으로 자른다. zoom: 페이지 확대 비율 */
function clip(r, tab, zoom) {
  if (!r || ![r.x, r.y, r.width, r.height].every(Number.isFinite)) return null;
  const x = Math.max(0, Math.round(r.x * zoom)), y = Math.max(0, Math.round(r.y * zoom));
  const w = Math.min(tab.width, Math.round((r.x + r.width) * zoom)) - x, h = Math.min(tab.height, Math.round((r.y + r.height) * zoom)) - y;
  return w >= 120 && h >= 120 ? { x: tab.x + x, y: tab.y + y, width: w, height: h } : null;
}
const PAGE = /^\/(?:apps\/aiser(?:-tools)?\/?|)$/, MAX = 6, WIDE = 1280;
const web = u => { try { return /^https?:$/.test(new URL(u).protocol) && String(u).length < 4000; } catch (e) { return false; } };
module.exports = function liveDock({ ipcMain, WebContentsView, session, PARTITION, setupSession, tabByWc, origin, visible, visited }) {
  const docks = new Map();   // 페이지 webContents.id → { W, page, views: Map(id → { v, bad }), on }
  const from = e => {
    try { const f = e.senderFrame; if (!f || f !== e.sender.mainFrame) return null; const u = new URL(f.url), T = tabByWc(e.sender); return u.origin === origin() && PAGE.test(u.pathname) && T && !T.W.incognito ? T : null; } catch (x) { return null; }
  };
  function hide(d) { if (!d || !d.on) return; const x = d.views.get(d.on); d.on = ''; lift(d); if (x) try { d.W.win.contentView.removeChildView(x.v); } catch (e) {} }
  /** 작은 화면 위에 덮는 투명한 판. 누른 것과 굴린 것만 받아서 사이트로는 아무것도 안 간다 */
  function cover(d) {
    if (d.pane) return d.pane;
    const v = d.pane = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'lynode-pane' } }), wc = v.webContents;
    v.setBackgroundColor('#00000000'); wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('console-message', m => {
      const x = d.views.get(d.on), [k, a, b, c, e] = String(m && m.message).split(' '); if (!x || !x.peek) return;
      if (k === 'tap') x.tap = true;
      else if (k === 'wheel' && x.at) try { d.page.sendInputEvent({ type: 'mouseWheel', x: Math.round(x.at.x + +a), y: Math.round(x.at.y + +b), deltaX: Math.round(0 - c) || 0, deltaY: Math.round(0 - e) || 0, canScroll: true }); } catch (err) {}   // 카드 위에서 굴려도 대화가 움직인다
    });
    wc.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<title>화면 제어하기</title><style>html{height:100%;cursor:pointer;background:transparent}</style><script>onclick=()=>console.log("tap");addEventListener("wheel",e=>{e.preventDefault();if(!e.ctrlKey)console.log("wheel",e.clientX,e.clientY,e.deltaX,e.deltaY)},{passive:false})</script>')).catch(() => {});
    return v;
  }
  const lift = d => { if (d.pane) try { d.W.win.contentView.removeChildView(d.pane); } catch (e) {} };
  function shut(d, id) { const x = d.views.get(id); if (!x) return; if (d.on === id) hide(d); d.views.delete(id); setTimeout(() => { try { x.v.webContents.close(); } catch (e) {} }, 0); }
  function drop(key) { const d = docks.get(key); if (!d) return; docks.delete(key); for (const id of [...d.views.keys()]) shut(d, id); const p = d.pane; d.pane = null; if (p) setTimeout(() => { try { p.webContents.close(); } catch (e) {} }, 0); }
  function make(d, id, url) {
    setupSession(session.fromPartition(PARTITION), PARTITION);
    const prefs = { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, safeDialogs: true };
    const v = new WebContentsView({ webPreferences: { ...prefs, spellcheck: true } }), wc = v.webContents, x = { v, bad: false, peek: 0, tap: false };
    for (const k of ['did-navigate', 'dom-ready']) wc.on(k, () => { if (x.peek) shrink(x, x.peek); });   // 사이트가 바뀌면 풀리므로 다시 줄인다
    const guard = (e, u) => { if (!web(u) && u !== 'about:blank') e.preventDefault(); };
    wc.on('will-navigate', guard); wc.on('will-redirect', guard);
    wc.setWindowOpenHandler(({ url: u, disposition }) => {
      if (disposition === 'new-window' && (web(u) || u === 'about:blank')) return { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, autoHideMenuBar: true, parent: d.W.win, webPreferences: prefs } };
      if (web(u)) wc.loadURL(u).catch(() => {});   // 새 탭 링크는 같은 칸에서 연다
      return { action: 'deny' };
    });
    wc.on('did-start-navigation', n => { if (n && n.isMainFrame && !n.isSameDocument) { x.bad = false; const T = tabByWc(d.page); if (T && visited && web(n.url)) visited(T.t, n.url); } });
    wc.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3) { x.bad = true; if (d.on === id) hide(d); } });
    wc.on('render-process-gone', () => shut(d, id));   // 죽은 화면을 두지 않는다. 다음에 새로 연다
    d.views.set(id, x);
    for (const old of d.views.keys()) { if (d.views.size <= MAX) break; if (old !== id && old !== d.on) shut(d, old); }
    wc.loadURL(url).catch(() => {}); return x;
  }
  /** 화면 폭 1280 짜리 PC 화면을 w 폭으로 줄인다. 0 이면 원래대로. 확대 비율(zoom)은 다른 탭까지 바꾸므로 쓰지 않는다 */
  function shrink(x, w, h) {
    const wc = x.v.webContents; x.peek = w; if (h) x.tall = h; wc.setAudioMuted(!!w);
    try {
      if (!w) return wc.disableDeviceEmulation();
      const size = { width: WIDE, height: Math.round(x.tall * WIDE / w) };
      wc.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: size, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, viewSize: size, scale: w / WIDE });
    } catch (e) {}
  }
  const say = (x, more) => { const wc = x.v.webContents, h = wc.navigationHistory; return { ok: true, url: web(wc.getURL()) ? wc.getURL() : '', title: String(wc.getTitle() || '').slice(0, 120), back: h.canGoBack(), next: h.canGoForward(), loading: wc.isLoadingMainFrame(), bad: x.bad, ...more }; };
  ipcMain.handle('lvd:show', (e, id, url, rect, peek) => {
    const T = from(e); if (!T || !/^p\d{1,6}$/.test(id) || !web(url)) return { ok: false };
    const key = e.sender.id; let d = docks.get(key);
    if (!d) {
      d = { W: T.W, page: e.sender, views: new Map(), on: '' }; docks.set(key, d);
      if (!e.sender.lvdBound) { e.sender.lvdBound = true; e.sender.once('destroyed', () => drop(key)); e.sender.on('did-start-navigation', n => { if (n && n.isMainFrame && !n.isSameDocument) drop(key); }); }
    }
    if (d.W !== T.W) { hide(d); d.W = T.W; }
    const at = visible(T.W, T.t) ? clip(rect, T.t.view.getBounds(), e.sender.getZoomFactor()) : null;
    if (!at) { hide(d); const old = d.views.get(id); return old ? say(old, { hidden: true }) : { ok: true, hidden: true }; }
    const x = d.views.get(id) || make(d, id, url);
    if (x.bad) { if (d.on === id) hide(d); return say(x); }
    if (d.on !== id) { hide(d); const L = d.W.win.contentView, ui = L.children.indexOf(d.W.ui); L.addChildView(x.v, ui < 0 ? undefined : ui); d.on = id; }   // 웹 페이지 위, Finder 겉 화면 아래
    // 카드 아래쪽이 가려져도 크기는 그대로 두고 보이는 만큼만 잘라 보인다
    const zoom = e.sender.getZoomFactor(), w = peek === true ? at.width : 0, h = w ? Math.round((Number.isFinite(rect.full) && rect.full >= rect.height && rect.full < 2000 ? rect.full : rect.height) * zoom) : 0;
    if (x.peek !== w || w && x.tall !== h) shrink(x, w, h);
    const tab = T.t.view.getBounds(); x.at = { x: at.x - tab.x, y: at.y - tab.y }; x.v.setBounds(at);
    if (!w) lift(d);
    else { const L = d.W.win.contentView, c = cover(d); if (!L.children.includes(c)) L.addChildView(c, L.children.indexOf(x.v) + 1); c.setBounds(at); }
    const tap = !!w && x.tap; x.tap = false; return say(x, tap ? { tap } : null);
  });
  ipcMain.handle('lvd:act', (e, id, act) => {
    const d = docks.get(e.sender.id), x = d && from(e) && d.views.get(id); if (!x) return false; const wc = x.v.webContents, h = wc.navigationHistory;
    if (act === 'back' && h.canGoBack()) h.goBack(); else if (act === 'next' && h.canGoForward()) h.goForward(); else if (act === 'reload') wc.reload(); else if (act === 'drop') shut(d, id); else return false; return true;
  });
  /** 열려 있는 같은 화면에서 다음 주소로 간다. 뒤로 가기도 이어진다 */
  ipcMain.handle('lvd:open', (e, id, url) => {
    const d = docks.get(e.sender.id), x = d && from(e) && d.views.get(id); if (!x || !web(url)) return false;
    x.bad = false; x.v.webContents.loadURL(url).catch(() => {}); return true;
  });
  ipcMain.handle('lvd:hide', (e, all) => { if (!from(e)) return false; if (all) drop(e.sender.id); else hide(docks.get(e.sender.id)); return true; });
  /** 창 배치가 바뀔 때마다: 그 탭이 안 보이면 숨긴다 (다시 보이면 페이지가 자리를 다시 알려 준다) */
  function layout(W) { for (const d of docks.values()) { if (d.W !== W && d.on) continue; const T = tabByWc(d.page); if (!T || !visible(T.W, T.t)) hide(d); } }
  return { layout, list: () => [...docks.values()] };
};
module.exports.PAGE = PAGE; module.exports.web = web;
