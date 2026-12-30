'use strict';
/* Save Computer 베타 (0.8.7): 받은 파일이 위험하면 눌러도 켜지지 않게 잠근다.
   1) 실행되는 파일은 다 받자마자 이름 끝에 .locked 를 붙인다. 탐색기에서 눌러도 윈도우가 실행하지 못한다
   2) 윈도우 디펜더로 검사하고, 만든 곳의 서명을 확인하고, 이름 속임수를 찾는다
   3) 깨끗하고 서명이 맞으면 저절로 풀고, 확실하지 않으면 잠근 채 사람에게 묻고, 악성이면 풀어 주지 않는다
   검사를 못 했으면 못 했다고 말한다. 통과했다고 하지 않는다. */
const fs = require('fs'), path = require('path');
const LOCK = '.locked';
const RUN = /\.(exe|msi|msix|msixbundle|appx|appxbundle|bat|cmd|com|scr|pif|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|cpl|lnk|reg|jar|dll|iso|img|vhd|vhdx|msc|chm|appinstaller|xll|url|scf|library-ms|search-ms|settingcontent-ms)$/i;
const SIGNED = /\.(exe|msi|msix|msixbundle|appx|appxbundle|com|scr|dll|cpl|ps1|psm1)$/i;
const MACRO = /\.(docm|dotm|xlsm|xltm|xlam|xlsb|pptm|potm|ppam|ppsm|one)$/i;
const DISGUISE = /\.(pdf|docx?|xlsx?|pptx?|hwpx?|txt|jpe?g|png|gif|webp|mp[34]|mov|avi|mkv|zip|html?)[\s._-]*\.[a-z0-9-]{2,12}$/i, BIDI = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/;

function look(file, name = path.basename(file)) {
  let head = Buffer.alloc(0);
  try { const h = fs.openSync(file, 'r'); try { const b = Buffer.alloc(8), n = fs.readSync(h, b, 0, 8, 0); head = b.subarray(0, n); } finally { fs.closeSync(h); } } catch (e) {}
  const mz = head[0] === 0x4d && head[1] === 0x5a, run = RUN.test(name), why = [];
  if (BIDI.test(name)) why.push('이름에 글자 순서를 뒤집는 숨은 글자가 있어요');
  if (run && DISGUISE.test(name)) why.push('문서나 사진처럼 보이지만 실제로는 프로그램이에요');
  if (mz && !run) why.push('이름은 다른 파일인데 속은 프로그램이에요');
  return { run: run || mz || BIDI.test(name), sign: mz || SIGNED.test(name), macro: MACRO.test(name), why };
}
/** 검사 결과를 하나로. scan: clean, threat, gone, none / sig: Valid, NotSigned, HashMismatch, ... */
function judge(k, scan, sig) {
  if (scan === 'threat') return { state: 'danger', why: ['윈도우 디펜더가 악성 코드를 찾았어요', ...k.why] };
  if (scan === 'gone') return { state: 'danger', why: ['백신이 이 파일을 치웠어요', ...k.why] };
  const why = [...k.why];
  if (scan !== 'clean') why.push('윈도우 디펜더로 검사하지 못했어요');
  if (k.run) {
    if (sig === 'HashMismatch') return { state: 'danger', why: ['만든 뒤에 누가 내용을 바꿨어요 (서명이 맞지 않아요)', ...why] };
    if (!k.sign || sig !== 'Valid') why.push(sig === 'NotSigned' || !k.sign ? '누가 만들었는지 알 수 없는 실행 파일이에요' : '만든 곳의 서명을 믿을 수 없어요');
  }
  if (k.macro) why.push('열면 매크로(자동 명령)가 돌 수 있는 문서예요');
  if (!why.length) return { state: 'ok', why };
  return { state: k.run || k.macro ? 'ask' : 'unscanned', why };
}
/** 웹사이트가 "실행 창에 붙여넣으세요" 하고 몰래 넣는 명령 */
function trickClip(t) {
  t = String(t || '').slice(0, 20000);
  if (!/\b(?:powershell|pwsh|cmd(?:\.exe)?\s*\/[ck]|mshta|wscript|cscript|rundll32|regsvr32|certutil|bitsadmin|msiexec|curl|iwr|irm|invoke-webrequest|invoke-restmethod)\b/i.test(t)) return false;
  return [/\bmshta(?:\.exe)?["']?\s+["']?(?:https?:|javascript:|vbscript:)/i, /\s-e(?:nc|ncodedcommand|c)?\s+["']?[A-Za-z0-9+/=]{40,}/i, /\s-w(?:indowstyle)?\s+["']?(?:h|hidden|1)\b/i,
    /(?:iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring|curl)[\s\S]{0,300}(?:\|\s*(?:iex|invoke-expression|cmd|powershell|pwsh)|\biex\b)/i, /(?:iex|invoke-expression)[\s\S]{0,60}(?:iwr|irm|downloadstring|invoke-web|invoke-rest)/i,
    /msiexec[\s\S]{0,40}\/i\s+["']?https?:/i, /certutil[\s\S]{0,40}-urlcache/i, /regsvr32[\s\S]{0,60}https?:/i].some(r => r.test(t));
}

function create(D) {
  const { db, saveDB, dlSave, dlBroadcast, uniquePath, send, wins, dialog, shell, clipboard, execFile, errLog, intHandle } = D;
  const cfg = () => (db().safe && typeof db().safe === 'object' ? db().safe : (db().safe = { on: true })), on = () => process.platform === 'win32' && cfg().on !== false;
  const locked = d => !!(d && d.safe && d.path && d.path.endsWith(LOCK));
  const front = () => [...wins.values()].find(W => !W.win.isDestroyed() && W.win.isFocused()) || [...wins.values()].find(W => !W.win.isDestroyed());
  const show = (W, o) => W ? dialog.showMessageBox(W.win, o) : dialog.showMessageBox(o);
  function engine() {
    const pd = process.env.ProgramData || 'C:\\ProgramData', pf = process.env.ProgramFiles || 'C:\\Program Files';
    return [path.join(pd, 'Microsoft/Windows Defender/Platform/CurrentVersion/MpCmdRun.exe'), path.join(pf, 'Windows Defender/MpCmdRun.exe')].find(p => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }) || '';
  }
  /* 끝 번호 2 는 '찾음' 과 '검사 실패' 가 같아서 글까지 보고 가른다 */
  const scan = D.scan || (file => new Promise(r => {
    const m = engine(); if (!m) return r('none');
    execFile(m, ['-Scan', '-ScanType', '3', '-File', path.resolve(file), '-DisableRemediation'], { windowsHide: true, timeout: 180000 }, (e, out) => {
      out = String(out || '');
      if (!fs.existsSync(file)) r('gone');
      else if (!e && /found no threats/i.test(out)) r('clean');
      else if (/found\s+[1-9]\d*\s+threat|Threat\s+information|LIST OF DETECTED THREATS/i.test(out)) r('threat');
      else r('none');
    });
  }));
  const sign = D.sign || (file => new Promise(r => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$s=Get-AuthenticodeSignature -LiteralPath $env:PF_FILE;[string]$s.Status'], { windowsHide: true, timeout: 30000, env: { ...process.env, PF_FILE: path.resolve(file) } }, (e, out) => r(e ? 'Unknown' : String(out).trim() || 'Unknown'))));
  function lock(d) { const p = d.path + LOCK; fs.renameSync(d.path, p); d.path = p; }
  function unlock(d) { if (!locked(d)) return; let p = d.path.slice(0, -LOCK.length); if (fs.existsSync(p)) p = uniquePath(path.dirname(p), path.basename(p)); fs.renameSync(d.path, p); d.path = p; d.name = path.basename(p); }
  const done = () => { dlSave(); dlBroadcast(); };
  /** 다 받은 파일 하나를 본다. 끝나면 { state } */
  async function guard(d) {
    if (!on() || !d || !d.path || !fs.existsSync(d.path)) return { state: 'off' };
    const name = locked(d) ? path.basename(d.path, LOCK) : path.basename(d.path), k = look(d.path, name), hold = k.run || k.macro;
    if (hold) {
      const was = d.safe; d.safe = { state: 'checking', why: [] };
      try { if (!d.path.endsWith(LOCK) || !was) lock(d); }
      catch (e) { errLog('safe lock', e); d.safe = fs.existsSync(d.path) ? { state: 'open', why: ['잠그지 못했어요. 열기 전에 꼭 확인하세요'] } : judge(k, 'gone', ''); done(); return d.safe; }
      done();
    }
    let s = 'none', g = ''; try { [s, g] = await Promise.all([scan(d.path), k.run && k.sign ? sign(d.path) : '']); } catch (e) { errLog('safe scan', e); }
    if (!fs.existsSync(d.path)) s = 'gone';
    const v = judge(k, s, g); d.safe = { state: v.state, why: v.why.slice(0, 5) };
    try { if (v.state === 'danger' && !locked(d) && fs.existsSync(d.path)) lock(d); else if (v.state === 'ok') unlock(d); } catch (e) { errLog('safe end', e); }
    done(); return d.safe;
  }
  /** 잠긴 파일을 열려고 할 때 */
  async function ask(W, d) {
    if (!locked(d)) return false; const st = d.safe.state; W = W || front(); const from = '\n\n받은 곳: ' + String(d.url || '').slice(0, 200);
    if (st === 'checking') { if (W) send(W, 'toast', '파일을 확인하고 있어요. 잠시만 기다려 주세요.'); return false; }
    if (st === 'danger') {
      const r = await show(W, { type: 'error', buttons: ['휴지통에 버리기', '그대로 두기'], defaultId: 0, cancelId: 1, title: 'Save Computer', message: d.name + ' 은(는) 위험해서 열지 않아요.', detail: d.safe.why.join('\n') + from });
      if (r.response === 0) await trash(d); return false;
    }
    const r = await show(W, { type: 'warning', buttons: ['잠근 채 두기', '휴지통에 버리기', '잠금 풀고 열기'], defaultId: 0, cancelId: 0, title: 'Save Computer', message: d.name + ' 을(를) 열까요?', detail: d.safe.why.join('\n') + '\n\n직접 찾아서 받은 파일이고 만든 곳을 믿을 때만 여세요. 열고 나면 이 기능이 막아 주지 못해요.' + from });
    if (r.response === 1) { await trash(d); return false; }
    if (r.response !== 2) return false;
    try { unlock(d); d.safe = { state: 'released', why: [] }; done(); await shell.openPath(d.path); return true; }
    catch (e) { errLog('safe release', e); if (W) send(W, 'toast', '잠금을 풀지 못했어요.'); return false; }
  }
  async function trash(d) { try { await shell.trashItem(path.resolve(d.path)); const i = db().downloads.indexOf(d); if (i >= 0) db().downloads.splice(i, 1); done(); return true; } catch (e) { errLog('safe trash', e); return false; } }
  /** 웹페이지가 클립보드에 글을 넣은 바로 뒤에 본다. 사람이 고른 글이 그대로 들어간 것은 건드리지 않는다 */
  let asking = false;
  async function clip(W, host, picked) {
    if (!on() || asking) return false;
    const t = clipboard.readText(); if (!trickClip(t) || (picked && picked.trim() === t.trim())) return false;
    asking = true;
    try {
      const r = await show(W, { type: 'warning', buttons: ['복사한 글 지우기', '그대로 두기'], defaultId: 0, cancelId: 0, title: 'Save Computer', message: host + ' 이(가) 컴퓨터에 명령을 내리는 글을 복사했어요.', detail: '실행 창(Win+R)이나 명령 창에 붙여넣으라고 하면 악성 코드를 까는 속임수일 수 있어요. 직접 찾던 명령이 아니면 지우세요.\n\n' + t.replace(/\s+/g, ' ').slice(0, 220) });
      if (r.response === 0 && clipboard.readText() === t) clipboard.writeText('');
      return true;
    } finally { asking = false; }
  }
  if (intHandle) {
    intHandle('safe-state', async () => ({ on: on(), win: process.platform === 'win32', engine: !!engine(), held: db().downloads.filter(d => locked(d) && !d.incog && fs.existsSync(d.path)).map(d => ({ id: d.id, name: d.name, state: d.safe.state, why: d.safe.why })) }));
    intHandle('safe-on', (T, v) => { cfg().on = !!v; saveDB(); });
    intHandle('safe-act', async (T, id, act) => { const d = db().downloads.find(x => x.id === +id); if (!d || !locked(d)) return; if (act === 'trash') await trash(d); else await ask(T.W, d); });
  }
  /** 확인하다 꺼졌으면 다시 켤 때 이어서 */
  const start = () => { for (const d of db().downloads) if (d.safe && d.safe.state === 'checking') guard(d).catch(e => errLog('safe start', e)); };
  return { guard, ask, locked, clip, start, trash, engine, on };
}
module.exports = { create, look, judge, trickClip, LOCK };
