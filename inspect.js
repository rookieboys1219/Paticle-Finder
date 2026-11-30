// fDevelop 검사 화면 (finder://inspect/#<탭 번호>). 옆 칸의 웹 페이지를 살펴본다.
'use strict';
var TID = +location.hash.slice(1) || 0;
var $ = function (id) { return document.getElementById(id); };
var S = { tab: 'device', info: null, a11y: null, a11yKind: '', design: null, perf: null, net: null, netQ: '', netKind: '', timer: 0 };
var TABS = [['device', '반응형'], ['a11y', '접근성'], ['design', '디자인'], ['perf', '성능'], ['net', '네트워크'], ['console', '콘솔'], ['measure', '측정']];
function call(ch) { var a = [].slice.call(arguments, 1); return window.finderInt.call.apply(null, [ch, TID].concat(a)); }
function h(tag, attrs) {
  var e = document.createElement(tag), kids = [].slice.call(arguments, 2), k;
  for (k in (attrs || {})) { var v = attrs[k]; if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }
  (function add(L) { L.forEach(function (c) { if (c == null || c === false) return; if (Array.isArray(c)) return add(c); e.appendChild(c.nodeType ? c : document.createTextNode(String(c))); }); })(kids);
  return e;
}
function put(el) { var kids = [].slice.call(arguments, 1); el.textContent = ''; (function add(L) { L.forEach(function (c) { if (c == null || c === false) return; if (Array.isArray(c)) return add(c); el.appendChild(c.nodeType ? c : document.createTextNode(String(c))); }); })(kids); }
function toast(msg) { var t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2200); }
function copy(text, what) { navigator.clipboard.writeText(text).then(function () { toast((what || text) + ' 복사했어요.'); }, function () { toast('복사하지 못했어요.'); }); }
function bytes(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : n >= 1024 ? Math.round(n / 1024) + 'KB' : (n || 0) + 'B'; }
function ms(n) { return n >= 1000 ? (n / 1000).toFixed(2) + '초' : Math.round(n) + 'ms'; }
function errMsg(r) { return r.err === 'gone' ? '살펴볼 탭이 닫혔어요. 이 화면을 닫고 다시 열어 주세요.' : r.err === 'notweb' ? '웹 페이지에서만 쓸 수 있어요.' : (r.msg || '하지 못했어요.'); }
function bad(r) { if (r && r.err) { toast(errMsg(r)); return true; } return false; }

function drawTabs() {
  put($('tabs'), TABS.map(function (t) { return h('button', { type: 'button', role: 'tab', 'aria-selected': String(S.tab === t[0]), text: t[1], onclick: function () { S.tab = t[0]; drawTabs(); draw(); } }); }));
}
async function loadInfo() {
  var r = await call('dk-target');
  if (r.err) { S.info = null; $('t-title').textContent = 'fDevelop 검사'; $('t-url').textContent = errMsg(r); return false; }
  S.info = r; $('t-title').textContent = r.title || r.url; $('t-url').textContent = r.url; return true;
}
function draw() {
  clearInterval(S.timer); S.timer = 0;
  var V = $('view');
  if (!S.info) return put(V, h('div', { class: 'empty', text: '살펴볼 웹 페이지가 없어요. 웹 페이지 탭에서 메뉴의 "fDevelop 검사 도구" 로 열어 주세요.' }));
  ({ device: drawDevice, a11y: drawA11y, design: drawDesign, perf: drawPerf, net: drawNet, console: drawConsole, measure: drawMeasure })[S.tab](V);
}

/* 반응형 */
function drawDevice(V) {
  var cur = S.info.device;
  var set = async function (k) { var r = await call('dk-device', k); if (bad(r)) return; S.info.device = r.device; draw(); };
  put(V, h('p', { class: 'note', text: '옆 칸의 페이지를 다른 기기 크기로 그려 봐요. 휴대폰과 태블릿은 모바일 브라우저로 알리고 페이지를 다시 불러와요.' }),
    h('div', { class: 'bar' }, h('button', { class: 'btn' + (cur ? ' ghost' : ' on'), type: 'button', text: '원래대로', onclick: function () { set(''); } }),
      S.info.devices.map(function (d) { return h('button', { class: 'btn ' + (cur === d.k ? 'on' : 'ghost'), type: 'button', text: d.name + '  ' + d.w + ' x ' + d.h, onclick: function () { set(d.k); } }); })),
    cur ? h('p', { class: 'note', text: '칸이 기기 화면보다 좁으면 줄여서 보여 줘요. 창 크기를 바꿨으면 기기를 한 번 더 눌러 주세요.' }) : null);
}

/* 접근성 */
var A11Y_KIND = { contrast: '글자 대비', alt: '그림 대체 글', name: '이름 없는 단추와 링크', label: '이름표 없는 입력 칸', heading: '제목 구조', doc: '문서 정보', id: '겹치는 id', target: '누르는 곳 크기' };
function drawA11y(V) {
  var run = async function () { put(V, h('div', { class: 'empty', text: '검사하는 중이에요.' })); var r = await call('dk-a11y'); if (bad(r)) { S.a11y = null; return draw(); } S.a11y = r; S.a11yKind = ''; draw(); };
  var A = S.a11y;
  if (!A) return put(V, h('p', { class: 'note', text: '지금 보이는 페이지에서 화면 읽기 프로그램과 눈이 불편한 사람에게 걸리는 부분을 찾아요. 자동으로 찾을 수 있는 것만 보여 주니, 통과해도 직접 확인은 필요해요.' }), h('div', { class: 'bar' }, h('button', { class: 'btn', type: 'button', text: '검사하기', onclick: run })));
  var kinds = Object.keys(A.count), total = kinds.reduce(function (a, k) { return a + A.count[k]; }, 0);
  var list = A.issues.filter(function (i) { return !S.a11yKind || i.kind === S.a11yKind; });
  put(V, h('div', { class: 'bar' }, h('button', { class: 'btn', type: 'button', text: '다시 검사', onclick: run }), h('span', { class: total ? 'bad' : 'good', text: total ? '고칠 곳 ' + total + '개' : '자동 검사에서 걸린 곳이 없어요.' }), h('span', { class: 'sp' }), h('span', { class: 'note', text: '글자 ' + A.stats.texts + '곳, 그림 ' + A.stats.imgs + '개, 누르는 곳 ' + A.stats.controls + '개를 봤어요.' })),
    kinds.length ? h('div', { class: 'chips' }, h('button', { class: 'chip', type: 'button', 'aria-pressed': String(!S.a11yKind), text: '전체 ' + total, onclick: function () { S.a11yKind = ''; draw(); } }), kinds.map(function (k) { return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(S.a11yKind === k), text: (A11Y_KIND[k] || k) + ' ' + A.count[k], onclick: function () { S.a11yKind = k; draw(); } }); })) : null,
    list.map(function (i) { return h('button', { class: 'item', type: 'button', title: i.sel ? '눌러서 페이지에서 보기' : '', onclick: async function () { if (!i.sel) return; var r = await call('dk-flash', i.sel); if (r === false) toast('그 부분을 찾지 못했어요.'); } }, h('b', null, h('span', { class: 'tag', text: A11Y_KIND[i.kind] || i.kind }), i.msg), i.extra ? h('code', { text: i.extra }) : null, i.html ? h('code', { text: i.html }) : null); }),
    A.issues.length >= 400 ? h('p', { class: 'note', text: '너무 많아서 앞의 400개만 보여 줘요.' }) : null);
}

/* 디자인 */
function drawDesign(V) {
  var run = async function () { put(V, h('div', { class: 'empty', text: '읽는 중이에요.' })); var r = await call('dk-design'); if (bad(r)) { S.design = null; return draw(); } S.design = r; draw(); };
  var D = S.design;
  if (!D) return put(V, h('p', { class: 'note', text: '이 페이지가 실제로 쓰는 색, 글꼴, 글자 크기, 간격, 모서리 값을 모아 보여 줘요. 디자인을 따라 만들거나 정리할 때 써요.' }), h('div', { class: 'bar' }, h('button', { class: 'btn', type: 'button', text: '뽑기', onclick: run })));
  var sw = function (L) { return h('div', { class: 'sw' }, L.map(function (c) { var s = h('span'); s.style.setProperty('background', c.v); return h('button', { type: 'button', title: '눌러서 복사', onclick: function () { copy(c.v); } }, s, h('b', { text: c.v }), h('small', { text: c.c + '번' })); })); };
  var pills = function (L) { return h('div', { class: 'pills' }, L.map(function (c) { return h('button', { type: 'button', onclick: function () { copy(c.v); } }, c.v, h('small', { text: c.c })); })); };
  var css = function () {
    var out = [':root {'];
    D.text.slice(0, 6).forEach(function (c, i) { out.push('  --text-' + (i + 1) + ': ' + c.v + ';'); });
    D.bg.slice(0, 6).forEach(function (c, i) { out.push('  --surface-' + (i + 1) + ': ' + c.v + ';'); });
    D.border.slice(0, 3).forEach(function (c, i) { out.push('  --line-' + (i + 1) + ': ' + c.v + ';'); });
    D.font.slice(0, 2).forEach(function (c, i) { out.push('  --font-' + (i + 1) + ': "' + c.v + '";'); });
    D.size.slice().sort(function (a, b) { return parseInt(a.v) - parseInt(b.v); }).forEach(function (c, i) { out.push('  --size-' + (i + 1) + ': ' + c.v + ';'); });
    D.radius.slice().sort(function (a, b) { return parseInt(a.v) - parseInt(b.v); }).forEach(function (c, i) { out.push('  --radius-' + (i + 1) + ': ' + c.v + ';'); });
    D.space.slice().sort(function (a, b) { return parseInt(a.v) - parseInt(b.v); }).forEach(function (c, i) { out.push('  --space-' + (i + 1) + ': ' + c.v + ';'); });
    out.push('}'); return out.join('\n');
  };
  var card = function (title, body) { return h('div', { class: 'card' }, h('h2', { text: title }), body); };
  put(V, h('div', { class: 'bar' }, h('button', { class: 'btn', type: 'button', text: '다시 뽑기', onclick: run }), h('button', { class: 'btn ghost', type: 'button', text: 'CSS 변수로 복사', onclick: function () { copy(css(), 'CSS 변수를'); } }), h('button', { class: 'btn ghost', type: 'button', text: 'JSON 으로 복사', onclick: function () { copy(JSON.stringify(D, null, 2), 'JSON 을'); } }), h('span', { class: 'sp' }), h('span', { class: 'note', text: '요소 ' + D.n + '개를 읽었어요.' })),
    card('글자 색', D.text.length ? sw(D.text) : '없음'), card('배경 색 (넓게 쓰인 순서)', D.bg.length ? sw(D.bg) : '없음'), D.border.length ? card('테두리 색', sw(D.border)) : null,
    card('글꼴', pills(D.font)), card('글자 크기', pills(D.size)), card('글자 굵기', pills(D.weight)), D.radius.length ? card('모서리 둥글기', pills(D.radius)) : null, D.space.length ? card('간격 (여백과 틈)', pills(D.space)) : null,
    D.tokens.length ? card('이 사이트가 정의한 CSS 변수 (' + D.tokens.length + ')', D.tokens.map(function (t) { return h('button', { class: 'item', type: 'button', onclick: function () { copy(t.k + ': ' + t.v + ';'); } }, h('code', { text: t.k + ': ' + t.v })); })) : null);
}

/* 성능 */
function drawPerf(V) {
  var run = async function () { put(V, h('div', { class: 'empty', text: '재는 중이에요.' })); var r = await call('dk-perf'); if (bad(r)) { S.perf = null; return draw(); } S.perf = r; draw(); };
  var P = S.perf;
  if (!P) return put(V, h('p', { class: 'note', text: '이 페이지를 불러올 때 걸린 시간과 받은 파일을 보여 줘요. 페이지를 새로 불러온 직후에 재면 가장 정확해요.' }), h('div', { class: 'bar' }, h('button', { class: 'btn', type: 'button', text: '재기', onclick: run })));
  var grade = function (v, good, mid) { return v <= good ? ['good', '좋음'] : v <= mid ? ['mid', '보통'] : ['bad', '느림']; };
  var stat = function (label, value, g, sub) { return h('div', { class: 'stat' }, h('small', { text: label }), h('b', { text: value }), g ? h('i', { class: g[0], text: g[1] }) : null, sub ? h('small', { text: sub }) : null); };
  var rows = function (L) { return h('table', null, h('tr', null, h('th', { text: '주소' }), h('th', { class: 'r w2', text: '종류' }), h('th', { class: 'r w2', text: '크기' }), h('th', { class: 'r w2', text: '시간' })), L.map(function (r) { return h('tr', null, h('td', { title: r.url, text: r.url.replace(/^https?:\/\//, '') }), h('td', { class: 'r', text: r.kind }), h('td', { class: 'r', text: bytes(r.size) }), h('td', { class: 'r', text: ms(r.ms) })); })); };
  put(V, h('div', { class: 'bar' }, h('button', { class: 'btn', type: 'button', text: '다시 재기', onclick: run })),
    h('div', { class: 'grid' }, stat('가장 큰 내용이 보인 때 (LCP)', P.lcp ? ms(P.lcp) : '못 잼', P.lcp ? grade(P.lcp, 2500, 4000) : null, P.lcpEl), stat('화면 밀림 (CLS)', String(P.cls), grade(P.cls, 0.1, 0.25)), stat('서버 첫 응답 (TTFB)', ms(P.ttfb), grade(P.ttfb, 800, 1800)), stat('첫 내용이 보인 때 (FCP)', P.fcp ? ms(P.fcp) : '못 잼', P.fcp ? grade(P.fcp, 1800, 3000) : null),
      stat('다 불러온 때', P.load ? ms(P.load) : '불러오는 중'), stat('받은 양', bytes(P.total), null, '파일 ' + P.count + '개'), stat('요소 수', String(P.nodes), grade(P.nodes, 1500, 3000)), P.heap ? stat('스크립트 메모리', P.heap + 'MB') : null),
    h('div', { class: 'card' }, h('h2', { text: '종류별' }), h('table', null, h('tr', null, h('th', { text: '종류' }), h('th', { class: 'r', text: '개수' }), h('th', { class: 'r', text: '크기' })), Object.keys(P.kinds).sort(function (a, b) { return P.kinds[b].size - P.kinds[a].size; }).map(function (k) { return h('tr', null, h('td', { text: k }), h('td', { class: 'r', text: P.kinds[k].n }), h('td', { class: 'r', text: bytes(P.kinds[k].size) })); }))),
    h('div', { class: 'card' }, h('h2', { text: '큰 파일' }), rows(P.big)), h('div', { class: 'card' }, h('h2', { text: '오래 걸린 파일' }), rows(P.slow)));
}

/* 네트워크 · 콘솔 */
async function netAct(act) { var r = await call('dk-net', act); if (r && r.err) { toast(errMsg(r)); return null; } S.net = r; return r; }
function netBar(label) {
  var on = S.net && S.net.on;
  return h('div', { class: 'bar' }, h('button', { class: 'btn' + (on ? ' on' : ''), type: 'button', text: on ? '기록 멈추기' : '기록 시작', onclick: async function () { await netAct(on ? 'stop' : 'start'); draw(); } }),
    on ? h('button', { class: 'btn ghost', type: 'button', text: '지우기', onclick: async function () { await netAct('clear'); draw(); } }) : null, label);
}
function poll(render) { S.timer = setInterval(async function () { if (!S.net || !S.net.on) return; var r = await call('dk-net', 'get'); if (r && !r.err) { S.net = r; render(); } }, 1000); }
function drawNet(V) {
  if (!S.net) { netAct('get').then(function () { if (S.tab === 'net') draw(); }); return put(V, h('div', { class: 'empty', text: '읽는 중이에요.' })); }
  var N = S.net, body = h('div'), q = h('input', { placeholder: '주소로 찾기', 'aria-label': '주소로 찾기', value: S.netQ });
  q.addEventListener('input', function () { S.netQ = q.value; render(); });
  var KINDS = [['', '전체'], ['fail', '실패와 차단'], ['Document', '문서'], ['Script', '스크립트'], ['Stylesheet', 'CSS'], ['Image', '그림'], ['Fetch', '데이터'], ['Font', '글꼴']];
  var chips = h('div', { class: 'chips' });
  var render = function () {
    N = S.net;
    put(chips, KINDS.map(function (k) { return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(S.netKind === k[0]), text: k[1], onclick: function () { S.netKind = k[0]; render(); } }); }));
    var L = N.reqs.filter(function (r) { if (S.netQ && r.url.toLowerCase().indexOf(S.netQ.toLowerCase()) < 0) return false; if (!S.netKind) return true; if (S.netKind === 'fail') return r.state === 'fail' || r.state === 'blocked' || r.status >= 400; if (S.netKind === 'Fetch') return r.type === 'Fetch' || r.type === 'XHR'; return r.type === S.netKind; });
    var size = L.reduce(function (a, r) { return a + r.size; }, 0), blocked = N.reqs.filter(function (r) { return r.state === 'blocked'; }).length;
    put(body, h('p', { class: 'note', text: '요청 ' + L.length + '개, ' + bytes(size) + (blocked ? ', 광고 차단 등으로 막은 것 ' + blocked + '개' : '') }),
      L.length ? h('table', null, h('tr', null, h('th', { class: 'w1', text: '상태' }), h('th', { class: 'w1', text: '방식' }), h('th', { text: '주소' }), h('th', { class: 'r w2', text: '종류' }), h('th', { class: 'r w2', text: '크기' }), h('th', { class: 'r w2', text: '시간' })),
        L.slice(-300).reverse().map(function (r) { var st = r.state === 'blocked' ? '막음' : r.state === 'fail' ? '실패' : r.state === 'cancel' ? '취소' : r.status || '대기', cls = r.state === 'fail' || r.status >= 400 ? 'bad' : r.state === 'blocked' ? 'mid' : ''; return h('tr', { class: cls, title: r.url + (r.err ? '\n' + r.err : '') }, h('td', { text: st }), h('td', { text: r.method }), h('td', { text: r.url.replace(/^https?:\/\//, '') }), h('td', { class: 'r', text: r.type }), h('td', { class: 'r', text: r.cache ? '캐시' : bytes(r.size) }), h('td', { class: 'r', text: r.ms ? ms(r.ms) : '' })); })) : h('div', { class: 'empty', text: '아직 기록된 요청이 없어요. 옆 칸의 페이지를 새로고침하거나 눌러 보세요.' }));
  };
  if (!N.on) return put(V, h('p', { class: 'note', text: '기록을 시작하면 그때부터 이 페이지가 주고받는 요청을 모아 보여 줘요. 요청 내용은 이 컴퓨터 밖으로 나가지 않아요. 개발자 도구(F12)와 같이 쓸 수는 없어요.' }), netBar());
  put(V, netBar([h('span', { class: 'sp' }), q]), chips, body); render(); poll(render);
}
function drawConsole(V) {
  if (!S.net) { netAct('get').then(function () { if (S.tab === 'console') draw(); }); return put(V, h('div', { class: 'empty', text: '읽는 중이에요.' })); }
  if (!S.net.on) return put(V, h('p', { class: 'note', text: '기록을 시작하면 그때부터 페이지가 남기는 콘솔 글과 스크립트 오류를 모아 보여 줘요.' }), netBar());
  var body = h('div');
  var render = function () { var L = S.net.logs; put(body, L.length ? L.slice().reverse().map(function (l) { return h('div', { class: 'log ' + (l.level || '') }, l.text, l.src ? h('small', { text: l.src }) : null); }) : h('div', { class: 'empty', text: '아직 남은 글이 없어요.' })); };
  var errs = S.net.logs.filter(function (l) { return l.level === 'error'; }).length;
  put(V, netBar(h('span', { class: errs ? 'bad' : 'note', text: errs ? '오류 ' + errs + '개' : '' })), body); render(); poll(render);
}

/* 측정 */
function drawMeasure(V) {
  var I = S.info;
  var setM = async function (on) { var r = await call('dk-measure', on); if (bad(r)) return; I.measure = r.measure; draw(); };
  var setG = async function (k) { var r = await call('dk-grid', I.grid === k ? '' : k); if (bad(r)) return; I.grid = r.grid; draw(); };
  put(V, h('div', { class: 'card' }, h('h2', { text: '요소 정보' }), h('p', { class: 'note', text: '켜고 옆 칸의 페이지에 마우스를 올리면 그 요소의 크기, 여백, 글꼴, 색, 대비가 보여요.' }), h('button', { class: 'btn ' + (I.measure ? 'on' : 'ghost'), type: 'button', text: I.measure ? '끄기' : '켜기', onclick: function () { setM(!I.measure); } })),
    h('div', { class: 'card' }, h('h2', { text: '격자' }), h('p', { class: 'note', text: '페이지 위에 줄을 겹쳐서 정렬과 간격을 확인해요. 페이지를 옮기면 꺼져요.' }),
      h('div', { class: 'bar' }, [['g8', '8px 격자'], ['cols', '12칸 기둥'], ['center', '가운데 십자선']].map(function (g) { return h('button', { class: 'btn ' + (I.grid === g[0] ? 'on' : 'ghost'), type: 'button', text: g[1], onclick: function () { setG(g[0]); } }); }))),
    h('div', { class: 'card' }, h('h2', { text: '함께 쓰면 좋은 것' }), h('p', { class: 'note', text: '요소를 숨기거나 이 사이트에 내 CSS 를 넣으려면 페이지 메뉴의 "요소 숨기기" 와 "이 사이트 모양 바꾸기" 를 써요. 코드까지 봐야 하면 F12 로 개발자 도구를 열어요.' })));
}

function start() {
  drawTabs();
  $('again').addEventListener('click', async function () { S.a11y = S.design = S.perf = null; S.net = null; await loadInfo(); draw(); toast('다시 읽었어요.'); });
  loadInfo().then(draw);
}
setTimeout(start);
