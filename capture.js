// 캡처 편집기 (finder://capture/#번호). 그림은 이 화면 안에서만 고치고, 저장·복사할 때만 Finder 로 넘긴다
'use strict';
(() => {
  const API = window.finderInt;
  const $ = s => document.querySelector(s);
  let toastT = 0;
  const toast = m => { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); };
  if (!API) { $('#none').hidden = false; $('#none').textContent = '이 화면은 Paticle Finder 안에서만 열 수 있어요.'; return; }

  const cv = $('#cv'), ctx = cv.getContext('2d');
  const base = document.createElement('canvas'), bctx = base.getContext('2d');   // 원본
  const cache = document.createElement('canvas'), cctx = cache.getContext('2d'); // 원본 + 끝난 그리기
  const S = { tool: 'pen', color: '#ef4444', size: 6, ops: [], redo: [], cur: null, crop: null };

  function cropOf() { for (let i = S.ops.length - 1; i >= 0; i--) if (S.ops[i].t === 'crop') return S.ops[i].r; return { x: 0, y: 0, w: base.width, h: base.height }; }
  function drawOp(c, o) {
    c.save();
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (o.t === 'pen' || o.t === 'hl') {
      c.strokeStyle = o.c; c.lineWidth = o.t === 'hl' ? o.s * 3.2 : o.s;
      if (o.t === 'hl') { c.globalAlpha = 0.38; c.globalCompositeOperation = 'multiply'; c.lineCap = 'butt'; }
      c.beginPath(); o.p.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); if (o.p.length === 1) c.lineTo(o.p[0][0] + 0.1, o.p[0][1]); c.stroke();
    } else if (o.t === 'rect') {
      c.strokeStyle = o.c; c.lineWidth = o.s; const r = norm(o); c.strokeRect(r.x, r.y, r.w, r.h);
    } else if (o.t === 'arrow') {
      c.strokeStyle = o.c; c.fillStyle = o.c; c.lineWidth = o.s;
      const dx = o.x2 - o.x1, dy = o.y2 - o.y1, a = Math.atan2(dy, dx), L = Math.max(12, o.s * 3.6);
      const ex = o.x2 - Math.cos(a) * L * 0.6, ey = o.y2 - Math.sin(a) * L * 0.6;
      c.beginPath(); c.moveTo(o.x1, o.y1); c.lineTo(ex, ey); c.stroke();
      c.beginPath(); c.moveTo(o.x2, o.y2); c.lineTo(o.x2 - L * Math.cos(a - 0.45), o.y2 - L * Math.sin(a - 0.45)); c.lineTo(o.x2 - L * Math.cos(a + 0.45), o.y2 - L * Math.sin(a + 0.45)); c.closePath(); c.fill();
    } else if (o.t === 'text') {
      c.fillStyle = o.c; c.font = `700 ${o.f}px system-ui, 'Malgun Gothic', sans-serif`; c.textBaseline = 'top';
      c.lineWidth = Math.max(2, o.f / 7); c.strokeStyle = o.c === '#ffffff' ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.85)';
      String(o.v).split('\n').forEach((ln, i) => { c.strokeText(ln, o.x, o.y + i * o.f * 1.25); c.fillText(ln, o.x, o.y + i * o.f * 1.25); });
    } else if (o.t === 'mosaic') {
      const r = norm(o); if (r.w < 2 || r.h < 2) { c.restore(); return; }
      const cell = Math.max(6, Math.round(Math.min(r.w, r.h) / 12));
      const tmp = document.createElement('canvas'); tmp.width = Math.max(1, Math.ceil(r.w / cell)); tmp.height = Math.max(1, Math.ceil(r.h / cell));
      const tc = tmp.getContext('2d'); tc.imageSmoothingEnabled = true; tc.drawImage(c.canvas, r.x, r.y, r.w, r.h, 0, 0, tmp.width, tmp.height);
      c.imageSmoothingEnabled = false; c.drawImage(tmp, 0, 0, tmp.width, tmp.height, r.x, r.y, r.w, r.h);
    }
    c.restore();
  }
  const norm = o => ({ x: Math.min(o.x1, o.x2), y: Math.min(o.y1, o.y2), w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) });
  function rebuild() {
    cache.width = base.width; cache.height = base.height;
    cctx.drawImage(base, 0, 0);
    for (const o of S.ops) if (o.t !== 'crop') drawOp(cctx, o);
    show();
  }
  function show() {
    const r = cropOf();
    if (cv.width !== r.w || cv.height !== r.h) { cv.width = r.w; cv.height = r.h; fit(); }
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(cache, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    const o = S.cur;
    if (o) {
      ctx.save(); ctx.translate(-r.x, -r.y);
      if (o.t === 'crop') {
        const q = norm(o); ctx.fillStyle = 'rgba(0,0,0,.45)';
        ctx.fillRect(r.x, r.y, r.w, q.y - r.y); ctx.fillRect(r.x, q.y + q.h, r.w, r.y + r.h - q.y - q.h);
        ctx.fillRect(r.x, q.y, q.x - r.x, q.h); ctx.fillRect(q.x + q.w, q.y, r.x + r.w - q.x - q.w, q.h);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]); ctx.strokeRect(q.x, q.y, q.w, q.h);
      } else if (o.t === 'mosaic') {
        const q = norm(o); ctx.strokeStyle = '#2f6bff'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.strokeRect(q.x, q.y, q.w, q.h);
      } else drawOp(ctx, o);
      ctx.restore();
    }
    $('#dim').textContent = `${cv.width} × ${cv.height}`;
    $('#undo').disabled = !S.ops.length; $('#redo').disabled = !S.redo.length;
  }
  function fit() {   // 화면 폭에 맞춰 보여 준다 (그림 자체 크기는 그대로)
    const maxW = Math.max(200, $('#wrap').clientWidth - 48);
    const scale = Math.min(1, maxW / cv.width);
    cv.style.width = Math.round(cv.width * scale) + 'px';
    cv.style.height = Math.round(cv.height * scale) + 'px';
  }
  const pt = e => { const b = cv.getBoundingClientRect(), r = cropOf(); return [Math.round((e.clientX - b.left) * cv.width / b.width + r.x), Math.round((e.clientY - b.top) * cv.height / b.height + r.y)]; };
  function commit(o) { S.ops.push(o); S.redo = []; rebuild(); }

  cv.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    if (!$('#txt').hidden) { placeText(); return; }
    const [x, y] = pt(e);
    if (S.tool === 'text') { openText(e, x, y); return; }
    cv.setPointerCapture(e.pointerId);
    S.cur = S.tool === 'pen' || S.tool === 'hl' ? { t: S.tool, c: S.color, s: S.size, p: [[x, y]] } : { t: S.tool, c: S.color, s: S.size, x1: x, y1: y, x2: x, y2: y };
    show();
  });
  cv.addEventListener('pointermove', e => {
    const o = S.cur; if (!o) return;
    const [x, y] = pt(e);
    if (o.p) { const l = o.p[o.p.length - 1]; if (Math.abs(l[0] - x) + Math.abs(l[1] - y) > 1) o.p.push([x, y]); }
    else { o.x2 = x; o.y2 = y; if (e.shiftKey && o.t === 'rect') { const d = Math.max(Math.abs(x - o.x1), Math.abs(y - o.y1)); o.x2 = o.x1 + Math.sign(x - o.x1 || 1) * d; o.y2 = o.y1 + Math.sign(y - o.y1 || 1) * d; } }
    show();
  });
  const end = () => {
    const o = S.cur; if (!o) return; S.cur = null;
    if (o.t === 'crop') { const r = norm(o), b = cropOf(); const x = Math.max(b.x, r.x), y = Math.max(b.y, r.y); const w = Math.min(b.x + b.w, r.x + r.w) - x, h = Math.min(b.y + b.h, r.y + r.h) - y;
      if (w >= 8 && h >= 8) { commit({ t: 'crop', r: { x, y, w, h } }); toast('잘랐어요. 되돌리기로 원래대로 돌릴 수 있어요.'); } else show(); return; }
    if (!o.p && Math.abs(o.x2 - o.x1) + Math.abs(o.y2 - o.y1) < 4) { show(); return; }
    commit(o);
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);

  // 글자: 누른 자리에 입력 칸을 띄운다
  let textAt = null;
  function openText(e, x, y) {
    const t = $('#txt'), st = $('#stage').getBoundingClientRect();
    textAt = { x, y };
    t.hidden = false; t.value = '';
    t.style.left = (e.clientX - st.left) + 'px'; t.style.top = (e.clientY - st.top - 4) + 'px'; t.style.color = S.color === '#ffffff' ? '#111' : S.color;
    setTimeout(() => t.focus(), 0);
  }
  function placeText() {
    const t = $('#txt'); const v = t.value.trim(); t.hidden = true;
    if (v && textAt) commit({ t: 'text', c: S.color, f: Math.round(10 + S.size * 2.4), x: textAt.x, y: textAt.y, v });
    textAt = null;
  }
  $('#txt').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); placeText(); } else if (e.key === 'Escape') { $('#txt').hidden = true; textAt = null; } });
  $('#txt').addEventListener('blur', () => { if (!$('#txt').hidden) placeText(); });

  const pick = (sel, attr, key, fn) => document.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll(sel).forEach(x => x.classList.toggle('on', x === b)); S[key] = fn(b.dataset[attr]);
    if (key === 'tool') cv.dataset.tool = S.tool;
  }));
  pick('[data-tool]', 'tool', 'tool', v => v);
  pick('[data-color]', 'color', 'color', v => v);
  pick('[data-size]', 'size', 'size', v => +v);
  document.querySelectorAll('[data-color]').forEach(b => { b.style.background = b.dataset.color; });
  document.querySelectorAll('[data-size] i').forEach(i => { const n = +i.parentNode.dataset.size; i.style.width = i.style.height = Math.min(16, n + 3) + 'px'; });
  cv.dataset.tool = 'pen';

  const undo = () => { if (!S.ops.length) return; S.redo.push(S.ops.pop()); rebuild(); };
  const redo = () => { if (!S.redo.length) return; S.ops.push(S.redo.pop()); rebuild(); };
  $('#undo').addEventListener('click', undo); $('#redo').addEventListener('click', redo);
  document.addEventListener('keydown', e => {
    if (!$('#txt').hidden) return;
    const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (c && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (c && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (c && k === 'c') { e.preventDefault(); $('#copy').click(); }
    else if (c && k === 's') { e.preventDefault(); $('#save').click(); }
    else if (!c && !e.altKey) { const m = { p: 'pen', h: 'hl', r: 'rect', a: 'arrow', t: 'text', m: 'mosaic', c: 'crop' }[k]; if (m) document.querySelector(`[data-tool="${m}"]`).click(); }
  });
  $('#copy').addEventListener('click', async () => { toast(await API.call('cap-copy', cv.toDataURL('image/png')) ? '편집한 그림을 복사했어요.' : '복사하지 못했어요.'); });
  $('#save').addEventListener('click', async () => { if (await API.call('cap-save', cv.toDataURL('image/png'))) toast('저장했어요.'); });
  window.addEventListener('resize', fit);

  (async () => {
    const id = +String(location.hash || '').slice(1);
    const c = id ? await API.call('cap-get', id).catch(() => null) : null;
    if (!c) { $('#none').hidden = false; $('#stage').hidden = true; return; }
    if (c.title) document.title = '캡처 편집 — ' + c.title;
    const img = new Image();
    img.onload = () => { base.width = img.naturalWidth; base.height = img.naturalHeight; bctx.drawImage(img, 0, 0); rebuild(); fit(); };
    img.src = c.src;
  })();
})();
