// 화면 공유: 호스트 엔진(숨겨 둔 화면, ?host=1)과 참가자 화면(탭)을 같은 파일이 맡는다
'use strict';
(() => {
  const API = window.finderInt;
  const $ = s => document.querySelector(s);
  let toastT = 0;
  const toast = m => { const t = $('#toast'); if (!t) return; t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200); };
  if (!API) { document.body.textContent = '이 화면은 Paticle Finder 안에서만 열 수 있어요.'; return; }
  const call = (ch, ...a) => API.call(ch, ...a);
  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }];
  const CHUNK = 16 * 1024;
  const wait = ms => new Promise(r => setTimeout(r, ms));

  (async () => {
    const role = await call('tg-role').catch(() => ({ role: 'viewer' }));
    if (role.role === 'host') host(); else viewer(role);
  })();

  /* ================= 호스트 엔진 ================= */
  function host() {
    document.title = '화면 공유 (호스트)';
    const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 800;
    const cx = cv.getContext('2d');
    const stream = cv.captureStream(15), track = stream.getVideoTracks()[0];
    try { track.contentHint = 'detail'; } catch (e) {}
    const peers = new Map();
    let last = null, state = { away: false, privacy: false, peers: [] };
    const cover = () => {
      cx.fillStyle = '#16181d'; cx.fillRect(0, 0, cv.width, cv.height);
      cx.fillStyle = '#e8eaed'; cx.font = `600 ${Math.round(cv.width / 40)}px system-ui, 'Malgun Gothic', sans-serif`; cx.textAlign = 'center';
      cx.fillText(state.privacy ? '비밀번호 칸이 선택돼 있어서 화면을 가렸어요' : '호스트가 잠시 다른 탭을 보고 있어요', cv.width / 2, cv.height / 2);
    };
    const paint = () => { if (state.away || state.privacy) cover(); else if (last) cx.drawImage(last, 0, 0, cv.width, cv.height); };
    API.onTgFrame(async buf => {
      try {
        const bmp = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' }));
        if (cv.width !== bmp.width || cv.height !== bmp.height) { cv.width = bmp.width; cv.height = bmp.height; }
        if (last) last.close(); last = bmp; paint();
      } catch (e) {}
    });
    setInterval(paint, 1000);   // 화면이 멈춰 있어도 영상이 끊기지 않게
    const sendTo = (p, o) => { try { if (p.dc && p.dc.readyState === 'open') p.dc.send(JSON.stringify(o)); } catch (e) {} };
    const stateFor = p => ({ t: 'state', ...state, mode: p.mode });
    function addPeer(pid, name, mode) {
      const pc = new RTCPeerConnection({ iceServers: ICE });
      const p = { pid, name, mode, pc, dc: null, rx: null };
      peers.set(pid, p);
      const snd = pc.addTrack(track, stream);
      try { const prm = snd.getParameters(); prm.encodings = prm.encodings && prm.encodings.length ? prm.encodings : [{}]; prm.encodings[0].maxBitrate = 3000000; prm.degradationPreference = 'maintain-resolution'; snd.setParameters(prm).catch(() => {}); } catch (e) {}
      const dc = pc.createDataChannel('tg', { ordered: true }); dc.binaryType = 'arraybuffer'; p.dc = dc;
      dc.onopen = () => sendTo(p, stateFor(p));
      dc.onmessage = ev => onData(p, ev.data);
      pc.onicecandidate = e => { if (e.candidate) call('tg-signal', { k: 'ice', to: pid, cand: e.candidate.toJSON() }); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') { if (peers.get(pid) === p) { peers.delete(pid); call('tg-peer-down', pid); } } };
      (async () => { const o = await pc.createOffer(); await pc.setLocalDescription(o); call('tg-signal', { k: 'offer', to: pid, sdp: o.sdp }); })().catch(() => {});
    }
    async function onData(p, d) {
      if (typeof d !== 'string') {   // 파일 조각
        const r = p.rx; if (!r) return;
        const f = r.files[r.i]; if (!f) return;
        f.parts.push(new Uint8Array(d)); f.got += d.byteLength;
        if (f.got > f.size + CHUNK) { p.rx = null; return; }
        if (f.got >= f.size) { r.i++; while (r.files[r.i] && !r.files[r.i].size) r.i++; }
        return;
      }
      let m; try { m = JSON.parse(d); } catch (e) { return; }
      if (m.t === 'in') call('tg-input', p.pid, m.e);
      else if (m.t === 'fh' && Array.isArray(m.files)) {
        const files = m.files.slice(0, 10).map(f => ({ name: String(f.name || 'file').slice(0, 120), size: Math.max(0, +f.size || 0), parts: [], got: 0 }));
        if (files.some(f => f.size > 25 * 1024 * 1024)) { sendTo(p, { t: 'notice', msg: '25MB 보다 큰 파일은 보낼 수 없어요.' }); return; }
        p.rx = { fid: m.fid, files, i: 0 };
        while (files[p.rx.i] && !files[p.rx.i].size) p.rx.i++;
      } else if (m.t === 'fe' && p.rx && p.rx.fid === m.fid) {
        const r = p.rx; p.rx = null;
        const list = r.files.map(f => { const out = new Uint8Array(f.got); let o = 0; for (const x of f.parts) { out.set(x, o); o += x.length; } return { name: f.name, data: out }; });
        const ok = await call('tg-files', p.pid, r.fid, list).catch(() => false);
        sendTo(p, { t: 'notice', msg: ok ? '파일을 호스트 페이지에 넣었어요.' : '파일을 넣지 못했어요.' });
      }
    }
    API.onTg(async m => {
      if (!m) return;
      if (m.k === 'peer-add') addPeer(m.pid, m.name, m.mode);
      else if (m.k === 'peer-del') { const p = peers.get(m.pid); if (p) { peers.delete(m.pid); try { p.pc.close(); } catch (e) {} } }
      else if (m.k === 'peer-mode') { const p = peers.get(m.pid); if (p) { p.mode = m.mode; sendTo(p, stateFor(p)); } }
      else if (m.k === 'state') { state = { away: m.away, privacy: m.privacy, w: m.w, h: m.h, host: m.host, title: m.title, url: m.url, peers: m.peers }; paint(); for (const p of peers.values()) sendTo(p, stateFor(p)); }
      else if (m.k === 'notice') { const p = peers.get(m.pid); if (p) sendTo(p, { t: 'notice', msg: m.msg }); }
      else if (m.k === 'file-req') { const p = peers.get(m.pid); if (p) sendTo(p, { t: 'file-req', fid: m.fid, multi: !!m.multi }); }
      else if (m.k === 'sig') {
        const p = peers.get(m.pid); if (!p) return;
        try {
          if (m.m.k === 'answer') await p.pc.setRemoteDescription({ type: 'answer', sdp: m.m.sdp });
          else if (m.m.k === 'ice' && m.m.cand) await p.pc.addIceCandidate(m.m.cand);
        } catch (e) {}
      }
    });
  }

  /* ================= 참가자 화면 ================= */
  function viewer(role) {
    const S = { pid: '', mode: '', pc: null, dc: null, iceQ: [], state: null, joined: false };
    const show = id => { $('#join').hidden = id !== 'join'; $('#live').hidden = id !== 'live'; };
    const ended = (t, d) => { $('#ended').hidden = false; $('#endt').textContent = t; $('#endd').textContent = d || ''; cleanup(); };
    const cleanup = () => { try { if (S.pc) S.pc.close(); } catch (e) {} S.pc = null; S.dc = null; S.joined = false; $('#dot').className = 'tgdot'; };
    const jmsg = m => { $('#jmsg').textContent = m; };
    show('join');
    if (role.hosting) jmsg('지금 내 탭을 화면 공유로 공유하는 중이라 참가할 수 없어요.');
    const h = String(location.hash || '').slice(1).toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 6);
    $('#code').value = h;
    $('#code').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); });
    $('#jf').addEventListener('submit', async e => {
      e.preventDefault();
      const code = $('#code').value.trim();
      $('#jbtn').disabled = true; jmsg('화면 공유를 찾는 중이에요…');
      const r = await call('tg-join', code).catch(err => ({ ok: false, msg: String(err && err.message || err) }));
      $('#jbtn').disabled = false;
      if (!r || !r.ok) { jmsg((r && r.msg) || '참가하지 못했어요.'); return; }
      S.pid = r.pid; S.joined = true;
      document.title = '화면 참여: ' + r.host;
      $('#who').textContent = `${r.host} 님의 화면`; $('#mode').textContent = '허락을 기다리는 중';
      $('#covert').textContent = `${r.host} 님이 허락하면 화면이 보여요.`;
      show('live');
    });
    if (h.length === 6 && !role.hosting && !role.busy) setTimeout(() => $('#jbtn').click(), 200);
    $('#again').addEventListener('click', () => { location.hash = ''; location.reload(); });
    $('#leave').addEventListener('click', () => { call('tg-leave'); ended('화면 참여를 끝냈어요', ''); });
    $('#ctrlreq').addEventListener('click', () => { call('tg-signal', { k: 'ctrl-req' }); $('#ctrlreq').disabled = true; toast('호스트에게 같이 조작를 요청했어요.'); });

    const setMode = m => {
      S.mode = m;
      $('#mode').textContent = m === 'ctrl' ? '같이 조작 중이에요. 클릭하고 입력할 수 있어요' : '보기만';
      $('#mode').className = 'tgmode ' + (m === 'ctrl' ? 'on' : '');
      $('#ctrlreq').hidden = m === 'ctrl'; $('#ctrlreq').disabled = false;
      $('#stage').classList.toggle('ctrl', m === 'ctrl');
    };
    const sendIn = e => { try { if (S.dc && S.dc.readyState === 'open') S.dc.send(JSON.stringify({ t: 'in', e })); } catch (x) {} };
    function drawState() {
      const st = S.state || {};
      $('#peers').textContent = st.peers && st.peers.length ? '함께 있는 사람: ' + st.peers.map(p => p.name).join(', ') : '';
      const cov = $('#cover');
      if (st.privacy || st.away) { cov.hidden = false; $('#covert').textContent = st.privacy ? '비밀번호 칸이 선택돼 있어서 화면을 가렸어요. 다른 곳을 누르면 다시 보여요.' : '호스트가 잠시 다른 탭을 보고 있어요.'; }
      else if ($('#vid').videoWidth) cov.hidden = true;
      if (st.mode && st.mode !== S.mode) setMode(st.mode);
    }
    API.onTg(async m => {
      if (!m) return;
      if (m.k === 'approved') { setMode(m.mode); $('#covert').textContent = '연결하는 중이에요…'; $('#dot').className = 'tgdot wait'; }
      else if (m.k === 'deny') ended('들어가지 못했어요', m.why === 'full' ? '자리가 꽉 찼어요. (호스트 말고 최대 4명)' : '호스트가 참가를 허락하지 않았어요.');
      else if (m.k === 'kick') ended('호스트가 화면 공유에서 내보냈어요', '');
      else if (m.k === 'end') ended('호스트가 화면 공유를 끝냈어요', '');
      else if (m.k === 'mode') { setMode(m.mode); if (m.denied) toast('호스트가 같이 조작 요청을 거절했어요.'); else toast(m.mode === 'ctrl' ? '이제 함께 조작할 수 있어요.' : '보기만 모드로 바뀌었어요.'); }
      else if (m.k === 'offer') {
        const pc = new RTCPeerConnection({ iceServers: ICE }); S.pc = pc;
        pc.ontrack = e => { const v = $('#vid'); v.srcObject = e.streams[0] || new MediaStream([e.track]); v.play().catch(() => {}); };
        pc.ondatachannel = e => { S.dc = e.channel; S.dc.binaryType = 'arraybuffer'; S.dc.onmessage = ev => onData(ev.data); };
        pc.onicecandidate = e => { if (e.candidate) call('tg-signal', { k: 'ice', cand: e.candidate.toJSON() }); };
        pc.onconnectionstatechange = () => {
          const s = pc.connectionState; $('#dot').className = 'tgdot ' + (s === 'connected' ? 'on' : s === 'failed' ? 'bad' : 'wait');
          if (s === 'failed' && S.pc === pc) { if (S.wasOn) ended('호스트와 연결이 끊겼어요', '호스트의 인터넷이 끊기거나 Finder 가 꺼졌을 수 있어요.'); else { $('#cover').hidden = false; $('#covert').textContent = '호스트와 바로 연결하지 못했어요. 회사·학교 네트워크처럼 막힌 곳이면 다른 네트워크에서 다시 해 보세요.'; } }
          if (s === 'connected') S.wasOn = true;
        };
        try {
          await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
          for (const c of S.iceQ.splice(0)) await pc.addIceCandidate(c).catch(() => {});
          const a = await pc.createAnswer(); await pc.setLocalDescription(a);
          call('tg-signal', { k: 'answer', sdp: a.sdp });
        } catch (e) { toast('연결하지 못했어요.'); }
      } else if (m.k === 'ice' && m.cand) { if (S.pc && S.pc.remoteDescription) S.pc.addIceCandidate(m.cand).catch(() => {}); else S.iceQ.push(m.cand); }
    });
    $('#vid').addEventListener('loadeddata', () => drawState());
    $('#vid').addEventListener('resize', () => drawState());
    function onData(d) {
      if (typeof d !== 'string') return;
      let m; try { m = JSON.parse(d); } catch (e) { return; }
      if (m.t === 'state') { S.state = m; drawState(); }
      else if (m.t === 'notice') toast(m.msg);
      else if (m.t === 'file-req') askFile(m);
    }

    /* 입력: 영상 위 좌표를 0~1 로 바꿔 호스트에 보낸다 */
    const vid = $('#vid'), stage = $('#stage'), kb = $('#kb');
    const norm = e => {
      const r = vid.getBoundingClientRect(), vw = vid.videoWidth || 16, vh = vid.videoHeight || 9;
      const sc = Math.min(r.width / vw, r.height / vh), w = vw * sc, hh = vh * sc;
      const x = (e.clientX - r.left - (r.width - w) / 2) / w, y = (e.clientY - r.top - (r.height - hh) / 2) / hh;
      return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
    };
    let mvT = 0;
    stage.addEventListener('pointermove', e => {
      const now = Date.now(); if (now - mvT < (S.mode === 'ctrl' ? 33 : 90)) return; mvT = now;
      const p = norm(e); if (p) sendIn({ t: S.mode === 'ctrl' ? 'move' : 'cursor', ...p, shift: e.shiftKey });
    });
    stage.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      kb.focus({ preventScroll: true });
      if (S.mode !== 'ctrl') { if (S.joined && S.dc) toast("보기만 모드예요. 조작하려면 '같이 조작 요청'을 눌러 주세요."); return; }
      const p = norm(e); if (!p) return; e.preventDefault();
      stage.setPointerCapture(e.pointerId);
      sendIn({ t: 'down', ...p, n: e.detail || 1, shift: e.shiftKey });
    });
    stage.addEventListener('pointerup', e => { if (e.button !== 0 || S.mode !== 'ctrl') return; const p = norm(e) || { x: 0, y: 0 }; sendIn({ t: 'up', ...p, n: e.detail || 1 }); });
    stage.addEventListener('contextmenu', e => e.preventDefault());
    stage.addEventListener('wheel', e => { if (S.mode !== 'ctrl') return; const p = norm(e); if (!p) return; e.preventDefault(); const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1; sendIn({ t: 'wheel', ...p, dx: e.deltaX * k, dy: e.deltaY * k }); }, { passive: false });
    const SPECIAL = new Set(['Enter', 'Backspace', 'Delete', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
    kb.addEventListener('keydown', e => {
      if (S.mode !== 'ctrl' || e.isComposing || e.keyCode === 229) return;
      const c = e.ctrlKey || e.metaKey;
      if (c && ['a', 'z', 'y'].includes(e.key.toLowerCase())) { e.preventDefault(); sendIn({ t: 'key', key: e.key.toLowerCase(), ctrl: true, shift: e.shiftKey }); return; }
      if (c) return;   // Ctrl+V 는 아래 paste 로, 나머지 단축키는 내 Finder 가 처리
      if (SPECIAL.has(e.key)) { e.preventDefault(); sendIn({ t: 'key', key: e.key, shift: e.shiftKey }); }
    });
    const flush = () => { const v = kb.value; kb.value = ''; if (v && S.mode === 'ctrl') sendIn({ t: 'text', s: v }); };
    kb.addEventListener('input', e => { if (!e.isComposing) flush(); });
    kb.addEventListener('compositionend', () => setTimeout(flush, 0));
    kb.addEventListener('paste', e => { e.preventDefault(); if (S.mode !== 'ctrl') return; const t = e.clipboardData && e.clipboardData.getData('text/plain'); if (t) sendIn({ t: 'text', s: t.slice(0, 4000) }); });

    /* 파일: 호스트 페이지의 파일 올리기를 내가 눌렀을 때 */
    let fReq = null;
    function askFile(m) { fReq = m; $('#finput').multiple = !!m.multi; $('#finput').value = ''; $('#fmsg').textContent = ''; $('#fileask').hidden = false; $('#fpick').disabled = false; }
    $('#fcancel').addEventListener('click', () => { $('#fileask').hidden = true; fReq = null; });
    $('#fpick').addEventListener('click', () => $('#finput').click());
    $('#finput').addEventListener('change', async e => {
      const files = [...e.target.files].slice(0, 10); if (!files.length || !fReq) return;
      if (files.some(f => f.size > 25 * 1024 * 1024)) { $('#fmsg').textContent = '25MB 보다 큰 파일은 보낼 수 없어요.'; return; }
      const dc = S.dc; if (!dc || dc.readyState !== 'open') return;
      $('#fpick').disabled = true;
      const total = files.reduce((a, f) => a + f.size, 0); let sent = 0;
      dc.send(JSON.stringify({ t: 'fh', fid: fReq.fid, files: files.map(f => ({ name: f.name, size: f.size })) }));
      for (const f of files) {
        const buf = await f.arrayBuffer();
        for (let o = 0; o < buf.byteLength; o += CHUNK) {
          while (dc.bufferedAmount > 4 * 1024 * 1024) await wait(20);
          dc.send(buf.slice(o, o + CHUNK)); sent += Math.min(CHUNK, buf.byteLength - o);
          $('#fmsg').textContent = `보내는 중… ${Math.round(sent * 100 / Math.max(1, total))}%`;
        }
      }
      dc.send(JSON.stringify({ t: 'fe', fid: fReq.fid }));
      $('#fileask').hidden = true; fReq = null; toast('파일을 보냈어요.');
    });
  }
})();
