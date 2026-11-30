// Paticle Finder 0.7 Aurora 2: 설정 · 보관함 · 도구함에 붙는 강화 화면
// internal.js 가 그린 화면 옆에 덧붙인다 (internal.js 는 고치지 않는다)
'use strict';
(function () {
  var call = function () { return window.finderInt.call.apply(null, arguments); };
  var PAGE = location.host;
  function el(tag, attrs) {
    var e = document.createElement(tag), k, kids = [].slice.call(arguments, 2);
    for (k in (attrs || {})) { var v = attrs[k]; if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v); }
    (function add(L) { L.forEach(function (c) { if (c == null || c === false) return; if (Array.isArray(c)) return add(c); e.appendChild(c.nodeType ? c : document.createTextNode(String(c))); }); })(kids);
    return e;
  }
  function toast(m) { var t = document.getElementById('toast'); if (!t) return; t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600); }
  function row(title, sub) { var kids = [].slice.call(arguments, 2); return el('div', { class: 'row' }, el('span', { class: 'tx' }, el('b', { text: title }), sub ? el('small', { text: sub }) : null), kids); }

  /* ---------- 설정: 비밀번호 도구 · 다운로드가 끝나면 ---------- */
  function settingsAdd() {
    var pw = document.getElementById('pwcard');
    if (pw && !document.getElementById('bst-pw')) {
      var len = el('input', { type: 'range', min: '8', max: '40', value: '16', class: 'bst-range', 'aria-label': '비밀번호 길이' }), lenV = el('span', { class: 'bst-num', text: '16' });
      var sym = el('input', { type: 'checkbox', checked: true, id: 'bst-sym' }), out = el('input', { class: 'bst-out', readonly: true, 'aria-label': '만든 비밀번호', value: '' });
      var gen = async function () { out.value = await call('bst-pw-gen', { len: +len.value, sym: sym.checked }); };
      len.addEventListener('input', function () { lenV.textContent = len.value; gen(); }); sym.addEventListener('change', gen);
      var res = el('div', { class: 'bst-res', hidden: true });
      var check = el('button', { class: 'btn', type: 'button', text: '유출 확인', onclick: async function () {
        check.disabled = true; check.textContent = '확인하는 중'; res.hidden = false; res.textContent = '';
        var r = await call('bst-pw-breach'); check.disabled = false; check.textContent = '유출 확인';
        if (!r.ok) { res.textContent = r.msg; return; }
        if (!r.total) { res.textContent = '저장한 비밀번호가 없어요.'; return; }
        if (!r.leaked.length) { res.appendChild(el('b', { class: 'bst-good', text: '저장한 비밀번호 ' + r.total + '개 중 알려진 유출 목록에 있는 것은 없어요.' })); return; }
        res.appendChild(el('b', { class: 'bst-bad', text: r.total + '개 중 ' + r.leaked.length + '개가 유출된 비밀번호 목록에 있어요. 바로 바꾸는 것이 좋아요.' }));
        r.leaked.forEach(function (x) { res.appendChild(el('div', { class: 'bst-li' }, el('span', { text: x.origin.replace(/^https?:\/\//, '') + '  ·  ' + (x.username || '(아이디 없음)') }), el('small', { text: x.count.toLocaleString('ko-KR') + '번 발견' }))); });
      } });
      var card = el('div', { class: 'card bst-card', id: 'bst-pw' },
        row('비밀번호 만들기', '대문자, 소문자, 숫자를 섞어 만들어요. 가입 화면의 비밀번호 칸에서 오른쪽 클릭해도 바로 넣을 수 있어요.', len, lenV, el('label', { class: 'bst-chk' }, sym, '기호')),
        row('만든 비밀번호', '', out, el('button', { class: 'btn', type: 'button', text: '다시', onclick: gen }), el('button', { class: 'btn pri', type: 'button', text: '복사', onclick: function () { navigator.clipboard.writeText(out.value).then(function () { toast('복사했어요.'); }); } })),
        row('유출 확인', '저장한 비밀번호가 알려진 유출 목록에 있는지 봐요. 비밀번호 해시의 앞 5글자만 보내고, 비교는 이 컴퓨터에서 해요 (Have I Been Pwned).', check), res);
      pw.parentNode.insertBefore(card, pw.nextSibling);
      gen();
    }
    var anchor = document.getElementById('bst-pw');
    if (anchor && !document.getElementById('bst-dl')) {
      var s = el('select', { class: 'in', 'aria-label': '다운로드가 끝나면' }, el('option', { value: 'none', text: '아무것도 안 함' }), el('option', { value: 'folder', text: '폴더 열기' }), el('option', { value: 'open', text: '파일 열기 (PDF, 그림, 글, 영상, 소리만)' }));
      call('bst-state').then(function (st) { s.value = st.dlDone; });
      s.addEventListener('change', function () { call('bst-set', 'dlDone', s.value).then(function () { toast('저장했어요.'); }); });
      var sites = el('div', { class: 'bst-res' });
      var drawSites = function () { call('bst-state').then(function (st) { sites.textContent = ''; if (!st.trSites.length) { sites.appendChild(el('small', { text: '아직 없어요. 영어 사이트에서 오른쪽 클릭 메뉴의 "이 사이트는 항상 한국어로 번역" 으로 넣어요.' })); return; } st.trSites.forEach(function (h) { sites.appendChild(el('div', { class: 'bst-li' }, el('span', { text: h }), el('button', { class: 'btn', type: 'button', text: '빼기', onclick: function () { call('bst-set', 'trSiteDel', h).then(drawSites); } }))); }); }); };
      drawSites();
      anchor.parentNode.insertBefore(el('div', { class: 'card bst-card', id: 'bst-dl' }, row('다운로드가 끝나면', '설치 파일 같은 실행 파일은 열지 않고 폴더만 열어요.', s), row('항상 번역하는 사이트', ''), sites), anchor.nextSibling);
    }
  }

  /* ---------- 보관함: 전체 검색 · 북마크 태그 ---------- */
  var LQ = '', libT = 0;
  function libraryAdd() {
    var tabs = document.getElementById('libtabs'); if (!tabs || document.getElementById('bst-ls')) return;
    var input = el('input', { id: 'bst-ls', class: 'bst-search', type: 'search', placeholder: '보관함 전체에서 찾기 (#태그 로 북마크 태그 찾기)', 'aria-label': '보관함 전체 검색' });
    var tagbar = el('div', { class: 'bst-tags', id: 'bst-tagbar' }), box = el('div', { id: 'bst-lres', hidden: true });
    tabs.parentNode.insertBefore(el('div', { class: 'bst-lsearch' }, input, tagbar), tabs);
    var view = document.getElementById('view'); view.parentNode.insertBefore(box, view);
    var run = async function () {
      LQ = input.value.trim(); var r = await call('bst-lib-search', LQ);
      tagbar.textContent = ''; r.tags.forEach(function (t) { tagbar.appendChild(el('button', { type: 'button', class: 'bst-tag' + (LQ.indexOf('#' + t.t) >= 0 ? ' on' : ''), text: '#' + t.t + ' ' + t.n, onclick: function () { input.value = LQ.indexOf('#' + t.t) >= 0 ? LQ.replace('#' + t.t, '').trim() : (LQ + ' #' + t.t).trim(); run(); } })); });
      box.hidden = !LQ; view.hidden = !!LQ; tabs.hidden = !!LQ; if (!LQ) return; box.textContent = '';
      var sec = function (title, list, render) { if (!list.length) return; box.appendChild(el('h2', { class: 'bst-h', text: title + ' ' + list.length })); var c = el('div', { class: 'card' }); list.forEach(function (x) { c.appendChild(render(x)); }); box.appendChild(c); };
      var open = function (u) { return function () { call('bst-open', u); }; };
      sec('북마크', r.bm, function (b) {
        var tg = el('span', { class: 'bst-tags' }, b.tags.map(function (t) { return el('span', { class: 'bst-tag sm', text: '#' + t }); }));
        return row(b.title, b.url, tg, el('button', { class: 'btn', type: 'button', text: '태그', onclick: function () {
          var inp = el('input', { class: 'in', value: b.tags.join(' '), placeholder: '띄어쓰기로 나눠요', 'aria-label': '태그' }); var r0 = this.closest('.row');
          var done = async function () { var L = await call('bst-tags-set', b.url, inp.value.split(/[\s,]+/)); if (L) { toast('태그를 저장했어요.'); run(); } };
          inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') done(); if (e.key === 'Escape') run(); });
          r0.replaceWith(row(b.title, '태그 고치기', inp, el('button', { class: 'btn pri', type: 'button', text: '저장', onclick: done }))); inp.focus();
        } }), el('button', { class: 'btn', type: 'button', text: '열기', onclick: open(b.url) }));
      });
      sec('읽기 목록', r.rl, function (x) { return row(x.title, (x.read ? '읽음  ·  ' : '') + x.url, el('button', { class: 'btn', type: 'button', text: '열기', onclick: open(x.url) })); });
      sec('형광펜 · 메모', r.hl, function (x) { return row(x.quote || x.note, x.title + (x.note ? '  ·  메모: ' + x.note : ''), el('button', { class: 'btn', type: 'button', text: '열기', onclick: open(x.url) })); });
      sec('방문 기록', r.hist, function (x) { return row(x.title, x.url, el('button', { class: 'btn', type: 'button', text: '열기', onclick: open(x.url) })); });
      if (!r.bm.length && !r.rl.length && !r.hl.length && !r.hist.length) box.appendChild(el('p', { class: 'bst-empty', text: '찾는 것이 없어요.' }));
    };
    input.addEventListener('input', function () { clearTimeout(libT); libT = setTimeout(run, 180); });
    run();
    if (location.hash === '#search') setTimeout(function () { input.focus(); }, 50);
  }

  /* ---------- 도구함: 매크로 반복 · 조건 ---------- */
  var EV = [[0, '안 함'], [15, '15분마다'], [30, '30분마다'], [60, '1시간마다'], [180, '3시간마다'], [360, '6시간마다'], [720, '12시간마다'], [1440, '하루마다']];
  var MC = null;
  function toolsAdd() {
    var inputs = document.querySelectorAll('[data-mdaily]'); if (!inputs.length) return;
    var need = [].some.call(inputs, function (i) { var r = i.closest('.row'); return r && !(r.nextSibling && r.nextSibling.dataset && r.nextSibling.dataset.bst); });
    if (!need) return;
    (MC ? Promise.resolve(MC) : call('bst-macros')).then(function (map) {
      MC = map;
      document.querySelectorAll('[data-mdaily]').forEach(function (i) {
        var r = i.closest('.row'); if (!r || (r.nextSibling && r.nextSibling.dataset && r.nextSibling.dataset.bst)) return;
        var id = i.dataset.mdaily, cur = map[id] || { every: 0, cond: '' };
        var sel = el('select', { class: 'in', 'aria-label': '반복 실행' }, EV.map(function (e) { return el('option', { value: String(e[0]), text: e[1] }); })); sel.value = String(cur.every || 0);
        sel.addEventListener('change', function () { call('bst-macro', id, { every: +sel.value }).then(function (c) { map[id] = c || { every: 0, cond: '' }; toast(+sel.value ? '앱이 켜져 있으면 ' + sel.options[sel.selectedIndex].text + ' 실행해요.' : '반복 실행을 껐어요.'); }); });
        var cond = el('input', { class: 'in', value: cur.cond || '', placeholder: '이 글자가 보일 때만', maxlength: '100', 'aria-label': '조건 글자' });
        cond.addEventListener('change', function () { call('bst-macro', id, { cond: cond.value }).then(function (c) { map[id] = c || { every: 0, cond: '' }; toast(cond.value.trim() ? '시작 페이지에 "' + cond.value.trim() + '" 이(가) 보일 때만 실행해요.' : '조건을 지웠어요.'); }); });
        var a = row('반복 실행', '정한 간격마다 새 탭에서 실행해요 (Finder 가 켜져 있을 때).', sel); a.dataset.bst = '1';
        var b = row('조건', '시작 페이지에 이 글자가 있을 때만 나머지 동작을 해요. 비워 두면 늘 실행해요.', cond); b.dataset.bst = '1';
        r.parentNode.insertBefore(b, r.nextSibling); r.parentNode.insertBefore(a, r.nextSibling);
      });
    });
  }

  var fn = PAGE === 'settings' ? settingsAdd : PAGE === 'library' || PAGE === 'history' || PAGE === 'bookmarks' ? libraryAdd : PAGE === 'tools' ? toolsAdd : null;
  if (!fn) return;
  var busy = false;
  new MutationObserver(function () { if (busy) return; busy = true; requestAnimationFrame(function () { busy = false; try { fn(); } catch (e) {} }); }).observe(document.body, { childList: true, subtree: true });
  setTimeout(fn, 0);
})();
