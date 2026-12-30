// 겉 화면(ui.html)에만 붙는 다리. 웹 페이지 탭에는 붙지 않는다.
// 정해진 요청만 메인 프로세스로 보낼 수 있고, Node 기능은 넘기지 않는다.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const SENDS = ['navigate', 'back', 'forward', 'reload', 'stop', 'home', 'new-tab', 'close-tab', 'activate', 'move-tab', 'mute', 'zoom',
  'find', 'find-stop', 'new-window', 'devtools', 'print', 'open-downloads', 'show-file', 'clear-data', 'menu', 'bookmark', 'reopen', 'overlay', 'install-update', 'check-update', 'tab-menu', 'shield', 'dl', 'dl-clear', 'reader', 'side', 'edit-menu', 'site-perm', 'site-clear', 'open-internal', 'pw-answer', 'tab-detach', 'group', 'sel', 'palette-go', 'vtabs', 'media-act', 'copy-url', 'site-set', 'mc-stop', 'hl-act', 'rl-toggle', 'space-menu', 'focus-menu', 'tg-menu', 'tr', 'page-menu', 'split-add', 'space-go', 'tour-done', 'fdev-link', 'ext-menu'];
const EVENTS = ['tabs', 'focus-address', 'find-open', 'find-result', 'download', 'toast', 'update', 'downloads', 'dl-open', 'pw-ask', 'group-rename', 'theme', 'palette', 'share-open', 'hl-note', 'notifs', 'notif-open', 'tr-offer', 'hl-open', 'site-open', 'split-pick', 'tour', 'tg-qr', 'fdev'];

contextBridge.exposeInMainWorld('finder', {
  send: (ch, data) => { if (SENDS.includes(ch)) ipcRenderer.send('finder:' + ch, data); },
  on: (ch, fn) => { if (EVENTS.includes(ch)) ipcRenderer.on('finder:' + ch, (_e, d) => fn(d)); },
  info: () => ipcRenderer.invoke('finder:info'),
  site: () => ipcRenderer.invoke('finder:site'),
  suggest: q => ipcRenderer.invoke('finder:suggest', String(q || '').slice(0, 200)),
  media: () => ipcRenderer.invoke('finder:media'),
  qr: () => ipcRenderer.invoke('finder:qr'),
  hl: () => ipcRenderer.invoke('finder:hl'),
  pjob: (type, payload) => ipcRenderer.invoke('finder:pjob', String(type), payload || {}),
  notifs: fresh => ipcRenderer.invoke('finder:notifs', !!fresh),
  preview: id => ipcRenderer.invoke('finder:preview', +id || 0),
  palette: (q, mode) => ipcRenderer.invoke('finder:palette', String(q || '').slice(0, 200), mode === 'tabs' ? 'tabs' : 'all'),
});
