// Paticle PersonChat 창 (메인 프로세스 쪽)
// 화면은 paticle.com 의 personchat.html 이다. 로그인은 그 페이지가 Finder 탭과 같은 저장 공간(persist:finder)으로 처리하고,
// Finder 는 로그인 토큰을 다루지 않는다. 여기서는 창을 띄우고, PC 에서만 되는 일을 대신 해 준다:
//   Windows 알림 · 작업 표시줄 표시 · 열린 탭 목록 · 화면 공유 고르기 · 외부 메일(IMAP/SMTP) · 외부 메신저 창
// 요청은 PersonChat 창의 맨 바깥 화면(정해진 주소)에서 온 것만 받는다.
'use strict';
const { app, BrowserWindow, ipcMain, Menu, Notification, desktopCapturer, nativeImage, safeStorage, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');

module.exports = function setupPersonChat(ctx) {
  // ctx: { wins, PARTITION, setupSession, newTab, darkNow, createWindow }
  const PROD_URL = 'https://paticle.com/personchat.html';
  // 개발 중(npm start)에만 다른 주소로 시험할 수 있다. 설치판은 늘 paticle.com 만 연다
  const PC_URL = (!app.isPackaged && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(process.env.PATICLE_PC_URL || '')) ? process.env.PATICLE_PC_URL : PROD_URL;
  const PC = new URL(PC_URL);
  let win = null, lastBadge = 0, notifyAt = 0;
  const PANELS = [
    { id: 'slack', name: 'Slack', url: 'https://app.slack.com/client' },
    { id: 'telegram', name: 'Telegram', url: 'https://web.telegram.org/a/' },
    { id: 'discord', name: 'Discord', url: 'https://discord.com/app' },
    { id: 'whatsapp', name: 'WhatsApp', url: 'https://web.whatsapp.com/' },
    { id: 'teams', name: 'Microsoft Teams', url: 'https://teams.microsoft.com/v2/' },
    { id: 'line', name: 'LINE WORKS', url: 'https://talk.worksmobile.com/' },
  ];
  const panelWins = new Map();

  const isPcUrl = u => { try { const x = new URL(u); return x.origin === PC.origin && x.pathname === PC.pathname; } catch (e) { return false; } };
  const mainWin = () => { const L = [...ctx.wins.values()].filter(W => !W.incognito); return L.find(W => W.win.isFocused()) || L[0] || null; };
  function openInFinder(url) {
    if (!/^https?:\/\//i.test(String(url || ''))) return false;
    const W = mainWin();
    if (W) { ctx.newTab(W, url, true); try { if (W.win.isMinimized()) W.win.restore(); W.win.focus(); } catch (e) {} }
    else ctx.createWindow({ url });
    return true;
  }

  function open(query) {
    const target = PC_URL + (query ? (PC_URL.includes('?') ? '&' : '?') + query : '');
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return win; }
    const ses = session.fromPartition(ctx.PARTITION);
    ctx.setupSession(ses, ctx.PARTITION);
    setupDisplayMedia(ses);
    const w = new BrowserWindow({
      width: 1240, height: 820, minWidth: 380, minHeight: 520, title: 'Paticle PersonChat', icon: path.join(__dirname, 'personchat-icon.png'), autoHideMenuBar: true, show: false,
      backgroundColor: ctx.darkNow() ? '#131318' : '#f6f6f8',
      webPreferences: { partition: ctx.PARTITION, preload: path.join(__dirname, 'personchat-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, spellcheck: true, backgroundThrottling: false },
    });
    w.setMenu(null);
    // 메시지 안의 링크, 로그인 화면 같은 다른 주소는 이 창에서 열지 않고 Finder 탭으로 보낸다
    w.webContents.setWindowOpenHandler(({ url }) => { openInFinder(url); return { action: 'deny' }; });
    w.webContents.on('will-navigate', (e, url) => { if (!isPcUrl(url)) { e.preventDefault(); openInFinder(url); } });
    w.webContents.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown') return;
      const k = String(input.key || '').toLowerCase(), c = input.control || input.meta;
      if (k === 'f5' || (c && k === 'r')) { e.preventDefault(); if (isPcUrl(w.webContents.getURL())) w.webContents.reload(); else w.loadURL(PC_URL).catch(() => {}); }
      else if (k === 'f12') { e.preventDefault(); w.webContents.toggleDevTools(); }
      else if (c && k === 'w') { e.preventDefault(); w.close(); }
    });
    w.webContents.on('did-fail-load', (_e, code, desc, url, main) => {
      if (!main || code === -3) return;
      const html = '<!doctype html><meta charset="utf-8"><title>Paticle PersonChat</title><body style="font-family:system-ui,\'Malgun Gothic\',sans-serif;display:grid;place-items:center;height:90vh;margin:0;color:#444"><div style="text-align:center"><h2 style="margin:0 0 8px">PersonChat 을 열지 못했어요</h2><p style="margin:0;color:#777">인터넷 연결을 확인하고 F5 를 눌러 주세요.</p></div>';
      w.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {});
    });
    w.once('ready-to-show', () => w.show());
    w.on('focus', () => { try { w.flashFrame(false); } catch (e) {} });
    w.on('closed', () => { win = null; lastBadge = 0; for (const p of panelWins.values()) { try { if (!p.isDestroyed()) p.close(); } catch (e) {} } panelWins.clear(); });
    w.loadURL(target).catch(() => {});
    win = w; return w;
  }

  /* ---------- 화면 공유 고르기 (getDisplayMedia) ----------
     PersonChat 통화뿐 아니라 일반 탭의 화상 회의 사이트에서도 쓴다. 사용자가 메뉴에서 직접 고른 화면만 넘긴다. */
  const dmReady = new WeakSet();
  function setupDisplayMedia(ses) {
    if (dmReady.has(ses)) return; dmReady.add(ses);
    ses.setDisplayMediaRequestHandler(async (request, callback) => {
      let done = false; const finish = v => { if (done) return; done = true; try { callback(v); } catch (e) {} };
      try {
        if (!request.videoRequested || !request.frame || !request.userGesture) return finish({});
        let origin = ''; try { origin = new URL(request.securityOrigin || request.frame.url).origin; } catch (e) { return finish({}); }
        if (!/^https:\/\//.test(origin) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return finish({});
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: true });
        const screens = sources.filter(s => s.id.startsWith('screen:')), windows = sources.filter(s => s.id.startsWith('window:') && s.name).slice(0, 14);
        const item = (s, label) => ({ label, icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.resize({ width: 16, height: 16 }) : undefined, click: () => finish({ video: s }) });
        const host = origin.replace(/^https?:\/\//, '');
        const tpl = [{ label: host + ' 에 공유할 화면 고르기', enabled: false }, { type: 'separator' },
          ...screens.map((s, i) => item(s, screens.length > 1 ? '전체 화면 ' + (i + 1) : '전체 화면')),
          ...(windows.length ? [{ type: 'separator' }] : []),
          ...windows.map(s => item(s, s.name.length > 48 ? s.name.slice(0, 47) + '…' : s.name)),
          { type: 'separator' }, { label: '취소', click: () => finish({}) }];
        const owner = BrowserWindow.getAllWindows().find(b => { try { return b.webContents.mainFrame === request.frame.top; } catch (e) { return false; } }) || (mainWin() || {}).win || undefined;
        Menu.buildFromTemplate(tpl).popup({ window: owner, callback: () => setTimeout(() => finish({}), 150) });
      } catch (e) { finish({}); }
    });
  }

  /* ---------- 요청 확인 ---------- */
  function fromPc(e) {
    if (!win || win.isDestroyed() || e.sender !== win.webContents) return false;
    const f = e.senderFrame; if (!f || f.parent) return false;
    return isPcUrl(f.url);
  }
  const handle = (ch, fn) => ipcMain.handle('pc:' + ch, async (e, ...a) => { if (!fromPc(e)) throw new Error('denied'); return fn(...a); });
  ipcMain.on('pc:hello', e => { e.returnValue = fromPc(e) ? { ok: true, version: app.getVersion(), secure: safeStorage.isEncryptionAvailable() } : null; });

  /* ---------- 알림 · 표시 ---------- */
  handle('notify', n => {
    if (!n || Date.now() - notifyAt < 1200 || !Notification.isSupported()) return false;   // 너무 자주 띄우지 않는다
    notifyAt = Date.now();
    const x = new Notification({ title: String(n.title || 'Paticle PersonChat').slice(0, 80), body: String(n.body || '').slice(0, 200), icon: path.join(__dirname, 'personchat-icon.png'), silent: n.tag !== 'call' });
    x.on('click', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
    x.show(); return true;
  });
  function dot() {   // 작업 표시줄 아이콘에 얹는 빨간 점 (16x16)
    const n = 16, buf = Buffer.alloc(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const d = Math.hypot(x - 7.5, y - 7.5), a = d < 6.5 ? 255 : d < 7.5 ? Math.round((7.5 - d) * 255) : 0, i = (y * n + x) * 4; buf[i] = Math.round(44 * a / 255); buf[i + 1] = Math.round(52 * a / 255); buf[i + 2] = Math.round(208 * a / 255); buf[i + 3] = a; }
    return nativeImage.createFromBitmap(buf, { width: n, height: n });
  }
  handle('badge', n => {
    n = Math.max(0, Math.min(999, +n || 0)); if (!win || win.isDestroyed()) return false;
    try { if (process.platform === 'win32') win.setOverlayIcon(n ? dot() : null, n ? '읽지 않은 것 ' + n + '개' : ''); } catch (e) {}
    if (n > lastBadge && !win.isFocused()) { try { win.flashFrame(true); } catch (e) {} }
    lastBadge = n; return true;
  });
  handle('tabs', () => { const W = mainWin(); if (!W) return []; return W.order.map(id => W.tabs.get(id)).filter(t => t && /^https?:/i.test(t.lazy || t.url || '')).slice(0, 60).map(t => ({ title: String(t.title || '').slice(0, 200), url: String(t.lazy || t.url).slice(0, 2000) })); });
  handle('open-url', url => openInFinder(String(url || '').slice(0, 2000)));

  /* ---------- 외부 메신저: 그 서비스의 웹 화면을 따로 창으로 ---------- */
  handle('panels', () => PANELS.map(p => ({ id: p.id, name: p.name, url: p.url })));
  handle('panel-open', id => {
    const p = PANELS.find(x => x.id === id); if (!p) return false;
    const old = panelWins.get(id); if (old && !old.isDestroyed()) { if (old.isMinimized()) old.restore(); old.focus(); return true; }
    const b = new BrowserWindow({ width: 460, height: 760, minWidth: 360, minHeight: 480, title: p.name, icon: path.join(__dirname, 'finder-icon.png'), autoHideMenuBar: true,
      webPreferences: { partition: ctx.PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false } });
    b.setMenu(null);
    b.webContents.setWindowOpenHandler(({ url }) => { openInFinder(url); return { action: 'deny' }; });
    b.on('closed', () => panelWins.delete(id));
    if (win && !win.isDestroyed()) { try { const r = win.getBounds(); b.setPosition(r.x + r.width + 8, r.y); } catch (e) {} }
    b.loadURL(p.url).catch(() => {});
    panelWins.set(id, b); return true;
  });

  /* ---------- 외부 메일 (IMAP · SMTP) ----------
     비밀번호는 Windows 가 이 사용자 계정으로 암호화(DPAPI)해서 이 컴퓨터에만 둔다. 서버나 화면으로 보내지 않는다. */
  const ACC_FILE = () => path.join(app.getPath('userData'), 'personchat-accounts.json');
  const HOST_RE = /^(?=.{4,200}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i, ADDR_RE = /^[^\s@<>"']{1,64}@[a-z0-9.-]{3,200}$/i;
  function accLoad() { try { const j = JSON.parse(fs.readFileSync(ACC_FILE(), 'utf8')); return Array.isArray(j) ? j.filter(a => a && a.id && a.address && a.enc) : []; } catch (e) { return []; } }
  function accSave(list) { const f = ACC_FILE(), tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(list)); fs.renameSync(tmp, f); }
  const accPublic = a => ({ id: a.id, address: a.address, label: a.label || a.address, imapHost: a.imapHost, smtpHost: a.smtpHost });
  function accAuth(a) { return { user: a.user || a.address, pass: safeStorage.decryptString(Buffer.from(a.enc, 'base64')) }; }
  const mailErr = e => { const m = String((e && (e.responseText || e.message)) || e || ''); if (/auth|credential|login|password|AUTHENTICATIONFAILED/i.test(m)) return '로그인하지 못했어요. 주소와 앱 비밀번호를 확인해 주세요.'; if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|timeout/i.test(m)) return '메일 서버에 연결하지 못했어요. 서버 주소를 확인해 주세요.'; if (/Cannot find module/i.test(m)) return '이 버전에는 외부 메일 기능이 들어 있지 않아요.'; return m.slice(0, 200) || '알 수 없는 오류예요.'; };
  function smtp(a) {
    const port = a.smtpPort || 465;
    return require('nodemailer').createTransport({
      host: a.smtpHost, port, secure: port === 465, requireTLS: port === 587,
      auth: accAuth(a), connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000
    });
  }
  async function imap(a, fn) {
    const { ImapFlow } = require('imapflow');
    const c = new ImapFlow({ host: a.imapHost, port: a.imapPort || 993, secure: true, auth: accAuth(a), logger: false, socketTimeout: 30000, greetingTimeout: 15000, connectionTimeout: 15000 });
    c.on('error', () => {});
    await c.connect();
    try { return await fn(c); } finally { try { await c.logout(); } catch (e) { try { c.close(); } catch (x) {} } }
  }
  const accOf = id => accLoad().find(a => a.id === String(id));
  handle('mail-accounts', () => accLoad().map(accPublic));
  handle('mail-add', async o => {
    o = o || {};
    const address = String(o.address || '').trim().toLowerCase(), password = String(o.password || ''), imapHost = String(o.imapHost || '').trim().toLowerCase(), smtpHost = String(o.smtpHost || '').trim().toLowerCase();
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, msg: '이 컴퓨터에서는 비밀번호를 안전하게 저장할 수 없어서 연결하지 않았어요.' };
    if (!ADDR_RE.test(address)) return { ok: false, msg: '메일 주소를 확인해 주세요.' };
    if (!password || password.length > 256) return { ok: false, msg: '앱 비밀번호를 넣어 주세요.' };
    if (!HOST_RE.test(imapHost) || !HOST_RE.test(smtpHost)) return { ok: false, msg: '서버 주소를 확인해 주세요. (예: imap.gmail.com)' };
    const smtpPort = Number(o.smtpPort || 465);
    if (![465, 587].includes(smtpPort)) return { ok: false, msg: '보내는 서버 포트를 확인해 주세요.' };
    const user = String(o.user || address).trim();
    if (!user || user.length > 254) return { ok: false, msg: '로그인 아이디를 확인해 주세요.' };
    const a = { address, user, label: address, imapHost, imapPort: 993, smtpHost, smtpPort,
      enc: safeStorage.encryptString(password).toString('base64'), ts: Date.now() };
    try { await imap(a, async c => { const lock = await c.getMailboxLock('INBOX'); lock.release(); }); }
    catch (e) { return { ok: false, msg: '받는 서버 · ' + mailErr(e) }; }
    const transport = smtp(a);
    try { await transport.verify(); }
    catch (e) { return { ok: false, msg: '보내는 서버 · ' + mailErr(e) }; }
    finally { transport.close(); }
    const list = accLoad(), existing = list.find(x => x.address === address);
    if (!existing && list.length >= 8) return { ok: false, msg: '메일 계정은 8개까지 연결할 수 있어요.' };
    a.id = existing ? existing.id : require('crypto').randomBytes(8).toString('hex');
    accSave(list.filter(x => x.address !== address).concat(a));
    return { ok: true, id: a.id };
  });
  handle('mail-remove', id => { accSave(accLoad().filter(a => a.id !== String(id))); return true; });
  async function mailboxPath(client, folder) {
    if (!folder || folder === 'in') return 'INBOX';
    if (folder !== 'out') throw new Error('지원하지 않는 메일함이에요.');
    const boxes = (await client.list()).filter(box => !box.flags?.has('\\Noselect'));
    const sent = boxes.find(box => box.specialUse === '\\Sent') ||
      boxes.find(box => ['sent', 'sent items', 'sent mail', '보낸메일함', '보낸 편지함'].includes(String(box.name).toLowerCase()));
    if (!sent) throw new Error('이 서버에서 보낸 메일함을 찾지 못했어요.');
    return sent.path;
  }
  handle('mail-list', async (id, o) => {
    const a = accOf(id); if (!a) throw new Error('없는 계정이에요.');
    const limit = Math.max(1, Math.min(100, +(o && o.limit) || 40));
    try {
      return await imap(a, async c => {
        const lock = await c.getMailboxLock(await mailboxPath(c, o && o.folder)), out = [];
        try {
          const total = c.mailbox.exists || 0; if (!total) return [];
          for await (const m of c.fetch(Math.max(1, total - limit + 1) + ':*', { envelope: true, flags: true, internalDate: true, uid: true })) {
            const env = m.envelope || {}, f = (env.from || [])[0] || {}, t = (env.to || [])[0] || {};
            out.push({ uid: m.uid, validity: String(c.mailbox.uidValidity || ''), from: String(f.address || '').slice(0, 200), fromName: String(f.name || '').slice(0, 120), to: String(t.address || a.address).slice(0, 200), subject: String(env.subject || '').slice(0, 300), ts: +new Date(env.date || m.internalDate || 0) || 0, seen: !!(m.flags && m.flags.has('\\Seen')) });
          }
        } finally { lock.release(); }
        return out.sort((x, y) => y.ts - x.ts);
      });
    } catch (e) { throw new Error(mailErr(e)); }
  });
  handle('mail-get', async (id, uid, o) => {
    const a = accOf(id); if (!a) throw new Error('없는 계정이에요.');
    uid = +uid; if (!(uid > 0)) throw new Error('bad uid');
    try {
      return await imap(a, async c => {
        const lock = await c.getMailboxLock(await mailboxPath(c, o && o.folder));
        try {
          if (o?.validity && String(c.mailbox.uidValidity) !== o.validity) throw new Error('메일함이 변경됐어요. 새로고침한 뒤 다시 열어 주세요.');
          const m = await c.fetchOne(String(uid), { source: true }, { uid: true });
          if (!m || !m.source) throw new Error('메일을 찾지 못했어요.');
          if (m.source.length > 25 * 1024 * 1024) throw new Error('메일이 너무 커서 열지 못했어요.');
          const p = await require('mailparser').simpleParser(m.source, { skipImageLinks: true });
          try { await c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }); } catch (e) {}
          return { html: p.html ? String(p.html).slice(0, 2000000) : '', text: String(p.text || '').slice(0, 500000), attachments: (p.attachments || []).slice(0, 30).map(x => ({ name: String(x.filename || '첨부').slice(0, 200), size: x.size || 0 })) };
        } finally { lock.release(); }
      });
    } catch (e) { throw new Error(mailErr(e)); }
  });
  handle('mail-send', async (id, o) => {
    const a = accOf(id); if (!a) throw new Error('없는 계정이에요.');
    o = o || {};
    const to = (Array.isArray(o.to) ? o.to : []).map(x => String(x || '').trim()).filter(x => ADDR_RE.test(x)).slice(0, 30);
    if (!to.length) throw new Error('받는 사람 주소를 확인해 주세요.');
    const html = String(o.html || '').slice(0, 500000), subject = String(o.subject || '').replace(/[\r\n]+/g, ' ').slice(0, 300);
    try {
      const t = smtp(a);
      const atts = (Array.isArray(o.atts) ? o.atts : []).filter(x => x && /^data:[\w.+-]+\/[\w.+-]+;base64,/.test(String(x.dataUrl || ''))).slice(0, 20);
      if (atts.reduce((n, x) => n + String(x.dataUrl).length * 0.75, 0) > 15 * 1024 * 1024) throw new Error('첨부 파일은 모두 합쳐 15MB 까지 보낼 수 있어요.');
      await t.sendMail({ from: a.address, to, subject, html, attachments: atts.map(x => ({ filename: String(x.name || 'file').slice(0, 200), path: String(x.dataUrl) })), text: html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') });
      t.close(); return true;
    } catch (e) { throw new Error(mailErr(e)); }
  });

  /* ---------- 받아쓰기 (이 컴퓨터 안에서): 엔진과 모델이 있을 때만 켜진다 ---------- */
  const stt = ctx.stt || null;
  handle('stt-state', () => (stt ? stt.state() : { ready: false, reason: 'none' }));
  handle('stt-transcribe', buf => { if (!stt) throw new Error('unavailable'); return stt.transcribe(buf); });
  handle('stt-download', () => { if (!stt) return false; stt.download(); return true; });   // 끝날 때까지 기다리지 않는다. 진행률은 stt-state 의 dl 로 본다
  handle('stt-cancel', () => (stt ? stt.cancel() : false));
  handle('stt-remove', () => (stt ? stt.remove() : false));

  // 지금 보는 페이지 주소를 PersonChat 대화로: 창이 떠 있으면 통화를 끊지 않게 신호만 보낸다
  function share(url) {
    url = String(url || '').slice(0, 2000); if (!/^https?:\/\//i.test(url)) return;
    if (win && !win.isDestroyed() && isPcUrl(win.webContents.getURL())) { open(); win.webContents.send('pc:share', url); }
    else open('share=' + encodeURIComponent(url));
  }

  return { open, share, openInFinder, setupDisplayMedia, isOpen: () => !!(win && !win.isDestroyed()), url: PC_URL };
};
