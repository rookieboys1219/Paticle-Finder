// check-before-build.js 가 부르는 켜 보기 테스트. 내 데이터와 섞이지 않게 임시 폴더를 써요.
'use strict';
const { app, webContents } = require('electron');
const path = require('path'), fs = require('fs');
const tmp = process.env.FINDER_SMOKE_DIR || require('fs').mkdtempSync(path.join(require('os').tmpdir(), 'finder-smoke-'));
app.setPath('userData', tmp);
const R = { loaded: [], crashed: [], preloadErrors: [], failedLoads: [], consoleErrors: [], windows: 0, errorLog: '' };
const name = u => { try { const x = new URL(u); return x.protocol === 'file:' ? path.basename(x.pathname) : x.host; } catch (e) { return String(u).slice(0, 60); } };
app.on('web-contents-created', (_e, wc) => {
  wc.on('did-finish-load', () => { const u = wc.getURL(); if (u.startsWith('file:')) R.loaded.push(name(u)); });
  wc.on('did-fail-load', (_e, code, desc, url, main) => { if (main && String(url).startsWith('file:')) R.failedLoads.push(name(url) + ' ' + desc); });
  wc.on('render-process-gone', (_e, d) => R.crashed.push(name(wc.getURL()) + ' ' + d.reason));
  wc.on('preload-error', (_e, p, err) => R.preloadErrors.push(path.basename(p) + ': ' + (err && err.message)));
  wc.on('console-message', (e, level, message, line, src) => {
    const lv = typeof level === 'object' ? e.level : level, msg = typeof level === 'object' ? e.message : message;
    const url = (typeof level === 'object' ? e.sourceId : src) || wc.getURL();
    if ((lv === 3 || lv === 'error') && String(url).startsWith('file:')) R.consoleErrors.push(name(url) + ': ' + String(msg).slice(0, 160));
  });
});
require('./main.js');
app.whenReady().then(() => setTimeout(() => {
  const { BrowserWindow, BaseWindow } = require('electron');
  R.windows = (BaseWindow || BrowserWindow).getAllWindows().length;
  try { R.errorLog = fs.readFileSync(path.join(tmp, 'finder-errors.log'), 'utf8'); } catch (e) {}
  R.loaded = [...new Set(R.loaded)];
  process.stdout.write('\nSMOKE_RESULT ' + JSON.stringify(R) + '\n');
  app.exit(0);
}, 12000));
