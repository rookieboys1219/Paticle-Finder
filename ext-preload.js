'use strict';
/* 확장 프로그램 화면과 일꾼(service worker)에만 붙는 다리. 파인더 엔진에 없는 chrome.* 기능을 ext.js 로 이어 준다.
   웹사이트에는 아무것도 내주지 않고, 메인도 부른 곳이 정말 그 확장인지 요청마다 다시 확인한다. */
const { contextBridge, ipcRenderer } = require('electron');
const worker = process.type === 'service-worker';
if (worker || location.protocol === 'chrome-extension:') {
  const subs = [];
  ipcRenderer.on('fx:ev', (_e, name, args) => subs.forEach(f => { try { f(name, args); } catch (e) {} }));
  contextBridge.executeInMainWorld({ args: [(n, a) => ipcRenderer.invoke('fx:call', n, a), f => { subs.push(f); }], func: (call, listen) => {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id || self.location.protocol !== 'chrome-extension:') return;
    const man = chrome.runtime.getManifest(), perms = new Set([...(man.permissions || []), ...(man.optional_permissions || [])]), evs = {};
    const event = name => { const set = new Set(); evs[name] = set; return { addListener(f) { if (typeof f === 'function') set.add(f); }, removeListener(f) { set.delete(f); }, hasListener: f => set.has(f), hasListeners: () => set.size > 0 }; };
    const clean = v => { try { return JSON.parse(JSON.stringify(v, (_k, x) => typeof x === 'function' ? undefined : x)); } catch (e) { return null; } };
    const put = (o, k, v) => { try { Object.defineProperty(o, k, { value: v, configurable: true, writable: true, enumerable: true }); } catch (e) { try { o[k] = v; } catch (_) {} } };
    const run = (name, args) => call(name, args).then(r => { if (r && r.error) throw new Error(r.error); return r ? r.value : undefined; });
    const add = (space, fns, events, more, need = space) => {
      if (need && !perms.has(need)) return;
      let o; try { o = chrome[space]; } catch (e) {}
      if (!o) { o = {}; put(chrome, space, o); }
      for (const f of fns) put(o, f, (...a) => {
        const cb = typeof a[a.length - 1] === 'function' ? a.pop() : null, p = run(space + '.' + f, clean(a) || []);
        if (!cb) return p;
        /* 옛 방식(콜백)은 실패를 chrome.runtime.lastError 로 알린다 */
        p.then(v => cb(v), e => { put(chrome.runtime, 'lastError', { message: e.message }); try { cb(); } finally { put(chrome.runtime, 'lastError', undefined); } });
      });
      for (const e of events) put(o, e, event(space + '.' + e));
      for (const k in more || {}) put(o, k, more[k]);
    };
    add('tabs', ['get', 'getCurrent', 'query', 'create', 'update', 'remove', 'move', 'reload', 'duplicate', 'goBack', 'goForward', 'group', 'ungroup', 'highlight', 'captureVisibleTab', 'getZoom', 'setZoom'], ['onCreated', 'onUpdated', 'onActivated', 'onRemoved', 'onReplaced', 'onMoved', 'onAttached', 'onDetached', 'onHighlighted', 'onZoomChange'], { TAB_ID_NONE: -1, TAB_INDEX_NONE: -1 }, '');
    add('windows', ['get', 'getCurrent', 'getLastFocused', 'getAll', 'create', 'update', 'remove'], ['onCreated', 'onRemoved', 'onFocusChanged', 'onBoundsChanged'], { WINDOW_ID_NONE: -1, WINDOW_ID_CURRENT: -2 }, '');
    add('tabGroups', ['get', 'query', 'update', 'move'], ['onCreated', 'onUpdated', 'onRemoved', 'onMoved'], { TAB_GROUP_ID_NONE: -1, Color: { GREY: 'grey', BLUE: 'blue', RED: 'red', YELLOW: 'yellow', GREEN: 'green', PINK: 'pink', PURPLE: 'purple', CYAN: 'cyan', ORANGE: 'orange' } });
    add('sidePanel', ['open', 'close', 'setOptions', 'getOptions', 'setPanelBehavior', 'getPanelBehavior'], ['onOpened', 'onClosed']);
    add('debugger', ['attach', 'detach', 'sendCommand', 'getTargets'], ['onEvent', 'onDetach'], { DetachReason: { TARGET_CLOSED: 'target_closed', CANCELED_BY_USER: 'canceled_by_user' } });
    add('identity', ['launchWebAuthFlow', 'getAuthToken', 'getProfileUserInfo', 'removeCachedAuthToken'], ['onSignInChanged'], { getRedirectURL: p => 'https://' + chrome.runtime.id + '.chromiumapp.org/' + String(p || '').replace(/^\//, '') });
    add('notifications', ['create', 'update', 'clear', 'getAll', 'getPermissionLevel'], ['onClicked', 'onClosed', 'onButtonClicked', 'onPermissionLevelChanged']);
    add('webNavigation', ['getFrame', 'getAllFrames'], ['onBeforeNavigate', 'onCommitted', 'onDOMContentLoaded', 'onCompleted', 'onErrorOccurred', 'onCreatedNavigationTarget', 'onHistoryStateUpdated', 'onReferenceFragmentUpdated', 'onTabReplaced']);
    add('cookies', ['get', 'getAll', 'set', 'remove', 'getAllCookieStores'], ['onChanged']);
    add('downloads', ['download', 'search', 'cancel', 'open', 'show', 'removeFile'], ['onCreated', 'onChanged', 'onErased', 'onDeterminingFilename']);
    add('bookmarks', ['get', 'getTree', 'getChildren', 'getRecent', 'search', 'create', 'remove', 'update'], ['onCreated', 'onRemoved', 'onChanged', 'onMoved']);
    add('history', ['search', 'getVisits', 'deleteUrl'], ['onVisited', 'onVisitRemoved']);
    add('sessions', ['getRecentlyClosed', 'getDevices', 'restore'], ['onChanged'], { MAX_SESSION_RESULTS: 25 });
    add('topSites', ['get'], []);
    if (perms.has('contextMenus')) {
      add('contextMenus', ['update', 'remove', 'removeAll'], ['onClicked'], { ACTION_MENU_TOP_LEVEL_LIMIT: 6 });
      let seq = 0; put(chrome.contextMenus, 'create', (o, cb) => { const id = o && o.id != null ? o.id : 'auto' + (++seq); run('contextMenus.create', [clean({ ...o, id })]).then(() => cb && cb(), () => cb && cb()); return id; });
    }
    add('commands', ['getAll'], ['onCommand'], {}, '');
    if (man.action) add('action', ['setBadgeText', 'getBadgeText', 'setBadgeBackgroundColor', 'setBadgeTextColor', 'setIcon', 'setTitle', 'getTitle', 'setPopup', 'getPopup', 'enable', 'disable', 'isEnabled', 'getUserSettings', 'openPopup'], ['onClicked', 'onUserSettingsChanged'], {}, '');
    /* 엔진은 설치와 시작을 알려 주지 않는다 */
    for (const n of ['onInstalled', 'onStartup']) put(chrome.runtime, n, event('runtime.' + n));
    /* 옆 칸이 열려 있는지는 파인더만 안다 */
    const ctx = chrome.runtime.getContexts && chrome.runtime.getContexts.bind(chrome.runtime);
    put(chrome.runtime, 'getContexts', (f, cb) => { const want = f && f.contextTypes, p = Promise.all([ctx ? Promise.resolve().then(() => ctx(f || {})).catch(() => []) : [], run('contexts', []).catch(() => [])]).then(([a, b]) => { const mine = b.filter(x => (!want || want.includes(x.contextType)) && (!f.windowIds || f.windowIds.includes(x.windowId))), seen = new Set(mine.map(x => x.documentUrl)); return mine.concat((a || []).filter(x => !(x.contextType === 'TAB' && seen.has(x.documentUrl)))); }); if (cb) p.then(cb); else return p; });
    listen((name, args) => { for (const f of [...(evs[name] || [])]) { try { f(...args); } catch (e) { setTimeout(() => { throw e; }); } } });
  } });
}
