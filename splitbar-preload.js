// 화면 분할 경계 막대에만 붙는 다리: 끌기 위치만 보낼 수 있다
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
if (location.protocol === 'file:' && /splitbar\.html$/.test(location.pathname)) {
  contextBridge.exposeInMainWorld('splitbar', { send: (k, x, y, cx, cy) => ipcRenderer.send('splitbar', { k: String(k), x: +x || 0, y: +y || 0, cx: +cx || 0, cy: +cy || 0 }) });
}
