// Paticle Finder 0.7.4: 스마트 컨버전 (이 PC를 내 폰에서 쓰기)
//   - paticle.com/convert.html?host=pc 를 숨겨 띄워 두고, 같은 Paticle 계정의 폰이 연결하면 이 PC 화면(또는 창 하나)과 소리를 보낸다.
//   - 연결할 때마다 이 PC에서 허락을 묻는다. '항상 허용'한 기기만 묻지 않는다. 연결 중에는 화면 위에 알림 막대를 띄운다.
//   - 조작은 설정에서 켠 경우에만, 허락한 연결에서만 받는다. 마우스·키보드는 Windows 기본 기능(SendInput)으로 넣는다.
//   - 화면·입력은 기기끼리 바로 오가고(WebRTC), Paticle 서버는 연결 정보만 전한다.
'use strict';
const { ipcMain, dialog, desktopCapturer, session, screen, BrowserWindow, WebContentsView, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

module.exports = function setupConv(ctx) {
  // ctx: { db, saveDB, intHandle, wins, send, newTab, PARTITION, PATICLE, uniquePath, dlDir, markFromWeb, dlSave, dlBroadcast, errLog }
  const DB = () => ctx.db();
  const C = { view: null, src: '', srcKind: 'screen', rect: null, active: null, approved: null, net: 'off', bar: null, inj: null, held: new Set(), retryT: 0 };
  const HOST_URL = ctx.PATICLE + '/convert.html?host=pc';

  function conf() {
    const d = DB();
    if (!d.conv || typeof d.conv !== 'object') d.conv = {};
    const c = d.conv;
    if (!/^[0-9a-f]{16}$/.test(c.id || '')) { c.id = require('crypto').randomBytes(8).toString('hex'); ctx.saveDB(); }
    if (typeof c.name !== 'string' || !c.name.trim()) c.name = (d.sync && d.sync.device) || os.hostname() || '내 PC';
    if (!Array.isArray(c.trusted)) c.trusted = [];
    c.on = !!c.on; c.ctrl = !!c.ctrl;
    return c;
  }
  const isHost = wc => !!(C.view && !C.view.webContents.isDestroyed() && wc === C.view.webContents);
  const fromHost = e => { try { return isHost(e.sender) && new URL(e.sender.getURL()).origin === ctx.PATICLE; } catch (x) { return false; } };

  /* ---------- 숨은 호스트 화면 ---------- */
  function start() {
    if (C.view || !conf().on) return;
    const v = new WebContentsView({ webPreferences: { partition: ctx.PARTITION, preload: path.join(__dirname, 'internal-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
    v.webContents.setAudioMuted(true);
    v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    v.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(HOST_URL)) e.preventDefault(); });
    v.webContents.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3) { C.net = 'err'; retry(); } });
    v.webContents.on('render-process-gone', () => { C.net = 'err'; endActive(); stop(true); retry(); });
    v.webContents.on('destroyed', () => { if (C.view === v) C.view = null; });
    v.webContents.loadURL(HOST_URL).catch(() => {});
    C.view = v; C.net = 'loading';
  }
  function stop(keepOn) {
    endActive();
    const v = C.view; C.view = null;
    if (v) try { v.webContents.close(); } catch (e) {}
    if (!keepOn) { clearTimeout(C.retryT); C.net = 'off'; }
  }
  function retry() { clearTimeout(C.retryT); C.retryT = setTimeout(() => { if (conf().on) { stop(true); start(); } }, 30000); }
  function hostJs(code) { try { if (C.view && !C.view.webContents.isDestroyed()) C.view.webContents.executeJavaScript(code).catch(() => {}); } catch (e) {} }
  function refreshHost() { hostJs('window.__cvHost && window.__cvHost.refresh()'); }

  /* ---------- 화면 고르기 (getDisplayMedia 를 이 화면에서만 받아 준다) ---------- */
  async function sources() {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
    const screens = list.filter(s => s.id.startsWith('screen:'));
    const wins = list.filter(s => s.id.startsWith('window:') && s.name && !/^Paticle Finder 스마트 컨버전/.test(s.name));
    return {
      list: screens.map((s, i) => ({ id: s.id, name: screens.length > 1 ? '화면 ' + (i + 1) : '화면 전체', kind: 'screen', display: s.display_id })).concat(wins.slice(0, 40).map(s => ({ id: s.id, name: s.name.slice(0, 80), kind: 'window' }))),
      cur: C.src || (screens[0] && screens[0].id) || '',
      raw: list,
    };
  }
  function setupDisplayMedia() {
    const ses = session.fromPartition(ctx.PARTITION);
    ses.setDisplayMediaRequestHandler(async (req, cb) => {
      let wc = null; try { wc = require('electron').webContents.fromFrame(req.frame); } catch (e) {}
      if (!isHost(wc) || !C.approved) return cb({});
      try {
        const s = await sources();
        let src = s.raw.find(x => x.id === C.src) || s.raw.find(x => x.id.startsWith('screen:'));
        if (!src) return cb({});
        C.src = src.id; C.srcKind = src.id.startsWith('window:') ? 'window' : 'screen'; C.display = src.display_id || '';
        updateRect();
        cb(C.srcKind === 'screen' ? { video: src, audio: 'loopback' } : { video: src });
      } catch (e) { ctx.errLog('conv media', e); cb({}); }
    });
  }

  /* ---------- 허락 ---------- */
  async function approve(req) {
    const c = conf(), who = String(req.name || '내 다른 기기').slice(0, 60), from = String(req.from || '').slice(0, 40);
    const trusted = c.trusted.find(x => x.id === from);
    const W = [...ctx.wins.values()].find(X => !X.win.isDestroyed() && X.win.isFocused()) || [...ctx.wins.values()].find(X => !X.win.isDestroyed());
    if (req.want === 'file') {
      const files = (Array.isArray(req.files) ? req.files : []).slice(0, 20);
      if (trusted) return 'once';
      const r = await show(W, { type: 'question', buttons: ['받기', '항상 받기', '거절'], defaultId: 0, cancelId: 2, title: '스마트 컨버전', message: who + '에서 파일을 보내려고 해요.', detail: files.map(f => '· ' + String(f.name).slice(0, 80)).join('\n') + '\n\n받은 파일은 다운로드 폴더에 저장돼요.' });
      if (r === 1) trust(from, who);
      return r === 2 ? 'no' : 'once';
    }
    const wantCtrl = !!req.ctrl && c.ctrl;
    let r;
    if (trusted) r = 'always';
    else {
      notify('스마트 컨버전', who + '에서 이 PC 화면을 열려고 해요. Finder 에서 허락해 주세요.');
      const b = await show(W, { type: 'question', buttons: ['허용', '항상 허용', '거절'], defaultId: 0, cancelId: 2, title: '스마트 컨버전',
        message: who + '에서 이 PC 화면을 ' + (wantCtrl ? '보고 조작하려고 해요.' : '보려고 해요.'),
        detail: (wantCtrl ? '허용하면 그 기기에서 이 PC의 마우스와 키보드를 쓸 수 있어요.\n' : '') + '같은 Paticle 계정으로 로그인한 기기예요. 연결 중에는 화면 위에 알림 막대가 보이고, 언제든 끊을 수 있어요.\n\n항상 허용하면 다음부터 묻지 않아요. 설정 > 스마트 컨버전에서 뺄 수 있어요.' });
      if (b === 2) return 'no';
      if (b === 1) trust(from, who);
      r = b === 1 ? 'always' : 'once';
    }
    C.approved = { from, who, ctrl: wantCtrl, at: Date.now() };
    return wantCtrl ? r : 'view';
  }
  function show(W, opts) {
    return (W ? dialog.showMessageBox(W.win, opts) : dialog.showMessageBox(opts)).then(x => x.response).catch(() => 2);
  }
  function trust(id, name) { const c = conf(); if (!id) return; c.trusted = c.trusted.filter(x => x.id !== id); c.trusted.unshift({ id, name, at: Date.now() }); c.trusted = c.trusted.slice(0, 20); ctx.saveDB(); }
  function notify(title, body) { try { if (Notification.isSupported()) new Notification({ title, body, silent: false }).show(); } catch (e) {} }

  /* ---------- 연결 중 알림 막대 ---------- */
  function bar(on, who, ctrl) {
    if (!on) { if (C.bar && !C.bar.isDestroyed()) C.bar.close(); C.bar = null; return; }
    const d = screen.getPrimaryDisplay().workArea, w = 380, h = 44;
    if (!C.bar || C.bar.isDestroyed()) {
      C.bar = new BrowserWindow({ x: Math.round(d.x + (d.width - w) / 2), y: d.y + 8, width: w, height: h, frame: false, resizable: false, movable: true, alwaysOnTop: true, skipTaskbar: true, focusable: true, show: false, transparent: false, backgroundColor: '#1d1a27', title: 'Paticle Finder 스마트 컨버전',
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
      C.bar.setAlwaysOnTop(true, 'screen-saver');
      C.bar.webContents.on('will-navigate', (e, url) => { e.preventDefault(); if (/stop\.invalid/.test(url)) { endActive(); } });
      C.bar.once('ready-to-show', () => C.bar && C.bar.showInactive());
    }
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#1d1a27;color:#eee;font:13px "Malgun Gothic",system-ui,sans-serif;-webkit-app-region:drag;user-select:none}
      div{display:flex;align-items:center;gap:8px;height:100%;padding:0 8px 0 12px}i{width:8px;height:8px;border-radius:50%;background:#ef4444;flex:none}span{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
      a{-webkit-app-region:no-drag;background:#4a1f26;color:#ffb3bd;text-decoration:none;padding:5px 12px;border-radius:7px;font-weight:600}</style>
      <div><i></i><span>${esc(who)}에서 이 PC를 ${ctrl ? '보고 조작하는' : '보는'} 중</span><a href="https://stop.invalid/">끊기</a></div>`;
    C.bar.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {});
  }
  function endActive() {
    if (C.active || C.approved) hostJs('window.__cvHost && window.__cvHost.stop()');
    C.active = null; C.approved = null; bar(false); injRelease(); injStop();
  }

  /* ---------- 마우스 · 키보드 넣기 (Windows) ---------- */
  const PS = String.raw`
$src = @"
using System; using System.Runtime.InteropServices;
public static class PFI {
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KI { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] public struct IN { [FieldOffset(0)] public uint type; [FieldOffset(8)] public MI mi; [FieldOffset(8)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] public struct RC { public int l; public int t; public int r; public int b; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, IN[] i, int s);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RC r);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RC r, int s);
  [DllImport("user32.dll")] public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint c, uint t);
  public static void M(uint f, int d) { IN[] a = new IN[1]; a[0].type = 0; a[0].mi.flags = f; a[0].mi.data = (uint)d; SendInput(1, a, Marshal.SizeOf(typeof(IN))); }
  public static void D(int dx, int dy) { IN[] a = new IN[1]; a[0].type = 0; a[0].mi.dx = dx; a[0].mi.dy = dy; a[0].mi.flags = 1; SendInput(1, a, Marshal.SizeOf(typeof(IN))); }
  public static void K(ushort vk, bool up) {
    IN[] a = new IN[1]; a[0].type = 1; a[0].ki.vk = vk; a[0].ki.scan = (ushort)MapVirtualKey(vk, 0);
    uint f = up ? 2u : 0u;
    if ((vk >= 0x21 && vk <= 0x2E) || vk == 0x5B || vk == 0x5C || vk == 0x5D || vk == 0xA3 || vk == 0xA5 || vk == 0x6F || vk == 0x90) f |= 1u;
    a[0].ki.flags = f; SendInput(1, a, Marshal.SizeOf(typeof(IN)));
  }
  public static void U(ushort ch) { IN[] a = new IN[2]; a[0].type = 1; a[0].ki.scan = ch; a[0].ki.flags = 4; a[1].type = 1; a[1].ki.scan = ch; a[1].ki.flags = 6; SendInput(2, a, Marshal.SizeOf(typeof(IN))); }
  public static string R(long h) { RC r; IntPtr p = new IntPtr(h); if (DwmGetWindowAttribute(p, 9, out r, 16) != 0) { if (!GetWindowRect(p, out r)) return ""; } return r.l + " " + r.t + " " + (r.r - r.l) + " " + (r.b - r.t); }
  public static void F(long h) { IntPtr p = new IntPtr(h); if (IsIconic(p)) ShowWindow(p, 9); SetForegroundWindow(p); }
}
"@
Add-Type -TypeDefinition $src
try { [void][PFI]::SetProcessDpiAwarenessContext([IntPtr](-4)) } catch { [void][PFI]::SetProcessDPIAware() }
[Console]::Out.WriteLine('READY'); [Console]::Out.Flush()
while ($true) {
  $l = [Console]::In.ReadLine(); if ($l -eq $null) { break }
  $a = $l.Split(' ')
  try {
    switch ($a[0]) {
      'M' { [void][PFI]::SetCursorPos([int]$a[1], [int]$a[2]) }
      'B' { [PFI]::M([uint32]$a[1], 0) }
      'D' { [PFI]::D([int]$a[1], [int]$a[2]) }
      'W' { [PFI]::M([uint32]$a[1], [int]$a[2]) }
      'K' { [PFI]::K([uint16]$a[1], $a[2] -eq '1') }
      'U' { [PFI]::U([uint16]$a[1]) }
      'R' { [Console]::Out.WriteLine('R ' + $a[1] + ' ' + [PFI]::R([int64]$a[1])); [Console]::Out.Flush() }
      'F' { [PFI]::F([int64]$a[1]) }
    }
  } catch {}
}
`;
  function injStart() {
    if (process.platform !== 'win32') return null;
    if (C.inj && !C.inj.killed && C.inj.exitCode === null) return C.inj;
    try {
      const p = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      let buf = '';
      p.stdout.on('data', d => { buf += d.toString(); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); onInjLine(line); } });
      p.on('error', e => ctx.errLog('conv input', e));
      p.on('exit', () => { if (C.inj === p) C.inj = null; });
      p.stdin.on('error', () => {});
      C.inj = p;
      return p;
    } catch (e) { ctx.errLog('conv input', e); return null; }
  }
  function injStop() { if (C.inj) { try { C.inj.stdin.end(); } catch (e) {} const p = C.inj; setTimeout(() => { try { p.kill(); } catch (e) {} }, 1000); C.inj = null; } }
  const inj = line => { const p = injStart(); if (p) try { p.stdin.write(line + '\n'); } catch (e) {} };
  function onInjLine(line) {
    const m = /^R (\d+) (-?\d+) (-?\d+) (\d+) (\d+)$/.exec(line);
    if (m && C.srcKind === 'window' && C.src.split(':')[1] === m[1]) C.rect = { x: +m[2], y: +m[3], width: +m[4], height: +m[5] };
  }
  function updateRect() {
    if (C.srcKind === 'window') { const h = C.src.split(':')[1]; if (/^\d+$/.test(h)) inj('R ' + h); return; }
    try {
      const ds = screen.getAllDisplays(); const d = ds.find(x => String(x.id) === String(C.display)) || screen.getPrimaryDisplay();
      C.rect = process.platform === 'win32' ? screen.dipToScreenRect(null, d.bounds) : d.bounds;
    } catch (e) { C.rect = null; }
  }
  const BTN = { 0: [2, 4], 1: [0x20, 0x40], 2: [8, 0x10] };
  const VK = { Escape: 0x1B, Tab: 0x09, Enter: 0x0D, NumpadEnter: 0x0D, Backspace: 0x08, Space: 0x20, ' ': 0x20, ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28, Insert: 0x2D, Delete: 0x2E, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22,
    ShiftLeft: 0xA0, ShiftRight: 0xA1, ControlLeft: 0xA2, ControlRight: 0xA3, AltLeft: 0xA4, AltRight: 0xA5, MetaLeft: 0x5B, MetaRight: 0x5C, Meta: 0x5B, ContextMenu: 0x5D, CapsLock: 0x14, PrintScreen: 0x2C, ScrollLock: 0x91, Pause: 0x13, NumLock: 0x90,
    HangulMode: 0x15, Lang1: 0x15, Lang2: 0x19, HanjaMode: 0x19, Minus: 0xBD, Equal: 0xBB, BracketLeft: 0xDB, BracketRight: 0xDD, Backslash: 0xDC, Semicolon: 0xBA, Quote: 0xDE, Backquote: 0xC0, Comma: 0xBC, Period: 0xBE, Slash: 0xBF, IntlBackslash: 0xE2,
    NumpadMultiply: 0x6A, NumpadAdd: 0x6B, NumpadSubtract: 0x6D, NumpadDecimal: 0x6E, NumpadDivide: 0x6F, ctrl: 0xA2, alt: 0xA4, shift: 0xA0, win: 0x5B };
  function vkOf(code, key) {
    if (VK[code] != null) return VK[code];
    let m = /^Key([A-Z])$/.exec(code || ''); if (m) return m[1].charCodeAt(0);
    m = /^Digit(\d)$/.exec(code || ''); if (m) return 0x30 + +m[1];
    m = /^Numpad(\d)$/.exec(code || ''); if (m) return 0x60 + +m[1];
    m = /^F(\d{1,2})$/.exec(code || ''); if (m && +m[1] >= 1 && +m[1] <= 24) return 0x6F + +m[1];
    if (VK[key] != null) return VK[key];
    if (typeof key === 'string' && key.length === 1) { const c = key.toUpperCase(); if (/[A-Z0-9]/.test(c)) return c.charCodeAt(0); }
    m = /^F(\d{1,2})$/.exec(key || ''); if (m) return 0x6F + +m[1];
    return 0;
  }
  function pt(x, y) {
    const r = C.rect; if (!r) return null;
    const cx = Math.min(1, Math.max(0, +x || 0)), cy = Math.min(1, Math.max(0, +y || 0));
    return [Math.round(r.x + cx * (r.width - 1)), Math.round(r.y + cy * (r.height - 1))];
  }
  function injRelease() { padReset(); if (!C.inj) { C.held.clear(); return; } for (const h of C.held) { const [k, v] = h.split(':'); if (k === 'b') inj('B ' + BTN[v][1]); else inj('K ' + v + ' 1'); } C.held.clear(); }
  let lastFocus = 0;

  /* ---------- 가상 게임패드 (폰 화면의 패드 → 이 PC 의 키보드·마우스) ----------
     게임에 진짜 게임패드(XInput)를 만들어 주는 게 아니라, 키보드와 마우스 입력으로 바꿔 넣는다.
     폰이 보내는 건 스틱 방향과 눌린 버튼 이름뿐이고, 어떤 키가 되는지는 여기(이 PC)에서 정한다. */
  const PADMAP = {
    fps: {   // 3D·슈팅: 왼쪽 스틱 WASD, 오른쪽 화면 끌기 = 마우스 시점
      ls: { up: 0x57, down: 0x53, left: 0x41, right: 0x44 }, look: true,
      keys: { A: 0x20, B: 0xA2, X: 0x52, Y: 0x45, LB: 0x51, RB: 0xA0, Up: 0x31, Down: 0x32, Left: 0x33, Right: 0x34, Start: 0x1B, Back: 0x09 },
      mouse: { RT: 0, LT: 2 },
    },
    arrows: {   // 2D·캐주얼: 왼쪽 스틱과 십자키 방향키
      ls: { up: 0x26, down: 0x28, left: 0x25, right: 0x27 }, look: false,
      keys: { A: 0x20, B: 0x58, X: 0x5A, Y: 0x43, LB: 0x41, RB: 0x53, LT: 0xA0, RT: 0xA2, Up: 0x26, Down: 0x28, Left: 0x25, Right: 0x27, Start: 0x0D, Back: 0x1B },
      mouse: {},
    },
  };
  C.padHeld = new Set();
  function padSet(want) {
    for (const h of [...C.padHeld]) if (!want.has(h)) { const [t, v] = h.split(':'); if (t === 'b') inj('B ' + BTN[v][1]); else inj('K ' + v + ' 1'); C.padHeld.delete(h); }
    for (const h of want) if (!C.padHeld.has(h)) { const [t, v] = h.split(':'); if (t === 'b') inj('B ' + BTN[v][0]); else inj('K ' + v + ' 0'); C.padHeld.add(h); }
  }
  function padReset() { if (C.padHeld && C.padHeld.size) { if (C.inj) padSet(new Set()); C.padHeld.clear(); } }
  const num = (v, a, b) => Math.max(a, Math.min(b, +v || 0));
  function padInput(m) {
    const P = PADMAP[m.p] || PADMAP.fps;
    if (C.srcKind === 'window' && Date.now() - lastFocus > 1500) { lastFocus = Date.now(); inj('F ' + C.src.split(':')[1]); }
    if (Array.isArray(m.look)) {   // 오른쪽 화면 끌기: 마우스 시점 (상대 이동)
      if (!P.look) return;
      const dx = Math.round(num(m.look[0], -400, 400)), dy = Math.round(num(m.look[1], -400, 400));
      if (dx || dy) inj('D ' + dx + ' ' + dy);
      return;
    }
    const want = new Set();
    const lx = num(m.lx, -1, 1), ly = num(m.ly, -1, 1), T = 0.35;
    if (ly < -T) want.add('k:' + P.ls.up); else if (ly > T) want.add('k:' + P.ls.down);
    if (lx < -T) want.add('k:' + P.ls.left); else if (lx > T) want.add('k:' + P.ls.right);
    for (const n of (Array.isArray(m.b) ? m.b : []).slice(0, 14)) {
      const name = String(n);
      if (P.keys[name] != null) want.add('k:' + P.keys[name]);
      else if (P.mouse[name] != null) want.add('b:' + P.mouse[name]);
    }
    padSet(want);
  }
  function input(m) {
    const A = C.approved, c = conf();
    if (!A || !A.ctrl || !c.ctrl || !C.active || process.platform !== 'win32') return;
    const k = String(m.k || '');
    if (['move', 'down', 'up', 'click', 'wheel'].includes(k)) {
      const p = pt(m.x, m.y); if (!p) { updateRect(); return; }
      if (C.srcKind === 'window' && (k === 'down' || k === 'click') && Date.now() - lastFocus > 1500) { lastFocus = Date.now(); inj('F ' + C.src.split(':')[1]); }
      inj('M ' + p[0] + ' ' + p[1]);
      const b = BTN[+m.b] ? +m.b : 0;
      if (k === 'down') { inj('B ' + BTN[b][0]); C.held.add('b:' + b); }
      else if (k === 'up') { inj('B ' + BTN[b][1]); C.held.delete('b:' + b); }
      else if (k === 'click') { inj('B ' + BTN[b][0]); inj('B ' + BTN[b][1]); }
      else if (k === 'wheel') { const dy = Math.max(-1200, Math.min(1200, Math.round(+m.dy || 0))), dx = Math.max(-1200, Math.min(1200, Math.round(+m.dx || 0))); if (dy) inj('W 2048 ' + dy); if (dx) inj('W 4096 ' + dx); }
    } else if (k === 'kd' || k === 'ku') {
      const vk = vkOf(String(m.code || ''), String(m.key || '')); if (!vk) return;
      inj('K ' + vk + ' ' + (k === 'ku' ? 1 : 0));
      if (k === 'kd') C.held.add('k:' + vk); else C.held.delete('k:' + vk);
    } else if (k === 'key') {
      const vk = vkOf('', String(m.key || '')); if (!vk) return;
      const mods = (Array.isArray(m.mods) ? m.mods : []).map(x => VK[x]).filter(Boolean).slice(0, 3);
      for (const x of mods) inj('K ' + x + ' 0');
      inj('K ' + vk + ' 0'); inj('K ' + vk + ' 1');
      for (const x of mods.reverse()) inj('K ' + x + ' 1');
    } else if (k === 'text') {
      for (const ch of String(m.text || '').slice(0, 500)) { for (let i = 0; i < ch.length; i++) { const cc = ch.charCodeAt(i); if (cc === 10) { inj('K 13 0'); inj('K 13 1'); } else inj('U ' + cc); } }
    } else if (k === 'pad') padInput(m);
    else if (k === 'padoff') padReset();
    else if (k === 'release') injRelease();
  }
  setInterval(() => { if (C.active && C.srcKind === 'window') updateRect(); }, 1500);

  /* ---------- 받은 파일 ---------- */
  function saveFile(name, bytes) {
    try {
      const clean = String(name || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 150) || 'file';
      const p = ctx.uniquePath(ctx.dlDir(), clean);
      fs.writeFileSync(p, Buffer.from(bytes));
      ctx.markFromWeb(p, ctx.PATICLE + '/convert.html', null);
      const d = { id: Date.now() * 10 + 7, name: path.basename(p), url: ctx.PATICLE + '/convert.html', path: p, total: bytes.length, received: bytes.length, state: 'completed', paused: false, ts: Date.now(), incog: false };
      DB().downloads.unshift(d); ctx.dlSave(); ctx.dlBroadcast(); if (ctx.guard) ctx.guard(d).catch(e => ctx.errLog('conv safe', e));
      for (const W of ctx.wins.values()) ctx.send(W, 'toast', '내 기기에서 받은 파일: ' + d.name);
      notify('스마트 컨버전', '파일을 받았어요: ' + d.name);
      return true;
    } catch (e) { ctx.errLog('conv save', e); return false; }
  }

  /* ---------- 숨은 화면이 쓰는 통로 (cv:*) ---------- */
  ipcMain.on('cv:am-host', e => { e.returnValue = fromHost(e); });
  ipcMain.on('cv:state', e => { if (!fromHost(e)) { e.returnValue = null; return; } const c = conf(); e.returnValue = { id: c.id, name: c.name, on: c.on, ctrl: c.ctrl }; });
  const H = (ch, fn) => ipcMain.handle('cv:' + ch, (e, ...a) => { if (!fromHost(e)) throw new Error('denied'); return fn(...a); });
  H('approve', req => approve(req && typeof req === 'object' ? req : {}));
  H('sources', async () => { const s = await sources(); return { list: s.list, cur: s.cur }; });
  H('pick', async id => { const s = await sources(); if (s.raw.some(x => x.id === id)) { C.src = id; C.srcKind = id.startsWith('window:') ? 'window' : 'screen'; const r = s.raw.find(x => x.id === id); C.display = r.display_id || ''; C.rect = null; updateRect(); } return true; });
  H('save', (name, bytes) => (bytes && bytes.length <= 2 * 1024 * 1024 * 1024 ? saveFile(name, bytes) : false));
  ipcMain.on('cv:input', (e, m) => { if (fromHost(e) && m && typeof m === 'object') input(m); });
  ipcMain.on('cv:status', (e, s) => {
    if (!fromHost(e) || !s) return;
    if (s.on && C.approved) { C.active = { who: C.approved.who, ctrl: C.approved.ctrl, at: Date.now() }; bar(true, C.active.who, C.active.ctrl); updateRect(); }
    else if (!s.on) { C.active = null; C.approved = null; bar(false); injRelease(); injStop(); }
    pushSettings();
  });
  ipcMain.on('cv:net', (e, s) => { if (fromHost(e)) { C.net = String(s || '').slice(0, 10); pushSettings(); } });

  /* ---------- 설정 화면 ---------- */
  function state() {
    const c = conf();
    return { on: c.on, ctrl: c.ctrl, name: c.name, trusted: c.trusted.map(x => ({ id: x.id, name: x.name, at: x.at })), net: C.net, active: C.active ? { who: C.active.who, ctrl: C.active.ctrl } : null, win: process.platform === 'win32' };
  }
  function pushSettings() { /* 설정 화면은 열 때마다 새로 읽는다 */ }
  ctx.intHandle('conv-state', () => state());
  ctx.intHandle('conv-set', (T, k, v) => {
    const c = conf();
    if (k === 'on') { c.on = !!v; ctx.saveDB(); if (c.on) start(); else stop(); }
    else if (k === 'ctrl') { c.ctrl = !!v; ctx.saveDB(); if (!c.ctrl && C.approved) C.approved.ctrl = false; refreshHost(); }
    else if (k === 'name') { const n = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 40); if (n) { c.name = n; ctx.saveDB(); if (C.view) { stop(true); start(); } } }
    else if (k === 'untrust') { c.trusted = c.trusted.filter(x => x.id !== v); ctx.saveDB(); }
    else if (k === 'end') endActive();
    return state();
  });
  ctx.intHandle('conv-open', T => { ctx.newTab(T.W, ctx.PATICLE + '/convert.html#devices', true); return true; });

  return {
    init() { setupDisplayMedia(); screen.on('display-metrics-changed', () => { if (C.active) updateRect(); }); if (conf().on) setTimeout(start, 6000); },
    isHost,
    open(W, devices) { ctx.newTab(W, ctx.PATICLE + '/convert.html' + (devices ? '#devices' : ''), true); },
    menu(W) {
      const c = conf();
      return [
        { label: '파일 열기 (다른 기기용 파일)', click: () => this.open(W, false) },
        { label: '내 기기 (폰 화면 보기 · 파일 보내기)', click: () => this.open(W, true) },
        { type: 'separator' },
        { label: '이 PC를 내 폰에서 쓰기', type: 'checkbox', checked: c.on, click: () => { c.on = !c.on; ctx.saveDB(); if (c.on) start(); else stop(); ctx.send(W, 'toast', c.on ? '켰어요. 폰에서 paticle.com/convert.html 의 내 기기를 열어 보세요.' : '껐어요.'); } },
        ...(C.active ? [{ label: '지금 연결 끊기 (' + C.active.who + ')', click: () => endActive() }] : []),
      ];
    },
    stopAll() { stop(); },
    _test: { state, input, vkOf, approve, C },
  };
};
