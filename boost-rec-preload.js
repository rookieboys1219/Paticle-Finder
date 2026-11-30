// 탭 화면 녹화 도우미 (숨긴 창). 메인 프로세스가 준 탭 화면 번호로 화면을 받아 webm 으로 녹화하고, 조각을 메인 프로세스로 보낸다.
// 탭 화면을 바로 받을 수 없으면(가려진 창 등) 메인 프로세스가 보내는 화면 그림을 캔버스에 그려서 녹화한다 (이때는 소리 없음).
'use strict';
const { ipcRenderer } = require('electron');
let rec = null, stream = null, stopT = 0, canvas = null, g = null, last = null, keepT = 0;
function begin(s, max, note) {
  stream = s;
  const types = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9', 'video/webm'];
  const mime = types.find(t => MediaRecorder.isTypeSupported(t)) || '';
  rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 4000000 } : undefined);
  rec.ondataavailable = async e => { if (e.data && e.data.size) ipcRenderer.send('rec:chunk', await e.data.arrayBuffer()); };
  rec.onstop = () => { clearInterval(keepT); setTimeout(() => { stream.getTracks().forEach(t => t.stop()); ipcRenderer.send('rec:done', {}); }, 300); };
  const v = stream.getVideoTracks()[0]; if (v) v.onended = () => stop();
  rec.start(1000);
  ipcRenderer.send('rec:started', { note: note || '' });
  stopT = setTimeout(stop, max || 600000);
}
async function start(o) {
  const v = { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: o.id, maxFrameRate: 30 } };
  let s = null;
  try { s = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: o.id } }, video: v }); }
  catch (e) { try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: v }); } catch (e2) { ipcRenderer.send('rec:nocap', String((e2 && e2.message) || e2)); return; } }
  // 녹화하는 동안 탭 소리가 사용자에게 계속 들리게 한다
  try { if (s.getAudioTracks().length) { const ac = new AudioContext(); ac.createMediaStreamSource(s).connect(ac.destination); } } catch (e) {}
  begin(s, o.max);
}
function framesStart(o) {
  canvas = document.createElement('canvas'); canvas.width = o.w || 1280; canvas.height = o.h || 720; g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  begin(canvas.captureStream(o.fps || 20), o.max, 'frames');
  keepT = setInterval(() => { if (last) g.drawImage(last, 0, 0, canvas.width, canvas.height); }, 500);   // 화면이 그대로여도 영상이 이어지게
}
async function frame(buf) {
  if (!g) return;
  try { const b = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' })); if (last && last.close) last.close(); last = b; g.drawImage(b, 0, 0, canvas.width, canvas.height); } catch (e) {}
}
function stop() { clearTimeout(stopT); if (rec && rec.state !== 'inactive') rec.stop(); else if (!rec) ipcRenderer.send('rec:done', { err: '녹화가 시작되지 않았어요' }); }
ipcRenderer.on('rec:start', (_e, o) => start(o));
ipcRenderer.on('rec:frames-start', (_e, o) => framesStart(o));
ipcRenderer.on('rec:frame', (_e, b) => frame(b));
ipcRenderer.on('rec:stop', () => stop());
