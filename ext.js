'use strict';
/* 확장 프로그램 (0.8.7): 정해진 세 가지(클로드, 챗지피티, 파티클 탭)만 설치한다.
   엔진(Electron)에 없는 chrome.* 기능을 ext-preload.js 로 받아 파인더의 탭, 묶음, 옆 칸에 잇는다.
   지키는 것: 일반 창(persist)에서만, 웹 주소 탭만 손댈 수 있고 finder:// 는 어떤 길로도 안 됨, 못 하는 일은 성공한 척하지 않고 오류로 답함. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const KNOWN = {
  claude: { id: 'fcoeoabgfenejglbffodgkkbkcdhcgfn', name: 'Claude', by: 'Anthropic', panel: 'sidepanel.html', about: '옆 칸에서 보고 있는 페이지를 읽고 대신 눌러 줘요. 클로드 유료 요금제가 있어야 해요.' },
  chatgpt: { id: 'hehggadaopoacecdllhhajmbjkdcmajg', name: 'ChatGPT', by: 'OpenAI', panel: '', about: '옆 칸에서 보고 있는 페이지를 두고 챗지피티와 얘기해요.' },
  paticle: { id: '', name: '파티클 탭', by: 'Breaks Ideas Corp.', panel: '', about: '파티클 화면 안에서 다른 사이트를 탭으로 열어요.' },
};
const idOf = key => { try { return [...crypto.createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join(''); } catch (e) { return ''; } };
const readMan = dir => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return null; } };
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
/** 다른 크롬 계열 브라우저에 깔린 것 가운데 가장 새 것 */
function findInstalled(id, base = process.env.LOCALAPPDATA) {
  let best = null; const ls = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name); } catch (e) { return []; } };
  if (!base || !id) return null;
  for (const [name, d] of [['크롬', 'Google/Chrome/User Data'], ['엣지', 'Microsoft/Edge/User Data'], ['웨일', 'Naver/Naver Whale/User Data'], ['브레이브', 'BraveSoftware/Brave-Browser/User Data']]) for (const prof of ls(path.join(base, d))) {
    const root = path.join(base, d, prof, 'Extensions', id);
    for (const v of ls(root)) { const dir = path.join(root, v), m = readMan(dir); if (m && m.manifest_version === 3 && idOf(m.key) === id && (!best || newer(m.version, best.version))) best = { dir, version: m.version, from: name }; }
  }
  return best;
}
/** asar 안에서도 읽을 수 있게 하나씩 옮긴다. 크롬이 붙인 서명 자료(_metadata)는 엔진이 받지 않아 뺀다 */
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const n of fs.readdirSync(from)) { if (n === '_metadata') continue; const a = path.join(from, n), b = path.join(to, n), s = fs.lstatSync(a); if (s.isDirectory()) copyDir(a, b); else if (s.isFile()) fs.writeFileSync(b, fs.readFileSync(a)); }
}
/* 크롬이 확장에게 여는 디버거 영역만. 브라우저 전체를 다루는 것과 쿠키 통째 읽기는 뺀다 */
const DBG = new Set(['Accessibility', 'Audits', 'CSS', 'Console', 'DOM', 'DOMDebugger', 'DOMSnapshot', 'Debugger', 'Emulation', 'Fetch', 'IO', 'Input', 'Inspector', 'Log', 'Network', 'Overlay', 'Page', 'Performance', 'Profiler', 'Runtime', 'Tracing', 'WebAudio', 'WebAuthn']);
const DBG_NO = new Set(['Network.getAllCookies', 'Network.getCookies', 'Network.setCookie', 'Network.setCookies', 'Network.clearBrowserCookies', 'Page.setDownloadBehavior', 'DOM.setFileInputFiles', 'Page.navigateToHistoryEntry']), DBG_TARGET = new Set(['Target.setAutoAttach', 'Target.getTargetInfo', 'Target.detachFromTarget']);
const okCommand = (m, p, isWeb) => typeof m === 'string' && !DBG_NO.has(m) && (DBG_TARGET.has(m) || DBG.has(m.split('.')[0])) && !(m === 'Page.navigate' && !(isWeb(p && p.url) || (p && p.url) === 'about:blank'));

function create(D) {
  const { app, session, ipcMain, BrowserWindow, WebContentsView, Notification, Menu, PARTITION, wins, db, saveDB, isWeb, newTab, loadUrl, closeTab, activateTab, sendTabs, send, tabByWcId, groupIds, groupNew, packGroup, cleanGroups, groupRemove, openSide, errLog } = D;
  const ROOT = path.join(app.getPath('userData'), 'extensions'), ON = new Map(), META = new Map(), DBGS = new Map(), PAGES = new Map();
  let ses = null;
  const st = () => (db().ext && typeof db().ext === 'object' ? db().ext : (db().ext = {}));
  const keyOf = id => Object.keys(KNOWN).find(k => idFor(k) === id) || '';
  function idFor(k) { return k === 'paticle' ? idOf((readMan(path.join(__dirname, 'ext-paticle')) || {}).key || '') : KNOWN[k].id; }
  const meta = id => { if (!META.has(id)) META.set(id, { options: {}, tabOptions: new Map(), onAction: false, menus: new Map(), badge: '', notes: new Map() }); return META.get(id); };
  const winList = () => [...wins.values()].filter(W => !W.incognito && W.partition === PARTITION && !W.win.isDestroyed());   // 다른 스페이스와 시크릿은 로그인이 따로라 넣지 않는다
  const front = () => winList().find(W => W.win.isFocused()) || winList()[0] || null;
  const wcOf = t => { try { return t.lazy || t.view.webContents.isDestroyed() || t.view.webContents.session !== ses ? null : t.view.webContents; } catch (e) { return null; } };
  const gidOut = (W, g) => g ? W.win.id * 100000 + g : -1, gcolor = { gray: 'grey' };
  const webby = u => isWeb(u) || u === 'about:blank';
  const NOPE = { error: '이 탭은 확장 프로그램이 다룰 수 없어요. (Cannot access contents of the page)' };

  /* 탭 번호는 엔진의 것(webContents.id)을 쓴다. 엔진이 직접 하는 chrome.scripting 과 같은 번호여야 한다 */
  function tabOut(W, t) {
    const wc = wcOf(t); if (!wc) return null; const web = webby(t.url), b = W.win.getContentBounds();
    return { id: wc.id, index: W.order.indexOf(t.id), windowId: W.win.id, active: W.active === t.id, highlighted: W.active === t.id, selected: W.active === t.id, pinned: !!t.pinned, incognito: false, discarded: false, frozen: false, autoDiscardable: true, audible: !!t.playing, mutedInfo: { muted: wc.isAudioMuted() }, status: t.loading ? 'loading' : 'complete', url: web ? t.url : 'chrome://newtab/', title: web ? (t.title || t.url) : '새 탭', ...(web && t.favicon ? { favIconUrl: t.favicon } : {}), groupId: gidOut(W, t.group), splitViewId: -1, width: b.width, height: b.height, lastAccessed: t.seen || Date.now() };
  }
  const winOut = (W, o) => ({ id: W.win.id, focused: W.win.isFocused(), incognito: false, alwaysOnTop: false, type: 'normal', state: W.win.isFullScreen() ? 'fullscreen' : W.win.isMaximized() ? 'maximized' : W.win.isMinimized() ? 'minimized' : 'normal', ...(({ x, y, width, height }) => ({ left: x, top: y, width, height }))(W.win.getBounds()), ...(o && o.populate ? { tabs: tabs(W) } : {}) });
  const tabs = W => W.order.map(id => tabOut(W, W.tabs.get(id))).filter(Boolean);
  const hit = id => { const T = tabByWcId(+id); return T && !T.W.incognito && wcOf(T.t) ? T : null; };
  const need = (id, web) => { const T = hit(id); if (!T) throw Error('No tab with id: ' + id + '.'); if (web && !webby(T.t.url)) throw Error(NOPE.error); return T; };
  const cur = ctx => (ctx.W && !ctx.W.win.isDestroyed() ? ctx.W : front());
  const winBy = (id, ctx) => { const W = id == null || id === -2 ? cur(ctx) : winList().find(x => x.win.id === +id); if (!W) throw Error('No window with id: ' + id + '.'); return W; };
  const act = (ctx, id) => { if (id != null) return need(id); const W = cur(ctx), t = W && W.tabs.get(W.active); if (!t || !wcOf(t)) throw Error('No active tab'); return { W, t }; };
  const match = (pats, u) => [].concat(pats).some(p => { if (p === '<all_urls>') return isWeb(u); const m = /^(\*|https?):\/\/(\*|(?:\*\.)?[^/*]+)(\/.*)$/.exec(p); if (!m) return false; let x; try { x = new URL(u); } catch (e) { return false; } return (m[1] === '*' ? /^https?:$/.test(x.protocol) : x.protocol === m[1] + ':') && (m[2] === '*' || (m[2].startsWith('*.') ? x.hostname === m[2].slice(2) || x.hostname.endsWith(m[2].slice(1)) : x.host === m[2])) && new RegExp('^' + m[3].replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(x.pathname + x.search); });
  const groupOf = gid => { for (const W of winList()) for (const g of W.groups.values()) if (gidOut(W, g.id) === +gid) return { W, g }; throw Error('No group with id: ' + gid + '.'); };
  const groupOut = (W, g) => ({ id: gidOut(W, g.id), title: g.name || '', color: gcolor[g.color] || g.color, collapsed: !!g.collapsed, windowId: W.win.id, shared: false });
  const loaded = (t, u) => { const wc = wcOf(t); return new Promise(r => { if (!wc || wc.getURL()) return r(); const T = setTimeout(r, 1500); wc.once('did-start-navigation', () => { clearTimeout(T); setTimeout(r, 0); }); }); };

  const API = {
    'tabs.get': (c, id) => tabOut(...(T => [T.W, T.t])(need(id))),
    'tabs.getCurrent': () => undefined,
    'tabs.query': (c, q = {}) => winList().filter(W => (q.windowId == null || q.windowId === W.win.id || (q.windowId === -2 && W === cur(c))) && (q.currentWindow == null || q.currentWindow === (W === cur(c))) && (q.lastFocusedWindow == null || q.lastFocusedWindow === (W === front()))).flatMap(tabs).filter(t => ['active', 'pinned', 'audible', 'status', 'index', 'groupId', 'highlighted', 'discarded'].every(k => q[k] == null || q[k] === t[k]) && (!q.url || match(q.url, t.url)) && (!q.title || t.title.includes(String(q.title).replace(/\*/g, '')))),
    'tabs.create': async (c, o = {}) => { if (o.url && !isWeb(o.url) && !/^(?:about:blank|chrome:\/\/newtab\/?)$/.test(o.url) && !own(c.id, o.url)) throw Error('이 주소는 열 수 없어요.'); const W = winBy(o.windowId, c); if (own(c.id, o.url)) return page(c.id, o.url), { id: -1, index: 0, windowId: W.win.id, active: true, url: o.url }; const t = newTab(W, isWeb(o.url) ? o.url : 'about:blank', o.active !== false && o.selected !== false, 0); if (o.pinned) t.pinned = true; await loaded(t); return tabOut(W, t); },
    'tabs.update': (c, id, o) => { if (typeof id !== 'number') { o = id; id = null; } const T = act(c, id); if (o.url) { if (!isWeb(o.url) && o.url !== 'about:blank') throw Error('이 주소는 열 수 없어요.'); loadUrl(T.t, o.url); } if (o.active || o.highlighted) activateTab(T.W, T.t.id); if (typeof o.muted === 'boolean') wcOf(T.t).setAudioMuted(o.muted); if (typeof o.pinned === 'boolean') { T.t.pinned = o.pinned; sendTabs(T.W); } return tabOut(T.W, T.t); },
    'tabs.remove': (c, ids) => { for (const id of [].concat(ids)) { const T = need(id, true); closeTab(T.W, T.t.id); } },
    'tabs.move': (c, ids, o) => { const out = [].concat(ids).map(id => { const T = need(id); const a = T.W.order.filter(x => x !== T.t.id); a.splice(o.index < 0 ? a.length : Math.min(o.index, a.length), 0, T.t.id); T.W.order = a; sendTabs(T.W); return tabOut(T.W, T.t); }); return Array.isArray(ids) ? out : out[0]; },
    'tabs.reload': (c, id) => { wcOf(act(c, typeof id === 'number' ? id : null).t).reload(); },
    'tabs.duplicate': async (c, id) => { const T = need(id, true), t = newTab(T.W, T.t.url, true, T.t.id); await loaded(t); return tabOut(T.W, t); },
    'tabs.goBack': (c, id) => { wcOf(act(c, id).t).navigationHistory.goBack(); }, 'tabs.goForward': (c, id) => { wcOf(act(c, id).t).navigationHistory.goForward(); },
    'tabs.group': (c, o) => { const Ts = [].concat(o.tabIds).map(id => need(id)); if (o.groupId != null) { const { W, g } = groupOf(o.groupId); for (const T of Ts) if (T.W === W && !T.t.pinned) T.t.group = g.id; packGroup(W, g.id); cleanGroups(W); sendTabs(W); return o.groupId; } const W = Ts[0].W, gid = groupNew(W, Ts.filter(T => T.W === W).map(T => T.t.id)); if (!gid) throw Error('탭을 묶지 못했어요.'); emit('tabGroups.onCreated', [groupOut(W, W.groups.get(gid))]); return gidOut(W, gid); },
    'tabs.ungroup': (c, ids) => { for (const id of [].concat(ids)) { const T = need(id); groupRemove(T.W, T.t.id); } },
    'tabs.highlight': (c, o) => { const W = winBy(o.windowId, c), id = W.order[[].concat(o.tabs)[0]]; if (id) activateTab(W, id); return winOut(W, { populate: true }); },
    'tabs.captureVisibleTab': async (c, wid, o) => { if (typeof wid === 'object' && wid) { o = wid; wid = null; } const W = winBy(wid, c), t = W.tabs.get(W.active); if (!t || !isWeb(t.url)) throw Error(NOPE.error); const img = await wcOf(t).capturePage(); return o && o.format === 'png' ? img.toDataURL() : 'data:image/jpeg;base64,' + img.toJPEG((o && o.quality) || 90).toString('base64'); },
    'tabs.getZoom': (c, id) => wcOf(act(c, id).t).getZoomFactor(), 'tabs.setZoom': (c, id, z) => { if (z == null) { z = id; id = null; } wcOf(act(c, id).t).setZoomFactor(Math.min(5, Math.max(.25, +z || 1))); },
    'windows.get': (c, id, o) => winOut(winBy(id, c), o), 'windows.getCurrent': (c, o) => winOut(winBy(null, c), o), 'windows.getLastFocused': (c, o) => { const W = front(); if (!W) throw Error('No window'); return winOut(W, o); }, 'windows.getAll': (c, o) => winList().map(W => winOut(W, o)),
    'windows.update': (c, id, o = {}) => { const W = winBy(id, c); if (o.focused) { if (W.win.isMinimized()) W.win.restore(); W.win.focus(); } return winOut(W); },
    'windows.create': async (c, o = {}) => { const u = [].concat(o.url || [])[0]; if (own(c.id, u)) { const w = page(c.id, u); return { id: w.id, focused: true, type: 'popup', tabs: [] }; } const W = cur(c), t = newTab(W, isWeb(u) ? u : 'about:blank', true); await loaded(t); return { ...winOut(W), tabs: [tabOut(W, t)] }; },
    'tabGroups.get': (c, id) => { const { W, g } = groupOf(id); return groupOut(W, g); },
    'tabGroups.query': (c, q = {}) => winList().flatMap(W => [...W.groups.values()].map(g => groupOut(W, g))).filter(g => ['title', 'color', 'collapsed'].every(k => q[k] == null || q[k] === g[k]) && (q.windowId == null || q.windowId === g.windowId || q.windowId === -2)),
    'tabGroups.update': (c, id, o = {}) => { const { W, g } = groupOf(id); if (o.title != null) g.name = String(o.title).slice(0, 40); if (o.color) g.color = o.color === 'grey' ? 'gray' : o.color; if (o.collapsed != null) g.collapsed = !!o.collapsed; sendTabs(W); const r = groupOut(W, g); emit('tabGroups.onUpdated', [r]); return r; },
    'sidePanel.open': (c, o = {}) => { const T = o.tabId != null ? need(o.tabId) : null; panel(T ? T.W : winBy(o.windowId, c), c.id, T && T.t); },
    'sidePanel.close': (c, o = {}) => { const W = o.windowId != null ? winBy(o.windowId, c) : cur(c); shut(W, c.id); },
    'sidePanel.setOptions': (c, o = {}) => { const m = meta(c.id); if (o.tabId != null) m.tabOptions.set(o.tabId, { ...m.tabOptions.get(o.tabId), ...o }); else Object.assign(m.options, o); },
    'sidePanel.getOptions': (c, o = {}) => panelOpt(c.id, o.tabId),
    'sidePanel.setPanelBehavior': (c, o = {}) => { meta(c.id).onAction = !!o.openPanelOnActionClick; }, 'sidePanel.getPanelBehavior': c => ({ openPanelOnActionClick: meta(c.id).onAction }),
    'contexts': c => winList().filter(W => W.ext && W.ext.id === c.id && W.side === W.ext).map(W => ({ contextId: 'panel' + W.win.id, contextType: 'SIDE_PANEL', documentUrl: W.ext.view.webContents.getURL(), documentOrigin: 'chrome-extension://' + c.id, frameId: 0, incognito: false, tabId: -1, windowId: W.win.id })),
    'debugger.attach': (c, o) => attach(c.id, o && o.tabId), 'debugger.detach': (c, o) => { detach(o && o.tabId, c.id); },
    'debugger.sendCommand': async (c, o, m, p) => { const T = need(o && o.tabId, true), a = DBGS.get(+o.tabId); if (!a || a.id !== c.id) throw Error('Debugger is not attached to the tab with id: ' + o.tabId + '.'); if (!okCommand(m, p, isWeb)) throw Error("'" + m + "' 은(는) 허용하지 않아요. (Not allowed)"); return (await wcOf(T.t).debugger.sendCommand(m, p || {}, o.sessionId || undefined)) || {}; },
    'debugger.getTargets': c => winList().flatMap(tabs).filter(t => isWeb(t.url)).map(t => ({ id: 'tab' + t.id, tabId: t.id, type: 'page', title: t.title, url: t.url, attached: DBGS.has(t.id) })),
    'identity.launchWebAuthFlow': (c, o) => auth(c, o || {}),
    'notifications.create': (c, id, o) => { if (typeof id !== 'string') { o = id; id = 'n' + Date.now(); } const n = new Notification({ title: String((o && o.title) || KNOWN[c.key].name).slice(0, 120), body: String((o && o.message) || '').slice(0, 400), silent: !!(o && o.silent) }); meta(c.id).notes.set(id, n); n.on('click', () => { const W = front(); if (W) W.win.focus(); emit('notifications.onClicked', [id], c.id); }); n.on('close', () => { meta(c.id).notes.delete(id); emit('notifications.onClosed', [id, true], c.id); }); n.show(); return id; },
    'notifications.update': (c, id) => meta(c.id).notes.has(id), 'notifications.clear': (c, id) => { const n = meta(c.id).notes.get(id); if (n) n.close(); return !!n; }, 'notifications.getAll': c => Object.fromEntries([...meta(c.id).notes.keys()].map(k => [k, true])), 'notifications.getPermissionLevel': () => 'granted',
    'contextMenus.create': (c, o) => { meta(c.id).menus.set(String(o.id), o); }, 'contextMenus.update': (c, id, o) => { const m = meta(c.id).menus; if (!m.has(String(id))) throw Error('Cannot find menu item with id ' + id); m.set(String(id), { ...m.get(String(id)), ...o }); }, 'contextMenus.remove': (c, id) => { if (!meta(c.id).menus.delete(String(id))) throw Error('Cannot find menu item with id ' + id); }, 'contextMenus.removeAll': c => { meta(c.id).menus.clear(); },
    'webNavigation.getAllFrames': (c, o) => { const wc = wcOf(need(o.tabId, true).t), top = wc.mainFrame; return top.framesInSubtree.map(f => ({ frameId: f === top ? 0 : f.frameTreeNodeId, parentFrameId: f === top ? -1 : f.parent === top ? 0 : f.parent ? f.parent.frameTreeNodeId : -1, url: f.url, processId: f.processId, errorOccurred: false })); },
    'webNavigation.getFrame': (c, o) => API['webNavigation.getAllFrames'](c, o).find(f => f.frameId === (o.frameId || 0)) || null,
    'cookies.getAllCookieStores': () => [{ id: '0', tabIds: winList().flatMap(tabs).map(t => t.id) }],
    'cookies.getAll': async (c, o = {}) => { part(o); return (await ses.cookies.get({ ...(o.url ? { url: o.url } : {}), ...(o.name ? { name: o.name } : {}), ...(o.domain ? { domain: o.domain } : {}), ...(o.path ? { path: o.path } : {}) })).map(cookie); },
    'cookies.get': async (c, o) => { part(o); const r = await ses.cookies.get({ url: o.url, name: o.name }); return r[0] ? cookie(r[0]) : null; },
    'cookies.set': async (c, o) => { part(o); if (!isWeb(o.url)) throw Error('No host permissions'); await ses.cookies.set({ url: o.url, name: o.name || '', value: o.value || '', ...(o.domain ? { domain: o.domain } : {}), path: o.path || '/', secure: !!o.secure, httpOnly: !!o.httpOnly, ...(o.sameSite ? { sameSite: o.sameSite } : {}), ...(o.expirationDate ? { expirationDate: o.expirationDate } : {}) }); return API['cookies.get'](c, o); },
    'cookies.remove': async (c, o) => { part(o); await ses.cookies.remove(o.url, o.name); return { url: o.url, name: o.name, storeId: '0' }; },
    'downloads.download': (c, o) => { if (!o || !isWeb(o.url)) throw Error('이 주소는 받을 수 없어요.'); ses.downloadURL(o.url); return Date.now() % 1e9; },
    'commands.getAll': c => Object.entries((ON.get(c.id) || {}).manifest?.commands || {}).map(([name, v]) => ({ name, description: v.description || '', shortcut: '' })),
    'action.setBadgeText': (c, o) => { meta(c.id).badge = String((o && o.text) || '').slice(0, 4); }, 'action.getBadgeText': c => meta(c.id).badge, 'action.isEnabled': () => true, 'action.getUserSettings': () => ({ isOnToolbar: true }), 'action.getPopup': c => (ON.get(c.id)?.manifest.action || {}).default_popup || '', 'action.getTitle': c => (ON.get(c.id)?.manifest.action || {}).default_title || '',
    'action.openPopup': c => { const W = front(); if (W) press(W, c.key); },
  };
  /* 모양만 바꾸는 것은 파인더에 보일 자리가 없어 받아만 둔다. 이 밖에 없는 이름은 모두 오류 */
  for (const n of ['setBadgeBackgroundColor', 'setBadgeTextColor', 'setIcon', 'setTitle', 'setPopup', 'enable', 'disable']) API['action.' + n] = () => {};
  const part = o => { if (o && o.partitionKey) throw Error('이 브라우저는 나뉜 쿠키(partitionKey)를 다루지 못해요.'); };
  const cookie = x => ({ name: x.name, value: x.value, domain: x.domain, hostOnly: !!x.hostOnly, path: x.path, secure: !!x.secure, httpOnly: !!x.httpOnly, sameSite: x.sameSite || 'unspecified', session: !!x.session, ...(x.expirationDate ? { expirationDate: x.expirationDate } : {}), storeId: '0' });
  const own = (id, u) => String(u || '').startsWith('chrome-extension://' + id + '/');

  /* ---- 요청 받기: 부른 곳의 주소로 확장을 정한다. 말로 하는 이름은 믿지 않는다 ---- */
  const NEED = { tabs: '', windows: '', action: '', commands: '', contexts: '', runtime: '' };
  async function answer(url, name, args, ctx) {
    let id = ''; try { const u = new URL(url); if (u.protocol === 'chrome-extension:') id = u.hostname; } catch (e) {}
    const x = ON.get(id); if (!x) return { error: 'denied' };
    const space = String(name).split('.')[0], want = Object.hasOwn(NEED, space) ? '' : space;
    if (want && !(x.manifest.permissions || []).includes(want)) return { error: 'denied: ' + want };
    if (!Object.hasOwn(API, name)) return { error: name + ' 은(는) 파인더에서 아직 쓸 수 없어요. (Not supported)' };
    try { return { value: await API[name]({ id, key: keyOf(id), ...ctx }, ...(Array.isArray(args) ? args : [])) }; } catch (e) { return { error: String(e && e.message || e).slice(0, 300) }; }
  }
  ipcMain.handle('fx:call', (e, name, args) => { const f = e.senderFrame; if (!f || e.sender.session !== ses) return { error: 'denied' }; const W = [...wins.values()].find(w => w.ext && w.ext.view.webContents === e.sender) || null; return answer(f.url, name, args, { W }); });

  const workerOf = id => { for (const v of Object.keys(ses.serviceWorkers.getAllRunning())) { try { const w = ses.serviceWorkers.getWorkerFromVersionID(+v); if (w && w.scope === 'chrome-extension://' + id + '/') return w; } catch (e) {} } return null; };
  const pageViews = id => [...winList().filter(W => W.ext && W.ext.id === id).map(W => W.ext.view.webContents), ...[...(PAGES.get(id) || [])].filter(w => !w.isDestroyed()).map(w => w.webContents)];
  /** 자고 있는 일꾼은 깨워서 알린다. 듣는 곳이 없을 때 깨우지 않게 꼭 필요한 일(wake)만 */
  async function tell(id, name, args, wake) {
    for (const wc of pageViews(id)) { try { if (!wc.isDestroyed()) wc.send('fx:ev', name, args); } catch (e) {} }
    let w = workerOf(id); if (!w && wake) { try { await ses.serviceWorkers.startWorkerForScope('chrome-extension://' + id + '/'); } catch (e) { errLog('ext wake', e); } }
    /* 켜지는 중인 일꾼은 아직 듣지 않는다. 다 켜진 뒤에 보낸다 */
    if (w || wake) for (let i = 0; i < 60 && !((w = workerOf(id)) && AWAKE.has(w.versionId)); i++) await new Promise(r => setTimeout(r, 50));
    try { if (w && !w.isDestroyed()) w.send('fx:ev', name, args); } catch (e) {}
  }
  const AWAKE = new Set();
  const WAKE = new Set(['action.onClicked', 'contextMenus.onClicked', 'notifications.onClicked', 'tabs.onRemoved', 'tabs.onUpdated', 'commands.onCommand', 'webNavigation.onCommitted']);
  function emit(name, args, only) { if (!ses) return; for (const [id, x] of ON) { const sp = name.split('.')[0]; if (only && only !== id) continue; if (!Object.hasOwn(NEED, sp) && !(x.manifest.permissions || []).includes(sp)) continue; tell(id, name, args, WAKE.has(name)); } }

  /* ---- 탭에서 일어난 일 ---- */
  function watch(t) {   // makeView 가 탭 화면을 새로 만들 때마다 부른다
    if (t.W.incognito) return; const wc = t.view.webContents, id = wc.id, live = () => ON.size && t.W && !t.W.incognito && t.view.webContents === wc;
    const up = ch => { if (live()) { const o = tabOut(t.W, t); if (o) emit('tabs.onUpdated', [id, ch, o]); } };
    const nav = (kind, u, fid = 0, more) => { if (live() && isWeb(u)) emit('webNavigation.' + kind, [{ tabId: id, frameId: fid, parentFrameId: fid ? 0 : -1, url: u, processId: -1, timeStamp: Date.now(), ...more }]); };
    wc.on('did-start-loading', () => up({ status: 'loading' })); wc.on('did-stop-loading', () => { up({ status: 'complete' }); if (live()) nav('onCompleted', wc.getURL()); });
    wc.on('did-start-navigation', ev => { if (ev.isMainFrame && !ev.isSameDocument) nav('onBeforeNavigate', ev.url); if (ev.isMainFrame && DBGS.has(id) && !isWeb(ev.url) && ev.url !== 'about:blank') detach(id, null, 'target_closed'); });
    wc.on('did-navigate', (_e, u) => { up({ url: isWeb(u) ? u : 'chrome://newtab/' }); nav('onCommitted', u, 0, { transitionType: 'link', transitionQualifiers: [] }); });
    wc.on('did-navigate-in-page', (_e, u, main) => { if (main) { up({ url: isWeb(u) ? u : 'chrome://newtab/' }); nav('onHistoryStateUpdated', u, 0, { transitionType: 'link', transitionQualifiers: [] }); } });
    wc.on('dom-ready', () => { if (live()) nav('onDOMContentLoaded', wc.getURL()); }); wc.on('page-title-updated', (_e, title) => { if (isWeb(t.url)) up({ title }); });
    wc.once('destroyed', () => { DBGS.delete(id); if (ON.size) { for (const x of META.values()) x.tabOptions.delete(id); emit('tabs.onRemoved', [id, { windowId: t.W && !t.W.win.isDestroyed() ? t.W.win.id : -1, isWindowClosing: !t.W || t.W.win.isDestroyed() }]); } });
    if (ON.size) setImmediate(() => { if (live()) { const o = tabOut(t.W, t); if (o) emit('tabs.onCreated', [o]); } });
  }
  let lastActive = '';
  function activated(W) { if (!ON.size || W.incognito) return; const t = W.tabs.get(W.active), wc = t && wcOf(t), k = W.win.id + ':' + (wc ? wc.id : 0); if (!wc || k === lastActive) return; lastActive = k; emit('tabs.onActivated', [{ tabId: wc.id, windowId: W.win.id }]); }

  /* ---- 디버거 ---- */
  function attach(id, tabId) {
    const T = need(tabId, true), wc = wcOf(T.t), had = DBGS.get(+tabId); if (had) throw Error('Another debugger is already attached to the tab with id: ' + tabId + '.');
    if (wc.debugger.isAttached() || wc.isDevToolsOpened()) throw Error('Another debugger is already attached to the tab with id: ' + tabId + '.');
    wc.debugger.attach('1.3');
    const a = { id, wc, msg: (_e, method, params, sessionId) => tell(id, 'debugger.onEvent', [{ tabId: +tabId, ...(sessionId ? { sessionId } : {}) }, method, params], true), gone: (_e, r) => { if (DBGS.get(+tabId) === a) { DBGS.delete(+tabId); clean(a); tell(id, 'debugger.onDetach', [{ tabId: +tabId }, 'target_closed'], true); } } };
    wc.debugger.on('message', a.msg); wc.debugger.on('detach', a.gone); DBGS.set(+tabId, a);
    send(T.W, 'toast', KNOWN[keyOf(id)].name + ' 확장이 이 탭을 다루고 있어요.');
  }
  const clean = a => { try { a.wc.debugger.off('message', a.msg); a.wc.debugger.off('detach', a.gone); } catch (e) {} };
  function detach(tabId, id, why) { const a = DBGS.get(+tabId); if (!a || (id && a.id !== id)) { if (id) throw Error('Debugger is not attached to the tab with id: ' + tabId + '.'); return; } DBGS.delete(+tabId); clean(a); try { a.wc.debugger.detach(); } catch (e) {} if (why) tell(a.id, 'debugger.onDetach', [{ tabId: +tabId }, why], true); }
  const busy = t => { const wc = wcOf(t); return !!wc && DBGS.has(wc.id); };

  /* ---- 로그인 창: 끝 주소가 이 확장의 약속된 주소일 때만 돌려준다 ---- */
  function auth(c, o) {
    let u; try { u = new URL(o.url); } catch (e) {} if (!u || u.protocol !== 'https:') throw Error('Invalid URL');
    const back = 'https://' + c.id + '.chromiumapp.org/', P = cur(c);
    return new Promise((res, rej) => {
      const w = new BrowserWindow({ show: !!o.interactive, parent: o.interactive && P ? P.win : undefined, width: 520, height: 740, autoHideMenuBar: true, title: u.host, webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true } });
      let done = false; const wc = w.webContents, end = (f, v) => { if (done) return; done = true; clearTimeout(T); f(v); setImmediate(() => { if (!w.isDestroyed()) w.destroy(); }); };
      const T = setTimeout(() => end(rej, Error('User interaction required.')), o.interactive ? 6e5 : Math.min(30000, o.timeoutMsForNonInteractive || 9000));
      const see = (e, url) => { if (String(url).startsWith(back)) { if (e && e.preventDefault) e.preventDefault(); end(res, String(url)); } };
      wc.on('will-redirect', e => see(e, e.url)); wc.on('will-navigate', e => see(e, e.url)); wc.on('did-start-navigation', e => { if (e.isMainFrame) see(null, e.url); });
      w.on('page-title-updated', e => { e.preventDefault(); try { w.setTitle(new URL(wc.getURL()).host); } catch (x) {} });   // 지금 어느 사이트에 로그인하는지 늘 보이게
      wc.setWindowOpenHandler(({ url }) => isWeb(url) ? { action: 'allow', overrideBrowserWindowOptions: { width: 520, height: 700, autoHideMenuBar: true, webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true } } } : { action: 'deny' });
      w.on('closed', () => end(rej, Error('The user did not approve access.')));
      if (!o.interactive && !o.abortOnLoadForNonInteractive === false) wc.once('did-finish-load', () => setTimeout(() => end(rej, Error('User interaction required.')), 300));
      wc.loadURL(o.url).catch(() => {});
    });
  }

  /* ---- 옆 칸 ---- */
  function panelOpt(id, tabId) { const x = ON.get(id), m = meta(id), d = (x.manifest.side_panel || {}).default_path || KNOWN[keyOf(id)].panel, t = tabId != null ? m.tabOptions.get(+tabId) : null; return { enabled: true, ...(d ? { path: d } : {}), ...m.options, ...(t || {}) }; }
  function wire(wc, id) {
    wc.setWindowOpenHandler(({ url }) => { if (isWeb(url)) { const W = front(); if (W) newTab(W, url, true); } else if (own(id, url)) page(id, url); return { action: 'deny' }; });
    wc.on('will-navigate', e => { if (!own(id, e.url)) { e.preventDefault(); if (isWeb(e.url)) { const W = front(); if (W) newTab(W, e.url, true); } } });
  }
  function panel(W, id, t) {
    if (W.incognito || W.partition !== PARTITION) throw Error('시크릿 창과 다른 스페이스에서는 확장 프로그램을 쓸 수 없어요.');
    const at = t || W.tabs.get(W.active), wc = at && wcOf(at), o = panelOpt(id, wc ? wc.id : null); if (o.enabled === false && !o.path) throw Error('No active side panel'); if (!o.path) throw Error('이 확장에는 옆 칸이 없어요.');
    let p = String(o.path); if (KNOWN[keyOf(id)].panel === p && wc) p += '?tabId=' + wc.id;   // 클로드 옆 칸은 어느 탭에서 열었는지를 주소로 받는다
    const url = new URL(p, 'chrome-extension://' + id + '/').href; if (!own(id, url)) throw Error('denied');
    if (W.ext && W.ext.id !== id) drop(W);
    if (!W.ext) {
      const view = new WebContentsView({ webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true } }); view.setBackgroundColor('#ffffff'); wire(view.webContents, id);
      W.ext = { view, open: true, panel: 'ext:' + id, attached: false, id, url: '' };
      view.webContents.once('destroyed', () => { if (W.ext && W.ext.view === view) { if (W.side === W.ext) W.side = W.sideOwn || null; W.ext = null; try { W.layout(); } catch (e) {} } });
    }
    if (W.side !== W.ext) { if (W.side) { W.side.open = false; W.layout(); } W.sideOwn = W.side; W.side = W.ext; }
    if (W.ext.url !== url) { W.ext.url = url; W.ext.view.webContents.loadURL(url).catch(e => errLog('ext panel', e)); }
    W.ext.open = true; W.layout(); sendTabs(W);
  }
  function restore(W) { if (W.ext && W.side === W.ext) { W.ext.open = false; W.layout(); W.side = W.sideOwn || null; W.sideOwn = null; } }
  function shut(W, id) { if (W && W.ext && (!id || W.ext.id === id)) { drop(W); sendTabs(W); } }
  function drop(W) { const x = W.ext; if (!x) return; restore(W); W.ext = null; try { x.view.webContents.close(); } catch (e) {} }
  /** 확장이 가진 화면(설정, 작은 창)은 탭이 아니라 따로 뜨는 창으로 연다 */
  function page(id, url, o = {}) {
    if (!own(id, url)) throw Error('denied'); const P = front(), w = new BrowserWindow({ parent: P ? P.win : undefined, show: false, width: o.width || 900, height: o.height || 700, autoHideMenuBar: true, title: KNOWN[keyOf(id)].name, webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true } });
    if (!PAGES.has(id)) PAGES.set(id, new Set()); PAGES.get(id).add(w); w.on('closed', () => PAGES.get(id).delete(w)); wire(w.webContents, id); w.once('ready-to-show', () => { if (!w.isDestroyed()) w.show(); }); w.loadURL(url).catch(e => errLog('ext page', e)); if (o.popup) w.on('blur', () => { if (!w.isDestroyed() && !w.webContents.isDevToolsOpened()) w.close(); });
    return w;
  }
  /** 도구 막대에서 고른 확장을 누름 */
  function press(W, k) {
    const id = idFor(k), x = ON.get(id); if (!x || W.incognito) return; const t = W.tabs.get(W.active);
    if (W.ext && W.ext.id === id && W.side === W.ext && W.ext.open) { shut(W, id); return; }
    const pop = (x.manifest.action || {}).default_popup; if (pop) { page(id, new URL(pop, 'chrome-extension://' + id + '/').href, { width: 380, height: 520, popup: true }); return; }
    if (meta(id).onAction || KNOWN[k].panel) { try { panel(W, id, t); } catch (e) { send(W, 'toast', e.message); } return; }
    const o = t && tabOut(W, t); if (o) emit('action.onClicked', [o], id);
  }
  function menu(W, pos) {
    if (W.incognito) return; const on = Object.keys(KNOWN).filter(k => ON.has(idFor(k)));
    Menu.buildFromTemplate([...on.map(k => ({ label: KNOWN[k].name + (meta(idFor(k)).badge ? ' (' + meta(idFor(k)).badge + ')' : ''), type: 'checkbox', checked: !!(W.ext && W.ext.id === idFor(k)), click: () => press(W, k) })), ...(on.length ? [{ type: 'separator' }] : []), { label: on.length ? '확장 프로그램 관리' : '확장 프로그램 설치하기', click: () => D.openInternal(W, 'extensions') }]).popup({ window: W.win, x: Math.round(pos && pos.x || 0), y: Math.round(pos && pos.y || 80) });
  }
  /** 페이지 오른쪽 클릭 메뉴에 확장이 넣은 줄 */
  function contextItems(W, t, p) {
    if (W.incognito || !isWeb(t.url)) return []; const out = [], tab = tabOut(W, t); if (!tab) return [];
    for (const [id] of ON) { const list = [...meta(id).menus.values()].filter(m => m.visible !== false && m.type !== 'separator' && !m.parentId && (!m.documentUrlPatterns || match(m.documentUrlPatterns, t.url)) && [].concat(m.contexts || 'page').some(k => k === 'all' || (k === 'selection' && p.selectionText) || (k === 'link' && p.linkURL) || (k === 'image' && p.mediaType === 'image') || (k === 'editable' && p.isEditable) || (k === 'page' && !p.selectionText && !p.linkURL && p.mediaType === 'none' && !p.isEditable)));
      for (const m of list.slice(0, 6)) out.push({ label: String(m.title || '').replace('%s', String(p.selectionText || '').slice(0, 30)).slice(0, 80), enabled: m.enabled !== false, click: () => emit('contextMenus.onClicked', [{ menuItemId: m.id, pageUrl: t.url, editable: !!p.isEditable, frameId: 0, ...(p.selectionText ? { selectionText: p.selectionText } : {}), ...(p.linkURL ? { linkUrl: p.linkURL } : {}), ...(p.srcURL ? { srcUrl: p.srcURL, mediaType: p.mediaType } : {}) }, tab], id) }); }
    return out.length ? [{ type: 'separator' }, ...out] : [];
  }

  /* ---- 설치, 켜기, 빼기 ---- */
  const dirOf = k => path.join(ROOT, k);
  function source(k) { if (k === 'paticle') { const d = path.join(__dirname, 'ext-paticle'), m = readMan(d); return m ? { dir: d, version: m.version, from: '파인더' } : null; } return findInstalled(KNOWN[k].id, D.chromeBase); }
  function good(k, dir) { const m = readMan(dir); return m && m.manifest_version === 3 && idOf(m.key || '') === idFor(k) ? m : null; }
  async function load(k) { if (!good(k, dirOf(k))) throw Error('확장 파일이 온전하지 않아요.'); const x = await ses.extensions.loadExtension(dirOf(k), { allowFileAccess: false }); if (x.id !== idFor(k)) { ses.extensions.removeExtension(x.id); throw Error('확장 이름표가 달라요.'); } ON.set(x.id, x); return x; }
  function unload(k) { const id = idFor(k); for (const [tab, a] of [...DBGS]) if (a.id === id) detach(tab, null); for (const W of wins.values()) if (W.ext && W.ext.id === id) shut(W, id); for (const w of PAGES.get(id) || []) if (!w.isDestroyed()) w.close(); if (ON.delete(id)) ses.extensions.removeExtension(id); META.delete(id); }
  async function install(k) {
    if (!Object.hasOwn(KNOWN, k)) throw Error('unknown'); const s = source(k); if (!s) return { ok: false, why: 'none' };
    const tmp = dirOf(k) + '.new'; fs.rmSync(tmp, { recursive: true, force: true }); copyDir(s.dir, tmp); if (!good(k, tmp)) { fs.rmSync(tmp, { recursive: true, force: true }); return { ok: false, why: 'bad' }; }
    unload(k); fs.rmSync(dirOf(k), { recursive: true, force: true }); fs.renameSync(tmp, dirOf(k)); const was = st()[k]; await load(k); st()[k] = { on: true, version: s.version }; saveDB(); push();
    tell(idFor(k), 'runtime.onInstalled', [was ? { reason: 'update', previousVersion: was.version } : { reason: 'install' }], true); return { ok: true };
  }
  async function toggle(k, on) { if (!st()[k]) return; if (on) await load(k); else unload(k); st()[k].on = !!on; saveDB(); push(); }
  function remove(k) { if (!Object.hasOwn(KNOWN, k)) return; unload(k); fs.rmSync(dirOf(k), { recursive: true, force: true }); delete st()[k]; saveDB(); push(); }
  const push = () => { for (const W of winList()) sendTabs(W); };
  const list = () => Object.entries(KNOWN).map(([k, x]) => { const s = source(k), mine = st()[k]; return { key: k, name: x.name, by: x.by, about: x.about, installed: !!mine, on: ON.has(idFor(k)), version: mine ? mine.version : '', found: s ? { version: s.version, from: s.from } : null, update: !!(mine && s && newer(s.version, mine.version)) }; });
  async function start(s) {
    if (ses) return; ses = s;
    for (const type of ['frame', 'service-worker']) ses.registerPreloadScript({ type, id: 'finder-ext-' + type, filePath: path.join(__dirname, 'ext-preload.js') });
    const bound = new WeakSet();
    ses.serviceWorkers.on('running-status-changed', ({ versionId, runningStatus }) => { if (runningStatus === 'running') AWAKE.add(versionId); else AWAKE.delete(versionId); if (runningStatus !== 'starting') return; let w; try { w = ses.serviceWorkers.getWorkerFromVersionID(versionId); } catch (e) {} if (!w || bound.has(w) || !String(w.scope).startsWith('chrome-extension://')) return; bound.add(w); w.ipc.handle('fx:call', (_e, name, args) => answer(w.scope, name, args, { W: null })); });
    ses.cookies.on('changed', (_e, c, cause, removed) => { if (ON.size) emit('cookies.onChanged', [{ cookie: cookie(c), cause, removed }]); });
    for (const k of Object.keys(st())) if (Object.hasOwn(KNOWN, k) && st()[k].on) { try { await load(k); tell(idFor(k), 'runtime.onStartup', [], true); } catch (e) { errLog('ext load ' + k, e); } }
    push();
  }
  D.intHandle('ext-list', () => list()); D.intHandle('ext-install', (T, k) => install(String(k))); D.intHandle('ext-toggle', (T, k, on) => toggle(String(k), !!on)); D.intHandle('ext-remove', (T, k) => remove(String(k)));
  return { start, watch, activated, restore, press, menu, contextItems, busy, install, toggle, remove, list, idFor, answer, emit, workerOf, _: { ON, META, DBGS, API } };
}
module.exports = { create, okCommand, idOf, findInstalled, newer, KNOWN };
