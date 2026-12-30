// 파티클 탭: paticle.com 안의 틀에 진짜 사이트를 띄우고, 그 사이트의 로그인(쿠키)을 파티클 안에서도 쓰게 한다.
// 쿠키는 이 브라우저 안에서만 옮긴다. 어떤 값도 파티클이나 다른 서버로 보내지 않고, 기록하지도 않는다.
const TOP = 'https://paticle.com', KEY = { topLevelSite: TOP };
// 틀 안 로그인을 금지하는 곳. 막기를 풀지 않고 새 창으로 연다
const REFUSE = ['accounts.google.com', 'instagram.com'];
// 틀 안에서 쓰는 로그인을 사이트가 스스로 마련해 둔 곳. 사본을 더 얹으면 오히려 로그아웃된 것으로 보여서 쿠키는 건드리지 않고 틀 막기만 푼다
const NATIVE = ['google.com', 'google.co.kr', 'youtube.com'];
const HEAD = ['x-frame-options', 'content-security-policy'].map(header => ({ header, operation: 'remove' }));

const originOf = u => { try { return new URL(u).origin; } catch (e) { return ''; } };
const hostOf = u => { try { return new URL(u).hostname; } catch (e) { return ''; } };
function siteOf(host) {
  const p = String(host).replace(/^\./, '').toLowerCase().split('.');
  if (/^[\d.]+$/.test(host)) return host;
  return p.slice(p.length > 2 && /^(?:co|or|go|ac|ne|re|pe|com|net|org|gov|edu)$/.test(p[p.length - 2]) && p[p.length - 1].length === 2 ? -3 : -2).join('.');
}
const isTop = u => originOf(u) === TOP;
const refused = u => { const h = hostOf(u); return REFUSE.some(x => h === x || h.endsWith('.' + x)); };
/* 로그인 화면은 파티클 탭 안이 아니라 브라우저의 새 탭에서 연다. 웹(index.html)의 isLogin 과 같은 규칙 */
const SIGN_HOST = /^(?:nid\.naver\.com|logins\.daum\.net|appleid\.apple\.com|idmsa\.apple\.com|(?:accounts?|login|signin|auth|sso)\.[a-z0-9.-]+)$/i;
const SIGN_SEG = /^(?:nid|user|member|mb|wp)?[-_]?(?:log[-_]?in|sign[-_]?in|sign[-_]?up)(?:[-_]?(?:form|page|view))?(?:\.[a-z]+)*$/i;
function signPage(u) {
  let x; try { x = new URL(u); } catch (e) { return false; }
  if (!/^https?:$/.test(x.protocol)) return false; if (SIGN_HOST.test(x.hostname)) return true;
  const seg = x.pathname.split('/').filter(Boolean);
  return !/^(?:wiki|w|search|tags?|entry|dict)$/i.test(seg[0] || '') && seg.slice(-3).some(y => SIGN_SEG.test(y));
}

/* ---- 어느 탭이 파티클이고, 어느 사이트를 열었나 ---- */
const state = { tabs: {}, sites: [] };   // tabs: { 탭번호: [그 탭 틀에 뜬 사이트] }
const ready = Promise.all([chrome.storage.session.get('tabs'), chrome.storage.local.get('sites')]).then(([a, b]) => { state.tabs = a.tabs || {}; state.sites = b.sites || []; });
/* 1.1.0 이 만들어 둔 구글 사본은 한 번 지운다. 크롬의 로그인은 그대로다 */
ready.then(async () => {
  const old = state.sites.filter(s => NATIVE.includes(s)); if (!old.length) return;
  state.sites = state.sites.filter(s => !NATIVE.includes(s)); await chrome.storage.local.set({ sites: state.sites }); await shim();
  for (const s of old) for (const c of await chrome.cookies.getAll({ domain: s, partitionKey: KEY })) await chrome.cookies.remove({ url: urlFor(c), name: c.name, partitionKey: KEY }).catch(() => {});
}).catch(() => {});
let queue = Promise.resolve();
const inOrder = f => (queue = queue.then(f, f));

/* 규칙은 파티클 탭 안에서만 선다.
   1) 연 사이트가 자기 안에서 옮겨 다닐 때만 틀 막기를 푼다. 다른 사이트가 그 사이트를 몰래 끼워 넣는 것은 계속 막힌다
   2) 다른 사이트가 보내는 요청에는 쿠키를 빼서, 원래 사이트의 보호(SameSite)와 같게 둔다 */
function applyRules() {
  return inOrder(async () => {
    const tabs = Object.keys(state.tabs).map(Number), sites = [...new Set(Object.values(state.tabs).flat())], add = [];
    let id = 100;
    const TYPES = ['script', 'image', 'xmlhttprequest', 'ping', 'media', 'font', 'stylesheet', 'object', 'websocket', 'other'];
    if (tabs.length) for (const s of sites) {
      const cond = { tabIds: tabs, requestDomains: [s] }, strip = { type: 'modifyHeaders', requestHeaders: [{ header: 'cookie', operation: 'remove' }] };
      add.push({ id: id++, priority: 1, action: { type: 'modifyHeaders', responseHeaders: HEAD }, condition: { ...cond, excludedRequestDomains: REFUSE, initiatorDomains: [s], resourceTypes: ['sub_frame'] } });
      if (NATIVE.includes(s)) continue;
      add.push({ id: id++, priority: 2, action: strip, condition: { ...cond, excludedInitiatorDomains: [s, hostOf(TOP)], resourceTypes: ['sub_frame'], excludedRequestMethods: ['get', 'head'] } });
      add.push({ id: id++, priority: 2, action: strip, condition: { ...cond, excludedInitiatorDomains: [s], resourceTypes: TYPES } });
    }
    const old = (await chrome.declarativeNetRequest.getSessionRules()).map(r => r.id);
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: old, addRules: add });
    await chrome.storage.session.set({ tabs: state.tabs });
  });
}
async function dropTab(id) { await ready; const k = await keys(); for (const x of Object.keys(k)) if (x.startsWith(id + ':')) delete k[x]; await chrome.storage.session.set({ keys: k }); if (state.tabs[id]) { delete state.tabs[id]; await applyRules(); } }
async function useSite(tab, site) {
  await ready;
  if (!site) return;
  const list = state.tabs[tab] || (state.tabs[tab] = []), news = !list.includes(site), first = !state.sites.includes(site);
  if (news) { list.push(site); await applyRules(); }
  if (NATIVE.includes(site)) return;
  if (first) {
    state.sites = state.sites.concat(site).slice(-300); await chrome.storage.local.set({ sites: state.sites });
    await shim();
  }
  await copySite(site);
}
/* 스크립트 쿠키용 조각은 파티클에서 연 사이트에만 넣는다 */
async function shim() {
  const matches = state.sites.flatMap(s => /^[\d.]+$/.test(s) ? [`*://${s}/*`] : [`*://*.${s}/*`]);
  const old = await chrome.scripting.getRegisteredContentScripts({ ids: ['shim'] });
  if (!matches.length) { if (old.length) await chrome.scripting.unregisterContentScripts({ ids: ['shim'] }); return; }
  const script = { id: 'shim', js: ['cookie-shim.js'], matches, allFrames: true, runAt: 'document_start', world: 'MAIN' };
  await (old.length ? chrome.scripting.updateContentScripts([script]) : chrome.scripting.registerContentScripts([script]));
}

/* ---- 쿠키 ---- */
const urlFor = c => 'https://' + c.domain.replace(/^\./, '') + c.path;
function inside(c) {   // 이 브라우저에 있는 쿠키 → 파티클 안에서만 쓰이는 사본
  const o = { url: urlFor(c), name: c.name, value: c.value, path: c.path, secure: true, httpOnly: c.httpOnly, sameSite: 'no_restriction', partitionKey: KEY };
  if (!c.hostOnly) o.domain = c.domain;
  if (c.expirationDate) o.expirationDate = c.expirationDate;
  return o;
}
const put = o => chrome.cookies.set(o).catch(() => null);
async function copySite(site) { const list = await chrome.cookies.getAll({ domain: site }); await Promise.all(list.map(c => put(inside(c)))); }

chrome.cookies.onChanged.addListener(async ({ removed, cookie, cause }) => {
  if (cookie.partitionKey || cause === 'overwrite') return;
  await ready;
  if (!state.sites.includes(siteOf(cookie.domain))) return;
  if (removed) chrome.cookies.remove({ url: urlFor(cookie), name: cookie.name, partitionKey: KEY }).catch(() => {});
  else put(inside(cookie));
});

function parse(line, url) {
  const [nv, ...rest] = line.split(';'), i = nv.indexOf('='); if (i < 1) return null;
  const a = {}; for (const x of rest) { const j = x.indexOf('='); a[(j < 0 ? x : x.slice(0, j)).trim().toLowerCase()] = j < 0 ? '' : x.slice(j + 1).trim(); }
  const u = new URL(url), c = { url, name: nv.slice(0, i).trim(), value: nv.slice(i + 1).trim(), httpOnly: 'httponly' in a, secure: 'secure' in a };
  c.path = a.path && a.path[0] === '/' ? a.path : (u.pathname.replace(/\/[^/]*$/, '') || '/');
  if (a.domain) c.domain = a.domain;
  if (a['max-age'] && !isNaN(a['max-age'])) c.expirationDate = Date.now() / 1000 + Number(a['max-age']);
  else if (a.expires && !isNaN(Date.parse(a.expires))) c.expirationDate = Date.parse(a.expires) / 1000;
  c.sameSite = { none: 'no_restriction', lax: 'lax', strict: 'strict' }[(a.samesite || '').toLowerCase()] || 'unspecified';
  if ('partitioned' in a) c.own = true;   // 사이트가 스스로 나눠 담는 쿠키는 브라우저가 알아서 한다
  return c;
}
/* 틀 안에서 로그인하면 사이트가 준 쿠키를 원래 자리와 파티클 안 양쪽에 담는다. 그래서 크롬의 다른 탭에서도 같은 로그인이다 */
const late = new Map();   // 옮겨 가는 중(3xx)에 받은 쿠키: 다 담은 뒤 그 화면을 한 번 다시 연다
chrome.webRequest.onHeadersReceived.addListener(d => {
  if (d.tabId < 0 || (d.type === 'sub_frame' ? d.parentFrameId !== 0 : d.parentFrameId !== 0 || d.frameId === 0)) return;
  if (NATIVE.includes(siteOf(hostOf(d.url)))) return;
  const lines = (d.responseHeaders || []).filter(h => h.name.toLowerCase() === 'set-cookie' && h.value).flatMap(h => h.value.split('\n'));
  if (!lines.length) return;
  const work = ready.then(async () => {
    if (!state.tabs[d.tabId]) return false;
    let changed = false;
    await Promise.all(lines.map(async l => {
      const c = parse(l, d.url); if (!c || c.own) return;
      delete c.own;
      const was = await chrome.cookies.get({ url: d.url, name: c.name, partitionKey: KEY }).catch(() => null);
      if (!was || was.value !== c.value) changed = true;
      await Promise.all([put(c), put({ ...c, secure: true, sameSite: 'no_restriction', partitionKey: KEY })]);
    }));
    return changed;
  });
  if (d.type === 'sub_frame' && d.statusCode >= 300 && d.statusCode < 400) {
    const k = d.tabId + ':' + d.frameId; late.set(k, Promise.all([late.get(k), work]).then(x => x.some(Boolean)));
  }
}, { urls: ['<all_urls>'], types: ['sub_frame', 'xmlhttprequest'] }, ['responseHeaders', 'extraHeaders']);

const again = new Map();
chrome.webNavigation.onCommitted.addListener(async d => {
  if (d.frameId === 0) { if (!isTop(d.url)) dropTab(d.tabId); else { await ready; state.tabs[d.tabId] = []; await applyRules(); } return; }
  if (d.parentFrameId !== 0) return;
  await ready; if (!state.tabs[d.tabId] || !/^https?:/.test(d.url)) return;
  const k = d.tabId + ':' + d.frameId, job = late.get(k); late.delete(k);
  if (refused(d.url) || signPage(d.url)) return refuse(d, d.url);
  await useSite(d.tabId, siteOf(hostOf(d.url)));
  if (job && await job && Date.now() - (again.get(k) || 0) > 4000) {
    again.set(k, Date.now());
    chrome.scripting.executeScript({ target: { tabId: d.tabId, frameIds: [d.frameId] }, func: () => location.replace(location.href) }).catch(() => {});
  }
});
/* 틀 안에서 다른 사이트로 넘어가면 그 사이트의 틀 막기에 걸린다. 파티클이 직접 연 것으로 다시 연다 */
const from = new Map();
/* 파티클 화면의 어느 틀인지: 화면이 "이 주소를 이 틀에 연다"고 알려 준 표를, 그 주소로 막 떠나는 틀 번호와 짝짓는다 */
const waiting = [];
const same = u => { try { return new URL(u).href; } catch (e) { return ''; } };
let keyed = null;
const keys = async () => keyed || (keyed = (await chrome.storage.session.get('keys')).keys || {});
const tellFrame = async (d, m) => { const key = (await keys())[d.tabId + ':' + d.frameId]; if (key) await tell(d.tabId, { ...m, key }); };
function pair(d) {
  const i = waiting.findIndex(w => w.tab === d.tabId && w.url === same(d.url) && Date.now() - w.at < 15000); if (i < 0) return;
  const { key } = waiting.splice(i, 1)[0]; keys().then(k => { k[d.tabId + ':' + d.frameId] = key; return chrome.storage.session.set({ keys: k }); }).catch(() => {});
}
chrome.webNavigation.onBeforeNavigate.addListener(async d => {
  if (d.parentFrameId !== 0 || d.frameId === 0) return;
  pair(d);
  await ready; if (state.tabs[d.tabId] && /^https?:/.test(d.url)) await useSite(d.tabId, siteOf(hostOf(d.url)));
});
chrome.webNavigation.onErrorOccurred.addListener(async d => {
  if (d.parentFrameId !== 0 || d.frameId === 0 || !/BLOCKED_BY_RESPONSE/.test(d.error || '')) return;
  await ready; if (!state.tabs[d.tabId]) return;
  const k = d.tabId + ':' + d.frameId + ':' + d.url; if (Date.now() - (from.get(k) || 0) < 5000) return; from.set(k, Date.now());
  if (refused(d.url)) return refuse(d, d.url);
  tellFrame(d, { type: 'reopen', url: d.url });
});
chrome.tabs.onRemoved.addListener(dropTab);
const tell = (tab, m) => chrome.tabs.sendMessage(tab, m, { frameId: 0 }).catch(() => {});
const lastRefuse = new Map();
function refuse(d, url) { if (Date.now() - (lastRefuse.get(d.tabId) || 0) < 4000) return; lastRefuse.set(d.tabId, Date.now()); 
  // 창에서 막 돌아왔는데 또 거절되면 창을 다시 띄우지 않는다(이미 로그인된 사람에게 창이 되풀이해 뜨는 것 막기). 새 창에서 그대로 쓰라고 알린다
  chrome.storage.session.get('backs').then(x => tellFrame(d, Date.now() - ((x.backs || {})[d.tabId] || 0) < 60000 ? { type: 'blank', url, login: false } : { type: 'refused', url }));
}

/* ---- 로그인: 브라우저의 새 탭으로 옮겨 가고, 끝나면 그 탭을 닫고 파티클로 돌아온다 ----
   그 탭에 무엇을 적었는지는 보지 않는다. 주소가 로그인 화면을 벗어났는지만 본다 */
const LOGIN_HOST = /^(?:nid\.naver\.com|logins\.daum\.net|login\.live\.com|login\.microsoftonline\.com|appleid\.apple\.com|idmsa\.apple\.com|(?:accounts|login|signin|auth|sso|id)\.[a-z0-9.-]+)$/i;
const LOGIN_PATH = /(?:^|[\/._-])(?:log[-_]?in|sign[-_]?in|sign[-_]?up|join|oauth2?|authorize|consent|sso|sessions?|two[-_]?factor|2fa|mfa|otp|verify|verification|challenge|checkpoint|captcha|device|password|callback)(?:$|[\/._-])/i;
/* 로그인해도 탭 안에서는 화면이 안 나오는 곳. 돌아오지 않고 그 창에서 그대로 쓴다 */
const ALONE = ['x.com', 'twitter.com', 'facebook.com', 'instagram.com'], alone = u => ALONE.includes(siteOf(hostOf(u)));
const signing = u => { try { const x = new URL(u); return LOGIN_HOST.test(x.hostname) || LOGIN_PATH.test(x.pathname); } catch (e) { return true; } };
const timers = new Map();
const wins = async () => (await chrome.storage.session.get('wins')).wins || {};
const saveWins = w => chrome.storage.session.set({ wins: w });
/* 파티클을 앱으로 설치해 쓰면 그 창에는 브라우저 탭이 없다. 그때는 마지막에 쓰던 브라우저 창에, 없으면 새 창에 탭을 연다 */
async function openTab(tab, windowId, m) {
  m.stay = !!m.stay || alone(m.url);
  const w = await wins(), old = Object.entries(w).find(([, x]) => x.tab === tab);
  if (old) try {   // 이미 열어 둔 로그인 탭이 있으면 그 탭을 쓴다
    const same = siteOf(hostOf(old[1].url)) === siteOf(hostOf(m.url)), t = await chrome.tabs.update(Number(old[0]), { active: true, ...(same ? {} : { url: m.url }) });
    await chrome.windows.update(t.windowId, { focused: true }); w[old[0]] = { ...old[1], url: m.url, stay: m.stay, seen: signing(m.url) }; return saveWins(w);
  } catch (e) { delete w[old[0]]; }
  const here = await chrome.windows.get(windowId).catch(() => null);
  let to = here && here.type === 'normal' ? here : await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null), t;
  if (to && to.type === 'normal' && !to.incognito) {
    t = await chrome.tabs.create({ url: m.url, windowId: to.id, active: true, ...(to.id === windowId ? { openerTabId: tab } : {}) });
    await chrome.windows.update(to.id, { focused: true }).catch(() => {});
  } else { const made = await chrome.windows.create({ url: m.url, type: 'normal', focused: true }); t = made.tabs && made.tabs[0] || (await chrome.tabs.query({ windowId: made.id }))[0]; }
  w[t.id] = { tab, home: windowId, url: m.url, stay: !!m.stay, seen: signing(m.url) }; await saveWins(w);
}
async function goBack(id, url, close) {
  const w = await wins(), x = w[id]; if (!x) return;
  delete w[id]; await saveWins(w);
  const { backs = {} } = await chrome.storage.session.get('backs'); await chrome.storage.session.set({ backs: { ...backs, [x.tab]: Date.now() } });
  await Promise.all([...new Set(['google.com', ...(url ? [siteOf(hostOf(url))] : [])])].filter(s => state.sites.includes(s)).map(copySite));
  await chrome.windows.update(x.home, { focused: true }).catch(() => {}); await chrome.tabs.update(x.tab, { active: true }).catch(() => {});
  await tell(x.tab, { type: 'back', url: url || '' });
  if (close) chrome.tabs.remove(id).catch(() => {});
}
const seeWindow = done => async d => {
  if (d.frameId !== 0) return;
  clearTimeout(timers.get(d.tabId));
  const w = await wins(), x = w[d.tabId]; if (!x) return;
  if (signing(d.url)) { if (!x.seen) { x.seen = true; await saveWins(w); } return; }
  if (!done || x.stay || !x.seen || refused(d.url) || !/^https?:/.test(d.url)) return;
  timers.set(d.tabId, setTimeout(() => goBack(d.tabId, d.url, true), 1500));   // 잠깐 거쳐 가는 화면이면 다음 이동이 이것을 지운다
};
chrome.webNavigation.onCommitted.addListener(seeWindow(false));
chrome.webNavigation.onCompleted.addListener(seeWindow(true));
chrome.tabs.onRemoved.addListener(id => { clearTimeout(timers.get(id)); ready.then(() => goBack(id, '', false)); });   // 직접 닫아도 파티클로 돌아온다

/* ---- 탭 안에서 화면이 안 나오는 곳 알아내기 ---- */
const bad = new Map();
chrome.webRequest.onCompleted.addListener(d => { if (d.parentFrameId === 0) bad.set(d.tabId + ':' + d.frameId, d.statusCode); }, { urls: ['<all_urls>'], types: ['sub_frame'] });
chrome.webNavigation.onCompleted.addListener(async d => {
  if (d.parentFrameId !== 0 || d.frameId === 0) return;
  await ready; if (!state.tabs[d.tabId] || !/^https?:/.test(d.url) || refused(d.url)) return;
  const code = bad.get(d.tabId + ':' + d.frameId) || 200;
  await new Promise(r => setTimeout(r, 5000));
  const [r] = await chrome.scripting.executeScript({ target: { tabId: d.tabId, frameIds: [d.frameId] }, func: looks }).catch(() => []);
  if (!r || !r.result || r.result.url !== d.url) return;
  if (r.result.empty) tellFrame(d, { type: 'blank', url: d.url, login: signing(d.url) && !alone(d.url) });
  else if (code >= 400 && code !== 404 && code !== 410 && r.result.short) tellFrame(d, { type: 'trouble', url: d.url, login: signing(d.url) && !alone(d.url) });
});
function looks() {   // 그 화면 안에서 돈다. 글자 수와 그림이 있는지만 센다
  const b = document.body, n = b ? (b.innerText || '').replace(/\s+/g, '').length : 0;
  const big = b && [...b.querySelectorAll('img,video,canvas,svg,iframe,input,[style*="background-image"]')].some(e => { const r = e.getBoundingClientRect(); return r.width > 60 && r.height > 20; });
  return { url: location.href, empty: n < 15 && !big, short: n < 900 };
}

chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (s.id !== chrome.runtime.id) return;
  if (m.type === 'prepare') {   // paticle.com 맨 위 화면이 보낸 것만
    if (!s.tab || s.frameId !== 0 || !isTop(s.url) || !/^https?:/.test(m.url)) return;
    waiting.push({ tab: s.tab.id, url: same(m.url), key: String(m.key || ''), at: Date.now() }); if (waiting.length > 40) waiting.shift();
    useSite(s.tab.id, siteOf(hostOf(m.url))).then(() => reply(true), () => reply(false)); return true;
  }
  if (m.type === 'window') {
    if (!s.tab || s.frameId !== 0 || !isTop(s.url) || !/^https?:/.test(m.url)) return;
    ready.then(() => openTab(s.tab.id, s.tab.windowId, m)).catch(() => {}); return;
  }
  if (m.type === 'forget' && !s.tab) { forget().then(() => reply(true)); return true; }
});
/* 확장을 넣거나 새로 고쳤을 때 이미 열려 있던 파티클 화면에도 조각을 넣는다. 안 넣으면 그 화면은 답을 기다리다 하얗게 남는다 */
chrome.runtime.onInstalled.addListener(async () => {
  await ready;
  for (const t of await chrome.tabs.query({ url: TOP + '/*' })) {
    if (!state.tabs[t.id]) state.tabs[t.id] = [];
    await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['page.js'] }).catch(() => {});
  }
  await applyRules();
});
/* 팝업의 '모두 지우기': 파티클 안의 사본만 지운다. 크롬에 로그인해 둔 것은 그대로다 */
async function forget() {
  await ready;
  const all = await chrome.cookies.getAll({ partitionKey: KEY });
  await Promise.all(all.map(c => chrome.cookies.remove({ url: urlFor(c), name: c.name, partitionKey: KEY }).catch(() => {})));
  state.sites = []; for (const t in state.tabs) state.tabs[t] = [];
  await chrome.storage.local.set({ sites: [] }); await shim(); await applyRules();
}
