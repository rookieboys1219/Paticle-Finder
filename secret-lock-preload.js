// 시크릿 창 비밀번호를 묻는 작은 창에만 붙는 다리. 메인 프로세스도 이 창이 보낸 것인지 다시 확인한다.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('lock', {
  info: () => ipcRenderer.invoke('sl:info'),
  create: (pw, again) => ipcRenderer.invoke('sl:go', 'create', String(pw), String(again)),
  check: pw => ipcRenderer.invoke('sl:go', 'check', String(pw)),
  change: (old, pw, again) => ipcRenderer.invoke('sl:go', 'change', String(old), String(pw), String(again)),
  fit: h => ipcRenderer.send('sl:fit', +h),
  close: () => ipcRenderer.send('sl:close'),
});
