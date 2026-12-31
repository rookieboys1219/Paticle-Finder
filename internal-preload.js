// 웹 페이지 탭에 붙는 preload. 일반 웹사이트에는 아무것도 내주지 않고,
// Finder 안쪽 화면(finder://settings · history · bookmarks)에만 정해진 기능을 연다.
// 메인 프로세스도 요청을 보낸 화면이 finder:// 인지 한 번 더 확인한다.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
if (location.protocol === 'finder:') {
  const CH = ['ext-list', 'ext-install', 'ext-toggle', 'ext-remove', 'safe-state', 'safe-on', 'safe-act', 'plus-live', 'plus-sync-log', 'plus-err-send', 'plus-inbox', 'plus-inbox-open', 'plus-inbox-del', 'plus-cont', 'plus-cont-open', 'plus-cont-hide', 'plus-off-list', 'plus-off-open', 'plus-off-all', 'plus-ai', 'plus-ai-del', 'plus-ai-copy', 'conv-state', 'conv-set', 'conv-open', 'errlog', 'sync-what', 'sync-device', 'remote-tabs', 'fdev-share-url', 'bst-tags-set', 'bst-lib-search', 'bst-open', 'bst-pw-gen', 'bst-pw-breach', 'bst-macros', 'bst-macro', 'bst-state', 'bst-set', 'clips', 'clip-del', 'clip-open', 'clip-copy', 'clip-send', 'fdev-focus', 'nt-todo', 'nt-todo-set', 'fdev-local-count', 'fdev-local-preview', 'fdev-local-pick', 'fdev-local-export', 'fdev-local-import', 'fdev-local', 'fdev-local-set', 'fdev-hist', 'fdev-space', 'fdev-check', 'fdev-home', 'fdev-bg-pick', 'fdev-open', 'fdev-state', 'fdev-save', 'fdev-activate', 'fdev-del', 'fdev-preview', 'fdev-export', 'fdev-import', 'lib-readlist', 'lib-hl', 'lib-hl-del', 'lib-dl', 'lib-dl-act', 'tr-state', 'tr-model-get', 'tr-model-del', 'tr-never-del', 'tr-auto', 'tg-role', 'tg-join', 'tg-leave', 'tg-signal', 'tg-input', 'tg-files', 'tg-peer-down', 'b3-state', 'space-add', 'space-set', 'space-del', 'space-open', 'focus-set', 'focus-start', 'focus-stop', 'dark-set', 'dark-site', 'wp-del', 'wp-add', 'app-open', 'app-remove', 'app-rename', 'cap-get', 'cap-save', 'cap-copy', 'state', 'set', 'pick-dl-dir', 'ad-on', 'ad-allow-remove', 'ad-refresh', 'clear-data', 'default-browser', 'check-update',
    'history', 'history-delete', 'history-clear', 'bookmarks', 'bookmark-save', 'bookmark-delete', 'bookmark-move', 'open',
    'newtab', 'nt-hide', 'go', 'perms', 'perm-set', 'perm-reset', 'passwords', 'secret-state', 'secret-pw', 'pw-reveal', 'pw-delete', 'pw-never-remove', 'sync-state', 'sync-set', 'sync-now', 'theme', 'drawer', 'drawer-open', 'drawer-remove', 'drawer-clear', 'privacy', 'privacy-reset', 'nt-state', 'nt-set', 'nt-pick-bg', 'nt-pin-add', 'nt-pin-remove', 'nt-city', 'nt-weather', 'tasks', 'task-act', 'tools', 'watch-set', 'watch-del', 'watch-now', 'macro-run', 'macro-set', 'macro-del', 'session-open', 'session-del', 'session-save', 'readlist', 'rl-open', 'rl-mark', 'rl-remove',
    'dk-target', 'dk-device', 'dk-a11y', 'dk-flash', 'dk-design', 'dk-perf', 'dk-net', 'dk-measure', 'dk-grid'];
  contextBridge.exposeInMainWorld('finderInt', {
    call: (ch, ...a) => CH.includes(ch) ? ipcRenderer.invoke('fi:' + ch, ...a) : Promise.reject(new Error('unknown')),
    // 함께 보기 화면(finder://together)만 받는 신호 · 화면 조각
    onTg: fn => { if (typeof fn === 'function' && location.host === 'together') ipcRenderer.on('fi-ev:tg', (_e, m) => fn(m)); },
    onTgFrame: fn => { if (typeof fn === 'function' && location.host === 'together') ipcRenderer.on('fi-ev:tgframe', (_e, b) => fn(b)); },
    onIcons: fn => { if (typeof fn === 'function') ipcRenderer.on('fi-ev:icons', () => fn()); },
    onFdevHome: fn => { if (typeof fn === 'function' && location.host === 'newtab') ipcRenderer.on('fi-ev:fdev-home', (_e, d) => fn(d)); },
    onFdevLocal: fn => { if (typeof fn === 'function' && location.host === 'fdevelop') ipcRenderer.on('fi-ev:fdev-local', (_e, d) => fn(d)); },
    onFdevFocus: fn => { if (typeof fn === 'function' && location.host === 'fdevelop') ipcRenderer.on('fi-ev:fdev-focus', () => fn()); },
    onTodo: fn => { if (typeof fn === 'function' && location.host === 'newtab') ipcRenderer.on('fi-ev:todo', () => fn()); },
    onTheme: fn => { if (typeof fn === 'function') ipcRenderer.on('fi-ev:theme', (_e, d) => fn(d)); },
  });
}

/* Save Computer: 사이트가 복사 내용을 몰래 바꾸는지 메인이 본다. 고른 글은 견주기만 하고 저장하지 않는다 */
if (/^https?:$/.test(location.protocol)) window.addEventListener('copy', () => { let s = ''; try { s = String(getSelection()); } catch (e) {} ipcRenderer.send('sc:copy', s.slice(0, 20000)); }, true);

/* ---------------- 스마트 컨버전 호스트 (Finder 가 숨겨 띄운 paticle.com/convert.html?host=pc 에서만) ----------------
 * 메인 프로세스가 '이 화면이 바로 그 숨은 화면인지' 대답해 줘야 열린다. 일반 탭에서 같은 주소를 열어도 아무것도 나오지 않는다. */
if (location.origin === 'https://paticle.com' && location.pathname === '/convert.html' && /[?&]host=pc\b/.test(location.search) && window === window.top && ipcRenderer.sendSync('cv:am-host') === true) {
  const st = () => ipcRenderer.sendSync('cv:state') || {};
  contextBridge.exposeInMainWorld('finderConv', {
    deviceId: () => st().id || '',
    deviceName: () => st().name || '내 PC',
    enabled: () => !!st().on,
    ctrlAllowed: () => !!st().ctrl,
    approve: req => ipcRenderer.invoke('cv:approve', req),
    sources: () => ipcRenderer.invoke('cv:sources'),
    pick: id => ipcRenderer.invoke('cv:pick', String(id || '')),
    saveFile: (name, bytes) => ipcRenderer.invoke('cv:save', String(name || ''), bytes),
    input: m => ipcRenderer.send('cv:input', m),
    status: s => ipcRenderer.send('cv:status', { on: !!(s && s.on) }),
    net: s => ipcRenderer.send('cv:net', String(s || '')),
  });
}

/* ---------------- Paticle 계정 동기화 다리 (https://paticle.com 맨 바깥 화면에서만) ----------------
 * Paticle 웹이 자기 로그인으로 서버와 주고받고, Finder 는 합친 결과만 돌려준다. 토큰은 Finder 로 넘어오지 않는다.
 * 메인 프로세스도 요청한 화면이 paticle.com 인지 다시 확인하고, 설정에서 동기화를 켠 경우에만 응답한다. */
if (location.origin === 'https://paticle.com' && window === window.top) {
  const runs = [];
  ipcRenderer.on('fs:run', () => runs.forEach(f => { try { f(); } catch (e) {} }));
  contextBridge.exposeInMainWorld('PaticleFinderSync', {
    state: () => ipcRenderer.invoke('fs:state'),
    merge: (remote, info) => ipcRenderer.invoke('fs:merge', remote == null ? null : JSON.parse(JSON.stringify(remote)), { email: String(info && info.email || '') }),
    report: r => ipcRenderer.send('fs:report', { ok: !!(r && r.ok), reason: String(r && r.reason || ''), msg: String(r && r.msg || '').slice(0, 200) }),
    onRun: fn => { if (typeof fn === 'function' && runs.length < 4) runs.push(fn); },
    // Finder 가 부탁하는 작업 (보내기 · 알림 센터). 이 화면의 로그인으로 처리하고 결과만 돌려준다
    onJob: fn => { if (typeof fn !== 'function' || jobFn) return; jobFn = fn; ipcRenderer.send('fs:ready'); },
    jobDone: (id, r) => ipcRenderer.send('fs:job-done', +id, r == null ? { ok: false } : JSON.parse(JSON.stringify(r))),
    // 함께 보기 신호 (Realtime 에서 받은 것을 Finder 로)
    // fDevelop: 검색 결과 화면 꾸미기 값 (Finder 에서 고른 스타일, 값만 온다)
    fdevSearch: () => ipcRenderer.invoke('fs:fdev-search'),
    onFdevSearch: fn => { if (typeof fn === 'function') ipcRenderer.on('fs:fdev-search', (_e, d) => fn(d)); },
    tgEvent: (id, m) => { try { ipcRenderer.send('fs:tg-event', String(id), JSON.parse(JSON.stringify(m || {}))); } catch (e) {} },
  });
  let jobFn = null;
  ipcRenderer.on('fs:job', (_e, id, type, payload) => { if (jobFn) { try { jobFn(id, type, payload); } catch (e) { ipcRenderer.send('fs:job-done', id, { ok: false, msg: String(e && e.message || e) }); } } else ipcRenderer.send('fs:job-done', id, { ok: false, msg: 'not ready' }); });
}

/* ---------------- 비밀번호 저장 · 자동 입력 (https 웹 페이지의 맨 바깥 화면에서만) ----------------
 * 페이지 스크립트와 분리된 곳(격리된 세계)에서 돌아간다. 페이지에는 아무 함수도 내주지 않는다.
 * - 로그인할 때 입력한 아이디·비밀번호를 Finder 에 알려 저장할지 묻게 한다.
 * - 저장된 사이트에서 아이디/비밀번호 칸을 누르면 아이디 목록을 보여 주고, 사용자가 직접 고르면 채운다. */
if ((location.protocol === 'https:' || /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(location.href)) && window === window.top) {
  const isPw = el => el && el.tagName === 'INPUT' && el.type === 'password';
  const visible = el => { try { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; } catch (e) { return false; } };
  const userField = (pw) => {
    const scope = pw.form || document;
    const inputs = [...scope.querySelectorAll('input')].filter(i => visible(i) && /^(text|email|tel|)$/.test(i.type) && !/search|captcha|otp|code/i.test((i.name || '') + (i.id || '') + (i.autocomplete || '')));
    const before = inputs.filter(i => i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING);
    return before.pop() || inputs[0] || null;
  };
  let lastSent = '';
  const capture = (root) => {
    const pws = [...(root || document).querySelectorAll('input[type=password]')].filter(p => p.value && visible(p));
    if (!pws.length) return;
    const pw = pws[0];
    if (pws.length > 1 && pws[1].value === pws[0].value && pws[0].value) { /* 가입·변경 화면: 새 비밀번호 */ }
    const u = userField(pw);
    const key = (u ? u.value : '') + '\n' + pw.value;
    if (key === lastSent) return;
    lastSent = key;
    ipcRenderer.send('pw:captured', { username: u ? u.value.trim() : '', password: pw.value });
  };
  document.addEventListener('submit', e => capture(e.target), true);
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.isTrusted && isPw(e.target)) capture(e.target.form || document); }, true);
  document.addEventListener('click', e => {
    if (!e.isTrusted) return;
    const b = e.target.closest && e.target.closest('button, input[type=submit], [role=button]');
    if (b) setTimeout(() => capture(b.form || b.closest('form') || document), 0);
  }, true);

  // 자동 입력 목록 (닫힌 shadow DOM 이라 페이지가 들여다볼 수 없다)
  let host = null, box = null, target = null, accounts = null;
  // 가입·비밀번호 바꾸기 화면인지 (새 비밀번호를 만들 자리인지)
  const isNewPw = pw => {
    if (!pw) return false;
    if (/new-password/i.test(pw.autocomplete || '')) return true;
    const scope = pw.form || document;
    if ([...scope.querySelectorAll('input[type=password]')].filter(visible).length >= 2) return true;
    const hint = [pw.name, pw.id, pw.placeholder, pw.getAttribute('aria-label'), location.pathname, (pw.form && pw.form.textContent || '').slice(0, 400)].join(' ');
    return /가입|회원\s*등록|sign.?up|register|join|create.?account|비밀번호\s*(확인|재입력|변경)|new.?pass|confirm/i.test(hint);
  };
  // 안전한 비밀번호: 이 기기에서 암호 난수로 만든다 (헷갈리는 글자 l·I·O·0 은 뺌)
  const genPw = () => {
    const sets = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#$%^&*-_'];
    const all = sets.join(''), n = 16, r = new Uint32Array(n * 2); crypto.getRandomValues(r);
    const out = sets.map((s, i) => s[r[i] % s.length]);
    for (let i = out.length; i < n; i++) out.push(all[r[i] % all.length]);
    for (let i = out.length - 1; i > 0; i--) { const j = r[n + i] % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return out.join('');
  };
  const close = () => { if (host) host.style.display = 'none'; };
  const fill = (el, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const show = (el, list) => {
    if (!host) {
      host = document.createElement('div');
      host.style.cssText = 'position:fixed;z-index:2147483647;display:none;';
      const sr = host.attachShadow({ mode: 'closed' });
      sr.innerHTML = '<style>.b{font:13px "Segoe UI","Malgun Gothic",sans-serif;background:#fff;color:#202124;border:1px solid #dadce0;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.18);padding:6px 0;min-width:240px;max-width:360px}.h{padding:6px 14px 4px;font-size:11.5px;color:#5f6368;display:flex;align-items:center;gap:6px}.h svg{width:13px;height:13px;fill:none;stroke:#5a5cf6;stroke-width:2.2}button{display:flex;align-items:center;gap:10px;width:100%;border:0;background:none;padding:9px 14px;font:inherit;color:inherit;text-align:left;cursor:pointer}button:hover,button:focus{background:#f1f3f8;outline:none}.d{width:26px;height:26px;border-radius:50%;background:linear-gradient(135deg,#5b57f8,#ff4fae);color:#fff;display:grid;place-items:center;font-weight:700;font-size:12px;flex:none}.n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.s{font-size:11.5px;color:#80868b}</style><div class="b"></div>';
      box = sr.querySelector('.b');
      box.addEventListener('mousedown', e => e.preventDefault());
      box.addEventListener('click', async e => {
        const b = e.target.closest('button'); if (!b || !e.isTrusted) return;
        if (b.dataset.gen) {   // 새 비밀번호 칸(확인 칸 포함)에 같은 비밀번호를 채운다. 가입을 누르면 저장할지 물어본다
          const v = genPw(), scope = (target && target.form) || document;
          [...scope.querySelectorAll('input[type=password]')].filter(visible).filter(p => !p.value || p === target || isNewPw(p)).forEach(p => fill(p, v));
          close(); return;
        }
        const r = await ipcRenderer.invoke('pw:get', b.dataset.id); close();
        if (!r || !target) return;
        const form = target.form || document;
        const pw = isPw(target) ? target : [...form.querySelectorAll('input[type=password]')].find(visible);
        const u = pw ? userField(pw) : (isPw(target) ? null : target);
        if (u && r.username) fill(u, r.username);
        if (pw && r.password) fill(pw, r.password);
      });
      (document.body || document.documentElement).appendChild(host);
    }
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const gen = isPw(el) && isNewPw(el);
    box.innerHTML = (gen ? '<div class="h"><svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>Paticle Finder</div><button type="button" data-gen="1"><span class="d">*</span><span><span class="n">안전한 비밀번호 만들기</span><br><span class="s">16자 · 대소문자·숫자·기호 섞어서 채우고 저장할 수 있어요</span></span></button>' : '') +
      (list.length ? '<div class="h"><svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/></svg>Paticle Finder 에 저장된 계정</div>' : '') +
      list.map(a => `<button type="button" data-id="${esc(a.id)}"><span class="d">${esc((a.username || '?').charAt(0).toUpperCase())}</span><span><span class="n">${esc(a.username || '(아이디 없음)')}</span><br><span class="s">비밀번호 채우기</span></span></button>`).join('');
    const r = el.getBoundingClientRect();
    host.style.left = Math.max(4, Math.min(r.left, innerWidth - 370)) + 'px';
    host.style.top = (r.bottom + 4 + 240 > innerHeight ? Math.max(4, r.top - 4 - Math.min(240, 40 + (list.length + (gen ? 1 : 0)) * 46)) : r.bottom + 4) + 'px';
    host.style.display = 'block';
  };
  document.addEventListener('focusin', async e => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || !visible(el)) return;
    let pw = isPw(el) ? el : null;
    if (!pw) { const scope = el.form || document; const p = [...scope.querySelectorAll('input[type=password]')].find(visible); if (!p || userField(p) !== el) return; pw = p; }
    if (accounts === null) { try { accounts = await ipcRenderer.invoke('pw:list'); } catch (x) { accounts = []; } }
    if (document.activeElement !== el) return;
    if (!accounts.length && !(isPw(el) && isNewPw(el))) return;
    target = el; show(el, isPw(el) && isNewPw(el) ? [] : accounts);
  }, true);
  document.addEventListener('focusout', () => setTimeout(() => { if (host && !host.matches(':focus-within')) close(); }, 150), true);
  addEventListener('scroll', close, true); addEventListener('resize', close);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); }, true);
}

/* ---------------- 마우스 제스처 (웹 페이지 맨 바깥 화면) ----------------
 * 오른쪽 단추를 누른 채 그은 방향만 Finder 에 알린다. 페이지에는 아무것도 내주지 않는다. */
if (/^https?:$/.test(location.protocol) && window === window.top) {
  let on = null, pts = null, gestured = 0;
  const dirOf = (dx, dy) => Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U');
  document.addEventListener('mousedown', e => {
    if (e.button !== 2) { pts = null; return; }
    if (on === null) { on = false; ipcRenderer.invoke('gs:on').then(v => { on = !!v; }).catch(() => {}); }
    pts = { x: e.clientX, y: e.clientY, seq: '', lx: e.clientX, ly: e.clientY };
  }, true);
  document.addEventListener('mousemove', e => {
    if (!pts || !(e.buttons & 2)) return;
    const dx = e.clientX - pts.lx, dy = e.clientY - pts.ly;
    if (Math.hypot(dx, dy) < 28) return;
    const d = dirOf(dx, dy);
    if (pts.seq.slice(-1) !== d && pts.seq.length < 4) pts.seq += d;
    pts.lx = e.clientX; pts.ly = e.clientY;
  }, true);
  document.addEventListener('mouseup', e => {
    if (e.button !== 2 || !pts) return;
    const seq = pts.seq; pts = null;
    if (seq && on !== false) { gestured = Date.now(); ipcRenderer.send('gs:do', seq); }
  }, true);
  document.addEventListener('contextmenu', e => { if (Date.now() - gestured < 600) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}

/* ---------------- 동작 기록 (매크로, 웹 페이지 맨 바깥 화면) ----------------
 * Finder 가 '기록 중' 이라고 알려 준 탭에서만, 클릭·글자 입력·Enter 를 어느 칸인지(선택자)와 함께 알린다.
 * 비밀번호 칸 · 숨은 칸 · 파일 칸의 값은 절대 보내지 않는다. */
if (/^https?:$/.test(location.protocol) && window === window.top) {
  let rec = false;
  ipcRenderer.on('mc:rec', (_e, on) => { rec = !!on; });
  ipcRenderer.invoke('mc:state').then(v => { rec = !!v; }).catch(() => {});
  const sel = el => {
    if (!el || el.nodeType !== 1) return '';
    if (el.id && /^[A-Za-z][\w-]{0,60}$/.test(el.id) && document.querySelectorAll('#' + el.id).length === 1) return '#' + el.id;
    const parts = []; let n = el;
    while (n && n.nodeType === 1 && n !== document.documentElement) {
      if (n.id && /^[A-Za-z][\w-]{0,60}$/.test(n.id) && document.querySelectorAll('#' + n.id).length === 1) { parts.unshift('#' + n.id); break; }
      let i = 1, s = n; while ((s = s.previousElementSibling)) if (s.tagName === n.tagName) i++;
      parts.unshift(n.tagName.toLowerCase() + ':nth-of-type(' + i + ')'); n = n.parentElement;
    }
    return parts.join(' > ');
  };
  const secret = el => el && el.tagName === 'INPUT' && /^(password|hidden|file)$/i.test(el.type || '');
  const textish = el => (el.tagName === 'INPUT' && /^(text|email|search|tel|url|number|)$/i.test(el.type || '')) || el.tagName === 'TEXTAREA';
  const target = e => { const p = e.composedPath ? e.composedPath()[0] : e.target; return p && p.nodeType === 1 ? p : e.target; };
  document.addEventListener('click', e => {
    if (!rec || !e.isTrusted) return;
    let el = target(e); if (!el || el.nodeType !== 1) return;
    const c = el.closest && el.closest('a,button,input,select,label,[role=button],[role=link],[role=tab],[role=menuitem],[onclick]'); if (c) el = c;
    if (secret(el) || textish(el) || el.tagName === 'SELECT') return;   // 글자 칸은 입력으로 기록
    if (el.tagName === 'INPUT' && /^(checkbox|radio)$/i.test(el.type)) return;   // 체크는 change 에서
    ipcRenderer.send('mc:step', { t: 'click', sel: sel(el), text: (el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40) });
  }, true);
  document.addEventListener('change', e => {
    if (!rec || !e.isTrusted) return;
    const el = target(e); if (!el || secret(el)) return;
    if (el.tagName === 'INPUT' && /^(checkbox|radio)$/i.test(el.type)) ipcRenderer.send('mc:step', { t: 'check', sel: sel(el), v: !!el.checked });
    else if (el.tagName === 'SELECT') ipcRenderer.send('mc:step', { t: 'select', sel: sel(el), v: el.value });
  }, true);
  document.addEventListener('input', e => {
    if (!rec || !e.isTrusted) return;
    const el = target(e); if (!el || secret(el)) return;
    if (textish(el)) ipcRenderer.send('mc:step', { t: 'input', sel: sel(el), v: el.value });
    else if (el.isContentEditable) ipcRenderer.send('mc:step', { t: 'input', sel: sel(el), v: (el.innerText || '').slice(0, 2000) });
  }, true);
  document.addEventListener('keydown', e => {
    if (!rec || !e.isTrusted || e.key !== 'Enter' || e.isComposing) return;
    const el = target(e); if (!el || secret(el)) return;
    if (el.tagName === 'INPUT' || el.isContentEditable) ipcRenderer.send('mc:step', { t: 'enter', sel: sel(el) });
  }, true);
}

/* ---------------- 하이라이트 (형광펜) 다시 칠하기 ----------------
 * 저장된 글자와 앞뒤 글자로 페이지에서 위치를 찾아, 브라우저의 하이라이트 기능(CSS Highlight)으로만 칠한다. 페이지 글은 바꾸지 않는다. */
if (/^https?:$/.test(location.protocol) && window === window.top) {
  let marks = [], byId = new Map();
  const textMap = () => {
    const w = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement && /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(n.parentElement.tagName)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    let s = '', map = [], ws = true, n;
    while ((n = w.nextNode())) { const v = n.nodeValue; for (let i = 0; i < v.length; i++) { const c = v[i]; if (/\s/.test(c)) { if (ws) continue; ws = true; s += ' '; map.push([n, i]); } else { ws = false; s += c; map.push([n, i]); } } }
    return { s, map };
  };
  const paint = list => {
    marks = Array.isArray(list) ? list : marks;
    if (!window.CSS || !CSS.highlights || typeof Highlight === 'undefined') return;
    ['yellow', 'green', 'pink', 'blue'].forEach(c => CSS.highlights.delete('finder-hl-' + c));
    if (!marks.length) return;
    const { s, map } = textMap(); const groups = {}; byId = new Map();
    for (const h of marks) {
      const q = String(h.quote || '').replace(/\s+/g, ' ').trim(); if (!q) continue;
      let at = -1, from = 0, best = -1;
      while ((at = s.indexOf(q, from)) >= 0) { const preOk = !h.pre || s.slice(Math.max(0, at - 12), at).trim() === String(h.pre).slice(-12).trim() || s.slice(0, at).endsWith(String(h.pre).slice(-6)); if (preOk) { best = at; break; } if (best < 0) best = at; from = at + 1; }
      if (best < 0) continue;
      const a = map[best], b = map[best + q.length - 1]; if (!a || !b) continue;
      try { const r = document.createRange(); r.setStart(a[0], a[1]); r.setEnd(b[0], b[1] + 1); (groups[h.color] = groups[h.color] || []).push(r); byId.set(h.id, r); } catch (e) {}
    }
    for (const [c, rs] of Object.entries(groups)) CSS.highlights.set('finder-hl-' + c, new Highlight(...rs));
  };
  ipcRenderer.on('hl:set', (_e, list) => paint(list));
  ipcRenderer.on('hl:go', (_e, id) => {
    const r = byId.get(id); if (!r) return;
    const el = r.startContainer.parentElement; if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    try { CSS.highlights.set('finder-hl-flash', new Highlight(r)); setTimeout(() => CSS.highlights.delete('finder-hl-flash'), 1400); } catch (e) {}
  });
  const load = () => ipcRenderer.invoke('hl:list').then(l => { if (l && l.length) paint(l); }).catch(() => {});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load); else load();
  let rt = 0; const mo = new MutationObserver(() => { if (!marks.length) return; clearTimeout(rt); rt = setTimeout(() => paint(), 800); });   // 늦게 그려지는 글도 다시 찾아 칠한다
  addEventListener('load', () => { try { mo.observe(document.body, { childList: true, subtree: true }); setTimeout(() => mo.disconnect(), 15000); } catch (e) {} });
}

/* ---------------- 웹 아이디어스 fDevelop 스타일 (0.7, paticle.com/styles.html 맨 바깥 화면에서만) ----------------
 * 메인 프로세스가 주소를 다시 확인하고, 꺼내거나 넣을 때마다 사용자에게 묻는다. 값만 오간다. */
if (window === window.top && (location.origin === 'https://paticle.com' || /^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin)) && /^\/styles(\.html)?$/.test(location.pathname)) {
  const plainS = x => (x == null ? null : JSON.parse(JSON.stringify(x)));
  contextBridge.exposeInMainWorld('PaticleFinderStyles', {
    list: () => ipcRenderer.invoke('fst:list'),
    get: id => ipcRenderer.invoke('fst:get', String(id || '')),
    install: (pack, meta) => ipcRenderer.invoke('fst:install', plainS(pack), { author: String((meta && meta.author) || '').slice(0, 40) }),
  });
}
/* 리노드 '화면 제어하기' 칸: 번호, 주소, 자리만 넘긴다. 메인이 부른 화면과 주소를 다시 확인한다. */
if (window === window.top && (location.origin === 'https://paticle.com' || /^http:\/\/127\.0\.0\.1:\d+$/.test(location.origin)) && /^\/(?:apps\/aiser(?:-tools)?\/?|)$/.test(location.pathname)) {
  contextBridge.exposeInMainWorld('PaticleFinderLive', {
    show: (id, url, r) => ipcRenderer.invoke('lvd:show', String(id), String(url), { x: +(r && r.x), y: +(r && r.y), width: +(r && r.width), height: +(r && r.height) }),
    peek: (id, url, r) => ipcRenderer.invoke('lvd:show', String(id), String(url), { x: +(r && r.x), y: +(r && r.y), width: +(r && r.width), height: +(r && r.height), full: +(r && r.full) }, true),
    open: (id, url) => ipcRenderer.invoke('lvd:open', String(id), String(url)),
    act: (id, what) => ipcRenderer.invoke('lvd:act', String(id), String(what)),
    hide: all => ipcRenderer.invoke('lvd:hide', all === true),
  });
}
