// Paticle fDevelop 검사 도구 (0.7 Aurora 2), 메인 프로세스 쪽
// finder://inspect/#<탭 번호> 화면이 옆 칸의 웹 페이지를 살펴본다:
//   반응형 보기 · 접근성 검사 · 디자인 뽑기(색, 글꼴, 간격) · 성능 · 네트워크와 콘솔 기록 · 요소 정보와 격자
// 페이지에 넣는 스크립트는 격리된 world 에서 돌고, 페이지 내용을 밖으로 보내지 않는다. 결과는 이 컴퓨터 화면에만 보인다.
'use strict';

module.exports = function setupDevkit(ctx) {
  // ctx: { intHandle, isWeb, session }
  const WORLD = 1070;
  const DEVICES = {
    phone: { name: '휴대폰', w: 390, h: 844, mobile: true },
    phoneS: { name: '작은 휴대폰', w: 360, h: 740, mobile: true },
    tablet: { name: '태블릿', w: 820, h: 1180, mobile: true },
    laptop: { name: '노트북', w: 1366, h: 768, mobile: false },
    desktop: { name: '큰 모니터', w: 1920, h: 1080, mobile: false },
  };
  const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

  function target(T, id) {
    const t = T.W.tabs.get(+id);
    if (!t || t.lazy || !t.view || !t.view.webContents || t.view.webContents.isDestroyed()) throw new Error('gone');
    if (!ctx.isWeb(t.url)) throw new Error('notweb');
    if (!t.dk) t.dk = { wc: null };
    const wc = t.view.webContents;
    if (t.dk.wc !== wc) {   // 탭이 잠들었다 깨면 웹 화면이 새로 만들어진다
      t.dk = { device: '', net: null, grid: null, measure: false, wc, users: new Set(), onMsg: null };
      wc.on('did-navigate', () => { if (t.dk && t.dk.wc === wc) { t.dk.grid = null; t.dk.measure = false; } });
    }
    return t;
  }
  const run = (t, code) => t.view.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }], false);
  const H = (ch, fn) => ctx.intHandle(ch, async (T, id, ...a) => { let t; try { t = target(T, id); } catch (e) { return { err: e.message }; } try { return await fn(t, T, ...a); } catch (e) { return { err: 'fail', msg: String((e && e.message) || e).slice(0, 200) }; } });

  H('dk-target', t => ({ title: t.title || '', url: t.url, device: t.dk.device, net: !!t.dk.net, grid: t.dk.grid ? t.dk.grid.kind : '', measure: !!t.dk.measure, devices: Object.entries(DEVICES).map(([k, d]) => ({ k, name: d.name, w: d.w, h: d.h })) }));

  /* ---------- 반응형 보기 ---------- */
// 크롬 디버거 연결: 반응형 보기와 네트워크 기록이 같이 쓴다. 쓰는 곳이 없어지면 끊는다
  function dbgUse(t, who) {
    const wc = t.view.webContents, dbg = wc.debugger;
    if (!dbg.isAttached()) {
      if (wc.isDevToolsOpened()) throw new Error('개발자 도구(F12)가 열려 있어요. 닫고 다시 눌러 주세요.');
      dbg.attach('1.3'); t.dk.users = new Set();
      t.dk.onMsg = (_e, method, p) => { const N = t.dk && t.dk.net; if (N) N.onMsg(method, p); };
      dbg.on('message', t.dk.onMsg);
      dbg.once('detach', () => { if (t.dk && t.dk.wc === wc) { t.dk.users = new Set(); t.dk.net = null; t.dk.device = ''; } });
    }
    t.dk.users.add(who); return dbg;
  }
  function dbgFree(t, who) {
    const dbg = t.view.webContents.debugger; t.dk.users.delete(who);
    if (!t.dk.users.size && dbg.isAttached()) { try { if (t.dk.onMsg) dbg.removeListener('message', t.dk.onMsg); dbg.detach(); } catch (e) {} }
  }
  async function deviceApply(t, key) {
    const wc = t.view.webContents, d = DEVICES[key];
    if (!d) {
      if (!t.dk.device) return;
      const dbg = wc.debugger, wasMobile = !!(DEVICES[t.dk.device] || {}).mobile; t.dk.device = '';
      if (dbg.isAttached()) { for (const [c, p] of [['Emulation.clearDeviceMetricsOverride', {}], ['Emulation.setTouchEmulationEnabled', { enabled: false }], ['Emulation.setUserAgentOverride', { userAgent: '' }]]) { try { await dbg.sendCommand(c, p); } catch (e) {} } }
      dbgFree(t, 'device'); if (wasMobile) wc.reload();
      return;
    }
    const dbg = dbgUse(t, 'device'), b = t.view.getBounds(), scale = Math.max(0.2, Math.min(1, b.width / d.w, b.height / d.h));
    const wasMobile = !!(DEVICES[t.dk.device] || {}).mobile;
    await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: d.w, height: d.h, deviceScaleFactor: 0, mobile: !!d.mobile, scale });
    await dbg.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: !!d.mobile }).catch(() => {});
    await dbg.sendCommand('Emulation.setUserAgentOverride', { userAgent: d.mobile ? MOBILE_UA : '' }).catch(() => {});
    t.dk.device = key;
    if (wasMobile !== !!d.mobile) wc.reload();   // 모바일 브라우저로 알리는 것은 다시 불러와야 반영된다
  }
  H('dk-device', async (t, T, key) => { await deviceApply(t, DEVICES[key] ? key : ''); return { device: t.dk.device }; });

  /* ---------- 접근성 검사 ---------- */
  const A11Y = `(() => {
    const out = [], count = {};
    const esc = s => (window.CSS && CSS.escape) ? CSS.escape(s) : s;
    const path = el => { const p = []; for (let e = el; e && e.nodeType === 1 && p.length < 5; e = e.parentElement) { if (e.id) { p.unshift('#' + esc(e.id)); break; } let s = e.localName; const sib = e.parentElement ? [...e.parentElement.children].filter(x => x.localName === e.localName) : []; if (sib.length > 1) s += ':nth-of-type(' + (sib.indexOf(e) + 1) + ')'; p.unshift(s); } return p.join(' > '); };
    const vis = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
    const hiddenTree = el => !!el.closest('[aria-hidden="true"],[hidden],[inert]');
    const add = (kind, el, msg, extra) => { count[kind] = (count[kind] || 0) + 1; if (out.length < 400) out.push({ kind, msg, sel: el ? path(el) : '', html: el ? el.outerHTML.replace(/\\s+/g, ' ').slice(0, 140) : '', extra: extra || '' }); };
    const byIds = v => String(v || '').split(/\\s+/).map(i => (document.getElementById(i) || {}).textContent || '').join(' ').trim();
    const nameOf = el => (el.getAttribute('aria-label') || '').trim() || byIds(el.getAttribute('aria-labelledby')) || (el.textContent || '').trim() || (el.getAttribute('title') || '').trim() || [...el.querySelectorAll('img[alt]')].map(i => i.alt).join(' ').trim() || ((el.querySelector('svg title') || {}).textContent || '').trim() || (el.value && el.localName === 'input' ? String(el.value) : '');
    // 그림
    document.querySelectorAll('img').forEach(i => { if (!i.hasAttribute('alt') && !hiddenTree(i) && vis(i) && !/^(presentation|none)$/.test(i.getAttribute('role') || '')) add('alt', i, '그림에 대체 글(alt)이 없어요. 꾸밈용이면 alt="" 를 넣어요.'); });
    // 단추와 링크
    document.querySelectorAll('button,a[href],[role="button"],[role="link"],input[type="button"],input[type="submit"]').forEach(el => { if (hiddenTree(el) || !vis(el)) return; if (!nameOf(el)) add('name', el, (el.localName === 'a' ? '링크' : '단추') + '에 읽을 수 있는 이름이 없어요. 글자나 aria-label 을 넣어요.'); });
    // 입력 칸
    document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"]),select,textarea').forEach(el => { if (hiddenTree(el) || !vis(el)) return; const lab = (el.labels && el.labels.length) || (el.getAttribute('aria-label') || '').trim() || byIds(el.getAttribute('aria-labelledby')) || (el.getAttribute('title') || '').trim(); if (!lab) add('label', el, el.getAttribute('placeholder') ? '입력 칸에 이름표(label)가 없고 안내 글(placeholder)만 있어요.' : '입력 칸에 이름표(label)가 없어요.'); });
    // 글자 대비
    const rgb = v => { const m = /^rgba?\\(([\\d.]+)[, ]+([\\d.]+)[, ]+([\\d.]+)(?:[,/ ]+([\\d.]+%?))?\\)/.exec(v || ''); if (!m) return null; let a = m[4] == null ? 1 : (/%$/.test(m[4]) ? parseFloat(m[4]) / 100 : +m[4]); return [+m[1], +m[2], +m[3], a]; };
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
    const bgOf = el => { const stack = []; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage && s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break; } } let base = [255, 255, 255, 1]; for (let i = stack.length - 1; i >= 0; i--) base = over(stack[i], base); return base; };
    const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const seen = new Set(); let checked = 0;
    const tw = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n && checked < 1500; n = tw.nextNode()) {
      if (!n.nodeValue || n.nodeValue.trim().length < 2) continue; const el = n.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
      if (/^(script|style|noscript|option|title)$/.test(el.localName) || hiddenTree(el) || !vis(el)) continue; checked++;
      const s = getComputedStyle(el), fg = rgb(s.color), bg = bgOf(el); if (!fg || !bg) continue;
      const f = over(fg, bg), l1 = lum(f), l2 = lum(bg), ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(s.fontSize), big = size >= 24 || (size >= 18.66 && +s.fontWeight >= 700), need = big ? 3 : 4.5;
      if (ratio < need) add('contrast', el, '글자와 배경의 대비가 낮아요: ' + ratio.toFixed(2) + ' : 1 (기준 ' + need + ' : 1)', hex(f) + ' / ' + hex(bg));
    }
    // 문서 구조
    if (!(document.documentElement.getAttribute('lang') || '').trim()) add('doc', null, '<html> 에 lang 이 없어요. 화면 읽기 프로그램이 언어를 알 수 없어요.');
    if (!document.title.trim()) add('doc', null, '페이지 제목(title)이 없어요.');
    const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(x => !hiddenTree(x) && vis(x));
    if (!hs.some(x => x.localName === 'h1')) add('heading', null, '가장 큰 제목(h1)이 없어요.');
    if (hs.filter(x => x.localName === 'h1').length > 1) add('heading', hs.filter(x => x.localName === 'h1')[1], 'h1 이 여러 개예요. 한 페이지에 하나가 좋아요.');
    for (let i = 1; i < hs.length; i++) { const a = +hs[i - 1].localName[1], b = +hs[i].localName[1]; if (b > a + 1) add('heading', hs[i], '제목 단계를 건너뛰었어요: h' + a + ' 다음에 h' + b); }
    const vp = document.querySelector('meta[name="viewport"]'); if (vp && /user-scalable\\s*=\\s*(no|0)|maximum-scale\\s*=\\s*1(\\.0)?(\\D|$)/i.test(vp.content || '')) add('doc', vp, '화면 확대를 막아 두었어요. 눈이 불편한 사람이 글자를 키울 수 없어요.');
    const ids = {}; document.querySelectorAll('[id]').forEach(e => { if (e.id) (ids[e.id] = ids[e.id] || []).push(e); }); Object.values(ids).forEach(L => { if (L.length > 1) add('id', L[1], '같은 id 가 ' + L.length + '번 쓰였어요: ' + L[0].id); });
    // 누르는 곳 크기
    document.querySelectorAll('button,a[href],[role="button"],input[type="checkbox"],input[type="radio"]').forEach(el => { if (hiddenTree(el) || !vis(el)) return; const r = el.getBoundingClientRect(); if (r.width < 24 && r.height < 24 && getComputedStyle(el).display !== 'inline') add('target', el, '누르는 곳이 작아요: ' + Math.round(r.width) + ' x ' + Math.round(r.height) + ' (권장 24 x 24 이상)'); });
    return { issues: out, count, stats: { texts: checked, imgs: document.images.length, headings: hs.length, controls: document.querySelectorAll('button,a[href],input,select,textarea').length } };
  })()`;
  H('dk-a11y', t => run(t, A11Y));
  H('dk-flash', (t, T, sel) => run(t, `(() => { let el; try { el = document.querySelector(${JSON.stringify(String(sel || '').slice(0, 600))}); } catch (e) {} if (!el) return false; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); const o = el.style.outline, f = el.style.outlineOffset; el.style.setProperty('outline', '3px solid #ff3b7b', 'important'); el.style.setProperty('outline-offset', '2px', 'important'); setTimeout(() => { el.style.outline = o; el.style.outlineOffset = f; }, 1800); return true; })()`));

  /* ---------- 디자인 뽑기 ---------- */
  const DESIGN = `(() => {
    const rgb = v => { const m = /^rgba?\\(([\\d.]+)[, ]+([\\d.]+)[, ]+([\\d.]+)(?:[,/ ]+([\\d.]+%?))?\\)/.exec(v || ''); if (!m) return null; const a = m[4] == null ? 1 : (/%$/.test(m[4]) ? parseFloat(m[4]) / 100 : +m[4]); return a < 0.1 ? null : '#' + [m[1], m[2], m[3]].map(x => Math.round(+x).toString(16).padStart(2, '0')).join(''); };
    const bump = (M, k, n) => { if (k) M.set(k, (M.get(k) || 0) + (n || 1)); };
    const text = new Map(), bg = new Map(), border = new Map(), font = new Map(), size = new Map(), radius = new Map(), weight = new Map(), space = new Map();
    const all = document.body ? document.body.querySelectorAll('*') : []; let n = 0;
    for (const el of all) { if (n >= 4000) break; const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue; n++; const s = getComputedStyle(el), area = Math.min(400, Math.round(r.width * r.height / 2500) + 1);
      const hasText = [...el.childNodes].some(c => c.nodeType === 3 && c.nodeValue.trim());
      if (hasText) { bump(text, rgb(s.color)); bump(font, s.fontFamily.split(',')[0].replace(/["']/g, '').trim()); bump(size, Math.round(parseFloat(s.fontSize)) + 'px'); bump(weight, s.fontWeight); }
      bump(bg, rgb(s.backgroundColor), area);
      if (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none') bump(border, rgb(s.borderTopColor));
      const br = parseFloat(s.borderTopLeftRadius); if (br > 0 && br < 200) bump(radius, Math.round(br) + 'px');
      for (const k of ['paddingTop', 'paddingLeft', 'marginTop', 'gap']) { const v = parseFloat(s[k]); if (v > 0 && v <= 96) bump(space, Math.round(v) + 'px'); }
    }
    const top = (M, k) => [...M.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([v, c]) => ({ v, c }));
    const tokens = [];
    try { for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch (e) { continue; } for (const r of rules) { if (tokens.length >= 120) break; if (r.type === 1 && /^(:root|html|body)$/.test(r.selectorText || '')) { for (const p of r.style) if (p.startsWith('--') && tokens.length < 120) tokens.push({ k: p, v: r.style.getPropertyValue(p).trim().slice(0, 80) }); } } } } catch (e) {}
    return { n, text: top(text, 12), bg: top(bg, 12), border: top(border, 8), font: top(font, 6), size: top(size, 10), weight: top(weight, 5), radius: top(radius, 6), space: top(space, 10), tokens };
  })()`;
  H('dk-design', t => run(t, DESIGN));

  /* ---------- 성능 ---------- */
  const PERF = `new Promise(res => {
    let lcp = 0, cls = 0, lcpEl = '';
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) { lcp = e.startTime; lcpEl = e.element ? (e.element.localName + (e.element.id ? '#' + e.element.id : '')) : (e.url || '').split('/').pop().slice(0, 60); } }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
    setTimeout(() => {
      const nav = performance.getEntriesByType('navigation')[0] || {}, paint = {}; performance.getEntriesByType('paint').forEach(p => { paint[p.name] = p.startTime; });
      const kinds = {}, list = [];
      const kindOf = r => { const u = r.name.split('?')[0].toLowerCase(); if (/\\.(png|jpe?g|gif|webp|avif|svg|ico)$/.test(u) || r.initiatorType === 'img') return '그림'; if (/\\.(woff2?|ttf|otf)$/.test(u)) return '글꼴'; if (/\\.css$/.test(u) || r.initiatorType === 'css' || (r.initiatorType === 'link' && /css/.test(u))) return 'CSS'; if (/\\.m?js$/.test(u) || r.initiatorType === 'script') return '스크립트'; if (r.initiatorType === 'fetch' || r.initiatorType === 'xmlhttprequest') return '데이터'; if (/\\.(mp4|webm|mp3|m4a|m3u8)$/.test(u) || r.initiatorType === 'video' || r.initiatorType === 'audio') return '영상과 소리'; return '그 밖'; };
      for (const r of performance.getEntriesByType('resource')) { const k = kindOf(r), size = r.transferSize || r.encodedBodySize || 0; const o = kinds[k] = kinds[k] || { n: 0, size: 0 }; o.n++; o.size += size; list.push({ url: r.name.slice(0, 300), kind: k, size, ms: Math.round(r.duration) }); }
      res({ ttfb: Math.round(nav.responseStart || 0), fcp: Math.round(paint['first-contentful-paint'] || 0), lcp: Math.round(lcp), lcpEl, cls: Math.round(cls * 1000) / 1000, dcl: Math.round(nav.domContentLoadedEventEnd || 0), load: Math.round(nav.loadEventEnd || 0), docSize: nav.transferSize || 0,
        nodes: document.getElementsByTagName('*').length, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : 0, kinds,
        big: list.slice().sort((a, b) => b.size - a.size).slice(0, 8), slow: list.slice().sort((a, b) => b.ms - a.ms).slice(0, 8), total: list.reduce((a, r) => a + r.size, 0) + (nav.transferSize || 0), count: list.length + 1 });
    }, 350);
  })`;
  H('dk-perf', t => run(t, PERF));

  /* ---------- 네트워크 · 콘솔 기록 (크롬 디버거 연결) ---------- */
  function netStop(t) {
    if (!t.dk || !t.dk.net) return; t.dk.net = null;
    try { dbgFree(t, 'net'); } catch (e) {}
  }
  function netStart(t, T) {
    if (t.dk.net) return true;
    const wc = t.view.webContents, dbg = dbgUse(t, 'net');
    const N = { reqs: new Map(), logs: [], t0: Date.now() };
    const short = v => String(v == null ? '' : v).slice(0, 500);
    N.onMsg = (method, p) => {
      if (method === 'Network.requestWillBeSent') { if (N.reqs.size >= 600) N.reqs.delete(N.reqs.keys().next().value); N.reqs.set(p.requestId, { url: short(p.request.url), method: p.request.method, type: p.type || '', status: 0, size: 0, ms: 0, ts: p.timestamp, state: 'wait' }); }
      else if (method === 'Network.responseReceived') { const r = N.reqs.get(p.requestId); if (r) { r.status = p.response.status; r.type = p.type || r.type; r.mime = short(p.response.mimeType).slice(0, 60); r.cache = !!(p.response.fromDiskCache || p.response.fromPrefetchCache); } }
      else if (method === 'Network.loadingFinished') { const r = N.reqs.get(p.requestId); if (r) { r.size = p.encodedDataLength || 0; r.ms = Math.round((p.timestamp - r.ts) * 1000); r.state = 'done'; } }
      else if (method === 'Network.loadingFailed') { const r = N.reqs.get(p.requestId); if (r) { r.state = p.blockedReason || /BLOCKED_BY_CLIENT/.test(p.errorText || '') ? 'blocked' : p.canceled ? 'cancel' : 'fail'; r.err = short(p.errorText).slice(0, 80); r.ms = Math.round((p.timestamp - r.ts) * 1000); } }
      else if (method === 'Runtime.consoleAPICalled') { N.logs.push({ level: p.type === 'warning' ? 'warn' : p.type, text: (p.args || []).map(a => a.value !== undefined ? (typeof a.value === 'object' ? JSON.stringify(a.value) : String(a.value)) : (a.description || a.type)).join(' ').slice(0, 1000), ts: Date.now() }); }
      else if (method === 'Runtime.exceptionThrown') { const d = p.exceptionDetails || {}; N.logs.push({ level: 'error', text: short((d.exception && d.exception.description) || d.text), src: short(d.url).slice(0, 200) + (d.lineNumber != null ? ':' + (d.lineNumber + 1) : ''), ts: Date.now() }); }
      else if (method === 'Log.entryAdded') { const en = p.entry || {}; N.logs.push({ level: en.level === 'warning' ? 'warn' : en.level, text: short(en.text), src: short(en.url).slice(0, 200), ts: Date.now() }); }
      if (N.logs.length > 400) N.logs.splice(0, N.logs.length - 400);
    };
    for (const c of ['Network.enable', 'Runtime.enable', 'Log.enable']) dbg.sendCommand(c).catch(() => {});
    t.dk.net = N;
    // 검사 화면을 닫으면 기록도 멈춘다
    if (T.t && T.t.view) T.t.view.webContents.once('destroyed', () => netStop(t));
    return true;
  }
  H('dk-net', (t, T, act) => {
    if (act === 'start') netStart(t, T); else if (act === 'stop') netStop(t); else if (act === 'clear' && t.dk.net) { t.dk.net.reqs.clear(); t.dk.net.logs = []; }
    const N = t.dk.net; if (!N) return { on: false, reqs: [], logs: [] };
    return { on: true, reqs: [...N.reqs.values()].map(r => ({ url: r.url, method: r.method, type: r.type, status: r.status, size: r.size, ms: r.ms, state: r.state, err: r.err || '', cache: !!r.cache })), logs: N.logs.slice(-300) };
  });

  /* ---------- 요소 정보 (마우스를 올리면) · 격자 ---------- */
  const MEASURE_ON = `(() => {
    if (window.__fdMeasure) return true;
    const mk = () => document.createElement('div'), box = mk(), tip = mk(), mg = mk(), pd = mk();
    const base = 'position:fixed;pointer-events:none;z-index:2147483647;box-sizing:border-box;';
    box.style.cssText = base + 'outline:1.5px solid #5a5cf6;background:rgba(90,92,246,.10)';
    mg.style.cssText = base + 'background:rgba(246,178,107,.25)'; pd.style.cssText = base + 'outline:1px dashed rgba(52,168,83,.9)';
    tip.style.cssText = base + 'background:#16171c;color:#f2f3f7;font:12px/1.5 system-ui,"Malgun Gothic",sans-serif;padding:6px 9px;border-radius:5px;max-width:340px;white-space:pre-line;box-shadow:0 4px 18px rgba(0,0,0,.35)';
    const rgb = v => { const m = /^rgba?\\(([\\d.]+)[, ]+([\\d.]+)[, ]+([\\d.]+)(?:[,/ ]+([\\d.]+))?\\)/.exec(v || ''); return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null; };
    const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const bgOf = el => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c && c[3] > 0.5) return c; } return [255, 255, 255, 1]; };
    const set = (d, x, y, w, h) => { d.style.left = x + 'px'; d.style.top = y + 'px'; d.style.width = Math.max(0, w) + 'px'; d.style.height = Math.max(0, h) + 'px'; };
    const px = v => Math.round(parseFloat(v) || 0);
    const move = e => {
      const el = document.elementFromPoint(e.clientX, e.clientY); if (!el || el === box || el === tip) return;
      const r = el.getBoundingClientRect(), s = getComputedStyle(el), m = [px(s.marginTop), px(s.marginRight), px(s.marginBottom), px(s.marginLeft)], p = [px(s.paddingTop), px(s.paddingRight), px(s.paddingBottom), px(s.paddingLeft)];
      set(box, r.left, r.top, r.width, r.height); set(mg, r.left - m[3], r.top - m[0], r.width + m[1] + m[3], r.height + m[0] + m[2]); set(pd, r.left + p[3], r.top + p[0], r.width - p[1] - p[3], r.height - p[0] - p[2]);
      const fg = rgb(s.color), bg = bgOf(el); let line = '';
      if (fg) { const l1 = lum(fg), l2 = lum(bg), ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); line = '글자 ' + hex(fg) + '  배경 ' + hex(bg) + '  대비 ' + ratio.toFixed(1) + ' : 1'; }
      const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '';
      tip.textContent = el.localName + (el.id ? '#' + el.id : '') + cls + '\\n' + Math.round(r.width) + ' x ' + Math.round(r.height) + '   안쪽 여백 ' + p.join(' ') + '   바깥 여백 ' + m.join(' ') + '\\n' + s.fontFamily.split(',')[0].replace(/["']/g, '') + '  ' + px(s.fontSize) + 'px  굵기 ' + s.fontWeight + '  줄 ' + (s.lineHeight === 'normal' ? '기본' : px(s.lineHeight) + 'px') + (line ? '\\n' + line : '') + (px(s.borderTopLeftRadius) ? '\\n모서리 ' + px(s.borderTopLeftRadius) + 'px' : '');
      const tx = Math.min(innerWidth - 350, Math.max(6, e.clientX + 14)), ty = e.clientY + 18 + 110 > innerHeight ? e.clientY - 110 : e.clientY + 18; tip.style.left = tx + 'px'; tip.style.top = Math.max(6, ty) + 'px';
    };
    const root = document.documentElement; [mg, box, pd, tip].forEach(d => root.appendChild(d));
    document.addEventListener('mousemove', move, true);
    window.__fdMeasure = () => { document.removeEventListener('mousemove', move, true); [mg, box, pd, tip].forEach(d => d.remove()); window.__fdMeasure = null; };
    return true;
  })()`;
  H('dk-measure', async (t, T, on) => { await run(t, on ? MEASURE_ON : '(() => { if (window.__fdMeasure) window.__fdMeasure(); return false; })()'); t.dk.measure = !!on; return { measure: t.dk.measure }; });
  const GRIDS = {
    g8: 'html::after{content:"";position:fixed;inset:0;pointer-events:none;z-index:2147483646;background-image:linear-gradient(to right,rgba(90,92,246,.18) 1px,transparent 1px),linear-gradient(to bottom,rgba(90,92,246,.18) 1px,transparent 1px);background-size:8px 8px}',
    cols: 'html::after{content:"";position:fixed;top:0;bottom:0;left:50%;width:min(1200px,calc(100% - 32px));transform:translateX(-50%);pointer-events:none;z-index:2147483646;background-image:repeating-linear-gradient(to right,rgba(255,79,174,.13) 0,rgba(255,79,174,.13) calc((100% - 11 * 16px) / 12),transparent calc((100% - 11 * 16px) / 12),transparent calc((100% - 11 * 16px) / 12 + 16px))}',
    center: 'html::after{content:"";position:fixed;inset:0;pointer-events:none;z-index:2147483646;background-image:linear-gradient(to right,transparent calc(50% - .5px),rgba(255,59,123,.8) calc(50% - .5px),rgba(255,59,123,.8) calc(50% + .5px),transparent calc(50% + .5px)),linear-gradient(to bottom,transparent calc(50% - .5px),rgba(255,59,123,.8) calc(50% - .5px),rgba(255,59,123,.8) calc(50% + .5px),transparent calc(50% + .5px))}',
  };
  H('dk-grid', async (t, T, kind) => {
    const wc = t.view.webContents;
    if (t.dk.grid) { try { await wc.removeInsertedCSS(t.dk.grid.key); } catch (e) {} t.dk.grid = null; }
    if (GRIDS[kind]) t.dk.grid = { kind, key: await wc.insertCSS(GRIDS[kind], { cssOrigin: 'user' }) };
    return { grid: t.dk.grid ? t.dk.grid.kind : '' };
  });

  return { DEVICES };
};
