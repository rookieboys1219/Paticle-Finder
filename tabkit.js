// Paticle Finder 0.7 Aurora 2: 눈에 보이는 새 기능 (메인 프로세스 쪽)
//   1) 미디어 허브: 모든 창의 영상 · 소리를 한 패널에서 (재생 · 멈춤 · 위치 옮기기 · 모두 멈춤)
//   2) 스마트 탭 정리: 같은 사이트 탭 묶기, 오래 안 본 탭을 탭 서랍으로, 중복 탭 닫기, 메모리 보기
//   3) 페이지 클립: 고른 글이나 그림을 보관함 '클립'에 모으고, 복사 · 열기 · PersonChat 으로 보내기
//   4) 화면 분할 경계 끌기: 칸 사이를 마우스로 끌어 비율을 바꾼다
'use strict';
const { ipcMain, dialog, clipboard, WebContentsView, net } = require('electron');
const path = require('path');

module.exports = function setupTabkit(ctx) {
  // ctx: { wins, db, saveDB, intHandle, isWeb, send, sendTabs, activateTab, newTab, toDrawer, closeDuplicates, groupNew, splitRects, runMedia, MEDIA_JS, mediaAct, PCHAT, openInternal }
  const DB = () => ctx.db();
  const isWeb = ctx.isWeb, send = ctx.send;
  const winById = id => [...ctx.wins.values()].find(W => !W.win.isDestroyed() && W.win.id === +id) || null;

  /* ================= 1) 미디어 허브 ================= */
  const PAUSE_ALL = `(()=>{let n=0;document.querySelectorAll('video,audio').forEach(x=>{if(!x.paused){x.pause();n++;}});return n;})()`;
  const SEEK_TO = s => `(()=>{const m=[...document.querySelectorAll('video,audio')].filter(x=>x.duration>0);const v=m.find(x=>!x.paused)||m.sort((a,b)=>(b.offsetWidth*b.offsetHeight)-(a.offsetWidth*a.offsetHeight))[0];if(!v)return false;v.currentTime=Math.max(0,Math.min(v.duration||0,${+s || 0}));return true;})()`;
  async function mediaAll(W0) {
    const out = [];
    const L = [W0].concat([...ctx.wins.values()].filter(W => W !== W0 && !W.win.isDestroyed() && W.incognito === W0.incognito));   // 시크릿 창과 일반 창은 섞어 보이지 않는다
    for (const W of L) {
      for (const id of W.order) {
        const t = W.tabs.get(id); if (!t || t.lazy || !t.view || t.view.webContents.isDestroyed()) continue;
        const wc = t.view.webContents; if (!(t.media || wc.isCurrentlyAudible())) continue;
        const st = await ctx.runMedia(t, ctx.MEDIA_JS.state);
        out.push({ id, win: W.win.id, other: W !== W0, title: t.title || t.url, fav: t.favicon || '', muted: wc.isAudioMuted(), audible: wc.isCurrentlyAudible(), st });
      }
    }
    return out;
  }
  async function mediaDo(W0, d) {
    const W = d && d.win ? winById(d.win) : W0; if (!W) return;
    const act = String(d.act || '');
    if (act === 'pause-all') {
      let n = 0;
      for (const X of ctx.wins.values()) for (const t of X.tabs.values()) if (!t.lazy && t.media && t.view) n += +(await ctx.runMedia(t, PAUSE_ALL)) || 0;
      send(W0, 'toast', n ? `영상 · 소리 ${n}개를 멈췄어요.` : '재생 중인 영상 · 소리가 없어요.');
      setTimeout(() => ctx.wins.forEach(X => ctx.sendTabs(X)), 150); return;
    }
    if (act === 'seekto') { const t = W.tabs.get(+d.id); if (t) await ctx.runMedia(t, SEEK_TO(d.v), true); return; }
    if (act === 'go') { ctx.activateTab(W, +d.id); try { if (W.win.isMinimized()) W.win.restore(); W.win.focus(); } catch (e) {} return; }
    ctx.mediaAct(W, d.id, act, d.v);
  }

  /* ================= 2) 스마트 탭 정리 ================= */
  const siteOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const nameOf = host => { const p = host.split('.'); if (p.length >= 3 && p[p.length - 2].length <= 3 && p[p.length - 1].length === 2) return p[p.length - 3]; return p.length >= 2 ? p[p.length - 2] : host; };
  function groupSuggest(W) {
    const by = new Map();
    for (const id of W.order) {
      const t = W.tabs.get(id); if (!t || t.pinned || t.group) continue;
      const u = t.lazy || t.url; if (!isWeb(u)) continue;
      const key = nameOf(siteOf(u)); if (!key) continue;
      if (!by.has(key)) by.set(key, []); by.get(key).push(id);
    }
    return [...by.entries()].filter(([, ids]) => ids.length >= 2).sort((a, b) => b[1].length - a[1].length).map(([name, ids]) => ({ name, ids }));
  }
  function oldTabs(W) {
    const days = DB().settings.drawerDays || 3, limit = Date.now() - days * 864e5;
    const split = new Set(W.split ? W.split.ids : []);
    return { days, ids: W.order.filter(id => { const t = W.tabs.get(id); return t && !t.pinned && id !== W.active && !split.has(id) && isWeb(t.lazy || t.url) && (t.seen || Date.now()) < limit && !(t.view && !t.lazy && t.view.webContents.isCurrentlyAudible()); }) };
  }
  function dupCount(W) { const seen = new Set(); let n = 0; for (const id of W.order) { const t = W.tabs.get(id), u = (t.lazy || t.url || '').replace(/#.*$/, ''); if (!isWeb(u)) continue; if (seen.has(u)) n++; else seen.add(u); } return n; }
  function groupAll(W) {
    const S = groupSuggest(W); let n = 0;
    for (const x of S) if (ctx.groupNew(W, x.ids, x.name)) n++;
    send(W, 'toast', n ? `같은 사이트 탭으로 그룹 ${n}개를 만들었어요.` : '묶을 탭이 없어요. 같은 사이트 탭이 2개 이상 있어야 해요.');
    return n;
  }
  function oldToDrawer(W) {
    const o = oldTabs(W); if (!o.ids.length) { send(W, 'toast', `${o.days}일 넘게 안 본 탭이 없어요.`); return 0; }
    const n = ctx.toDrawer(W, o.ids, 'tidy');
    if (n) send(W, 'toast', `${o.days}일 넘게 안 본 탭 ${n}개를 탭 서랍에 넣었어요. 새 탭 화면에서 다시 열 수 있어요.`);
    return n;
  }
  async function tidy(W) {
    if (W.incognito) { send(W, 'toast', '시크릿 창에서는 탭 정리를 쓰지 않아요.'); return; }
    const S = groupSuggest(W), o = oldTabs(W), dup = dupCount(W), acts = [], lines = [];
    if (S.length) { acts.push(['group', `같은 사이트 묶기 (${S.length})`]); lines.push('같은 사이트 탭: ' + S.slice(0, 6).map(x => `${x.name} ${x.ids.length}개`).join(', ') + (S.length > 6 ? ' 외' : '')); }
    if (o.ids.length) { acts.push(['old', `오래 안 본 탭 서랍으로 (${o.ids.length})`]); lines.push(`${o.days}일 넘게 안 본 탭 ${o.ids.length}개`); }
    if (dup) { acts.push(['dup', `중복 탭 닫기 (${dup})`]); lines.push(`같은 주소로 열린 탭 ${dup}개`); }
    acts.push(['mem', '메모리 많이 쓰는 탭 보기'], ['cancel', '닫기']);
    const r = await dialog.showMessageBox(W.win, { type: 'question', title: '탭 정리', message: lines.length ? '정리할 탭을 찾았어요.' : '지금은 정리할 탭이 없어요.', detail: (lines.join('\n') || '탭이 깔끔해요.') + `\n\n오래 안 본 탭의 기준(${o.days}일)은 설정의 탭 서랍 항목에서 바꿀 수 있어요.`, buttons: acts.map(a => a[1]), cancelId: acts.length - 1, defaultId: 0, noLink: true });
    const a = (acts[r.response] || [])[0];
    if (a === 'group') groupAll(W); else if (a === 'old') oldToDrawer(W); else if (a === 'dup') ctx.closeDuplicates(W); else if (a === 'mem') ctx.openInternal(W, 'tasks');
  }
  // 탭을 마지막으로 본 때를 탭 복원에도 남긴다 (오래 안 본 탭 판단용)
  function seenFrom(t, x) { const s = +(x && x.s); if (t && s > 0 && s <= Date.now()) t.seen = s; return t; }

  /* ================= 3) 페이지 클립 ================= */
  if (!Array.isArray(DB().clips)) DB().clips = [];
  const MAX_CLIPS = 500, MAX_IMG = 800 * 1024;
  const clipId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  async function imgData(src) {
    if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)) return src.length <= MAX_IMG * 1.37 ? src : '';
    if (!/^https?:\/\//i.test(src)) return '';
    try {
      const r = await net.fetch(src, { credentials: 'omit' }); if (!r.ok) return '';
      const type = (r.headers.get('content-type') || '').split(';')[0].trim();
      if (!/^image\/(png|jpe?g|gif|webp)$/i.test(type)) return '';
      const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > MAX_IMG) return '';
      return 'data:' + type + ';base64,' + buf.toString('base64');
    } catch (e) { return ''; }
  }
  async function clipAdd(W, t, o) {
    if (!t || W.incognito || !isWeb(t.url)) { send(W, 'toast', W.incognito ? '시크릿 창에서는 클립을 저장하지 않아요.' : '웹 페이지에서만 쓸 수 있어요.'); return null; }
    const c = { id: clipId(), kind: o.kind === 'image' ? 'image' : 'text', text: String(o.text || '').replace(/\s+\n/g, '\n').trim().slice(0, 8000), src: '', img: '', url: String(t.url).slice(0, 2000), title: String(t.title || t.url).slice(0, 300), ts: Date.now() };
    if (c.kind === 'image') { c.src = String(o.src || '').slice(0, 2000); c.img = await imgData(o.src || ''); if (!c.src && !c.img) return null; if (/^data:/i.test(c.src)) c.src = ''; }
    else if (!c.text) { send(W, 'toast', '클립에 넣을 글을 먼저 드래그해서 골라 주세요.'); return null; }
    const L = DB().clips; L.unshift(c);
    let imgs = 0; DB().clips = L.filter(x => x.kind !== 'image' || !x.img || ++imgs <= 40 || ((x.img = ''), true)).slice(0, MAX_CLIPS);
    ctx.saveDB();
    send(W, 'toast', c.kind === 'image' ? (c.img ? '그림을 클립에 저장했어요.' : '그림 주소를 클립에 저장했어요. (그림이 크거나 받을 수 없어서 주소만 남겼어요)') : '고른 글을 클립에 저장했어요. 보관함 → 클립에서 볼 수 있어요.');
    return c;
  }
  async function clipSelection(W, t) {
    if (!t || t.lazy) return;
    let text = '';
    try { text = await t.view.webContents.executeJavaScriptInIsolatedWorld(1021, [{ code: 'String(getSelection()||"").slice(0,8000)' }]); } catch (e) {}
    return clipAdd(W, t, { kind: 'text', text });
  }
  function clipMenu(W, t, p, items) {
    if (W.incognito || !isWeb(t.url)) return;
    if (p.selectionText && p.selectionText.trim()) items.push({ label: '고른 글을 클립에 저장', click: () => clipAdd(W, t, { kind: 'text', text: p.selectionText }) });
    if (p.hasImageContents && p.srcURL && /^(https?:|data:image\/)/i.test(p.srcURL)) items.push({ label: '그림을 클립에 저장', click: () => clipAdd(W, t, { kind: 'image', src: p.srcURL }) });
  }
  const clipOf = id => DB().clips.find(x => x.id === String(id));
  const clipText = c => c.kind === 'image' ? (c.src || '') : c.text;
  ctx.intHandle('clips', () => DB().clips.slice(0, MAX_CLIPS).map(c => ({ id: c.id, kind: c.kind, text: c.text, img: c.img, src: c.src, url: c.url, title: c.title, ts: c.ts })));
  ctx.intHandle('clip-del', (T, id) => { const n = DB().clips.length; DB().clips = DB().clips.filter(x => x.id !== String(id)); ctx.saveDB(); return DB().clips.length < n; });
  ctx.intHandle('clip-open', (T, id) => { const c = clipOf(id); if (!c || !isWeb(c.url) || !T.W) return false; ctx.newTab(T.W, c.url, true); return true; });
  ctx.intHandle('clip-copy', (T, id) => { const c = clipOf(id); if (!c) return false; if (c.kind === 'image' && c.img) { try { clipboard.writeImage(require('electron').nativeImage.createFromDataURL(c.img)); return 'image'; } catch (e) {} } clipboard.writeText(clipText(c) + (c.kind === 'text' ? '\n\n출처: ' + c.title + ' ' + c.url : '')); return 'text'; });
  ctx.intHandle('clip-send', (T, id) => {
    const c = clipOf(id); if (!c || !ctx.PCHAT || !isWeb(c.url)) return false;
    // PersonChat 은 주소로 시작하는 글을 받는다: 출처 주소 + 고른 글 (또는 그림 주소)
    const body = c.kind === 'image' ? (c.src && /^https?:/i.test(c.src) ? c.src : '') : '"' + c.text.slice(0, 1500) + '"';
    ctx.PCHAT.share(c.url + (body ? '\n' + body : ''));
    return true;
  });

  /* ================= 4) 화면 분할 경계 끌기 ================= */
  const MIN = 0.15, MAX = 0.85, BAR = 8;
  const clamp = v => Math.max(MIN, Math.min(MAX, +v || 0.5));
  // 칸 자리: 기존 splitRects 와 같은 모양에 비율만 더한다 (3칸 '세 줄' 은 끌기 없이 그대로)
  function rects(W, n, x, y, w, h) {
    const s = W.split || {}, mode = s.mode, G = 2;
    if (n === 3 && mode === 'cols') return ctx.splitRects(n, mode, x, y, w, h);
    const rx = clamp(s.rx), ry = clamp(s.ry);
    const cw = Math.round((w - G) * rx), rh = Math.round((h - G) * ry);
    if (n === 2) return mode === 'rows'
      ? [{ x, y, width: w, height: rh }, { x, y: y + rh + G, width: w, height: h - rh - G }]
      : [{ x, y, width: cw, height: h }, { x: x + cw + G, y, width: w - cw - G, height: h }];
    if (n === 3) return [{ x, y, width: cw, height: h }, { x: x + cw + G, y, width: w - cw - G, height: rh }, { x: x + cw + G, y: y + rh + G, width: w - cw - G, height: h - rh - G }];
    return [{ x, y, width: cw, height: rh }, { x: x + cw + G, y, width: w - cw - G, height: rh }, { x, y: y + rh + G, width: cw, height: h - rh - G }, { x: x + cw + G, y: y + rh + G, width: w - cw - G, height: h - rh - G }];
  }
  const barViews = new Map();   // webContents id -> { W, axis }
  function mkBar(W, axis) {
    const v = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'splitbar-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
    v.setBackgroundColor('#00000000');
    v.webContents.loadFile(path.join(__dirname, 'splitbar.html'), { query: { axis } });
    v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    v.webContents.on('will-navigate', e => e.preventDefault());
    barViews.set(v.webContents.id, { W, axis, v });
    W.win.on('closed', () => { barViews.delete(v.webContents.id); try { v.webContents.close(); } catch (e) {} });
    return v;
  }
  function place(W, v, show, b) {
    const on = !!(W._sbOn && W._sbOn.has(v));
    if (!show) { if (on) { try { W.win.contentView.removeChildView(v); } catch (e) {} W._sbOn.delete(v); } return; }
    if (!W._sbOn) W._sbOn = new Set();
    if (!on) { W.win.contentView.addChildView(v); W._sbOn.add(v); }   // 맨 위에 (웹 페이지 위)
    v.setBounds(b);
  }
  // 분할 칸 사이에 끌 수 있는 막대를 얹는다. g: { n, L, y, w, h } 또는 null (분할 아님)
  function bars(W, g) {
    if (!W.sb) W.sb = {};
    const s = W.split || {}, ok = g && !W.overlay && !(g.n === 3 && s.mode === 'cols');
    const wantX = ok && !(g.n === 2 && s.mode === 'rows'), wantY = ok && (g.n >= 3 || s.mode === 'rows');
    if (W.sbDrag) return;   // 끄는 동안에는 막대가 창 전체를 덮고 있다
    if (wantX && !W.sb.x) W.sb.x = mkBar(W, 'x');
    if (wantY && !W.sb.y) W.sb.y = mkBar(W, 'y');
    if (W.sb.x) { const cw = g ? Math.round((g.w - 2) * clamp(s.rx)) : 0; place(W, W.sb.x, wantX, wantX ? { x: g.L + cw + 1 - BAR / 2, y: g.y, width: BAR, height: g.h } : null); }
    if (W.sb.y) {
      const rh = g ? Math.round((g.h - 2) * clamp(s.ry)) : 0, cw = g ? Math.round((g.w - 2) * clamp(s.rx)) : 0;
      const x0 = g && g.n === 3 ? g.L + cw + 2 : g ? g.L : 0, wy = g && g.n === 3 ? g.w - cw - 2 : g ? g.w : 0;
      place(W, W.sb.y, wantY, wantY ? { x: x0, y: g.y + rh + 1 - BAR / 2, width: wy, height: BAR } : null);
    }
    W.sbGeom = g;
  }
  ipcMain.on('splitbar', (e, d) => {
    const B = barViews.get(e.sender.id); if (!B || !d) return;
    const W = B.W; if (W.win.isDestroyed() || !W.split || !W.sbGeom) return;
    const g = W.sbGeom, cb = W.win.getContentBounds();
    if (d.k === 'down') {
      W.sbDrag = B.axis;
      B.v.setBounds({ x: g.L, y: g.y, width: g.w, height: g.h });   // 끄는 동안 마우스를 놓치지 않게 넓힌다
      return;
    }
    if (d.k === 'reset') { if (B.axis === 'x') W.split.rx = 0.5; else W.split.ry = 0.5; W.layout(); return; }
    const sx = +d.x || 0, sy = +d.y || 0;
    if (d.k === 'move' && W.sbDrag) {
      // 끄는 동안 막대는 분할 영역 전체를 덮으므로 막대 안 좌표가 곧 분할 영역 안 좌표다 (없으면 화면 좌표로 계산)
      const big = B.v.getBounds().width >= g.w - 1 && B.v.getBounds().height >= g.h - 1, hasC = d.cx || d.cy;
      if (B.axis === 'x') W.split.rx = clamp(big && hasC ? d.cx / g.w : (sx - cb.x - g.L) / g.w); else W.split.ry = clamp(big && hasC ? d.cy / g.h : (sy - cb.y - g.y) / g.h);
      W.layout(); return;
    }
    if (d.k === 'up') { W.sbDrag = null; W.layout(); }
  });

  return { mediaAll, mediaDo, winById, tidy, groupAll, oldToDrawer, groupSuggest, oldTabs, seenFrom, clipAdd, clipSelection, clipMenu, rects, bars };
};
