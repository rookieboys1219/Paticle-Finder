// Paticle fDevelop: 코드 없이 Finder 를 꾸미는 창 (in User, my Browser)
// 여기서 만든 값은 메인 프로세스가 칸마다 다시 검사한 뒤에만 Finder 에 적용된다.
'use strict';
(() => {
  const API = window.finderInt;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let toastT = 0;
  const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); };
  if (!API) { document.body.textContent = '이 화면은 Paticle Finder 안에서만 열 수 있어요.'; return; }
  const call = (ch, ...a) => API.call(ch, ...a);
  const imgUrl = name => (window.FdevImgUrl ? window.FdevImgUrl(name) : 'finder://fdevelop/fdbg/' + name);
  const clone = x => JSON.parse(JSON.stringify(x));
  const HOOK = window.FdevHook = window.FdevHook || {};   // 0.7: fdevelop-pro.js 가 홈 여러 장 · 토큰 등을 붙인다
  const canon = d => (HOOK.canon && d ? HOOK.canon(d) : d);

  /* ---------- 기본값 · 시작 틀 ---------- */
  const LIGHT = { strip: '#f1f3f8', bar: '#ffffff', tab: '#e4e7f0', tabOn: '#ffffff', field: '#f1f3f4', ink: '#202124', dim: '#5f6368', line: '#dadce0', accent: '#2f6bff', accent2: '#22a6f2' };
  const DARK = { strip: '#1f2023', bar: '#2b2c30', tab: '#26272b', tabOn: '#2b2c30', field: '#1f2023', ink: '#e8eaed', dim: '#9aa0a6', line: '#3c3e43', accent: '#7c8cff', accent2: '#c084fc' };
  const COLOR_NAMES = { strip: '탭 줄 배경', bar: '주소 줄 배경', tab: '탭 (마우스를 올렸을 때)', tabOn: '지금 보는 탭', field: '주소창', ink: '글자', dim: '흐린 글자 · 아이콘', line: '선', accent: '강조색', accent2: '강조색 2 (그라데이션 끝)' };
  const LOOK0 = { width: 'normal', gap: 'm', radius: 12, opacity: 100, pos: 'top', clock: 'thin', font: 'system' };
  const SEARCH0 = { layout: 'list', size: 'm', title: 'classic', width: 'normal', fav: true, bg: false, sugg: 'list' };
  const blank = () => ({ name: '새 스타일', theme: { mode: 'auto', colors: {}, darkOn: false, dark: { colors: {} }, radius: 10, tab: 'classic', font: 'system', density: 'normal', strip: 'plain' }, toolbar: { left: [], right: [], omni: [], hidden: [] }, home: { bg: { type: 'none', c1: '#e8ecf6', c2: '#f6e8f1', img: '', dim: 0, tone: 'dark' }, widgets: [], layout: 'stack', look: { ...LOOK0 } }, search: { ...SEARCH0 } });
  const preset = (name, mode, colors, o = {}) => { const p = blank(); p.name = name; p.theme.mode = mode; p.theme.colors = colors; Object.assign(p.theme, o); return p; };
  const PRESETS = [
    preset('기본 밝게', 'light', {}),
    preset('기본 어둡게', 'dark', { ...DARK }),
    preset('밤하늘', 'dark', { strip: '#0f172a', bar: '#111827', tab: '#1e293b', tabOn: '#1f2937', field: '#0b1220', ink: '#e5e7eb', dim: '#94a3b8', line: '#1f2a44', accent: '#8b5cf6', accent2: '#ec4899' }, { radius: 16, tab: 'pill', strip: 'gradient' }),
    preset('종이', 'light', { strip: '#f4efe6', bar: '#fbf8f2', tab: '#ebe3d3', tabOn: '#fbf8f2', field: '#f1eadc', ink: '#3b3228', dim: '#7a6d5c', line: '#e2d8c6', accent: '#b45309', accent2: '#d97706' }, { radius: 2, tab: 'line', font: 'serif' }),
    preset('숲', 'light', { strip: '#e7efe7', bar: '#f6faf5', tab: '#d6e5d6', tabOn: '#f6faf5', field: '#eaf2e9', ink: '#1f2d22', dim: '#5b6e5e', line: '#cfdccf', accent: '#15803d', accent2: '#65a30d' }, { radius: 12, tab: 'flat', font: 'rounded' }),
    preset('바다', 'light', { strip: '#e6f1f8', bar: '#f7fbfe', tab: '#d3e6f3', tabOn: '#f7fbfe', field: '#eaf3fa', ink: '#11293b', dim: '#557086', line: '#cfe1ee', accent: '#0284c7', accent2: '#06b6d4' }, { radius: 14, tab: 'pill', strip: 'gradient' }),
    preset('노을', 'light', { strip: '#fdeee6', bar: '#fffaf6', tab: '#fadccb', tabOn: '#fffaf6', field: '#fdf0e8', ink: '#3a2219', dim: '#8a6152', line: '#f3d7c8', accent: '#ea580c', accent2: '#db2777' }, { radius: 12, strip: 'gradient' }),
    preset('흑백', 'light', { strip: '#ededed', bar: '#ffffff', tab: '#dddddd', tabOn: '#ffffff', field: '#f2f2f2', ink: '#111111', dim: '#666666', line: '#d4d4d4', accent: '#111111', accent2: '#555555' }, { radius: 0, tab: 'line', font: 'mono', density: 'compact' }),
  ];
  const TB = {
    back: ['뒤로', '<path d="M19 12H5M11 18l-6-6 6-6"/>'], fwd: ['앞으로', '<path d="M5 12h14M13 6l6 6-6 6"/>'], reload: ['새로고침', '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>'], home: ['홈', '<path d="M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5"/>'],
    trb: ['번역', '<path d="M3 5h9M7.5 3v2M5 5c.6 3 2.6 5.3 5.5 6.6M10.5 5c-.7 3.4-3 6-6.5 7.5M13 21l4-10 4 10M14.5 17.5h5"/>'], shield: ['광고 · 추적 차단', '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z"/>'],
    pageb: ['페이지 단추', '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'], star: ['북마크', '<path d="M12 3l2.6 5.9 6.4.6-4.8 4.3 1.4 6.2L12 16.9 6.4 20l1.4-6.2L3 9.5l6.4-.6L12 3z"/>'],
    notif: ['알림 센터', '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>'], media: ['재생 중인 소리', '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'],
    side: ['사이드바', '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M15 4v16"/>'], dl: ['다운로드', '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>'], menu: ['메뉴', '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>'],
  };
  const ic = id => `<svg viewBox="0 0 24 24">${TB[id][1]}</svg>`;

  /* ---------- 상태 ---------- */
  let ST = { packs: [], active: '', parts: null };
  let D = null, savedJSON = '', undo = [], redo = [], et = 'theme';
  const isDirty = () => D && JSON.stringify(canon(D)) !== savedJSON;
  let VAR = 'light';   // 색을 고치는 쪽: 'light' 기본 색, 'dark' 어두울 때 색 (따로 쓰기를 켰을 때)
  const isDarkVar = () => VAR === 'dark' && D.theme.darkOn;
  const cobj = d => (VAR === 'dark' && d.theme.darkOn ? (d.theme.dark = d.theme.dark || { colors: {} }).colors : d.theme.colors);
  const baseColors = () => (isDarkVar() || D.theme.mode === 'dark' ? DARK : LIGHT);
  const col = k => cobj(D)[k] || baseColors()[k];

  async function load(selectId) {
    ST = await call('fdev-state');
    const pick = ST.packs.find(p => p.id === (selectId || (D && D.id) || ST.active)) || ST.packs[0];
    if (pick) open(pick); else { D = null; startFromPreset(PRESETS[0], true); }
    drawPacks();
  }
  function norm(d) { const P = ST.parts; if (!P) return; const o = (list, all) => { const r = (list || []).filter(x => all.includes(x)); all.forEach(x => { if (!r.includes(x)) r.push(x); }); return r; }; d.toolbar.left = o(d.toolbar.left, P.left); d.toolbar.omni = o(d.toolbar.omni, P.omni); d.toolbar.right = o(d.toolbar.right, P.right); d.toolbar.hidden = d.toolbar.hidden || []; d.toolbar.links = d.toolbar.links || []; d.theme.dark = d.theme.dark || { colors: {} }; d.theme.darkOn = !!d.theme.darkOn; d.home.look = { ...LOOK0, ...(d.home.look || {}) }; d.home.stickers = d.home.stickers || []; d.dev = { keywords: [], ...(d.dev || {}) }; d.home.searchbox = { shape: 'pill', size: 'm', shadow: true, icon: true, ph: '', ...(d.home.searchbox || {}) }; d.search = { ...SEARCH0, ...(d.search || {}) }; }
  function open(p) { if (HOOK.reset) HOOK.reset(); VAR = 'light'; STSEL = -1; D = clone(p); norm(D); savedJSON = JSON.stringify(D); undo = []; redo = []; drawAll(); }
  function startFromPreset(pr, quiet) {
    if (HOOK.reset) HOOK.reset();
    D = clone(pr); delete D.id; D.name = pr.name === '기본 밝게' ? '내 스타일' : pr.name + ' (내 것)'; norm(D);
    savedJSON = JSON.stringify(D); undo = []; redo = []; drawAll(); if (!quiet) toast(`'${pr.name}' 틀로 시작했어요. 고친 뒤 저장하세요.`);   // 아무것도 안 고쳤으면 다른 걸 골라도 묻지 않는다
  }
  let pushT = 0;
  function change(fn, keepUndo) {
    if (!keepUndo) { undo.push(JSON.stringify(D)); if (undo.length > 80) undo.shift(); redo = []; }
    fn(D);
    drawPreview(); drawState(); if (et !== 'json') drawJson();
    clearTimeout(pushT); pushT = setTimeout(livePush, 120);
  }
  function livePush() { if ($('#live').checked && D) call('fdev-preview', canon(D)).catch(() => {}); }

  /* ---------- 왼쪽: 내 스타일 · 시작 틀 ---------- */
  function drawPacks() {
    $('#packlist').innerHTML = ST.packs.map(p => `<li><button type="button" data-pack="${esc(p.id)}" class="${D && D.id === p.id ? 'on' : ''}">
      <span class="sw">${swatch(p)}</span><span class="pn"><b>${esc(p.name)}</b>${(() => { const sp = (ST.spaces || []).filter(x => x.pack === p.id).map(x => x.name); const w = (ST.active === p.id ? ['모든 창'] : []).concat(sp); return w.length ? `<small class="act">${esc(w.join(', '))}</small>` : '<small>&nbsp;</small>'; })()}</span></button></li>`).join('')
      || '<li class="empty">아직 만든 스타일이 없어요. 아래 시작 틀에서 골라 보세요.</li>';
    $('#presetlist').innerHTML = PRESETS.map((p, i) => `<li><button type="button" data-preset="${i}"><span class="sw">${swatch(p)}</span><span class="pn"><b>${esc(p.name)}</b></span></button></li>`).join('');
    paintSwatches();
  }
  const swatch = p => `<i data-c="${esc(p.theme.colors.strip || (p.theme.mode === 'dark' ? DARK.strip : LIGHT.strip))}"></i><i data-c="${esc(p.theme.colors.bar || (p.theme.mode === 'dark' ? DARK.bar : LIGHT.bar))}"></i><i data-c="${esc(p.theme.colors.accent || LIGHT.accent)}"></i>`;
  function paintSwatches() { document.querySelectorAll('[data-c]').forEach(el => { el.style.background = el.dataset.c; }); }
  $('#packlist').addEventListener('click', async e => {
    const b = e.target.closest('[data-pack]'); if (!b) return;
    if (isDirty() && !confirm('저장하지 않은 고친 것이 있어요. 버리고 다른 스타일을 열까요?')) return;
    open(ST.packs.find(p => p.id === b.dataset.pack)); drawPacks(); livePush();
  });
  $('#presetlist').addEventListener('click', e => {
    const b = e.target.closest('[data-preset]'); if (!b) return;
    if (isDirty() && !confirm('저장하지 않은 고친 것이 있어요. 버리고 이 틀로 새로 시작할까요?')) return;
    startFromPreset(PRESETS[+b.dataset.preset]); drawPacks(); livePush();
  });
  $('#btnnew').addEventListener('click', () => { if (isDirty() && !confirm('저장하지 않은 고친 것이 있어요. 버리고 새로 만들까요?')) return; startFromPreset(PRESETS[0]); drawPacks(); livePush(); });

  /* ---------- 위: 이름 · 저장 · 적용 · 내보내기 ---------- */
  function drawState() {
    $('#dirty').hidden = !isDirty() && !!(D && D.id);
    $('#dirty').textContent = D && !D.id ? '새 스타일 · 저장 전' : '저장 안 함';
    $('#btnundo').disabled = !undo.length; $('#btnredo').disabled = !redo.length;
    $('#btndel').disabled = !D || !D.id;
    $('#btnexport').disabled = !D || !D.id;
  }
  $('#pname').addEventListener('input', e => change(d => { d.name = e.target.value; }, true));
  const doUndo = () => { if (!undo.length) return; redo.push(JSON.stringify(D)); D = JSON.parse(undo.pop()); drawAll(); livePush(); };
  const doRedo = () => { if (!redo.length) return; undo.push(JSON.stringify(D)); D = JSON.parse(redo.pop()); drawAll(); livePush(); };
  $('#btnundo').addEventListener('click', doUndo); $('#btnredo').addEventListener('click', doRedo);
  $('#btndup').addEventListener('click', () => { if (!D) return; const c = clone(D); delete c.id; c.name = (D.name || '스타일').slice(0, 33) + ' 복사본'; D = c; savedJSON = ''; undo = []; redo = []; drawAll(); drawPacks(); toast('복사본을 만들었어요. 저장하면 내 스타일에 들어가요.'); });
  /* 저장 기록: 저장할 때마다 남긴 이전 모습을 골라 불러온다 (불러온 뒤 저장해야 바뀐다) */
  const ago = ts => { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? '방금' : m < 60 ? m + '분 전' : m < 1440 ? Math.round(m / 60) + '시간 전' : new Date(ts).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  let histList = [];
  $('#btnhist').addEventListener('click', async () => {
    const P = $('#histp'); if (!P.hidden) { P.hidden = true; return; }
    if (!D || !D.id) { toast('저장한 스타일에만 기록이 있어요.'); return; }
    histList = await call('fdev-hist', D.id);
    P.innerHTML = histList.length ? `<div class="hh"><b>저장 기록</b><small>불러온 뒤 저장하면 그 모습으로 돌아가요.</small></div><ul>${histList.map((v, i) => `<li><span class="sw">${swatch(v.pack)}</span><span class="hn"><b>${esc(v.pack.name)}</b><small>${esc(ago(v.ts))} 저장</small></span><button type="button" class="btn sm" data-hload="${i}">불러오기</button></li>`).join('')}</ul>` : '<div class="hh"><b>저장 기록</b><small>아직 기록이 없어요. 고치고 저장하면 그 전 모습이 여기에 남아요.</small></div>';
    P.hidden = false; paintSwatches();
  });
  $('#histp').addEventListener('click', e => {
    const b = e.target.closest('[data-hload]'); if (!b) return;
    const v = histList[+b.dataset.hload]; if (!v) return;
    if (HOOK.home0) HOOK.home0();
    change(d => { const keep = d.id; Object.keys(d).forEach(k => delete d[k]); Object.assign(d, clone(v.pack)); d.id = keep; norm(d); });
    drawAll(); $('#histp').hidden = true; toast(ago(v.ts) + ' 모습을 불러왔어요. 저장하면 이걸로 바뀌어요.');
  });
  /* 단축키: Ctrl+S 저장 · Ctrl+Z 되돌리기 · Ctrl+Y / Ctrl+Shift+Z 다시 하기 (글 입력 칸에서는 그 칸의 되돌리기를 쓴다) */
  addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase(), typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && !['color', 'range', 'checkbox'].includes(document.activeElement.type);
    if (k === 's') { e.preventDefault(); $(e.shiftKey ? '#btnapply' : '#btnsave').click(); }
    else if (k === 'z' && !typing) { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if (k === 'y' && !typing) { e.preventDefault(); doRedo(); }
  });
  async function save() {
    if (!D.name.trim()) D.name = '내 스타일';
    const p = await call('fdev-save', canon(D));
    if (!p) { toast('저장하지 못했어요. 스타일은 30개까지 만들 수 있어요.'); return null; }
    await load(p.id); return p;
  }
  $('#btnsave').addEventListener('click', async () => { const p = await save(); if (p) toast('저장했어요.'); });
  $('#btnapply').addEventListener('click', async () => { const p = await save(); if (!p) return; await call('fdev-activate', p.id); await load(p.id); toast(`'${p.name}' 스타일을 Finder 에 적용했어요.`); });
  $('#btndel').addEventListener('click', async () => {
    if (!D || !D.id || !confirm(`'${D.name}' 스타일을 지울까요?`)) return;
    await call('fdev-del', D.id); D = null; await load(); toast('지웠어요.');
  });
  $('#btnexport').addEventListener('click', async () => { if (isDirty()) { toast('먼저 저장해 주세요.'); return; } if (await call('fdev-export', D.id)) toast('.fdev 파일로 내보냈어요. 다른 사람에게 보내면 불러오기로 쓸 수 있어요.'); });
  $('#btnimport').addEventListener('click', async () => {
    const r = await call('fdev-import'); if (!r) return;
    if (r.err) { toast(r.err); return; }
    await load(r.id); toast(`'${r.name}' 스타일을 불러왔어요.`); livePush();
  });
  $('#live').addEventListener('change', e => { if (e.target.checked) livePush(); else call('fdev-preview', null); });
  addEventListener('beforeunload', () => { try { call('fdev-preview', null); } catch (e) {} });
  document.querySelectorAll('[data-et]').forEach(b => b.addEventListener('click', () => { et = b.dataset.et; document.querySelectorAll('[data-et]').forEach(x => x.classList.toggle('on', x === b)); document.querySelectorAll('.epane').forEach(p => { p.hidden = p.id !== 'et-' + et; }); }));

  /* ---------- 테마 편집 ---------- */
  const seg = (name, val, opts) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${val === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  function drawTheme() {
    const t = D.theme;
    const where = () => {
      if (!D.id) return '<p class="hint">저장하면 이 스타일을 어디에 쓸지 고를 수 있어요.</p>';
      const chip = (key, name, on, cls) => `<button type="button" class="chip ${on ? 'on' : ''} ${cls || ''}" data-where="${esc(key)}">${on ? '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>' : ''}${esc(name)}</button>`;
      return `<div class="chips">${chip('', '모든 창 (기본)', ST.active === D.id)}${(ST.spaces || []).map(x => chip(x.id, x.name + ' 스페이스', x.pack === D.id, 'gk-' + x.color)).join('')}</div>
        <p class="hint">${(ST.spaces || []).length ? '스페이스에 따로 정하면 그 스페이스의 창은 이 스타일을 써요. 나머지는 모든 창 기본을 따라가요.' : '스페이스를 만들면 스페이스마다 다른 스타일을 쓸 수 있어요.'}</p>`;
    };
    $('#et-theme').innerHTML = `
      <div class="grp"><h3>쓰는 곳</h3>${where()}</div>
      <div class="grp"><h3>밝기</h3>${seg('mode', t.mode, [['auto', 'Windows 따라가기'], ['light', '밝게'], ['dark', '어둡게']])}
        <p class="hint">색을 직접 고르지 않은 곳은 고른 밝기의 기본 색을 써요.</p></div>
      <div class="grp"><h3>한 색으로 전체 만들기</h3><p class="hint">좋아하는 색 하나를 고르면 나머지 색을 어울리게 맞춰 줘요. 만든 뒤에 하나씩 고칠 수 있어요.</p>
        <div class="gen"><input type="color" id="genc" value="${esc(col('accent'))}"><button type="button" class="btn sm" data-gen="light">밝게 만들기</button><button type="button" class="btn sm" data-gen="dark">어둡게 만들기</button></div></div>
      <div class="grp" id="g-colors"><h3>색<span class="grow"></span><label class="sw2 lbl" title="Windows 가 어두운 모드일 때 아래 '어두울 때' 색을 써요"><span>어두울 때 색 따로</span><input type="checkbox" id="darkon" ${t.darkOn ? 'checked' : ''}><i></i></label></h3>
        ${t.darkOn ? `<div class="vtabs">${seg('var', VAR, [['light', '밝을 때'], ['dark', '어두울 때']])}<small class="hint">${VAR === 'dark' ? '어두운 모드에서 쓰는 색이에요.' : '밝은 모드와 기본으로 쓰는 색이에요.'}</small></div>` : ''}
        <div id="contrast"></div><div class="colors">${Object.keys(COLOR_NAMES).map(k => { const cv = cobj(D)[k]; return `<label class="crow ${cv ? '' : 'def'}">
        <input type="color" data-col="${k}" value="${col(k)}"><span>${COLOR_NAMES[k]}</span><small>${cv ? esc(cv) : '기본'}</small>
        <button type="button" class="ibtn" data-colreset="${k}" title="기본 색으로" ${cv ? '' : 'disabled'}><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/></svg></button></label>`; }).join('')}</div></div>
      <div class="grp"><h3>탭 모양</h3><div class="shapes" data-seg="tab">${[['classic', '기본'], ['pill', '알약'], ['flat', '카드'], ['line', '밑줄']].map(([v, l]) => `<button type="button" data-v="${v}" class="${t.tab === v ? 'on' : ''}"><i class="shp shp-${v}"><b></b><b class="o"></b></i>${l}</button>`).join('')}</div></div>
      <div class="grp"><h3>모서리 둥글기 <small id="rv">${t.radius}</small></h3><input type="range" min="0" max="18" step="1" id="radius" value="${t.radius}"></div>
      <div class="grp"><h3>글꼴</h3>${seg('font', t.font, [['system', '기본'], ['rounded', '둥근'], ['serif', '명조'], ['mono', '고정폭']])}</div>
      <div class="grp two"><div><h3>탭 줄 배경</h3>${seg('strip', t.strip, [['plain', '단색'], ['gradient', '강조색 그라데이션']])}</div>
        <div><h3>단추 크기</h3>${seg('density', t.density, [['normal', '보통'], ['compact', '작게']])}</div></div>
      <div class="grp two" id="g-omni"><div><h3>주소창 모양</h3>${seg('omni', t.omni || 'filled', [['filled', '채움'], ['outline', '테두리'], ['line', '밑줄']])}</div>
        <div><h3>탭 너비</h3>${seg('tabw', t.tabw || 'normal', [['narrow', '좁게'], ['normal', '보통'], ['wide', '넓게']])}</div></div>
      <div class="grp two"><div><h3>아이콘 선 굵기</h3>${seg('weight', t.weight || 'normal', [['thin', '가늘게'], ['normal', '보통'], ['bold', '굵게']])}</div>
        <div><h3>지금 보는 탭 표시</h3>${seg('mark', t.mark || 'none', [['none', '없음'], ['top', '위쪽 선'], ['fill', '강조색 칠']])}</div></div>
      <div class="grp two"><div><h3>탭 닫기 단추</h3>${seg('close', t.close || 'always', [['always', '항상'], ['hover', '마우스 올릴 때'], ['never', '숨기기']])}<p class="hint">숨겨도 가운데 클릭이나 Ctrl+W 로 닫을 수 있어요.</p></div><div></div></div>`;
    drawContrast();
  }
  /* ---------- 색 도구: 한 색으로 팔레트 만들기 · 글자 대비 검사 (WCAG 2.1) ---------- */
  const hx2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const rgb2hsl = ([r, g, b]) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; if (mx === mn) return [0, 0, l]; const d = mx - mn, s2 = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, s2, l]; };
  const hsl = (h, s2, l) => { h = ((h % 360) + 360) % 360; s2 = Math.max(0, Math.min(1, s2)); l = Math.max(0, Math.min(1, l)); const f = n => { const k = (n + h / 30) % 12, a = s2 * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join(''); };
  function palette(base, dark) {
    const [h, s0, l0] = rgb2hsl(hx2rgb(base)), s1 = Math.min(s0, .9);
    const acc = dark ? hsl(h, s1, Math.max(l0, .62)) : hsl(h, s1, Math.min(l0, .48));
    return dark
      ? { strip: hsl(h, .18, .10), bar: hsl(h, .16, .14), tab: hsl(h, .15, .18), tabOn: hsl(h, .16, .14), field: hsl(h, .18, .09), ink: hsl(h, .12, .92), dim: hsl(h, .08, .64), line: hsl(h, .12, .23), accent: acc, accent2: hsl(h + 38, s1, Math.max(l0, .6)) }
      : { strip: hsl(h, .28, .93), bar: hsl(h, .30, .985), tab: hsl(h, .24, .88), tabOn: hsl(h, .30, .985), field: hsl(h, .22, .945), ink: hsl(h, .25, .13), dim: hsl(h, .10, .40), line: hsl(h, .18, .84), accent: acc, accent2: hsl(h + 38, s1, Math.min(l0, .52)) };
  }
  const lum = h => { const c = hx2rgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const CHECKS = [['ink', 'strip', 4.5, '글자 / 탭 줄'], ['ink', 'tabOn', 4.5, '글자 / 지금 보는 탭'], ['ink', 'bar', 4.5, '글자 / 주소 줄'], ['ink', 'field', 4.5, '글자 / 주소창'], ['dim', 'bar', 3, '아이콘 / 주소 줄'], ['dim', 'strip', 3, '흐린 글자 / 탭 줄'], ['accent', 'bar', 3, '강조색 / 주소 줄']];
  function drawContrast() {
    const bad = CHECKS.map(([f, b, need, name]) => ({ f, b, need, name, r: ratio(col(f), col(b)) })).filter(x => x.r < x.need);
    $('#contrast').innerHTML = bad.length ? `<div class="warn"><b>읽기 어려운 조합 ${bad.length}개</b>${bad.map(x => `<div class="wrow"><span>${x.name}</span><small>${x.r.toFixed(1)} : 1 (${x.need} 이상 권장)</small><button type="button" class="btn sm" data-fix="${x.f}" data-bg="${x.b}" data-need="${x.need}">고치기</button></div>`).join('')}</div>`
      : '<div class="okline">글자와 배경 대비가 모두 괜찮아요 (WCAG AA)</div>';
  }
  function fixContrast(f) {
    // 이 색이 들어가는 모든 배경을 한꺼번에 맞춘다 (밝은 배경이면 어둡게, 어두운 배경이면 밝게)
    const pairs = CHECKS.filter(x => x[0] === f).map(([, b, need]) => [col(b), need]);
    const avg = pairs.reduce((a, [b]) => a + lum(b), 0) / pairs.length, toDark = avg > .3;
    const [h, s2, l] = rgb2hsl(hx2rgb(col(f)));
    let c = col(f);
    for (let i = 0; i <= 50 && pairs.some(([b, need]) => ratio(c, b) < need); i++) c = hsl(h, s2, toDark ? l - i * .02 : l + i * .02);
    change(d => { cobj(d)[f] = c; }); drawTheme();
  }
  const flash = el => { if (!el) return; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); };
  $('#et-theme').addEventListener('click', e => {
    const b = e.target.closest('[data-seg] [data-v]'); if (b) { const k = b.closest('[data-seg]').dataset.seg; if (k === 'var') { VAR = b.dataset.v; drawTheme(); drawPreview(); return; } change(d => { d.theme[k] = b.dataset.v; if (k === 'mode' && b.dataset.v === 'dark' && !Object.keys(d.theme.colors).length) d.theme.colors = { ...DARK }; if (k === 'mode' && b.dataset.v === 'light' && JSON.stringify(d.theme.colors) === JSON.stringify(DARK)) d.theme.colors = {}; }); drawTheme(); return; }
    const r = e.target.closest('[data-colreset]'); if (r) { e.preventDefault(); change(d => { delete cobj(d)[r.dataset.colreset]; }); drawTheme(); return; }
    const g = e.target.closest('[data-gen]'); if (g) { const dark = g.dataset.gen === 'dark'; change(d => { if (isDarkVar()) { d.theme.dark.colors = palette($('#genc').value, true); return; } d.theme.colors = palette($('#genc').value, dark); d.theme.mode = dark ? 'dark' : 'light'; }); drawTheme(); toast(dark ? '어두운 색 묶음을 만들었어요.' : '밝은 색 묶음을 만들었어요.'); return; }
    const fx = e.target.closest('[data-fix]'); if (fx) { fixContrast(fx.dataset.fix); return; }
    const wh = e.target.closest('[data-where]'); if (wh) { (async () => {
      if (isDirty()) { toast('먼저 저장해 주세요.'); return; }
      const key = wh.dataset.where, on = wh.classList.contains('on');
      if (key === '') await call('fdev-activate', on ? '' : D.id); else await call('fdev-space', key, on ? '' : D.id);
      ST = await call('fdev-state'); drawTheme(); drawPacks();
      toast(on ? '이곳에서는 이 스타일을 그만 써요.' : '이곳에 이 스타일을 적용했어요.');
    })(); }
  });
  $('#et-theme').addEventListener('input', e => {
    if (e.target.dataset.col) { const k = e.target.dataset.col, v = e.target.value; change(d => { cobj(d)[k] = v; }, e.target.dataset.moving === '1'); e.target.dataset.moving = '1'; const row = e.target.closest('.crow'); row.classList.remove('def'); row.querySelector('small').textContent = v; row.querySelector('[data-colreset]').disabled = false; drawContrast(); }
    if (e.target.id === 'radius') { const v = +e.target.value; change(d => { d.theme.radius = v; }, e.target.dataset.moving === '1'); e.target.dataset.moving = '1'; $('#rv').textContent = v; }
  });
  $('#et-theme').addEventListener('change', e => {
    if (e.target.id === 'darkon') { const on = e.target.checked; change(d => { d.theme.darkOn = on; d.theme.dark = d.theme.dark || { colors: {} }; if (on && !Object.keys(d.theme.dark.colors).length) d.theme.dark.colors = palette(d.theme.colors.accent || LIGHT.accent, true); if (on && d.theme.mode !== 'auto') d.theme.mode = 'auto'; }); VAR = on ? 'dark' : 'light'; drawTheme(); if (on) toast('어두울 때 색을 만들었어요. Windows 가 어두운 모드면 이 색을 써요.'); return; }
    if (e.target.dataset) delete e.target.dataset.moving;
  });

  /* ---------- 단추 배치 ---------- */
  function drawToolbar() {
    const tb = D.toolbar, P = ST.parts;
    const grp = (key, title, hint) => `<div class="grp"><h3>${title}</h3><p class="hint">${hint}</p><ul class="tblist" data-tb="${key}">${tb[key].map((id, i) => `<li class="${tb.hidden.includes(id) ? 'off' : ''}">
      <span class="ti">${ic(id)}</span><b>${TB[id][0]}</b>${P.nohide.includes(id) ? '<small>숨길 수 없어요</small>' : ''}<span class="grow"></span>
      <button type="button" class="ibtn" data-mv="-1" data-id="${id}" ${i === 0 ? 'disabled' : ''} title="앞으로"><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button>
      <button type="button" class="ibtn" data-mv="1" data-id="${id}" ${i === tb[key].length - 1 ? 'disabled' : ''} title="뒤로"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>
      <label class="sw2" title="보이기"><input type="checkbox" data-show="${id}" ${tb.hidden.includes(id) ? '' : 'checked'} ${P.nohide.includes(id) ? 'disabled' : ''}><i></i></label></li>`).join('')}</ul></div>`;
    const lk = tb.links || [];
    const links = `<div class="grp"><h3>내 링크 단추 <small>${lk.length} / 30</small></h3><p class="hint">주소창 오른쪽에 자주 가는 사이트 단추를 달아요. 누르면 새 탭으로 열리고, 사이트 아이콘으로 보여요.</p>
      ${lk.length ? `<ul class="lklist">${lk.map((l, i) => `<li data-li="${i}"><input class="win2" data-lkname value="${esc(l.name)}" maxlength="20" placeholder="이름" aria-label="이름"><input class="win2 url" data-lkurl value="${esc(l.url)}" placeholder="https://" aria-label="주소">
        <button type="button" class="ibtn" data-lkmv="-1" ${i === 0 ? 'disabled' : ''} title="앞으로"><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button><button type="button" class="ibtn" data-lkmv="1" ${i === lk.length - 1 ? 'disabled' : ''} title="뒤로"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>
        <button type="button" class="ibtn" data-lkdel title="빼기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></li>`).join('')}</ul>` : ''}
      ${lk.length < 30 ? '<form class="lkadd" id="lkadd" autocomplete="off"><input class="win2" id="lkn" maxlength="20" placeholder="이름 (예: 네이버)"><input class="win2 url" id="lku" placeholder="주소 (예: naver.com)"><button class="btn sm" type="submit">달기</button></form>' : ''}</div>`;
    $('#et-toolbar').innerHTML = links + grp('left', '주소창 왼쪽', '뒤로 · 앞으로 · 새로고침 · 홈의 순서를 바꾸거나 숨겨요.') + grp('omni', '주소창 안', '주소창 오른쪽 끝에 붙는 단추예요. 번역 · 광고 차단은 필요할 때만 나타나요.') + grp('right', '주소창 오른쪽', '메뉴는 설정과 fDevelop 으로 돌아오는 길이라 숨길 수 없어요.');
  }
  const toUrl = v => { v = String(v || '').trim(); if (!v) return ''; if (!/^https?:\/\//i.test(v)) v = 'https://' + v; try { const u = new URL(v); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : ''; } catch (e) { return ''; } };
  $('#et-toolbar').addEventListener('submit', e => {
    if (e.target.id !== 'lkadd') return; e.preventDefault();
    const u = toUrl($('#lku').value); if (!u) { toast('주소를 확인해 주세요.'); return; }
    const n = $('#lkn').value.trim() || new URL(u).hostname.replace(/^www\./, '');
    change(d => { d.toolbar.links = (d.toolbar.links || []).concat({ name: n.slice(0, 20), url: u }).slice(0, 30); }); drawToolbar(); drawPreview();
  });
  $('#et-toolbar').addEventListener('change', e => {
    const li = e.target.closest('[data-li]'); if (!li) return; const i = +li.dataset.li;
    if (e.target.dataset.lkname !== undefined) change(d => { d.toolbar.links[i].name = e.target.value.trim().slice(0, 20) || d.toolbar.links[i].name; });
    if (e.target.dataset.lkurl !== undefined) { const u = toUrl(e.target.value); if (!u) { toast('주소를 확인해 주세요.'); e.target.value = D.toolbar.links[i].url; return; } change(d => { d.toolbar.links[i].url = u; }); e.target.value = u; }
  });
  $('#et-toolbar').addEventListener('click', e => {
    const lm = e.target.closest('[data-lkmv]'); if (lm) { const i = +lm.closest('[data-li]').dataset.li, j = i + +lm.dataset.lkmv; change(d => { const l = d.toolbar.links; [l[i], l[j]] = [l[j], l[i]]; }); drawToolbar(); drawPreview(); return; }
    const ld = e.target.closest('[data-lkdel]'); if (ld) { const i = +ld.closest('[data-li]').dataset.li; change(d => { d.toolbar.links.splice(i, 1); }); drawToolbar(); drawPreview(); return; }
    const b = e.target.closest('[data-mv]'); if (!b) return;
    const key = b.closest('[data-tb]').dataset.tb, id = b.dataset.id, dir = +b.dataset.mv;
    change(d => { const l = d.toolbar[key], i = l.indexOf(id), j = i + dir; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; });
    drawToolbar();
  });
  $('#et-toolbar').addEventListener('change', e => {
    const id = e.target.dataset.show; if (!id) return;
    change(d => { d.toolbar.hidden = d.toolbar.hidden.filter(x => x !== id); if (!e.target.checked) d.toolbar.hidden.push(id); });
    drawToolbar();
  });

  /* ---------- 홈 화면 (fDevelop 3단계에서 위젯 편집기를 붙인다) ---------- */
  const WG = {
    search: ['검색창', '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'], clock: ['시계', '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>'],
    weather: ['날씨', '<path d="M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.6-1.3A3.5 3.5 0 1 1 17 18z"/>'], greeting: ['인사말', '<path d="M4 6h16M4 12h10M4 18h7"/>'],
    logo: ['로고', '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M10 15V9h3a2 2 0 0 1 0 4h-3"/>'], sites: ['바로가기', '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>'],
    bookmarks: ['북마크', '<path d="M12 3l2.6 5.9 6.4.6-4.8 4.3 1.4 6.2L12 16.9 6.4 20l1.4-6.2L3 9.5l6.4-.6L12 3z"/>'], readlist: ['읽기 목록', '<path d="M4 5a2 2 0 0 1 2-2h12v18l-6-4-6 4z"/>'],
    calendar: ['달력', '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'], dday: ['D-day', '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'],
    links: ['외부 사이트', '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'],
    todo: ['할 일', '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>'],
    drawer: ['탭 서랍', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 12h18M10 15h4"/>'], image: ['내 이미지', '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'], note: ['메모', '<path d="M5 4h14v16H5z"/><path d="M9 9h6M9 13h6M9 17h3"/>'],
  };
  const wic = t => `<svg viewBox="0 0 24 24">${WG[t][1]}</svg>`;
  const HOME_TPL = [
    ['깔끔하게', [{ type: 'clock', size: 'l', style: 'plain' }, { type: 'search', size: 'l', style: 'plain' }, { type: 'sites', size: 'l', style: 'plain' }]],
    ['한눈에', [{ type: 'greeting', size: 'l', style: 'plain', align: 'left' }, { type: 'search', size: 'l', style: 'plain' }, { type: 'clock', size: 's', style: 'card' }, { type: 'weather', size: 's', style: 'card' }, { type: 'note', size: 's', style: 'card', text: '오늘 할 일' }, { type: 'sites', size: 'm', style: 'card' }, { type: 'readlist', size: 'm', style: 'card' }]],
    ['조용하게', [{ type: 'clock', size: 'l', style: 'plain' }, { type: 'search', size: 'l', style: 'glass' }]],
  ];
  /* 자유 배치: 12칸 바둑판. 위젯마다 x · y (칸) · w · h (칸 수) */
  const SB = [['pill', '알약'], ['rounded', '둥근 네모'], ['square', '네모'], ['line', '밑줄'], ['glass', '유리'], ['outline', '테두리'], ['soft', '은은하게'], ['gradient', '그라데이션'], ['neon', '네온'], ['paper', '종이'], ['minimal', '미니멀']];
  const STK = {
    star: '<path d="M12 2l2.9 6.6 7.1.7-5.4 4.8 1.6 7L12 17.4 5.8 21.1l1.6-7L2 9.3l7.1-.7z"/>',
    heart: '<path d="M12 21s-7.5-4.6-9.6-9.1C.9 8.6 3 5 6.6 5c2.1 0 3.6 1.2 4.4 2.6h2C13.8 6.2 15.3 5 17.4 5 21 5 23.1 8.6 21.6 11.9 19.5 16.4 12 21 12 21z"/>',
    sparkle: '<path d="M12 1c.8 5.6 2.4 8.2 11 11-8.6 2.8-10.2 5.4-11 11-.8-5.6-2.4-8.2-11-11 8.6-2.8 10.2-5.4 11-11z"/>',
    flower: '<circle cx="12" cy="6" r="4.2"/><circle cx="17.7" cy="10.2" r="4.2"/><circle cx="15.5" cy="17" r="4.2"/><circle cx="8.5" cy="17" r="4.2"/><circle cx="6.3" cy="10.2" r="4.2"/><circle cx="12" cy="12" r="3.2" fill="#fff" fill-opacity=".85"/>',
    cloud: '<path d="M7 19a5 5 0 0 1-.6-10A6.5 6.5 0 0 1 19 9.5 4.8 4.8 0 0 1 18.5 19z"/>',
    sun: '<circle cx="12" cy="12" r="5"/><path d="M11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4zM4.2 5.6l1.4-1.4 2.8 2.8-1.4 1.4zM15.6 17l1.4-1.4 2.8 2.8-1.4 1.4zM4.2 18.4l2.8-2.8 1.4 1.4-2.8 2.8zM15.6 7l2.8-2.8 1.4 1.4-2.8 2.8z"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',
    note: '<circle cx="6.5" cy="18.5" r="3.5"/><circle cx="17.5" cy="16" r="3.5"/><path d="M8 18.5V6l13-3v13h-2V5.6L10 7.7v10.8z"/>',
    leaf: '<path d="M3.5 20.5C3 10 10 3.5 21 3c-.5 11-7 17.5-17.5 17.5z"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    bubble: '<path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/>',
    crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  };
  const STK_NAME = { star: '별', heart: '하트', sparkle: '반짝', flower: '꽃', cloud: '구름', sun: '해', moon: '달', note: '음표', leaf: '잎', bolt: '번개', bubble: '말풍선', crown: '왕관' };
  const textOn = hx => { const n = parseInt(String(hx).slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255 > 0.6 ? '#1f2330' : '#ffffff'; };
  let STSEL = -1, stColor = '#f59e0b';
  const H0 = { search: 2, clock: 3, weather: 3, greeting: 2, logo: 2, sites: 4, bookmarks: 4, readlist: 5, drawer: 5, note: 3, image: 4, calendar: 5, dday: 3, todo: 5, links: 4 };
  const W0 = { s: 4, m: 6, l: 12 };
  const bottom = ws => ws.reduce((m, w) => Math.max(m, w.y + w.h), 0);
  function placeStack(ws) { let x = 0, y = 0, rowH = 0; for (const w of ws) { const ww = W0[w.size] || 12, hh = H0[w.type] || 3; if (x + ww > 12) { x = 0; y += rowH; rowH = 0; } w.x = x; w.y = y; w.w = ww; w.h = hh; x += ww; rowH = Math.max(rowH, hh); if (x >= 12) { x = 0; y += rowH; rowH = 0; } } }
  const newW = t => { const w = { type: t, size: ['clock', 'weather', 'note', 'image', 'calendar', 'todo'].includes(t) ? 'm' : t === 'dday' ? 's' : 'l', style: t === 'image' || t === 'search' ? 'plain' : 'card', text: '', align: 'center', img: '', url: '', items: [], fit: 'cover', date: '', x: 0, y: bottom(D.home.widgets), w: 6, h: H0[t] || 3 }; w.w = W0[w.size]; return w; };
  function drawHome() {
    const h = D.home, b = h.bg;
    const wrow = (w, i) => `<li data-wi="${i}"><div class="wtop"><span class="ti">${wic(w.type)}</span><b>${WG[w.type][0]}</b><span class="grow"></span>
        <button type="button" class="ibtn" data-wmv="-1" ${i === 0 ? 'disabled' : ''} title="위로"><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button>
        <button type="button" class="ibtn" data-wmv="1" ${i === h.widgets.length - 1 ? 'disabled' : ''} title="아래로"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>
        <button type="button" class="ibtn" data-wdel title="빼기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="wopts">${seg('size', w.size, [['s', '좁게'], ['m', '절반'], ['l', '넓게']])}${seg('style', w.style, [['card', '카드'], ['glass', '반투명'], ['plain', '배경 없이']])}${seg('align', w.align || 'center', [['center', '가운데'], ['left', '왼쪽']])}</div>
      ${w.type === 'dday' ? `<div class="wdday"><input class="win" type="date" data-wdate value="${esc(w.date || '')}" aria-label="날짜"><div class="ddq">${[['다음 설날', 'lunar'], ['크리스마스', '12-25'], ['새해', '01-01'], ['100일 뒤', '+100']].map(([n, v]) => `<button type="button" class="chip" data-ddq="${v}">${n}</button>`).join('')}</div></div>` : ''}
      ${w.type === 'links' ? `<div class="wlk"><p class="hint">새 탭에 보일 사이트예요. 이 칸은 ${(w.items || []).length} / 30개예요. 칸을 더 만들고 싶으면 위젯을 또 넣으세요.</p>${(w.items || []).length ? `<ul class="lklist">${w.items.map((l, k) => `<li data-lk="${k}"><span class="grow"><b>${esc(l.name)}</b> <small>${esc(l.url)}</small></span><button type="button" class="ibtn" data-wlkdel="${k}" title="빼기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></li>`).join('')}</ul>` : ''}${(w.items || []).length < 30 ? '<form class="lkadd wlkadd" autocomplete="off"><input class="win2" data-wlkn maxlength="20" placeholder="이름 (예: 네이버)"><input class="win2 url" data-wlku placeholder="주소 (예: naver.com)"><button class="btn sm" type="submit">달기</button></form>' : ''}</div>` : ''}
      ${w.type === 'todo' ? '<p class="hint">할 일은 새 탭에서 바로 쓰고 지워요. 이 컴퓨터에만 저장돼요.</p>' : ''}
      ${['note', 'greeting', 'logo', 'image', 'dday'].includes(w.type) ? `<input class="win" data-wtext maxlength="300" value="${esc(w.text)}" placeholder="${w.type === 'dday' ? '무슨 날인가요? (예: 시험)' : w.type === 'note' ? '메모 내용' : w.type === 'greeting' ? '이름 (예: 민수)' : w.type === 'image' ? '사진 위 글 (비워도 돼요)' : '로고 옆 글 (비우면 Paticle Finder)'}">` : ''}
      ${w.type === 'image' ? `<div class="wimg">${w.img ? `<img data-wthumb="${esc(w.img)}" alt="">` : '<span class="hint">사진을 골라 주세요.</span>'}<button type="button" class="btn sm" data-wpick>${w.img ? '다른 사진' : '사진 고르기'}</button>${seg('fit', w.fit || 'cover', [['cover', '꽉 채우기'], ['contain', '다 보이게']])}</div>
        <input class="win" data-wurl value="${esc(w.url || '')}" placeholder="누르면 열 주소 (비워도 돼요)">` : ''}</li>`;
    $('#et-home').innerHTML = `
      <div class="grp"><h3>배경</h3>${seg('bgtype', b.type, [['none', '기본'], ['color', '단색'], ['gradient', '그라데이션'], ['image', '사진']])}
        <div class="bgopts">
          ${b.type === 'color' || b.type === 'gradient' ? `<label class="crow"><input type="color" data-bgc="c1" value="${esc(b.c1)}"><span>${b.type === 'gradient' ? '시작 색' : '색'}</span></label>` : ''}
          ${b.type === 'gradient' ? `<label class="crow"><input type="color" data-bgc="c2" value="${esc(b.c2)}"><span>끝 색</span></label>` : ''}
          ${b.type === 'image' ? `<div class="bgimg">${b.img ? `<img data-bgthumb alt="">` : '<span class="hint">사진을 골라 주세요.</span>'}<button type="button" class="btn sm" id="bgpick">${b.img ? '다른 사진' : '사진 고르기'}</button></div>` : ''}
        </div>
        ${b.type !== 'none' ? `<div class="two2"><div><h4>어둡게 덮기 <small>${b.dim}%</small></h4><input type="range" min="0" max="80" id="bgdim" value="${b.dim}"></div><div><h4>글자 색</h4>${seg('tone', b.tone || 'dark', [['dark', '어두운 글자'], ['light', '밝은 글자']])}</div></div>` : ''}
        ${b.type === 'none' ? '<p class="hint">기본은 새 탭 꾸미기에서 고른 배경을 그대로 써요.</p>' : ''}</div>
      <div class="grp"><h3>모양</h3>
        <div class="two2"><div><h4>폭</h4>${seg('lk-width', h.look.width, [['narrow', '좁게'], ['normal', '보통'], ['wide', '넓게']])}</div><div><h4>위젯 사이 간격</h4>${seg('lk-gap', h.look.gap, [['s', '좁게'], ['m', '보통'], ['l', '넓게']])}</div></div>
        <div class="two2"><div><h4>세로 위치</h4>${seg('lk-pos', h.look.pos, [['top', '위쪽'], ['center', '가운데']])}</div><div><h4>시계 글꼴</h4>${seg('lk-clock', h.look.clock, [['thin', '가늘게'], ['bold', '굵게'], ['mono', '고정폭']])}</div></div>
        <div class="two2"><div><h4>글꼴</h4>${seg('lk-font', h.look.font, [['system', '기본'], ['rounded', '둥근'], ['serif', '명조']])}</div><div></div></div>
        <div class="two2"><div><h4>카드 모서리 <small>${h.look.radius}</small></h4><input type="range" min="0" max="24" id="lkr" value="${h.look.radius}"></div><div><h4>카드 불투명도 <small>${h.look.opacity}%</small></h4><input type="range" min="40" max="100" step="5" id="lko" value="${h.look.opacity}"></div></div>
        ${h.widgets.length ? '' : '<p class="hint">모양은 위젯을 넣은 홈에 적용돼요.</p>'}</div>
      <div class="grp" id="g-stk"><h3>스티커 <small>${(h.stickers || []).length} / 30</small></h3><p class="hint">홈 아무 데나 붙여요. 끌어서 옮기고, 오른쪽 아래 모서리로 크기를 바꿔요. 스티커는 눌러도 아래 단추를 막지 않아요.</p>
        <div class="stkpal"><label class="stkc" title="새 스티커 색"><input type="color" id="stkc" value="${esc(stColor)}"></label>${Object.keys(STK).map(k => `<button type="button" data-stadd="${k}" title="${STK_NAME[k]}"><svg viewBox="0 0 24 24" fill="currentColor" color="${esc(stColor)}">${STK[k]}</svg></button>`).join('')}</div>
        <form class="stktext" id="stktext" autocomplete="off"><input class="win2 url" id="stkt" maxlength="30" placeholder="글자 스티커 (예: 오늘도 화이팅)"><button class="btn sm" type="submit">글자 붙이기</button><button class="btn sm" type="button" id="stkimg">이미지 스티커</button></form>
        <div class="stboard" id="stboard"></div>
        <div id="stkctl"></div></div>
      <div class="grp"><h3>검색창 모양</h3>
        <div class="sbgal" data-sbgal>${SB.map(([k, n]) => `<button type="button" data-sbs="${k}" class="${h.searchbox.shape === k ? 'on' : ''}"><span class="sbm sbm-${k}"><i></i><em>검색</em></span><b>${n}</b></button>`).join('')}</div>
        <div class="two2"><div><h4>크기</h4>${seg('sb-size', h.searchbox.size, [['s', '작게'], ['m', '보통'], ['l', '크게']])}</div><div></div></div>
        <div class="two2"><div><h4>보이기</h4><label class="sw2 lbl"><input type="checkbox" id="sbshadow" ${h.searchbox.shadow ? 'checked' : ''}><i></i><span>그림자</span></label><label class="sw2 lbl"><input type="checkbox" id="sbicon" ${h.searchbox.icon ? 'checked' : ''}><i></i><span>돋보기 아이콘</span></label></div>
          <div><h4>안내 문구</h4><input class="win2 wide" id="sbph" maxlength="40" value="${esc(h.searchbox.ph)}" placeholder="비우면 '검색 또는 주소 입력'"></div></div></div>
      <div class="grp"><h3>위젯 <small>${h.widgets.length} / 30</small><span class="grow"></span>${seg('lay', h.layout === 'free' ? 'free' : 'stack', [['stack', '차례대로'], ['free', '자유 배치']])}</h3>
        ${h.layout === 'free' && h.widgets.length ? '<p class="hint">위젯을 끌어서 옮기고, 오른쪽 아래 모서리를 끌어 크기를 바꿔요. 칸에 딱 맞게 붙어요.</p><div class="board" id="board"></div>' : ''}
        ${h.widgets.length ? `<ul class="wlist">${h.widgets.map(wrow).join('')}</ul>` : '<p class="hint">위젯을 하나도 넣지 않으면 원래 새 탭 화면을 그대로 써요. 아래에서 넣거나 틀을 골라 보세요.</p>'}
        <h4 class="addh">넣기</h4><div class="wadd">${Object.keys(WG).map(t => `<button type="button" data-wadd="${t}">${wic(t)}<span>${WG[t][0]}</span></button>`).join('')}</div>
        <h4 class="addh">틀로 한 번에</h4><div class="wtpl">${HOME_TPL.map(([n], i) => `<button type="button" class="btn sm" data-wtpl="${i}">${n}</button>`).join('')}${h.widgets.length ? '<button type="button" class="btn sm danger" id="wclear">모두 빼기</button>' : ''}</div></div>`;
    const th = $('[data-bgthumb]'); if (th) th.src = imgUrl(b.img);
    document.querySelectorAll('[data-wthumb]').forEach(im => { im.src = imgUrl(im.dataset.wthumb); });
    drawBoard(); drawStk();
  }
  $('#et-home').addEventListener('click', async e => {
    const sb = e.target.closest('[data-seg] [data-v]');
    if (sb) {
      const k = sb.closest('[data-seg]').dataset.seg, v = sb.dataset.v, li = sb.closest('[data-wi]');
      if (li) change(d => { d.home.widgets[+li.dataset.wi][k] = v; });
      else if (k.startsWith('lk-')) change(d => { d.home.look[k.slice(3)] = v; });
      else if (k.startsWith('sb-')) change(d => { d.home.searchbox[k.slice(3)] = v; });
      else if (k === 'stkf') change(d => { d.home.stickers[STSEL].f = v; });
      else if (k === 'lay') change(d => { if (v === 'free' && d.home.layout !== 'free') placeStack(d.home.widgets); d.home.layout = v; });
      else change(d => { if (k === 'bgtype') d.home.bg.type = v; else d.home.bg[k] = v; if (k === 'bgtype' && v === 'image' && !d.home.bg.dim) d.home.bg.dim = 20; if (k === 'bgtype' && v === 'image') d.home.bg.tone = 'light'; });
      drawHome(); return;
    }
    const mv = e.target.closest('[data-wmv]'); if (mv) { const i = +mv.closest('[data-wi]').dataset.wi, j = i + +mv.dataset.wmv; change(d => { const l = d.home.widgets; [l[i], l[j]] = [l[j], l[i]]; }); drawHome(); return; }
    const del = e.target.closest('[data-wdel]'); if (del) { const i = +del.closest('[data-wi]').dataset.wi; change(d => { d.home.widgets.splice(i, 1); }); drawHome(); return; }
    const sbs = e.target.closest('[data-sbs]'); if (sbs) { change(d => { d.home.searchbox.shape = sbs.dataset.sbs; }); drawHome(); return; }
    const sa = e.target.closest('[data-stadd]'); if (sa) { addStk({ k: 'shape', s: sa.dataset.stadd, c: stColor, z: 96 }); return; }
    if (e.target.id === 'stkimg') { const r = await call('fdev-bg-pick'); if (!r) return; if (r.err) { toast(r.err); return; } addStk({ k: 'image', img: r.name, z: 180 }); return; }
    const sc = e.target.closest('[data-stact]'); if (sc) { stkAct(sc.dataset.stact); return; }
    const wp = e.target.closest('[data-wpick]'); if (wp) { const i = +wp.closest('[data-wi]').dataset.wi; const r = await call('fdev-bg-pick'); if (!r) return; if (r.err) { toast(r.err); return; } change(d => { d.home.widgets[i].img = r.name; }); drawHome(); return; }
    const dq = e.target.closest('[data-ddq]'); if (dq) {
      const i = +dq.closest('[data-wi]').dataset.wi, n = new Date(), v = dq.dataset.ddq, p2 = x => String(x).padStart(2, '0'); let dt;
      const LUNAR = ['2027-02-07', '2028-01-27'];   // 한국천문연구원 기준. 지난 뒤에는 직접 고르게 한다
      if (v === 'lunar') { dt = LUNAR.find(x => x >= `${n.getFullYear()}-${p2(n.getMonth() + 1)}-${p2(n.getDate())}`) || ''; if (!dt) { toast('설날 날짜는 달력에서 직접 골라 주세요.'); return; } }
      else if (v[0] === '+') { const x = new Date(n.getFullYear(), n.getMonth(), n.getDate() + +v.slice(1)); dt = `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`; }
      else { let y = n.getFullYear(); if (`${p2(n.getMonth() + 1)}-${p2(n.getDate())}` > v) y++; dt = `${y}-${v}`; }
      const name = dq.textContent.replace('다음 ', '').replace(' 뒤', '');
      change(d => { d.home.widgets[i].date = dt; if (!d.home.widgets[i].text) d.home.widgets[i].text = name; }); drawHome(); return;
    }
    const add = e.target.closest('[data-wadd]'); if (add) { if (D.home.widgets.length >= 30) { toast('위젯은 30개까지 넣을 수 있어요.'); return; } change(d => { d.home.widgets.push(newW(add.dataset.wadd)); }); drawHome(); return; }
    const tp = e.target.closest('[data-wtpl]'); if (tp) { if (D.home.widgets.length && !confirm('지금 위젯을 빼고 이 틀로 바꿀까요?')) return; change(d => { d.home.widgets = HOME_TPL[+tp.dataset.wtpl][1].map(w => ({ ...newW(w.type), ...w })); }); drawHome(); return; }
    if (e.target.id === 'wclear') { change(d => { d.home.widgets = []; }); drawHome(); return; }
    if (e.target.id === 'bgpick') { const r = await call('fdev-bg-pick'); if (!r) return; if (r.err) { toast(r.err); return; } change(d => { d.home.bg.img = r.name; }); drawHome(); }
  });
  $('#et-home').addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.bgc) { change(d => { d.home.bg[t.dataset.bgc] = t.value; }, t.dataset.moving === '1'); t.dataset.moving = '1'; }
    else if (t.id === 'lkr' || t.id === 'lko') { const key = t.id === 'lkr' ? 'radius' : 'opacity'; change(d => { d.home.look[key] = +t.value; }, t.dataset.moving === '1'); t.dataset.moving = '1'; t.closest('div').querySelector('small').textContent = t.value + (key === 'opacity' ? '%' : ''); }
    else if (t.id === 'bgdim') { change(d => { d.home.bg.dim = +t.value; }, t.dataset.moving === '1'); t.dataset.moving = '1'; t.closest('div').querySelector('small').textContent = t.value + '%'; }
    else if (t.id === 'stkc') { stColor = t.value; document.querySelectorAll('[data-stadd] svg').forEach(sv => sv.setAttribute('color', stColor)); }
    else if (t.dataset.stv) { const key = t.dataset.stv, v = ['z', 'r', 'o'].includes(key) ? +t.value : t.value; if (key === 't' && !v.trim()) return; change(d => { d.home.stickers[STSEL][key] = v; }, t.dataset.moving === '1'); t.dataset.moving = '1'; const el = $(`#stboard [data-sk="${STSEL}"]`); if (el) { if (key === 't') el.querySelector('.skt').textContent = v; placeStk(el, D.home.stickers[STSEL], $('#stboard').clientWidth / 1280); if (key === 'c' && el.querySelector('svg')) el.querySelector('svg').setAttribute('color', v); } }
    else if (t.id === 'sbph') { change(d => { d.home.searchbox.ph = t.value.slice(0, 40); }, t.dataset.moving === '1'); t.dataset.moving = '1'; }
    else if (t.dataset.wurl !== undefined) { /* 주소는 칸을 떠날 때 검사 */ }
    else if (t.dataset.wtext !== undefined) { const i = +t.closest('[data-wi]').dataset.wi; change(d => { d.home.widgets[i].text = t.value; }, t.dataset.moving === '1'); t.dataset.moving = '1'; }
  });
  $('#et-home').addEventListener('submit', e => {
    const f = e.target.closest('.wlkadd'); if (!f) return; e.preventDefault();
    const i = +f.closest('[data-wi]').dataset.wi, n = f.querySelector('[data-wlkn]').value.trim(), u = toUrl(f.querySelector('[data-wlku]').value);
    if (!u) { toast('주소를 확인해 주세요.'); return; }
    change(d => { const w = d.home.widgets[i]; w.items = (w.items || []).concat({ name: (n || new URL(u).hostname.replace(/^www\./, '')).slice(0, 20), url: u }).slice(0, 30); }); drawHome(); drawPreview();
  });
  $('#et-home').addEventListener('click', e => {
    const b = e.target.closest('[data-wlkdel]'); if (!b) return;
    const i = +b.closest('[data-wi]').dataset.wi, k = +b.dataset.wlkdel;
    change(d => { d.home.widgets[i].items.splice(k, 1); }); drawHome(); drawPreview();
  });
  $('#et-home').addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'sbshadow' || t.id === 'sbicon') { const k = t.id === 'sbshadow' ? 'shadow' : 'icon', v = t.checked; change(d => { d.home.searchbox[k] = v; }); return; }
    if (t.dataset.wdate !== undefined) { const i = +t.closest('[data-wi]').dataset.wi, v = /^\d{4}-\d{2}-\d{2}$/.test(t.value) ? t.value : ''; change(d => { d.home.widgets[i].date = v; }); return; }
    if (t.dataset.wurl !== undefined) { const i = +t.closest('[data-wi]').dataset.wi; let v = t.value.trim(); if (v && !/^https?:\/\//i.test(v)) v = 'https://' + v; if (v) { try { const u = new URL(v); if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw 0; v = u.href; } catch (x) { toast('주소를 확인해 주세요.'); t.value = D.home.widgets[i].url || ''; return; } } t.value = v; change(d => { d.home.widgets[i].url = v; }); return; }
    if (t.dataset) delete t.dataset.moving;
  });
  /* ---------- 스티커판 ---------- */
  function addStk(o) {
    if ((D.home.stickers || []).length >= 30) { toast('스티커는 30개까지 붙일 수 있어요.'); return; }
    change(d => { d.home.stickers = d.home.stickers || []; d.home.stickers.push({ x: 50 + Math.round(Math.random() * 20 - 10), y: 40 + Math.round(Math.random() * 20 - 10), r: 0, o: 100, c: stColor, ...o }); });
    STSEL = D.home.stickers.length - 1; drawHome();
  }
  function drawStk() {
    const bd = $('#stboard'); if (!bd) return;
    const h = D.home, b = h.bg, list = h.stickers || [];
    bd.className = 'stboard bg-' + b.type;
    bd.style.setProperty('--h1', b.c1); bd.style.setProperty('--h2', b.type === 'gradient' ? b.c2 : b.c1);
    bd.style.backgroundImage = b.type === 'image' && b.img ? `url("${imgUrl(b.img)}")` : '';
    const sc = bd.clientWidth / 1280 || .4;
    bd.innerHTML = '<div class="stghost"><i></i><b></b></div>' + list.map((k, i) => `<div class="sk ${i === STSEL ? 'sel' : ''}" data-sk="${i}">${k.k === 'shape' ? `<svg viewBox="0 0 24 24" fill="currentColor" color="${esc(k.c)}">${STK[k.s] || ''}</svg>` : k.k === 'text' ? `<span class="skt f-${esc(k.f || 'round')}">${esc(k.t)}</span>` : `<img data-skimg="${esc(k.img)}" alt="">`}<i class="rs" data-skrs></i></div>`).join('');
    bd.querySelectorAll('[data-sk]').forEach(el => placeStk(el, list[+el.dataset.sk], sc));
    bd.querySelectorAll('[data-skimg]').forEach(im => { im.src = imgUrl(im.dataset.skimg); });
    const k = list[STSEL];
    $('#stkctl').innerHTML = k ? `<div class="stkctl"><b>${k.k === 'shape' ? STK_NAME[k.s] + ' 스티커' : k.k === 'text' ? '글자 스티커' : '이미지 스티커'}</b>
      <label>크기<input type="range" min="16" max="480" data-stv="z" value="${k.z}"></label><label>회전<input type="range" min="-180" max="180" data-stv="r" value="${k.r}"></label><label>투명도<input type="range" min="20" max="100" data-stv="o" value="${k.o}"></label>
      ${k.k !== 'image' ? `<label>색<input type="color" data-stv="c" value="${esc(k.c)}"></label>` : ''}
      ${k.k === 'text' ? `<label class="wide">글자<input class="win2 url" data-stv="t" maxlength="30" value="${esc(k.t)}"></label>${seg('stkf', k.f || 'round', [['round', '둥근'], ['bold', '굵게'], ['hand', '손글씨']])}` : ''}
      <span class="acts"><button type="button" class="btn sm" data-stact="front">앞으로</button><button type="button" class="btn sm" data-stact="back">뒤로</button><button type="button" class="btn sm" data-stact="dup">복제</button><button type="button" class="btn sm danger" data-stact="del">떼기</button></span></div>` : (list.length ? '<p class="hint">스티커를 누르면 크기, 회전, 색을 바꿀 수 있어요.</p>' : '');
  }
  function placeStk(el, k, sc) {
    el.style.left = k.x + '%'; el.style.top = k.y + '%'; el.style.opacity = String(k.o / 100);
    el.style.transform = `translate(-50%, -50%) rotate(${k.r}deg)`;
    if (k.k === 'text') { const t = el.querySelector('.skt'); t.style.fontSize = Math.max(6, Math.round(k.z / 4 * sc)) + 'px'; t.style.background = k.c; t.style.color = textOn(k.c); el.style.width = ''; }
    else el.style.width = Math.max(8, Math.round(k.z * sc)) + 'px';
  }
  function stkAct(a) {
    const i = STSEL, n = D.home.stickers.length; if (i < 0) return;
    if (a === 'del') { change(d => { d.home.stickers.splice(i, 1); }); STSEL = -1; }
    else if (a === 'dup') { if (n >= 30) { toast('스티커는 30개까지 붙일 수 있어요.'); return; } change(d => { const c = clone(d.home.stickers[i]); c.x = Math.min(100, c.x + 4); c.y = Math.min(100, c.y + 4); d.home.stickers.push(c); }); STSEL = n; }
    else if (a === 'front' && i < n - 1) { change(d => { const l = d.home.stickers; l.push(l.splice(i, 1)[0]); }); STSEL = n - 1; }
    else if (a === 'back' && i > 0) { change(d => { const l = d.home.stickers; l.unshift(l.splice(i, 1)[0]); }); STSEL = 0; }
    drawHome();
  }
  let skDrag = null;
  $('#et-home').addEventListener('pointerdown', e => {
    const el = e.target.closest('#stboard [data-sk]');
    if (!el) { if (e.target.closest('#stboard')) { STSEL = -1; drawStk(); } return; }
    e.preventDefault();
    const i = +el.dataset.sk, k = D.home.stickers[i], bd = $('#stboard').getBoundingClientRect();
    if (k.lock) { if (STSEL !== i) { STSEL = i; drawStk(); } return; }
    if (STSEL !== i) { STSEL = i; drawStk(); }
    const el2 = $(`#stboard [data-sk="${i}"]`);
    skDrag = { i, el: el2, rs: !!e.target.closest('[data-skrs]'), sx: e.clientX, sy: e.clientY, bw: bd.width, bh: bd.height, o: { x: k.x, y: k.y, z: k.z }, n: { x: k.x, y: k.y, z: k.z } };
    try { el2.setPointerCapture(e.pointerId); } catch (x) {} el2.classList.add('drag');
  });
  $('#et-home').addEventListener('pointermove', e => {
    if (!skDrag) return; const g = skDrag, dx = e.clientX - g.sx, dy = e.clientY - g.sy, sc = g.bw / 1280;
    if (g.rs) g.n.z = Math.max(16, Math.min(480, Math.round(g.o.z + (dx + dy) / sc / 1.4)));
    else { g.n.x = Math.max(0, Math.min(100, Math.round(g.o.x + dx / g.bw * 100))); g.n.y = Math.max(0, Math.min(100, Math.round(g.o.y + dy / g.bh * 100))); }
    placeStk(g.el, { ...D.home.stickers[g.i], ...g.n }, sc);
  });
  const skEnd = () => { if (!skDrag) return; const g = skDrag; skDrag = null; g.el.classList.remove('drag'); const o = g.o, n = g.n; if (o.x === n.x && o.y === n.y && o.z === n.z) return; change(d => { Object.assign(d.home.stickers[g.i], n); }); drawStk(); };
  $('#et-home').addEventListener('pointerup', skEnd); $('#et-home').addEventListener('pointercancel', skEnd);
  $('#et-home').addEventListener('submit', e => { if (e.target.id !== 'stktext') return; e.preventDefault(); const t = $('#stkt').value.trim(); if (!t) return; addStk({ k: 'text', t: t.slice(0, 30), c: stColor, z: 120, f: 'round' }); });
  /* 배치판: 끌어서 옮기기 · 오른쪽 아래 모서리로 크기 바꾸기 (12칸에 맞춰 붙는다) */
  const RH = 24;
  function drawBoard() {
    const bd = $('#board'); if (!bd) return;
    const ws = D.home.widgets, rows = Math.max(14, bottom(ws) + 4);
    bd.style.height = rows * RH + 'px';
    bd.innerHTML = ws.map((w, i) => `<div class="bx st-${w.style}" data-bi="${i}" title="${esc(WG[w.type][0])}">${wic(w.type)}<span>${esc(w.type === 'note' && w.text ? w.text.slice(0, 16) : WG[w.type][0])}</span><i class="rs" data-rs></i></div>`).join('');
    bd.querySelectorAll('[data-bi]').forEach(el => placeBox(el, ws[+el.dataset.bi]));
  }
  function placeBox(el, w) { const cw = 100 / 12; el.style.left = (w.x * cw) + '%'; el.style.width = (Math.min(w.w, 12 - w.x) * cw) + '%'; el.style.top = (w.y * RH) + 'px'; el.style.height = (w.h * RH) + 'px'; }
  let drag = null;
  $('#et-home').addEventListener('pointerdown', e => {
    const el = e.target.closest('#board [data-bi]'); if (!el || e.button !== 0) return;
    e.preventDefault();
    const i = +el.dataset.bi, w = D.home.widgets[i], bd = $('#board');
    if (w.lock) { toast('잠근 위젯이에요. 레이어에서 잠금을 풀면 옮길 수 있어요.'); return; }
    drag = { el, i, rs: !!e.target.closest('[data-rs]'), sx: e.clientX, sy: e.clientY, cw: bd.clientWidth / 12, o: { x: w.x, y: w.y, w: w.w, h: w.h }, n: { x: w.x, y: w.y, w: w.w, h: w.h } };
    el.classList.add('drag'); try { el.setPointerCapture(e.pointerId); } catch (x) {}
  });
  $('#et-home').addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = Math.round((e.clientX - drag.sx) / drag.cw), dy = Math.round((e.clientY - drag.sy) / RH), o = drag.o, n = drag.n;
    if (drag.rs) { n.w = Math.max(1, Math.min(12 - o.x, o.w + dx)); n.h = Math.max(1, Math.min(12, o.h + dy)); }
    else { n.x = Math.max(0, Math.min(12 - o.w, o.x + dx)); n.y = Math.max(0, Math.min(40 - o.h, o.y + dy)); }
    placeBox(drag.el, n);
  });
  const endDrag = () => {
    if (!drag) return; const g = drag; drag = null; g.el.classList.remove('drag');
    const o = g.o, n = g.n; if (o.x === n.x && o.y === n.y && o.w === n.w && o.h === n.h) return;
    change(d => { Object.assign(d.home.widgets[g.i], n); }); drawHome();
  };
  $('#et-home').addEventListener('pointerup', endDrag); $('#et-home').addEventListener('pointercancel', endDrag);
  /* ---------- 개발자: 검색 단축어 (스타일에 들어감) · 요소 숨기기 · 사이트 CSS · Finder CSS (이 컴퓨터에만) ---------- */
  const KW_EX = [['yt', '유튜브', 'https://www.youtube.com/results?search_query=%s'], ['n', '네이버', 'https://search.naver.com/search.naver?query=%s'], ['g', '구글', 'https://www.google.com/search?q=%s'], ['w', '위키백과', 'https://ko.wikipedia.org/w/index.php?search=%s'], ['gh', 'GitHub', 'https://github.com/search?q=%s'], ['mdn', 'MDN', 'https://developer.mozilla.org/ko/search?q=%s']];
  let LOC = { uiCss: '', siteCss: {}, hide: {}, off: false, offSites: [] }, siteSel = '', dirty = { site: false, ui: false }, pvT = 0;
  const SNIP_SITE = [['글자 크게', 'body { font-size: 18px !important; }'], ['줄 간격 넓게', 'p, li { line-height: 1.9 !important; }'], ['내용 넓게', 'main, article, .container { max-width: none !important; }'], ['움직임 끄기', '*, *::before, *::after { animation: none !important; transition: none !important; }'], ['고정 머리말 풀기', 'header, nav { position: static !important; }'], ['사진 흐리게', 'img, video { opacity: .25 !important; }'], ['어둡게 뒤집기', 'html { filter: invert(1) hue-rotate(180deg); } img, video { filter: invert(1) hue-rotate(180deg); }']];
  const SNIP_UI = [['탭 글자 굵게', '.tab .tt { font-weight: 700; }'], ['탭 모서리 각지게', '.tab { border-radius: 0 !important; }'], ['지금 탭 강조', '.tab.on { box-shadow: inset 0 -2px 0 currentColor; }'], ['주소창 크게', '#omni { font-size: 15px; }'], ['추천 창 그림자 없애기', '#sugg { box-shadow: none; }']];
  const SEL_UI = [['#strip', '탭 줄'], ['.tab', '탭'], ['.tab .tt', '탭 제목'], ['.tab.on', '지금 탭'], ['#bar', '주소 줄'], ['#omni', '주소창'], ['#sugg', '추천 창']];
  const insertAt = (ta, text) => { const a = ta.selectionStart, pre = ta.value.slice(0, a); ta.setRangeText((pre && !pre.endsWith('\n') ? '\n' : '') + text, a, ta.selectionEnd, 'end'); ta.focus(); ta.dispatchEvent(new Event('input', { bubbles: true })); };
  let kwEdit = -1, lookSel = '', lookT = 0;
  const LK0 = { size: 100, line: 'auto', width: 'auto', font: 'auto', bg: '', fg: '', link: '', img: 'auto', motion: 'auto', weight: 'auto', under: 'auto' };
  const LK_PRE = [['눈 편하게', { bg: '#f6f1e7', fg: '#3b3326', link: '#8a5a16', line: 'wide' }], ['어둡게', { bg: '#17181c', fg: '#e3e5e8', link: '#8ab4f8' }], ['크게 읽기', { size: 125, line: 'wide', width: 'read' }], ['집중', { img: 'dim', motion: 'off', width: 'read' }]];
  const lseg = (k, v, opts) => `<div class="seg" data-lk="${k}">${opts.map(([x, l]) => `<button type="button" data-v="${x}" class="${v === x ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const lcol = (k, v, name) => `<div class="lcol"><label class="crow"><input type="color" data-lkc="${k}" value="${v || (k === 'bg' ? '#ffffff' : k === 'fg' ? '#1f2328' : '#1a73e8')}"><span>${name}</span></label>${v ? `<button type="button" class="lnk" data-lkx="${k}">원래대로</button>` : '<small>원래대로</small>'}</div>`;
  function overHtml() {
    const L = LOC, hs = [...new Set([...Object.keys(L.look || {}), ...Object.keys(L.siteCss || {}), ...Object.keys(L.hide || {})])].sort();
    if (!hs.length) return '';
    return `<div class="grp"><h3>내가 바꾼 사이트 <small>${hs.length}곳</small></h3><ul class="ovl">${hs.map(h => { const off = (L.offSites || []).includes(h) || L.off;
      const bd = [(L.look || {})[h] ? '<span class="bdg">모양</span>' : '', (L.siteCss || {})[h] ? '<span class="bdg">CSS</span>' : '', (L.hide || {})[h] ? `<span class="bdg">숨김 ${L.hide[h].length}</span>` : ''].join('');
      return `<li class="${off ? 'off' : ''}"><b>${esc(h)}</b>${bd}<span class="grow"></span><label class="tgl sm" title="이 사이트에 적용"><input type="checkbox" data-siteoff="${esc(h)}" ${(L.offSites || []).includes(h) ? '' : 'checked'}><span></span></label><button type="button" class="ibtn" data-ovopen="${esc(h)}" title="열기"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></button><button type="button" class="ibtn" data-ovlook="${esc(h)}" title="모양 바꾸기"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg></button><button type="button" class="ibtn" data-ovclr="${esc(h)}" title="이 사이트 것 모두 지우기"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button></li>`; }).join('')}</ul></div>`;
  }
  function lookHtml() {
    const hosts = Object.keys(LOC.look || {}), o = { ...LK0, ...((LOC.look || {})[lookSel] || {}) };
    return `<div class="grp" id="lookgrp"><h3>사이트 모양 <small>코드 없이 · 이 컴퓨터에만</small></h3><p class="hint">사이트를 고르고 아래 값을 바꾸면 열린 탭에 바로 보여요. 페이지 단추 메뉴의 <b>이 사이트 모양 바꾸기</b> 로도 여기에 올 수 있어요.</p>
      <div class="sitebar">${hosts.map(h => `<button type="button" class="chip ${h === lookSel ? 'on' : ''}" data-lks="${esc(h)}">${esc(h)}</button>`).join('')}<button type="button" class="chip ${lookSel && !hosts.includes(lookSel) ? 'on' : ''}" data-lks="">+ 새 사이트</button></div>
      <div class="hostrow"><input class="win2 wide" id="lookhost" value="${esc(lookSel)}" placeholder="사이트 주소 (예: naver.com)"><button type="button" class="btn sm" id="lookgo">고르기</button></div>
      ${lookSel ? `<div class="lkbody">
        <div class="lkpre"><small>한 번에:</small>${LK_PRE.map(([n], i) => `<button type="button" class="chip" data-lkp="${i}">${n}</button>`).join('')}<span class="grow"></span><button type="button" class="btn sm" id="lookreset">모두 원래대로</button></div>
        <div class="lkrow"><h4>글자 크기 <small id="lksz">${o.size}%</small></h4><input type="range" min="80" max="160" step="5" id="lksize" value="${o.size}"></div>
        <div class="lkrow"><h4>글꼴</h4>${lseg('font', o.font, [['auto', '원래대로'], ['sans', '고딕'], ['rounded', '둥근'], ['serif', '명조'], ['mono', '고정폭']])}</div>
        <div class="lkrow two2"><div><h4>글자 굵기</h4>${lseg('weight', o.weight, [['auto', '원래대로'], ['bold', '굵게']])}</div><div><h4>링크 밑줄</h4>${lseg('under', o.under, [['auto', '원래대로'], ['always', '항상'], ['never', '없애기']])}</div></div>
        <div class="lkrow two2"><div><h4>줄 간격</h4>${lseg('line', o.line, [['auto', '원래대로'], ['wide', '넓게'], ['wider', '아주 넓게']])}</div><div><h4>내용 폭</h4>${lseg('width', o.width, [['auto', '원래대로'], ['read', '좁게'], ['full', '가득']])}</div></div>
        <div class="lkrow two2"><div><h4>사진</h4>${lseg('img', o.img, [['auto', '그대로'], ['dim', '흐리게'], ['hide', '숨기기']])}</div><div><h4>움직임</h4>${lseg('motion', o.motion, [['auto', '그대로'], ['off', '멈추기']])}</div></div>
        <div class="lkrow"><h4>색</h4><div class="lcols">${lcol('bg', o.bg, '배경')}${lcol('fg', o.fg, '글자')}${lcol('link', o.link, '링크')}</div></div>
      </div>` : ''}</div>`;
  }
  async function lookSet(patch, quiet) {
    const o = { ...LK0, ...((LOC.look || {})[lookSel] || {}), ...patch };
    const r = await call('fdev-local-set', { look: { host: lookSel, v: o } });
    if (r && r.err) { toast(r.err); return; } LOC = r; if (!quiet) drawDev();
  }
  /** CSS 괄호 짝 검사: 틀린 줄 번호를 돌려준다 (주석과 따옴표 안은 건너뛴다) */
  function cssCheck(src) {
    let d = 0, line = 1, open = [], q = '', cm = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i], n = src[i + 1];
      if (c === '\n') line++;
      if (cm) { if (c === '*' && n === '/') { cm = false; i++; } continue; }
      if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
      if (c === '/' && n === '*') { cm = true; i++; continue; }
      if (c === '"' || c === "'") { q = c; continue; }
      if (c === '{') { d++; open.push(line); } else if (c === '}') { d--; open.pop(); if (d < 0) return { line, msg: `${line}번째 줄에 여는 괄호 없이 } 가 있어요.` }; }
    }
    if (cm) return { line, msg: '주석 /* 가 닫히지 않았어요.' };
    if (d > 0) return { line: open[open.length - 1], msg: `${open[open.length - 1]}번째 줄의 { 가 닫히지 않았어요.` };
    return null;
  }
  async function drawCounts() {
    for (const g of document.querySelectorAll('#et-dev .hidegrp[data-host]')) {
      const n = await call('fdev-local-count', g.dataset.host).catch(() => null);
      g.querySelectorAll('.hrow').forEach((r, i) => { const b = r.querySelector('.cnt'); if (!b) return; if (!n) { b.textContent = ''; b.className = 'cnt'; return; } const v = n[i]; b.textContent = v < 0 ? '틀린 선택자' : v === 0 ? '이 페이지에 없음' : v + '개 숨김'; b.className = 'cnt ' + (v > 0 ? 'ok' : 'bad'); });
    }
  }
  const offFor = h => LOC.off || (LOC.offSites || []).includes(h);
  const normHost = v => String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[\/?#:].*$/, '');
  if (window.finderInt && finderInt.onFdevLocal) finderInt.onFdevLocal(d => {
    if (!d) return; LOC = d;
    const a = document.activeElement, busy = dirty.site || dirty.ui || (a && $('#et-dev').contains(a) && /INPUT|TEXTAREA/.test(a.tagName));
    if (!busy && D) drawDev();
  });
  async function takeFocus() {
    const f = await call('fdev-focus').catch(() => null); if (!f || f.tab !== 'dev') return;
    lookSel = f.host || ''; const b = document.querySelector('[data-et="dev"]'); if (b) b.click(); drawDev();
    setTimeout(() => { const g = $('#lookgrp'); if (g) g.scrollIntoView({ block: 'start' }); }, 50);
  }
  if (window.finderInt && finderInt.onFdevFocus) finderInt.onFdevFocus(takeFocus);
  async function loadLocal() { try { LOC = (await call('fdev-local')) || LOC; } catch (e) {} drawDev(); }
  function drawDev() {
    if (!D) return;
    const kw = D.dev.keywords || [], hosts = Object.keys(LOC.hide || {}), sites = Object.keys(LOC.siteCss || {});
    if (siteSel === null) siteSel = '';
    $('#et-dev').innerHTML = `
      <div class="devtop"><label class="tgl"><input type="checkbox" id="devoff" ${LOC.off ? '' : 'checked'}><span></span>내 CSS 와 숨기기 켜기</label><span class="grow"></span><button type="button" class="btn sm" id="devimp">백업 불러오기</button><button type="button" class="btn sm" id="devexp">백업 저장</button></div>
      ${overHtml()}
      ${lookHtml()}
      ${LOC.off ? '<p class="note">지금은 모두 꺼져 있어요. 사이트와 Finder 가 원래 모습으로 보여요.</p>' : ''}
      <div class="grp"><h3>검색 단축어 <small>${kw.length} / 30</small></h3><p class="hint">주소창에 <code>단축어 검색어</code> 를 치면 그 사이트에서 바로 검색해요. 예: <code>yt 고양이</code>. 주소의 <code>%s</code> 자리에 검색어가 들어가요. 단축어는 스타일에 들어가서 내보내기로 나눌 수 있어요.</p>
        ${kw.length ? `<ul class="lklist">${kw.map((k, i) => `<li data-ki="${i}" class="${i === kwEdit ? 'editing' : ''}"><code class="kwk">${esc(k.k)}</code><span class="kwn">${esc(k.name)}</span><span class="kwu">${esc(k.url)}</span><button type="button" class="ibtn" data-kwedit title="고치기"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg></button><button type="button" class="ibtn" data-kwdel title="빼기"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></li>`).join('')}</ul>` : ''}
        <form class="lkadd" id="kwadd" autocomplete="off"><input class="win2 kw" id="kwk" maxlength="12" placeholder="단축어"><input class="win2" id="kwn" maxlength="20" placeholder="이름"><input class="win2 url" id="kwu" placeholder="https://사이트/search?q=%s"><button class="btn sm" type="submit">${kwEdit >= 0 ? '고치기' : '넣기'}</button>${kwEdit >= 0 ? '<button class="btn sm" type="button" id="kwcancel">그만두기</button>' : ''}</form>
        <div class="kwex"><small>자주 쓰는 것:</small>${KW_EX.filter(([k]) => !kw.some(x => x.k === k)).map(([k, n]) => `<button type="button" class="chip" data-kwex="${k}">${esc(n)} <code>${k}</code></button>`).join('')}</div></div>
      <div class="grp"><h3>숨긴 요소 <small>이 컴퓨터에만</small></h3><p class="hint">아무 사이트에서나 주소창의 페이지 단추를 누르고 <b>요소 숨기기</b> 를 고른 뒤 거슬리는 부분을 누르면 그 사이트에서 계속 숨겨요. ↑ 키로 더 큰 부분을 고르고, Shift 를 누른 채 클릭하면 비슷한 것을 모두 숨겨요. 선택자를 누르면 고칠 수 있어요.</p>
        ${hosts.length ? hosts.map(h => `<div class="hidegrp ${offFor(h) ? 'off' : ''}" data-host="${esc(h)}"><div class="hh2"><b>${esc(h)}</b><small>${LOC.hide[h].length}개${offFor(h) ? ' · 꺼짐' : ''}</small><span class="grow"></span><label class="tgl sm" title="이 사이트에 적용"><input type="checkbox" data-siteoff="${esc(h)}" ${(LOC.offSites || []).includes(h) ? '' : 'checked'}><span></span></label><button type="button" class="btn sm" data-unhideall="${esc(h)}">모두 보이기</button></div>${LOC.hide[h].map(v => `<div class="hrow"><code title="눌러서 고치기">${esc(v)}</code><span class="cnt"></span><button type="button" class="ibtn" data-unhide="${esc(h)}" data-sel="${esc(v)}" title="다시 보이기"><svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div>`).join('')}</div>`).join('') : '<p class="hint">아직 숨긴 것이 없어요.</p>'}
        <details class="hideadd"><summary>선택자 직접 넣기</summary><div class="hostrow"><input class="win2" id="hidehost" placeholder="사이트 (예: naver.com)"><input class="win2" id="hidesel" placeholder="선택자 (예: .ad-banner)"><button type="button" class="btn sm" id="hideadd">넣기</button></div></details></div>
      <div class="grp"><h3>사이트 CSS <small>이 컴퓨터에만</small></h3><p class="hint">사이트마다 내 CSS 를 넣어 모양을 바꿔요. 쓰는 동안 열린 탭에 바로 보이고, 저장해야 남아요. naver.com 에 쓰면 m.naver.com 같은 하위 주소에도 들어가요. Ctrl+Enter 로 저장해요.</p>
        <div class="sitebar">${sites.map(h => `<button type="button" class="chip ${h === siteSel ? 'on' : ''}" data-site="${esc(h)}">${esc(h)}</button>`).join('')}<button type="button" class="chip ${siteSel ? '' : 'on'}" data-site="">+ 새 사이트</button></div>
        <div class="hostrow"><input class="win2 wide" id="sitehost" value="${esc(siteSel)}" placeholder="사이트 주소 (예: naver.com)" ${siteSel ? 'readonly' : ''}>${siteSel ? `<label class="tgl sm" title="이 사이트에 적용"><input type="checkbox" data-siteoff="${esc(siteSel)}" ${(LOC.offSites || []).includes(siteSel) ? '' : 'checked'}><span></span>적용</label>` : ''}<button type="button" class="btn sm" id="sitepick" title="그 사이트 탭에서 마우스로 골라 선택자를 넣어요"><svg viewBox="0 0 24 24"><path d="M4 4l7 17 2.5-7.5L21 11z"/></svg>페이지에서 고르기</button></div>
        <div class="snips">${SNIP_SITE.map(([n], i) => `<button type="button" class="chip" data-snip="site" data-i="${i}">${esc(n)}</button>`).join('')}</div>
        <textarea class="code" id="sitecss" spellcheck="false" placeholder="/* 예: 글자를 크게 */&#10;body { font-size: 18px !important; }">${esc(LOC.siteCss[siteSel] || '')}</textarea>
        <div class="jbar"><span class="hint" id="sitemsg"></span><span class="grow"></span>${siteSel ? '<button type="button" class="btn sm danger" id="sitedel">이 사이트 CSS 지우기</button>' : ''}<button type="button" class="btn sm pri" id="sitesave">저장하고 적용</button></div></div>
      <div class="grp"><h3>Finder 겉모습 CSS <small>이 컴퓨터에만</small></h3><p class="hint">스타일로 안 되는 곳까지 탭 줄과 주소 줄을 직접 고쳐요. 쓸 수 있는 이름: <code>#strip</code> 탭 줄, <code>.tab</code> <code>.tab.on</code> 탭, <code>#bar</code> 주소 줄, <code>#omni</code> 주소창, <code>#sugg</code> 추천 창. 잘못 쓰면 비우기로 되돌려요.</p>
         <div class="snips"><small>이름 넣기:</small>${SEL_UI.map(([v, n]) => `<button type="button" class="chip" data-selui="${v}" title="${esc(n)}"><code>${v}</code></button>`).join('')}</div>
        <div class="snips">${SNIP_UI.map(([n], i) => `<button type="button" class="chip" data-snip="ui" data-i="${i}">${esc(n)}</button>`).join('')}</div>
        <textarea class="code" id="uicss" spellcheck="false" placeholder="/* 예: 탭 글자 굵게 */&#10;.tab .tt { font-weight: 700; }">${esc(LOC.uiCss || '')}</textarea>
        <div class="jbar"><span class="hint" id="uimsg"></span><span class="grow"></span><button type="button" class="btn sm" id="uiclear">비우기</button><button type="button" class="btn sm pri" id="uisave">저장하고 적용</button></div></div>`;
    drawCounts();
  }
  $('#et-dev').addEventListener('submit', e => {
    if (e.target.id !== 'kwadd') return; e.preventDefault();
    const k = $('#kwk').value.trim().toLowerCase(), n = $('#kwn').value.trim(), u = $('#kwu').value.trim();
    if (!/^[\p{L}\p{N}!@#.]{1,12}$/u.test(k)) { toast('단축어는 띄어쓰기 없이 12자까지 써요.'); return; }
    if (!/^https?:\/\//i.test(u) || !u.includes('%s')) { toast('주소는 https:// 로 시작하고 검색어 자리에 %s 가 있어야 해요.'); return; }
    if ((D.dev.keywords || []).some((x, i) => x.k === k && i !== kwEdit)) { toast('이미 있는 단축어예요.'); return; }
    const ed = kwEdit; kwEdit = -1;
    change(d => { if (ed >= 0 && d.dev.keywords[ed]) d.dev.keywords[ed] = { k, name: n || k, url: u }; else d.dev.keywords = (d.dev.keywords || []).concat({ k, name: n || k, url: u }).slice(0, 30); }); drawDev();
  });
  $('#et-dev').addEventListener('click', async e => {
    const ex = e.target.closest('[data-kwex]'); if (ex) { const x = KW_EX.find(v => v[0] === ex.dataset.kwex); change(d => { d.dev.keywords = (d.dev.keywords || []).concat({ k: x[0], name: x[1], url: x[2] }).slice(0, 30); }); drawDev(); return; }
    const oo = e.target.closest('[data-ovopen]'); if (oo) { call('open', 'https://' + oo.dataset.ovopen + '/', true); toast(oo.dataset.ovopen + ' 를 새 탭에 열었어요.'); return; }
    const ol = e.target.closest('[data-ovlook]'); if (ol) { lookSel = ol.dataset.ovlook; drawDev(); setTimeout(() => { const g = $('#lookgrp'); if (g) g.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 30); return; }
    const oc = e.target.closest('[data-ovclr]'); if (oc) {
      const h = oc.dataset.ovclr, li = oc.closest('li');
      if (!li.classList.contains('ask')) { li.classList.add('ask'); oc.title = '한 번 더 누르면 지워요'; toast(h + ' 의 모양, CSS, 숨김을 모두 지우려면 한 번 더 누르세요.'); setTimeout(() => li.classList.remove('ask'), 3000); return; }
      LOC = await call('fdev-local-set', { clearHost: h }); if (lookSel === h) lookSel = ''; if (siteSel === h) siteSel = ''; drawDev(); toast(h + ' 를 원래대로 돌렸어요.'); return;
    }
    const ls = e.target.closest('[data-lks]'); if (ls) { lookSel = ls.dataset.lks; drawDev(); if (!lookSel) $('#lookhost').focus(); return; }
    if (e.target.id === 'lookgo') { const h = normHost($('#lookhost').value); if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) { toast('사이트 주소를 확인해 주세요. (예: naver.com)'); return; } lookSel = h; drawDev(); return; }
    const lk = e.target.closest('[data-lk] [data-v]'); if (lk) { lookSet({ [lk.closest('[data-lk]').dataset.lk]: lk.dataset.v }); return; }
    const lp = e.target.closest('[data-lkp]'); if (lp) { lookSet(LK_PRE[+lp.dataset.lkp][1]); return; }
    const lx = e.target.closest('[data-lkx]'); if (lx) { lookSet({ [lx.dataset.lkx]: '' }); return; }
    if (e.target.id === 'lookreset') { lookSet({ ...LK0 }); toast('이 사이트 모양을 원래대로 돌렸어요.'); return; }
    const ke = e.target.closest('[data-kwedit]'); if (ke) { kwEdit = +ke.closest('[data-ki]').dataset.ki; const k = D.dev.keywords[kwEdit]; drawDev(); $('#kwk').value = k.k; $('#kwn').value = k.name; $('#kwu').value = k.url; $('#kwu').focus(); return; }
    if (e.target.id === 'kwcancel') { kwEdit = -1; drawDev(); return; }
    const hc = e.target.closest('.hrow code'); if (hc) { const r = hc.closest('.hrow'); if (r.querySelector('input')) return; const inp = document.createElement('input'); inp.className = 'win2 selin'; inp.value = hc.textContent; inp.dataset.from = hc.textContent; inp.dataset.host = r.closest('[data-host]').dataset.host; hc.replaceWith(inp); inp.focus(); inp.select(); return; }
    if (e.target.id === 'hideadd') { const r = await call('fdev-local-set', { addHide: { host: normHost($('#hidehost').value), sel: $('#hidesel').value } }); if (r && r.err) { toast(r.err); return; } LOC = r; drawDev(); toast('넣었어요.'); return; }
    const kd = e.target.closest('[data-kwdel]'); if (kd) { const i = +kd.closest('[data-ki]').dataset.ki; change(d => { d.dev.keywords.splice(i, 1); }); drawDev(); return; }
    const uh = e.target.closest('[data-unhide]'); if (uh) { LOC = await call('fdev-local-set', { unhide: { host: uh.dataset.unhide, sel: uh.dataset.sel } }); drawDev(); toast('다시 보이게 했어요.'); return; }
    const ua = e.target.closest('[data-unhideall]'); if (ua) { LOC = await call('fdev-local-set', { unhide: { host: ua.dataset.unhideall } }); drawDev(); toast('이 사이트에서 숨긴 것을 모두 다시 보이게 했어요.'); return; }
    const st = e.target.closest('[data-site]'); if (st) { if (dirty.site) { call('fdev-local-preview', { site: null }); dirty.site = false; } siteSel = st.dataset.site; drawDev(); if (!siteSel) $('#sitehost').focus(); return; }
    const sn = e.target.closest('[data-snip]'); if (sn) { const ui = sn.dataset.snip === 'ui'; insertAt($(ui ? '#uicss' : '#sitecss'), (ui ? SNIP_UI : SNIP_SITE)[+sn.dataset.i][1] + '\n'); return; }
    const su = e.target.closest('[data-selui]'); if (su) { insertAt($('#uicss'), su.dataset.selui + ' {  }\n'); const ta = $('#uicss'); ta.selectionStart = ta.selectionEnd = ta.selectionEnd - 3; return; }
    if (e.target.closest('#sitepick')) {
      const h = normHost($('#sitehost').value); if (!h) { $('#sitemsg').textContent = '사이트 주소를 먼저 쓰세요.'; return; }
      $('#sitemsg').textContent = h + ' 탭에서 고르는 중이에요. Esc 로 그만둬요.';
      const r = await call('fdev-local-pick', h); if (!r || r.err) { $('#sitemsg').textContent = r ? r.err : ''; return; }
      const ta = $('#sitecss'); insertAt(ta, r.sel + ' {  }\n'); ta.selectionStart = ta.selectionEnd = ta.selectionEnd - 3; return;
    }
    if (e.target.id === 'devexp') { if (await call('fdev-local-export')) toast('백업 파일을 저장했어요.'); return; }
    if (e.target.id === 'devimp') { const r = await call('fdev-local-import'); if (!r) return; if (r.err) { toast(r.err); return; } LOC = r; drawDev(); toast('백업을 불러와서 지금 설정에 합쳤어요.'); return; }
    if (e.target.id === 'sitesave') { const bad = cssCheck($('#sitecss').value); if (bad) { $('#sitemsg').textContent = '저장하지 않았어요. ' + bad.msg; $('#sitemsg').classList.add('err'); return; } const h = normHost($('#sitehost').value); dirty.site = false; const r = await call('fdev-local-set', { site: { host: h, css: $('#sitecss').value } }); if (r && r.err) { $('#sitemsg').textContent = r.err; return; } LOC = r; siteSel = LOC.siteCss[h] ? h : ''; drawDev(); $('#sitemsg').textContent = '저장하고 열린 탭에 적용했어요.'; return; }
    if (e.target.id === 'sitedel') { LOC = await call('fdev-local-set', { site: { host: siteSel, css: '' } }); siteSel = ''; drawDev(); toast('지웠어요.'); return; }
    if (e.target.id === 'uisave') { const bad = cssCheck($('#uicss').value); if (bad) { $('#uimsg').textContent = '저장하지 않았어요. ' + bad.msg; $('#uimsg').classList.add('err'); return; } dirty.ui = false; LOC = await call('fdev-local-set', { uiCss: $('#uicss').value }); $('#uimsg').textContent = 'Finder 에 적용했어요.'; $('#uimsg').classList.remove('err'); return; }
    if (e.target.id === 'uiclear') { dirty.ui = false; $('#uicss').value = ''; LOC = await call('fdev-local-set', { uiCss: '' }); $('#uimsg').textContent = '비우고 원래대로 돌렸어요.'; }
  });
  $('#et-dev').addEventListener('input', e => {
    if (e.target.id === 'lksize') { $('#lksz').textContent = e.target.value + '%'; clearTimeout(lookT); const v = +e.target.value; lookT = setTimeout(() => lookSet({ size: v }, true), 150); return; }
    if (e.target.dataset.lkc) { clearTimeout(lookT); const k = e.target.dataset.lkc, v = e.target.value; lookT = setTimeout(() => lookSet({ [k]: v }, true), 120); return; }
    if (e.target.id === 'sitecss' || e.target.id === 'uicss') {
      const isSite = e.target.id === 'sitecss'; dirty[isSite ? 'site' : 'ui'] = true;
      const bad = cssCheck(e.target.value), m = $(isSite ? '#sitemsg' : '#uimsg');
      m.textContent = bad ? bad.msg : '미리 보는 중 · 저장 안 함'; m.classList.toggle('err', !!bad);
      clearTimeout(pvT); pvT = setTimeout(() => {
        if (isSite) { const h = normHost($('#sitehost').value); if (h) call('fdev-local-preview', { site: { host: h, css: $('#sitecss').value } }); }
        else call('fdev-local-preview', { ui: $('#uicss').value });
      }, 300);
    }
  });
  $('#et-dev').addEventListener('change', async e => {
    if (e.target.dataset.lkc || e.target.id === 'lksize') { setTimeout(drawDev, 200); return; }
    if (e.target.id === 'devoff') { LOC = await call('fdev-local-set', { off: !e.target.checked }); drawDev(); toast(LOC.off ? '내 CSS 와 숨기기를 모두 껐어요.' : '다시 켰어요.'); return; }
    if (e.target.dataset.siteoff) { const h = e.target.dataset.siteoff; LOC = await call('fdev-local-set', { siteOff: { host: h, off: !e.target.checked } }); drawDev(); }
  });
  $('#et-dev').addEventListener('keydown', async e => {
    if (e.target.classList.contains('selin')) {
      if (e.key === 'Escape') { e.preventDefault(); drawDev(); return; }
      if (e.key === 'Enter') { e.preventDefault(); const t = e.target; if (t.value.trim() === t.dataset.from) { drawDev(); return; } const r = await call('fdev-local-set', { editHide: { host: t.dataset.host, from: t.dataset.from, to: t.value } }); if (r && r.err) { toast(r.err); return; } LOC = r; drawDev(); toast('고쳤어요.'); return; }
    }
    if (e.key === 'Enter' && e.target.id === 'lookhost') { e.preventDefault(); $('#lookgo').click(); return; }
    if (e.key === 'Enter' && (e.target.id === 'hidesel' || e.target.id === 'hidehost')) { e.preventDefault(); $('#hideadd').click(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); if (e.target.id === 'sitecss') $('#sitesave').click(); if (e.target.id === 'uicss') $('#uisave').click(); }
    if (e.key === 'Tab' && !e.shiftKey && e.target.classList.contains('code')) { e.preventDefault(); const t = e.target; t.setRangeText('  ', t.selectionStart, t.selectionEnd, 'end'); }
  });
  /* ---------- 검색: 주소창 추천 창 · paticle.com 검색 결과 ---------- */
  function drawSearch() {
    const q = D.search;
    $('#et-search').innerHTML = `
      <div class="grp"><h3>주소창 추천 창</h3><p class="hint">주소창에 글을 쓰면 아래로 뜨는 추천 목록이에요.</p>${seg('sugg', q.sugg, [['list', '기본'], ['roomy', '넉넉하게'], ['compact', '촘촘하게']])}</div>
      <div class="grp"><h3>검색 결과 화면</h3><p class="hint">Finder 에서 Paticle 로 검색했을 때 나오는 결과 화면이에요. 색은 위 테마의 강조색과 선 색을 따라가요.</p>
        <h4>결과 배치</h4>${seg('layout', q.layout, [['list', '목록'], ['card', '카드'], ['compact', '촘촘하게']])}
        <div class="two2"><div><h4>제목 크기</h4>${seg('size', q.size, [['s', '작게'], ['m', '보통'], ['l', '크게']])}</div><div><h4>제목 색</h4>${seg('title', q.title, [['classic', '파란 링크'], ['accent', '강조색']])}</div></div>
        <div class="two2"><div><h4>화면 폭</h4>${seg('width', q.width, [['normal', '보통'], ['wide', '넓게'], ['center', '가운데']])}</div><div><h4>보이기</h4>
          <label class="sw2 lbl"><input type="checkbox" id="sfav" ${q.fav ? 'checked' : ''}><i></i><span>사이트 아이콘</span></label>
          <label class="sw2 lbl"><input type="checkbox" id="sbg" ${q.bg ? 'checked' : ''}><i></i><span>테마 배경색 깔기</span></label></div></div></div>`;
  }
  $('#et-search').addEventListener('click', e => { const b = e.target.closest('[data-seg] [data-v]'); if (!b) return; const k = b.closest('[data-seg]').dataset.seg; change(d => { d.search[k] = b.dataset.v; }); drawSearch(); });
  $('#et-search').addEventListener('change', e => { if (e.target.id === 'sfav' || e.target.id === 'sbg') { const k = e.target.id === 'sfav' ? 'fav' : 'bg', v = e.target.checked; change(d => { d.search[k] = v; }); } });
  function drawSearchPreview() {
    const q = D.search, pv = $('#pvsearch');
    ['accent', 'line', 'bar', 'strip', 'ink', 'dim'].forEach(k => pv.style.setProperty('--s-' + k, col(k)));
    pv.style.setProperty('--sr', D.theme.radius + 'px');
    pv.className = 'pvsearch ly-' + q.layout + ' sz-' + q.size + ' tt-' + q.title + ' wd-' + q.width + (q.fav ? '' : ' nofav') + (q.bg ? ' bg' : '') + ' sg-' + q.sugg;
    const R = [['Paticle Finder 공식 블로그', 'blog.paticle.com', '새로 나온 0.6 Aurora 에서 바뀐 점을 정리했어요. 스페이스, 보관함, 화면 공유가 새로워졌어요.'], ['브라우저 테마 만드는 법', 'docs.example.com', '색과 모서리, 단추 배치를 바꿔서 나만의 브라우저를 만드는 방법을 알아봐요.'], ['위키백과: 웹 브라우저', 'ko.wikipedia.org', '웹 브라우저는 웹 페이지를 보여 주는 프로그램이다. 대표적으로 크롬, 엣지, 사파리 등이 있다.']];
    pv.innerHTML = `<div class="sgmock"><div class="sgin">브라우저 테마</div><ul><li class="on"><i></i><b>브라우저 테마</b><small>Paticle 검색</small></li><li><i></i><b>브라우저 테마 만들기</b><small>docs.example.com</small></li><li><i></i><b>브라우저 테마 추천</b><small>Paticle 검색</small></li></ul></div>
      <div class="srmock"><div class="srq">브라우저 테마</div><div class="srtabs"><span class="on">전체</span><span>이미지</span><span>뉴스</span></div>${R.map(([t, h, d]) => `<div class="sri"><div class="sru"><i></i>${h}</div><div class="srt">${t}</div><div class="srd">${d}</div></div>`).join('')}</div>`;
  }
  /* 새 탭 홈 미리보기 (작게) */
  function pvStk(pv) {
    const list = D.home.stickers || []; if (!list.length) return;
    const L = document.createElement('div'); L.className = 'pvstk'; pv.appendChild(L);
    const sc = (pv.clientWidth || 500) / 1280;
    L.innerHTML = list.map((k, i) => `<div class="sk" data-pk="${i}">${k.k === 'shape' ? `<svg viewBox="0 0 24 24" fill="currentColor" color="${esc(k.c)}">${STK[k.s] || ''}</svg>` : k.k === 'text' ? `<span class="skt f-${esc(k.f || 'round')}">${esc(k.t)}</span>` : `<img data-pkimg="${esc(k.img)}" alt="">`}</div>`).join('');
    L.querySelectorAll('[data-pk]').forEach(el => placeStk(el, list[+el.dataset.pk], sc));
    L.querySelectorAll('[data-pkimg]').forEach(im => { im.src = imgUrl(im.dataset.pkimg); });
  }
  function drawHomePreview() {
    const h = D.home, b = h.bg, pv = $('#pvhome');
    const k = h.look || LOOK0;
    pv.className = 'pvhome bg-' + b.type + ' tone-' + (b.tone || 'dark') + ' w-' + k.width + ' gap-' + k.gap + ' pos-' + k.pos + ' ck-' + k.clock + ' ft-' + k.font;
    pv.style.setProperty('--pr', Math.round(k.radius / 2) + 'px'); pv.style.setProperty('--po', String(k.opacity / 100));
    pv.style.setProperty('--h1', b.c1); pv.style.setProperty('--h2', b.type === 'gradient' ? b.c2 : b.c1); pv.style.setProperty('--hdim', String((b.dim || 0) / 100));
    pv.style.backgroundImage = b.type === 'image' && b.img ? `linear-gradient(rgba(0,0,0,${(b.dim || 0) / 100}),rgba(0,0,0,${(b.dim || 0) / 100})), url("${imgUrl(b.img)}")` : '';
    $('#pvhnote').textContent = h.widgets.length ? '위젯 ' + h.widgets.length + '개' : '위젯이 없어서 원래 새 탭을 써요';
    if (h.layout === 'free' && h.widgets.length) { pv.innerHTML = `<div class="pvfree">${h.widgets.map((w, i) => `<div class="pw st-${w.style} t-${w.type}" data-pi="${i}">${wic(w.type)}<span>${esc(WG[w.type][0])}</span></div>`).join('')}</div>`; pv.querySelectorAll('[data-pi]').forEach(el => { const w = h.widgets[+el.dataset.pi]; el.style.left = (w.x / 12 * 100) + '%'; el.style.width = (Math.min(w.w, 12 - w.x) / 12 * 100) + '%'; el.style.top = (w.y * 13) + 'px'; el.style.height = (w.h * 13 - 4) + 'px'; }); pvStk(pv); return; }
    pv.innerHTML = h.widgets.length ? `<div class="pvg">${h.widgets.map(w => `<div class="pw sz-${w.size} st-${w.style} t-${w.type}">${wic(w.type)}<span>${esc(w.type === 'note' && w.text ? w.text.slice(0, 18) : w.type === 'greeting' ? '좋은 아침이에요' + (w.text ? ', ' + w.text + '님' : '') : WG[w.type][0])}</span></div>`).join('')}</div>` : '<div class="pvdef"><img src="finder-icon.png" alt=""><i></i><div><b></b><b></b><b></b><b></b></div></div>';
    pvStk(pv);
  }

  /* ---------- 미리보기 ---------- */
  const PV_VARS = { strip: '--bg', bar: '--bar', tab: '--tab', tabOn: '--tab-on', field: '--field', ink: '--ink', dim: '--dim', line: '--line', accent: '--blue' };
  function drawPreview(P) {
    P = P || D;
    const pv = $('#pv'), t = P.theme, dv = P === D && isDarkVar(), cs = dv ? t.dark.colors : t.colors, c = k => cs[k] || (dv || t.mode === 'dark' ? DARK : LIGHT)[k];
    for (const [k, v] of Object.entries(PV_VARS)) pv.style.setProperty(v, c(k));
    pv.style.setProperty('--grad', `linear-gradient(135deg,${c('accent')},${c('accent2')})`);
    pv.style.setProperty('--fr', t.radius + 'px');
    pv.className = 'pvwin tab-' + t.tab + ' font-' + t.font + ' strip-' + t.strip + ' dens-' + t.density + ' omni-' + (t.omni || 'filled') + ' tabw-' + (t.tabw || 'normal') + ' w-' + (t.weight || 'normal') + ' mark-' + (t.mark || 'none');
    const tb = P.toolbar, shown = id => !(tb.hidden || []).includes(id);
    const btn = id => shown(id) && !['media', 'dl', 'trb', 'shield'].includes(id) ? `<span class="pvb" data-insp="tb:${id}" title="${TB[id][0]}">${ic(id)}</span>` : (shown(id) && ['dl', 'shield', 'trb'].includes(id) ? `<span class="pvb faint" data-insp="tb:${id}" title="${TB[id][0]} (필요할 때만 보여요)">${ic(id)}</span>` : '');
    $('#pvbar').innerHTML = (tb.left || []).map(btn).join('') + `<span class="pvomni" data-insp="col:field"><i class="lock"></i><span>myblog.com/글</span><span class="grow"></span>${(tb.omni || []).map(btn).join('')}</span>` + (tb.links || []).map(l => `<span class="pvb pvlink" data-insp="tb:links" title="${esc(l.name)}"><b>${esc((l.name || '?').charAt(0).toUpperCase())}</b></span>`).join('') + (tb.right || []).map(btn).join('');
    $('#pvpage').innerHTML = '<div class="pg"><b></b><i></i><i></i><i class="s"></i></div>';
    if (P === D) { drawHomePreview(); drawSearchPreview(); }
  }

  /* 미리보기에서 누른 곳의 설정으로 이동 (개발자 도구의 요소 고르기처럼) */
  const INSP_NAME = { strip: '탭 줄 배경', bar: '주소 줄 배경', tab: '탭', tabOn: '지금 보는 탭', field: '주소창' };
  $('#pv').addEventListener('mouseover', e => { const el = e.target.closest('[data-insp]'); $('#pvsub').textContent = el ? (el.dataset.insp === 'tb:links' ? '내 링크 단추' : el.dataset.insp.startsWith('tb:') ? TB[el.dataset.insp.slice(3)][0] + ' 단추' : INSP_NAME[el.dataset.insp.slice(4)] + ' 색') + ' (눌러서 설정으로)' : '눌러서 그 부분 설정으로 가요'; });
  $('#pv').addEventListener('click', e => {
    const el = e.target.closest('[data-insp]'); if (!el) return;
    const [kind, key] = el.dataset.insp.split(':');
    const go = name => document.querySelector(`[data-et="${name}"]`).click();
    if (kind === 'col') { go('theme'); flash(document.querySelector(`[data-col="${key}"]`).closest('.crow')); }
    else { go('toolbar'); flash(key === 'links' ? document.querySelector('#et-toolbar .grp') : document.querySelector(`[data-show="${key}"]`).closest('li')); }
  });
  /* 누르고 있는 동안 저장된(또는 처음) 모습 보기 */
  const cmpOn = () => { if (!D) return; const base = savedJSON ? JSON.parse(savedJSON) : null; if (!base) return; drawPreview(base); $('#cmp').classList.add('on'); };
  const cmpOff = () => { if (!$('#cmp').classList.contains('on')) return; $('#cmp').classList.remove('on'); drawPreview(); };
  $('#cmp').addEventListener('pointerdown', cmpOn); ['pointerup', 'pointerleave', 'blur'].forEach(ev => $('#cmp').addEventListener(ev, cmpOff));
  /* JSON: 보기 · 복사 · 붙여넣어 적용 (메인이 칸마다 검사한 값만 들어온다) */
  const packJSON = () => { const x = clone(canon(D)); delete x.id; return JSON.stringify({ fdev: 1, ...x }, null, 2); };
  function drawJson() { const ta = $('#json'); if (document.activeElement !== ta) ta.value = packJSON(); $('#jmsg').textContent = ''; }
  $('#jcopy').addEventListener('click', () => { navigator.clipboard.writeText($('#json').value).then(() => toast('복사했어요.'), () => toast('복사하지 못했어요.')); });
  $('#jreset').addEventListener('click', () => { $('#json').value = packJSON(); $('#jmsg').textContent = ''; });
  $('#japply').addEventListener('click', async () => {
    let x; try { x = JSON.parse($('#json').value); } catch (err) { $('#jmsg').textContent = 'JSON 형식이 맞지 않아요: ' + String(err.message || err).slice(0, 80); return; }
    const before = JSON.stringify(x).length;
    const c2 = await call('fdev-check', { ...x, id: D.id }); if (!c2) { $('#jmsg').textContent = '스타일로 읽을 수 없는 내용이에요.'; return; }
    if (!D.id) delete c2.id;
    if (HOOK.home0) HOOK.home0();
    change(d => { Object.keys(d).forEach(k => delete d[k]); Object.assign(d, c2); });
    drawAll(); $('#json').value = packJSON();
    $('#jmsg').textContent = '검사를 통과한 값만 적용했어요.' + (before > JSON.stringify(c2).length + 40 ? ' 모르는 칸이나 틀린 값은 뺐어요.' : '');
  });
  function drawAll() { if (!D) return; $('#pname').value = D.name || ''; drawTheme(); if (ST.parts) drawToolbar(); drawHome(); drawSearch(); drawDev(); drawPreview(); drawState(); drawJson(); }
  window.FdevCore = { get: () => D, change, toast, call, esc, drawAll, drawHome, drawPreview, paintSwatches, isDirty, col, stacks: () => [undo, redo], COLOR_NAMES, WG, STK_NAME };
  load().then(loadLocal).then(takeFocus);
})();
