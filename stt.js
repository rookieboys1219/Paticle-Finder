// 회의 받아쓰기 (0.7 Aurora 2), 메인 프로세스 쪽
// - 엔진(finder-stt.exe)은 설치 파일 안(resources/local-stt)에 들어 있고, 모델은 처음 켤 때
//   이 저장소의 Release "stt-model-1" 에서 한 번 받아 사용자 폴더에 풀어 둔다 (번역 모델과 같은 방식, Store 정책 10.2.2: 실행 코드는 받지 않는다).
// - 소리는 파일로 저장하지 않는다. 받은 소리를 엔진에 넘기고 글만 돌려준다. 한 번에 하나씩 차례로 처리한다.
// - 3분 동안 안 쓰면 엔진을 끈다.
'use strict';
const { app, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile, spawn } = require('child_process');

module.exports = function setupStt(ctx) {
  // ctx: { PARTITION }
  const DEV = !app.isPackaged;
  const REL = (DEV && process.env.FINDER_STT_BASE) || 'https://github.com/rookieboys1219/Paticle-Finder/releases/download/stt-model-1/';
  const ZIP = 'finder-stt-model.zip';
  const MODEL_MB = 245;   // whisper-small int8 를 묶은 크기 (대략)
  const IDLE = 3 * 60000;
  const S = { proc: null, readyP: null, seq: 0, wait: new Map(), q: Promise.resolve(), idleT: 0, dl: null, dlP: null, abort: null, err: '' };

  // 개발 중(npm start)에만: FINDER_STT_CMD='["python","C:/.../stt-worker.py"]' 로 엔진 대신 파이썬 스크립트를 쓴다
  function engineCmd() {
    if (DEV && process.env.FINDER_STT_CMD) { try { const a = JSON.parse(process.env.FINDER_STT_CMD); if (Array.isArray(a) && a.length) return a.map(String); } catch (e) {} }
    const exe = path.join(app.isPackaged ? process.resourcesPath : __dirname, 'local-stt', 'finder-stt', process.platform === 'win32' ? 'finder-stt.exe' : 'finder-stt');
    return fs.existsSync(exe) ? [exe] : null;
  }
  const modelDir = () => path.join(app.getPath('userData'), 'stt-model');
  const hasModel = () => { try { return fs.existsSync(path.join(modelDir(), 'model.bin')) && fs.existsSync(path.join(modelDir(), 'tokenizer.json')); } catch (e) { return false; } };
  function modelInfo() {
    let size = 0, man = {};
    try { for (const n of fs.readdirSync(modelDir())) { try { size += fs.statSync(path.join(modelDir(), n)).size; } catch (e) {} } } catch (e) {}
    try { man = JSON.parse(fs.readFileSync(path.join(modelDir(), 'manifest.json'), 'utf8')); } catch (e) {}
    return { size, model: String(man.model || ''), license: String(man.license || ''), by: String(man.by || '') };
  }

  function state() {
    const engine = !!engineCmd(), model = hasModel();
    const o = { ready: engine && model && !S.dl, engine, model, modelMb: MODEL_MB, dl: S.dl ? { got: S.dl.got, total: S.dl.total } : null, err: S.err };
    o.reason = !engine ? 'noEngine' : S.dl ? 'downloading' : !model ? 'needModel' : '';
    if (model) o.info = modelInfo();
    return o;
  }

  /* ---------- 모델 받기 ---------- */
  function download() {
    if (S.dlP) return S.dlP;
    S.err = ''; S.dl = { got: 0, total: 0 };
    const ac = new AbortController(); S.abort = ac;
    S.dlP = (async () => {
      const ses = session.fromPartition(ctx.PARTITION);
      let want = '';
      try { const h = await ses.fetch(REL + ZIP + '.sha256', { cache: 'no-store', signal: ac.signal }); if (h.ok) want = (await h.text()).trim().split(/\s+/)[0].toLowerCase(); } catch (e) { if (ac.signal.aborted) throw new Error('CANCEL'); }
      const r = await ses.fetch(REL + ZIP, { cache: 'no-store', signal: ac.signal });
      if (!r.ok || !r.body) throw new Error(r.status === 404 ? 'NOMODEL' : 'HTTP ' + r.status);
      const total = +r.headers.get('content-length') || 0;
      const tmp = path.join(app.getPath('temp'), 'finder-stt-' + Date.now() + '.zip');
      const hash = require('crypto').createHash('sha256'), out = fs.createWriteStream(tmp);
      const reader = r.body.getReader(); let got = 0;
      try {
        for (;;) {
          if (ac.signal.aborted) { try { await reader.cancel(); } catch (e) {} throw new Error('CANCEL'); }
          const { done, value } = await reader.read(); if (done) break;
          const b = Buffer.from(value); got += b.length; hash.update(b);
          if (!out.write(b)) await new Promise(res => out.once('drain', res));
          S.dl = { got, total };
        }
        await new Promise((res, rej) => out.end(err => (err ? rej(err) : res())));
        if (want && hash.digest('hex') !== want) throw new Error('HASH');
        const dest = modelDir(), stage = dest + '-new';
        fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
        const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'unzip';
        const args = process.platform === 'win32' ? ['-xf', tmp, '-C', stage] : ['-q', tmp, '-d', stage];
        await new Promise((res, rej) => execFile(tar, args, { windowsHide: true }, e => (e ? rej(e) : res())));
        let root = stage;
        if (!fs.existsSync(path.join(root, 'model.bin'))) { const sub = fs.readdirSync(stage).map(n => path.join(stage, n)).find(p => fs.existsSync(path.join(p, 'model.bin'))); if (!sub) throw new Error('BADZIP'); root = sub; }
        stop();
        fs.rmSync(dest, { recursive: true, force: true });
        fs.renameSync(root, dest);
        fs.rmSync(stage, { recursive: true, force: true });
      } finally { try { out.destroy(); } catch (e) {} try { fs.rmSync(tmp, { force: true }); } catch (e) {} }
      return true;
    })().catch(e => {
      const m = String((e && e.message) || e);
      S.err = /CANCEL|abort/i.test(m) ? '' : m === 'NOMODEL' ? '아직 받아쓰기 모델이 올라와 있지 않아요.' : m === 'HASH' ? '받은 파일이 손상됐어요. 다시 받아 주세요.' : '모델을 받지 못했어요. 인터넷 연결을 확인해 주세요.';
      return false;
    }).finally(() => { S.dl = null; S.dlP = null; S.abort = null; });
    return S.dlP;
  }
  function cancel() { if (S.abort) S.abort.abort(); return true; }
  function remove() { if (S.dlP) return false; stop(); try { fs.rmSync(modelDir(), { recursive: true, force: true }); } catch (e) { return false; } return true; }

  /* ---------- 엔진 ---------- */
  function start() {
    if (S.proc && S.readyP) return S.readyP;
    const cmd = engineCmd(); if (!cmd) return Promise.reject(new Error('noEngine'));
    if (!hasModel()) return Promise.reject(new Error('needModel'));
    const child = spawn(cmd[0], cmd.slice(1).concat(modelDir()), { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    S.proc = child;
    let ok, fail; S.readyP = new Promise((a, b) => { ok = a; fail = b; }); S.readyP.catch(() => {});
    const boot = setTimeout(() => fail(new Error('TIMEOUT')), 60000);
    const rl = require('readline').createInterface({ input: child.stdout });
    rl.on('line', line => {
      let m; try { m = JSON.parse(line); } catch (e) { return; }
      if ('ready' in m) { clearTimeout(boot); m.ready ? ok() : fail(new Error('MODEL ' + (m.error || ''))); return; }
      const w = S.wait.get(m.id); if (!w) return;
      S.wait.delete(m.id); clearTimeout(w.to);
      m.error ? w.rej(new Error(m.error)) : w.res(String(m.text || ''));
    });
    const dead = () => {
      clearTimeout(boot);
      if (S.proc === child) { S.proc = null; S.readyP = null; }
      fail(new Error('ENGINE'));
      for (const w of S.wait.values()) { clearTimeout(w.to); w.rej(new Error('ENGINE')); }
      S.wait.clear();
    };
    child.on('exit', dead); child.on('error', dead); child.stdin.on('error', () => {});
    return S.readyP;
  }
  function stop() { clearTimeout(S.idleT); const p = S.proc; S.proc = null; S.readyP = null; if (p) { try { p.kill(); } catch (e) {} } }
  function idle() { clearTimeout(S.idleT); S.idleT = setTimeout(() => { if (!S.wait.size) stop(); }, IDLE); }

  async function once(pcm, lang) {
    await start();
    const id = ++S.seq;
    return new Promise((res, rej) => {
      const to = setTimeout(() => { S.wait.delete(id); rej(new Error('TIMEOUT')); }, 120000);
      S.wait.set(id, { res, rej, to });
      try { S.proc.stdin.write(JSON.stringify({ id, pcm: pcm.toString('base64'), lang: lang === 'auto' ? 'auto' : 'ko' }) + '\n'); }
      catch (e) { S.wait.delete(id); clearTimeout(to); rej(e); }
    });
  }
  // 16kHz mono int16 PCM (최대 30초) -> 글. 한 번에 하나씩 차례로
  function transcribe(buf, lang) {
    let pcm;
    if (buf instanceof ArrayBuffer) pcm = Buffer.from(new Uint8Array(buf));
    else if (ArrayBuffer.isView(buf)) pcm = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
    else return Promise.reject(new Error('bad audio'));
    if (pcm.length > 16000 * 2 * 30) pcm = pcm.subarray(0, 16000 * 2 * 30);
    const job = S.q.then(() => once(pcm, lang)).finally(idle);
    S.q = job.catch(() => {});
    return job;
  }

  app.on('will-quit', stop);
  return { state, download, cancel, remove, transcribe, stop, modelDir };
};
