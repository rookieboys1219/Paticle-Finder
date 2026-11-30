// Paticle PersonChat 창에 붙는 preload.
// 메인 프로세스가 "이 화면이 PersonChat 창의 정해진 주소가 맞다" 고 확인해 줄 때만 PaticlePC 를 연다.
// 메인 프로세스는 요청마다 보낸 화면을 다시 확인한다. 로그인 토큰은 여기로 오지 않는다.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
let hello = null;
try { if (window === window.top) hello = ipcRenderer.sendSync('pc:hello'); } catch (e) {}
if (hello && hello.ok) {
  const call = (ch, ...a) => ipcRenderer.invoke('pc:' + ch, ...a);
  const plain = x => (x == null ? null : JSON.parse(JSON.stringify(x)));
  contextBridge.exposeInMainWorld('PaticlePC', {
    version: String(hello.version || ''),
    notify: n => call('notify', { title: String((n && n.title) || ''), body: String((n && n.body) || ''), tag: String((n && n.tag) || '') }),
    badge: n => call('badge', +n || 0),
    tabs: () => call('tabs'),
    openUrl: url => call('open-url', String(url || '')),
    onShare: fn => { if (typeof fn === 'function') ipcRenderer.on('pc:share', (_e, u) => fn(String(u || ''))); },
    panels: { list: () => call('panels'), open: id => call('panel-open', String(id || '')) },
    mail: hello.secure ? {
      sentFolder: true,
      accounts: () => call('mail-accounts'),
      add: o => call('mail-add', plain(o)),
      remove: id => call('mail-remove', String(id || '')),
      list: (id, o) => call('mail-list', String(id || ''), plain(o)),
      get: (id, uid, options) => call('mail-get', String(id || ''), +uid || 0, plain(options)),
      send: (id, o) => call('mail-send', String(id || ''), plain(o)),
    } : null,
    stt: {
      state: () => call('stt-state'),
      download: () => call('stt-download'),
      cancel: () => call('stt-cancel'),
      remove: () => call('stt-remove'),
      transcribe: buf => (buf instanceof ArrayBuffer && buf.byteLength <= 16000 * 2 * 30 ? call('stt-transcribe', buf) : Promise.reject(new Error('bad audio'))),
    },
  });
}
