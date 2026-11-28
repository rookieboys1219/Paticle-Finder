// 웹 페이지 탭에 붙는 preload. 일반 웹사이트에는 아무것도 내주지 않고,
// Finder 안쪽 화면(finder://settings · history · bookmarks)에만 정해진 기능을 연다.
// 메인 프로세스도 요청을 보낸 화면이 finder:// 인지 한 번 더 확인한다.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
if (location.protocol === 'finder:') {
  const CH = ['state', 'set', 'pick-dl-dir', 'ad-on', 'ad-allow-remove', 'ad-refresh', 'clear-data', 'default-browser', 'check-update',
    'history', 'history-delete', 'history-clear', 'bookmarks', 'bookmark-save', 'bookmark-delete', 'bookmark-move', 'open',
    'newtab', 'nt-hide', 'go', 'perms', 'perm-set', 'perm-reset', 'passwords', 'pw-reveal', 'pw-delete', 'pw-never-remove', 'sync-state', 'sync-set', 'sync-now'];
  contextBridge.exposeInMainWorld('finderInt', {
    call: (ch, ...a) => CH.includes(ch) ? ipcRenderer.invoke('fi:' + ch, ...a) : Promise.reject(new Error('unknown')),
    onIcons: fn => { if (typeof fn === 'function') ipcRenderer.on('fi-ev:icons', () => fn()); },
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
  });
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
    box.innerHTML = '<div class="h"><svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/></svg>Paticle Finder 에 저장된 계정</div>' +
      list.map(a => `<button type="button" data-id="${esc(a.id)}"><span class="d">${esc((a.username || '?').charAt(0).toUpperCase())}</span><span><span class="n">${esc(a.username || '(아이디 없음)')}</span><br><span class="s">비밀번호 채우기</span></span></button>`).join('');
    const r = el.getBoundingClientRect();
    host.style.left = Math.max(4, Math.min(r.left, innerWidth - 370)) + 'px';
    host.style.top = (r.bottom + 4 + 240 > innerHeight ? Math.max(4, r.top - 4 - Math.min(240, 40 + list.length * 46)) : r.bottom + 4) + 'px';
    host.style.display = 'block';
  };
  document.addEventListener('focusin', async e => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || !visible(el)) return;
    let pw = isPw(el) ? el : null;
    if (!pw) { const scope = el.form || document; const p = [...scope.querySelectorAll('input[type=password]')].find(visible); if (!p || userField(p) !== el) return; pw = p; }
    if (accounts === null) { try { accounts = await ipcRenderer.invoke('pw:list'); } catch (x) { accounts = []; } }
    if (!accounts.length || document.activeElement !== el) return;
    target = el; show(el, accounts);
  }, true);
  document.addEventListener('focusout', () => setTimeout(() => { if (host && !host.matches(':focus-within')) close(); }, 150), true);
  addEventListener('scroll', close, true); addEventListener('resize', close);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); }, true);
}
