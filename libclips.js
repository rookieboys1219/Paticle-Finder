// 보관함 '클립' 칸: 웹 페이지에서 저장한 글과 그림 (internal.js 다음에 불러온다)
'use strict';
(function () {
  if (typeof PAGE === 'undefined' || PAGE !== 'library') return;
  var sheet = new CSSStyleSheet();
  sheet.replaceSync('.clip .q{white-space:pre-wrap;font-weight:400;line-height:1.55}.clip .cimg{max-width:260px;max-height:180px;border-radius:6px;border:1px solid var(--line);display:block;margin:4px 0}.clip .tx{cursor:default}.clip .src{cursor:pointer}.clip .src:hover{text-decoration:underline}');
  document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sheet);
  var CIC = {
    copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>',
    open: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    chat: '<svg viewBox="0 0 24 24"><path d="M4 5h11v8H8l-4 3z"/><path d="M15 9h5v8l-3-2.4h-6V13"/></svg>',
  };
  window.libClips = async function (keep) {
    if (!keep) V.innerHTML = '<div class="tools"><div class="search">' + IC.search + '<input id="lq" placeholder="클립 검색" value="' + esc(LQ) + '"></div></div><div id="list"></div>';
    var all = (await call('clips')).filter(function (c) { return lmatch(c.text, c.title, c.url); });
    var list = document.getElementById('list'); if (!list) return;
    if (!all.length) { list.innerHTML = emptyCard(LQ ? '찾는 클립이 없어요.' : '저장한 클립이 없어요. 웹 페이지에서 글을 고르거나 그림 위에서 오른쪽 클릭 → "클립에 저장" 을 누르세요.'); return; }
    var html = '', day = '';
    all.forEach(function (c) {
      var dl = dayLabel(c.ts || Date.now());
      if (dl !== day) { if (day) html += '</div>'; html += '<div class="day">' + esc(dl) + '</div><div class="card">'; day = dl; }
      var body = c.kind === 'image' ? (c.img ? '<img class="cimg" alt="저장한 그림" src="' + esc(c.img) + '">' : '<small>그림 주소: ' + esc(c.src) + '</small>') : '<b class="q">' + esc(c.text) + '</b>';
      html += '<div class="item clip"><span class="lt">' + esc(letter(c.url)) + '</span><span class="tx">' + body + '<small class="src" data-clip="open" data-id="' + esc(c.id) + '" title="출처 열기">' + esc(c.title) + ' · ' + esc(host(c.url)) + '</small></span>'
        + '<span class="acts"><button class="ibtn" data-clip="copy" data-id="' + esc(c.id) + '" title="복사">' + CIC.copy + '</button><button class="ibtn" data-clip="send" data-id="' + esc(c.id) + '" title="PersonChat 으로 보내기">' + CIC.chat + '</button><button class="ibtn" data-clip="open" data-id="' + esc(c.id) + '" title="출처 페이지 열기">' + CIC.open + '</button><button class="ibtn danger" data-clip="del" data-id="' + esc(c.id) + '" title="지우기">' + IC.trash + '</button></span></div>';
    });
    list.innerHTML = html + '</div>';
  };
  V.addEventListener('input', function (e) { if (LIB === 'clips' && e.target.id === 'lq') { LQ = e.target.value; clearTimeout(window.libClips.t); window.libClips.t = setTimeout(function () { window.libClips(true); }, 150); } });
  V.addEventListener('click', async function (e) {
    if (LIB !== 'clips') return;
    var b = e.target.closest('[data-clip]'); if (!b) return;
    var id = b.dataset.id, act = b.dataset.clip;
    if (act === 'copy') { var r = await call('clip-copy', id); toast(r === 'image' ? '그림을 복사했어요.' : '복사했어요.'); }
    else if (act === 'open') call('clip-open', id);
    else if (act === 'send') { var ok = await call('clip-send', id); toast(ok ? 'PersonChat 에서 보낼 대화를 골라 주세요.' : '보내지 못했어요.'); }
    else if (act === 'del') { await call('clip-del', id); toast('클립을 지웠어요.'); window.libClips(true); }
  });
})();
