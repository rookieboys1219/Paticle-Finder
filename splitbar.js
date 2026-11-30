// 화면 분할 경계 막대: 누르고 끌면 Finder 가 칸 비율을 바꾼다. 위치는 화면 좌표로 보낸다
'use strict';
var axis = new URLSearchParams(location.search).get('axis') === 'y' ? 'y' : 'x';
document.body.classList.add(axis);
var dragging = false, last = 0;
document.addEventListener('mousedown', function (e) { if (e.button !== 0) return; dragging = true; document.body.classList.add('drag'); window.splitbar.send('down', e.screenX, e.screenY); e.preventDefault(); });
document.addEventListener('mousemove', function (e) { if (!dragging) return; var now = performance.now(); if (now - last < 16) return; last = now; window.splitbar.send('move', e.screenX, e.screenY, e.clientX, e.clientY); });
function up(e) { if (!dragging) return; dragging = false; document.body.classList.remove('drag'); window.splitbar.send('move', e.screenX, e.screenY, e.clientX, e.clientY); window.splitbar.send('up', e.screenX, e.screenY); }
document.addEventListener('mouseup', up);
document.addEventListener('mouseleave', function (e) { if (dragging && !(e.buttons & 1)) up(e); });
document.addEventListener('dblclick', function () { window.splitbar.send('reset', 0, 0); });
