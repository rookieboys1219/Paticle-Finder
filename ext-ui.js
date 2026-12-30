'use strict';
/* finder://extensions: 확장 프로그램 설치, 켜기, 빼기 */
(() => {
  if (document.body.dataset.page !== 'extensions') return;
  const box = document.getElementById('view'), I = (n, ...a) => window.finderInt.call(n, ...a), h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const say = t => { const e = document.getElementById('toast'); e.textContent = t; e.hidden = false; clearTimeout(say.t); say.t = setTimeout(() => { e.hidden = true; }, 3500); };
  async function draw() {
    const L = await I('ext-list');
    const row = x => {
      const from = x.found ? (x.key === 'paticle' ? '파인더에 들어 있어요' : x.found.from + '에 설치된 ' + x.found.version + ' 을 가져와요') : '크롬, 엣지, 웨일 가운데 한 곳에 먼저 설치하면 여기로 가져올 수 있어요';
      return `<div class="row"><div class="tx"><b>${h(x.name)}</b><small>${h(x.by)}${x.installed ? ' · ' + h(x.version) : ''}</small><small>${h(x.about)}</small>${x.installed ? '' : `<small>${h(from)}</small>`}</div>` +
        (x.installed ? `${x.update ? `<button type="button" class="btn pri" data-do="install" data-k="${x.key}">새 버전 ${h(x.found.version)}</button>` : ''}<button type="button" class="btn danger" data-do="remove" data-k="${x.key}">삭제</button><label class="sw"><input type="checkbox" data-do="toggle" data-k="${x.key}" aria-label="${h(x.name)} 켜기" ${x.on ? 'checked' : ''}><i></i></label>` : `<button type="button" class="btn pri" data-do="install" data-k="${x.key}" ${x.found ? '' : 'disabled'}>설치</button>`) + '</div>';
    };
    box.innerHTML = `<div class="card">${L.map(row).join('')}</div><h2>알아 두세요</h2><div class="card"><div class="row"><div class="tx"><small>설치한 확장은 일반 창에서 연 웹페이지를 읽고 바꿀 수 있어요. 시크릿 창, 다른 스페이스, 설정과 비밀번호 화면은 볼 수 없어요.</small><small>주소창 옆 퍼즐 단추를 누르면 확장을 열 수 있어요. 크롬에서만 되는 기능은 여기서 안 될 수 있어요.</small></div></div></div>`;
  }
  box.addEventListener('click', async e => {
    const b = e.target.closest('button[data-do]'); if (!b) return; b.disabled = true;
    try {
      if (b.dataset.do === 'install') { const r = await I('ext-install', b.dataset.k); say(r.ok ? '설치했어요. 주소창 옆 퍼즐 단추를 눌러 보세요.' : r.why === 'none' ? '이 컴퓨터의 다른 브라우저에서 찾지 못했어요.' : '확장 파일이 온전하지 않아 설치하지 않았어요.'); }
      else { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.disabled = false; b.textContent = '한 번 더 누르면 삭제'; return; } await I('ext-remove', b.dataset.k); say('삭제했어요.'); }
    } catch (x) { say('하지 못했어요. 파인더를 껐다 켜고 다시 해 보세요.'); }
    draw();
  });
  box.addEventListener('change', async e => { const i = e.target.closest('input[data-do="toggle"]'); if (!i) return; try { await I('ext-toggle', i.dataset.k, i.checked); } catch (x) { say('하지 못했어요.'); } draw(); });
  window.addEventListener('focus', () => draw()); draw();
})();
