// Paticle fDevelop 0.7 Aurora 2: 디자인 토큰 · 움직임 · 홈 화면 여러 장 · 레이어 · 버전 비교 · 웹 아이디어스 공유
// fdevelop.js 다음에 불러온다. 편집 중인 스타일(D)은 FdevCore 로 고친다. 모든 값은 메인의 fdevClean 이 다시 검사한다.
'use strict';
(() => {
  const C = window.FdevCore, HOOK = window.FdevHook = window.FdevHook || {};
  if (!C) return;
  const $ = s => document.querySelector(s), esc = C.esc, toast = C.toast, call = C.call;
  const D = () => C.get();
  const clone = x => JSON.parse(JSON.stringify(x));
  const ic = d => `<svg viewBox="0 0 24 24">${d}</svg>`;
  const I = {
    up: ic('<path d="M6 15l6-6 6 6"/>'), down: ic('<path d="M6 9l6 6 6-6"/>'), x: ic('<path d="M6 6l12 12M18 6L6 18"/>'),
    lock: ic('<rect x="5" y="11" width="14" height="9" rx="1"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'), open: ic('<rect x="5" y="11" width="14" height="9" rx="1"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>'),
    eye: ic('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'), eyeoff: ic('<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  };

  /* ================= 홈 화면 여러 장 =================
     편집할 때는 고르는 장의 위젯 · 스티커를 d.home.widgets / stickers 자리에 바꿔 넣는다 (기존 편집 화면을 그대로 쓰려고).
     저장 · 미리보기 · JSON 으로 내보낼 때는 canon() 으로 원래 순서(첫 장이 home.widgets)로 되돌린다. */
  let PAGE = 0;
  const exch = (d, k) => { const h = d.home, p = (h.pages || [])[k - 1]; if (!p) return; const w = h.widgets, s = h.stickers || []; h.widgets = p.widgets || []; h.stickers = p.stickers || []; p.widgets = w; p.stickers = s; };
  HOOK.canon = d => { if (!PAGE || !d || !d.home) return d; const c = clone(d); exch(c, PAGE); return c; };
  HOOK.reset = () => { PAGE = 0; };
  HOOK.home0 = () => swapTo(0);
  function swapTo(i) {
    const d = D(); if (!d || i === PAGE) return;
    const tr = obj => { if (PAGE) exch(obj, PAGE); if (i) exch(obj, i); };
    tr(d);
    for (const st of C.stacks()) for (let k = 0; k < st.length; k++) { try { const o = JSON.parse(st[k]); if (o && o.home) { tr(o); st[k] = JSON.stringify(o); } } catch (e) {} }
    PAGE = i;
  }
  function pageBar() {
    const d = D(), n = 1 + ((d.home.pages || []).length);
    return `<div class="grp pr-pages" data-pr><h3>홈 화면 장 <small>${n} / 4</small></h3><p class="hint">새 탭에서 옆으로 넘겨 보는 홈 화면이에요. 배경과 모양은 모든 장이 같이 쓰고, 위젯과 스티커는 장마다 따로예요.</p>
      <div class="pr-row">${Array.from({ length: n }, (_, i) => `<button type="button" class="chip ${i === PAGE ? 'on' : ''}" data-prpage="${i}">${i + 1}장${i && (d.home.pages[i - 1] || {}).name ? ' · ' + esc(d.home.pages[i - 1].name) : ''}</button>`).join('')}
      ${n < 4 ? '<button type="button" class="btn sm" data-pradd>장 추가</button>' : ''}${PAGE ? '<button type="button" class="btn sm danger" data-prdel>이 장 지우기</button>' : ''}</div>
      ${PAGE ? `<label class="pr-name">이 장 이름<input class="win" data-prname maxlength="20" value="${esc((d.home.pages[PAGE - 1] || {}).name || '')}" placeholder="예: 공부"></label>` : ''}</div>`;
  }

  /* ================= 레이어 ================= */
  const WN = t => (C.WG[t] || [t])[0];
  const SN = k => k.k === 'shape' ? (C.STK_NAME[k.s] || '모양') + ' 스티커' : k.k === 'text' ? '글자 스티커: ' + k.t : '사진 스티커';
  function layers() {
    const h = D().home, ws = h.widgets || [], ss = h.stickers || [];
    const row = (kind, i, name, o, n) => `<li class="${o.hide ? 'hid' : ''}"><span class="ln">${esc(name)}</span><span class="grow"></span>
      <button type="button" class="ibtn" data-lmv="${kind}:${i}:-1" ${i === 0 ? 'disabled' : ''} title="${kind === 's' ? '뒤로' : '위로'}" aria-label="위로">${I.up}</button>
      <button type="button" class="ibtn" data-lmv="${kind}:${i}:1" ${i === n - 1 ? 'disabled' : ''} title="${kind === 's' ? '앞으로' : '아래로'}" aria-label="아래로">${I.down}</button>
      <button type="button" class="ibtn ${o.lock ? 'on' : ''}" data-llock="${kind}:${i}" title="${o.lock ? '잠금 풀기' : '잠그기 (끌어서 옮기지 않게)'}" aria-label="${o.lock ? '잠금 풀기' : '잠그기'}" aria-pressed="${!!o.lock}">${o.lock ? I.lock : I.open}</button>
      <button type="button" class="ibtn ${o.hide ? 'on' : ''}" data-lhide="${kind}:${i}" title="${o.hide ? '보이기' : '숨기기 (새 탭에 안 보이게)'}" aria-label="${o.hide ? '보이기' : '숨기기'}" aria-pressed="${!!o.hide}">${o.hide ? I.eyeoff : I.eye}</button></li>`;
    return `<div class="grp pr-layers" data-pr><h3>레이어 <small>${PAGE + 1}장</small></h3><p class="hint">위젯은 위에 있을수록 먼저 놓이고, 스티커는 아래에 있을수록 앞에 보여요. 잠그면 끌어서 옮기지 않고, 숨기면 새 탭에 보이지 않아요.</p>
      ${ws.length ? `<h4 class="pr-h4">위젯 ${ws.length}</h4><ul class="pr-list">${ws.map((w, i) => row('w', i, WN(w.type) + (w.type === 'note' && w.text ? ': ' + w.text.slice(0, 14) : ''), w, ws.length)).join('')}</ul>` : '<p class="hint">이 장에는 위젯이 없어요.</p>'}
      ${ss.length ? `<h4 class="pr-h4">스티커 ${ss.length}</h4><ul class="pr-list">${ss.map((k, i) => row('s', i, SN(k), k, ss.length)).join('')}</ul>` : ''}</div>`;
  }
  function decorateHome() {
    const box = $('#et-home'); if (!box || !D() || box.querySelector('[data-pr]')) return;
    box.insertAdjacentHTML('afterbegin', pageBar());
    box.insertAdjacentHTML('beforeend', layers());
  }
  const redrawHome = () => { C.drawHome(); C.drawPreview(); };
  $('#et-home').addEventListener('click', e => {
    const d = D(); if (!d) return;
    const pg = e.target.closest('[data-prpage]'); if (pg) { swapTo(+pg.dataset.prpage); redrawHome(); return; }
    if (e.target.closest('[data-pradd]')) { if ((d.home.pages || []).length >= 3) return; C.change(x => { x.home.pages = x.home.pages || []; x.home.pages.push({ name: '', widgets: [], stickers: [] }); }); swapTo(d.home.pages.length); redrawHome(); toast((PAGE + 1) + '장을 만들었어요. 아래에서 위젯을 넣어 보세요.'); return; }
    if (e.target.closest('[data-prdel]')) { if (!confirm((PAGE + 1) + '장을 지울까요? 이 장의 위젯과 스티커도 같이 지워져요.')) return; const k = PAGE; swapTo(0); C.change(x => { x.home.pages.splice(k - 1, 1); }); redrawHome(); return; }
    const mv = e.target.closest('[data-lmv]'); if (mv) { const [kind, i, dir] = mv.dataset.lmv.split(':'), a = +i, b = a + +dir; C.change(x => { const L = kind === 'w' ? x.home.widgets : x.home.stickers; if (b < 0 || b >= L.length) return; [L[a], L[b]] = [L[b], L[a]]; }); redrawHome(); return; }
    const lk = e.target.closest('[data-llock]'); if (lk) { const [kind, i] = lk.dataset.llock.split(':'); C.change(x => { const o = (kind === 'w' ? x.home.widgets : x.home.stickers)[+i]; if (o) o.lock = !o.lock; }); redrawHome(); return; }
    const hd = e.target.closest('[data-lhide]'); if (hd) { const [kind, i] = hd.dataset.lhide.split(':'); C.change(x => { const o = (kind === 'w' ? x.home.widgets : x.home.stickers)[+i]; if (o) o.hide = !o.hide; }); redrawHome(); }
  });
  $('#et-home').addEventListener('input', e => { if (!e.target.matches('[data-prname]')) return; const v = e.target.value.slice(0, 20); C.change(x => { const p = x.home.pages && x.home.pages[PAGE - 1]; if (p) p.name = v; }, true); });
  new MutationObserver(decorateHome).observe($('#et-home'), { childList: true });

  /* ================= 디자인 토큰 · 움직임 (테마 탭) ================= */
  const KEYS = ['strip', 'bar', 'tab', 'tabOn', 'field', 'ink', 'dim', 'line', 'accent', 'accent2'];
  const TOK_NAME = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,19}$/u;
  const tk = d => (d.tokens = d.tokens || { colors: [], space: 8, radius: 10 });
  const segP = (name, val, opts) => `<div class="seg" data-prseg="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${val === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  function tokenHtml() {
    const d = D(), t = tk(d), refs = d.theme.refs || {}, mo = d.theme.motion || { tab: 'none', widget: 'none', ms: 180 };
    return `<div class="grp pr-tokens" data-pr><h3>디자인 토큰 <small>${t.colors.length} / 24</small></h3><p class="hint">자주 쓰는 색에 이름을 붙여 두고, 테마 색을 그 이름에 연결해요. 토큰 색을 바꾸면 연결한 곳이 모두 같이 바뀌어요. CSS 변수로 복사해서 웹 개발에도 쓸 수 있어요.</p>
      <ul class="pr-tok">${t.colors.map((c, i) => `<li><input type="color" data-tkv="${i}" value="${esc(c.v)}" aria-label="${esc(c.n)} 색"><input class="win" data-tkn="${i}" maxlength="20" value="${esc(c.n)}" aria-label="토큰 이름"><code>${esc(c.v)}</code><button type="button" class="ibtn" data-tkdel="${i}" title="빼기" aria-label="${esc(c.n)} 빼기">${I.x}</button></li>`).join('') || '<li class="hint">아직 토큰이 없어요.</li>'}</ul>
      <div class="pr-row"><button type="button" class="btn sm" data-tkadd ${t.colors.length >= 24 ? 'disabled' : ''}>토큰 추가</button><button type="button" class="btn sm" data-tkfrom>지금 테마 색으로 만들기</button><button type="button" class="btn sm" data-tkcss>CSS 변수로 복사</button></div>
      <div class="pr-row pr-num"><label>기본 간격<input type="range" min="0" max="48" data-tknum="space" value="${t.space}"><b>${t.space}px</b></label><label>기본 둥글기<input type="range" min="0" max="24" data-tknum="radius" value="${t.radius}"><b>${t.radius}px</b></label></div>
      ${t.colors.length ? `<h4 class="pr-h4">테마 색 연결</h4><div class="pr-refs">${KEYS.map(k => `<label><span>${esc(C.COLOR_NAMES[k] || k)}</span><select data-tkref="${k}"><option value="">연결 안 함</option>${t.colors.map(c => `<option value="${esc(c.n)}" ${refs[k] === c.n ? 'selected' : ''}>${esc(c.n)}</option>`).join('')}</select></label>`).join('')}</div><p class="hint">연결한 색은 저장할 때 토큰 값으로 맞춰져요. 밝을 때 기본 색에 적용돼요.</p>` : ''}</div>
      <div class="grp pr-motion" data-pr><h3>움직임</h3><p class="hint">탭을 바꿀 때와 새 탭 위젯이 나타날 때의 움직임이에요. Windows 에서 애니메이션 줄이기를 켜면 움직이지 않아요.</p>
      <div class="pr-mrow"><span>탭 바꿀 때</span>${segP('mtab', mo.tab, [['none', '없음'], ['fade', '부드럽게'], ['lift', '떠오르게']])}</div>
      <div class="pr-mrow"><span>위젯 나타날 때</span>${segP('mwidget', mo.widget, [['none', '없음'], ['fade', '서서히'], ['slide', '아래에서']])}</div>
      <div class="pr-row pr-num"><label>빠르기<input type="range" min="0" max="800" step="20" data-mms value="${mo.ms}"><b>${mo.ms}ms</b></label></div></div>`;
  }
  function decorateTheme() { const box = $('#et-theme'); if (!box || !D() || box.querySelector('[data-pr]')) return; box.insertAdjacentHTML('beforeend', tokenHtml()); }
  const redrawTheme = () => { const box = $('#et-theme'); box.querySelectorAll('[data-pr]').forEach(x => x.remove()); decorateTheme(); C.drawPreview(); };
  const applyRefs = x => { const t = tk(x), r = x.theme.refs || {}; for (const k of Object.keys(r)) { const c = t.colors.find(z => z.n === r[k]); if (c) x.theme.colors[k] = c.v; else delete r[k]; } };
  const slug = n => '--' + String(n).trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '').toLowerCase();
  $('#et-theme').addEventListener('click', e => {
    const d = D(); if (!d) return;
    if (e.target.closest('[data-tkadd]')) { const t = tk(d); if (t.colors.length >= 24) return; let n = t.colors.length + 1; while (t.colors.some(c => c.n === '색 ' + n)) n++; C.change(x => { tk(x).colors.push({ n: '색 ' + n, v: '#5a5cf6' }); }); redrawTheme(); return; }
    if (e.target.closest('[data-tkfrom]')) { C.change(x => { const t = tk(x); x.theme.refs = x.theme.refs || {}; for (const k of KEYS) { const n = (C.COLOR_NAMES[k] || k).replace(/\s*\(.*\)$/, '').replace(/[^\p{L}\p{N} _-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 20) || k; if (t.colors.length >= 24) break; if (!t.colors.some(c => c.n === n)) t.colors.push({ n, v: C.col(k) }); x.theme.refs[k] = n; } applyRefs(x); }); redrawTheme(); toast('지금 테마 색으로 토큰을 만들고 연결했어요.'); return; }
    if (e.target.closest('[data-tkcss]')) {
      const t = tk(d), lines = [':root {'];
      t.colors.forEach(c => lines.push(`  ${slug(c.n) === '--' ? '--color' : slug(c.n)}: ${c.v};`));
      KEYS.forEach(k => lines.push(`  --fd-${k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}: ${C.col(k)};`));
      lines.push(`  --space: ${t.space}px;`, `  --radius: ${t.radius}px;`, '}');
      navigator.clipboard.writeText(lines.join('\n')).then(() => toast('CSS 변수를 복사했어요.'), () => toast('복사하지 못했어요.')); return;
    }
    const del = e.target.closest('[data-tkdel]'); if (del) { const i = +del.dataset.tkdel; C.change(x => { const n = tk(x).colors[i].n; tk(x).colors.splice(i, 1); const r = x.theme.refs || {}; Object.keys(r).forEach(k => { if (r[k] === n) delete r[k]; }); }); redrawTheme(); return; }
    const sg = e.target.closest('[data-prseg] [data-v]'); if (sg) { const name = sg.closest('[data-prseg]').dataset.prseg, v = sg.dataset.v; C.change(x => { x.theme.motion = x.theme.motion || { tab: 'none', widget: 'none', ms: 180 }; x.theme.motion[name === 'mtab' ? 'tab' : 'widget'] = v; }); redrawTheme(); }
  });
  $('#et-theme').addEventListener('input', e => {
    const el = e.target, d = D(); if (!d) return;
    if (el.matches('[data-tkv]')) { const i = +el.dataset.tkv; C.change(x => { tk(x).colors[i].v = el.value.toLowerCase(); applyRefs(x); }, true); const code = el.parentElement.querySelector('code'); if (code) code.textContent = el.value; C.drawPreview(); }
    else if (el.matches('[data-tknum]')) { const k = el.dataset.tknum; C.change(x => { tk(x)[k] = +el.value; }, true); el.nextElementSibling.textContent = el.value + 'px'; }
    else if (el.matches('[data-mms]')) { C.change(x => { x.theme.motion = x.theme.motion || { tab: 'none', widget: 'none', ms: 180 }; x.theme.motion.ms = +el.value; }, true); el.nextElementSibling.textContent = el.value + 'ms'; }
  });
  $('#et-theme').addEventListener('change', e => {
    const el = e.target, d = D(); if (!d) return;
    if (el.matches('[data-tkn]')) {
      const i = +el.dataset.tkn, v = el.value.trim().slice(0, 20), t = tk(d);
      if (!TOK_NAME.test(v) || t.colors.some((c, j) => j !== i && c.n === v)) { toast('토큰 이름은 글자나 숫자로 시작하고, 다른 토큰과 겹치지 않게 지어 주세요.'); el.value = t.colors[i].n; return; }
      C.change(x => { const old = tk(x).colors[i].n; tk(x).colors[i].n = v; const r = x.theme.refs || {}; Object.keys(r).forEach(k => { if (r[k] === old) r[k] = v; }); }); redrawTheme();
    } else if (el.matches('[data-tkref]')) { const k = el.dataset.tkref, v = el.value; C.change(x => { x.theme.refs = x.theme.refs || {}; if (v) x.theme.refs[k] = v; else delete x.theme.refs[k]; applyRefs(x); }); C.drawAll(); }
  });
  new MutationObserver(decorateTheme).observe($('#et-theme'), { childList: true });
  decorateHome(); decorateTheme();   // 편집 화면이 이 파일보다 먼저 그려졌을 때

  /* ================= 버전 비교 ================= */
  const SEC = { theme: '테마', toolbar: '단추 배치', home: '홈 화면', search: '검색', dev: '개발자', tokens: '디자인 토큰', name: '이름', author: '만든 사람' };
  const SUB = { colors: '색', refs: '토큰 연결', dark: '어두울 때', motion: '움직임', widgets: '위젯', stickers: '스티커', pages: '장', bg: '배경', look: '홈 모양', searchbox: '검색창', keywords: '검색 단축어', links: '링크 단추', hidden: '숨긴 단추', left: '왼쪽', right: '오른쪽', omni: '주소창 안', radius: '둥글기', tab: '탭 모양', font: '글꼴', mode: '밝기', space: '간격' };
  function flat(o, pre, out) {
    if (o && typeof o === 'object' && !(Array.isArray(o) && o.every(v => typeof v !== 'object'))) { for (const k of Object.keys(o)) { if (!pre && ['id', 'ts', 'fdev'].includes(k)) continue; flat(o[k], pre ? pre + '.' + k : k, out); } }
    else out[pre] = Array.isArray(o) ? o.join(', ') : o;
    return out;
  }
  const label = p => { const a = p.split('.'); return a.map((s, i) => i === 0 ? (SEC[s] || s) : /^\d+$/.test(s) ? (+s + 1) + '번' : ((a[i - 1] === 'colors' || a[i - 1] === 'refs') && C.COLOR_NAMES[s]) || SUB[s] || s).join(' > '); };
  const show = v => v === undefined ? '없음' : v === true ? '켜짐' : v === false ? '꺼짐' : v === '' ? '(비어 있음)' : String(v);
  function diff(a, b) {
    const A = flat(a, '', {}), B = flat(b, '', {}), keys = [...new Set([...Object.keys(A), ...Object.keys(B)])].sort();
    return keys.filter(k => A[k] !== B[k]).map(k => ({ k, a: A[k], b: B[k] }));
  }
  const sw = v => /^#[0-9a-f]{6}$/i.test(String(v)) ? `<i class="pr-sw" data-c="${esc(v)}"></i>` : '';
  function diffHtml(list, an, bn) {
    if (!list.length) return `<div class="pr-diff"><b>${esc(an)}</b> 와 <b>${esc(bn)}</b> 는 같아요.</div>`;
    return `<div class="pr-diff"><div class="hh"><b>${esc(an)} → ${esc(bn)}</b><small>바뀐 값 ${list.length}개</small></div><table><tr><th>칸</th><th>${esc(an)}</th><th>${esc(bn)}</th></tr>${list.slice(0, 200).map(x => `<tr><td>${esc(label(x.k))}</td><td>${sw(x.a)}${esc(show(x.a))}</td><td>${sw(x.b)}${esc(show(x.b))}</td></tr>`).join('')}</table>${list.length > 200 ? '<p class="hint">앞의 200개만 보여 줘요.</p>' : ''}</div>`;
  }
  let HL = [];
  const histP = $('#histp');
  function decorateHist() {
    if (histP.hidden || histP.querySelector('[data-pr]') || !histP.querySelector('ul')) return;
    call('fdev-hist', D() && D().id).then(list => {
      HL = list || [];
      histP.querySelectorAll('li').forEach((li, i) => { if (!HL[i]) return; li.insertAdjacentHTML('beforeend', `<label class="pr-pick" title="두 개를 골라 비교"><input type="checkbox" data-hpick="${i}">비교</label><button type="button" class="btn sm" data-hnow="${i}">지금과 비교</button>`); });
      histP.insertAdjacentHTML('beforeend', '<div class="pr-hbar" data-pr><button type="button" class="btn sm" data-htwo disabled>고른 두 개 비교</button><span class="hint">기록 두 개에 표시하거나, 하나를 지금 고치는 모습과 비교해요.</span></div><div id="prdiff"></div>');
    }).catch(() => {});
  }
  const when = ts => new Date(ts).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  histP.addEventListener('change', e => { if (!e.target.matches('[data-hpick]')) return; const on = [...histP.querySelectorAll('[data-hpick]:checked')]; if (on.length > 2) { e.target.checked = false; toast('두 개까지 고를 수 있어요.'); } const b = histP.querySelector('[data-htwo]'); if (b) b.disabled = histP.querySelectorAll('[data-hpick]:checked').length !== 2; });
  histP.addEventListener('click', e => {
    const now = e.target.closest('[data-hnow]'), two = e.target.closest('[data-htwo]'), out = $('#prdiff'); if (!out) return;
    if (now) { const v = HL[+now.dataset.hnow]; if (!v) return; out.innerHTML = diffHtml(diff(v.pack, HOOK.canon(D())), when(v.ts) + ' 저장', '지금'); C.paintSwatches(); }
    else if (two) { const ids = [...histP.querySelectorAll('[data-hpick]:checked')].map(x => +x.dataset.hpick).sort((a, b) => b - a); const a = HL[ids[0]], b = HL[ids[1]]; if (!a || !b) return; out.innerHTML = diffHtml(diff(a.pack, b.pack), when(a.ts) + ' 저장', when(b.ts) + ' 저장'); C.paintSwatches(); }
  });
  new MutationObserver(decorateHist).observe(histP, { childList: true, attributes: true, attributeFilter: ['hidden'] });

  /* ================= 웹 아이디어스 공유 ================= */
  async function openStyles(hash) {
    const url = await call('fdev-share-url').catch(() => ''); if (!url) { toast('웹 아이디어스 주소를 찾지 못했어요.'); return; }
    await call('open', url + (hash ? '#' + hash : ''), true); toast('Finder 탭에서 웹 아이디어스 스타일 화면을 열었어요.');
  }
  const bBrowse = $('#btnstyles'), bShare = $('#btnshare');
  if (bBrowse) bBrowse.addEventListener('click', () => openStyles(''));
  if (bShare) bShare.addEventListener('click', () => {
    const d = D(); if (!d || !d.id) { toast('먼저 저장한 스타일만 올릴 수 있어요.'); return; }
    if (C.isDirty()) { toast('고친 것을 먼저 저장해 주세요.'); return; }
    openStyles('upload=' + d.id);
  });
})();
