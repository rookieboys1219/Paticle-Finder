'use strict';
/* finder://safe: Save Computer 켜기와 잠긴 파일 */
(() => {
  if (document.body.dataset.page !== 'safe') return;
  const box = document.getElementById('view'), I = (n, ...a) => window.finderInt.call(n, ...a), h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const LAB = { danger: '위험', ask: '확실하지 않음', checking: '확인하는 중' };
  async function draw() {
    const s = await I('safe-state');
    const file = d => `<div class="row"><div class="tx"><b>${h(d.name)}</b><small>${h(LAB[d.state] || '')}</small><small>${d.why.map(h).join('<br>')}</small></div>${d.state === 'danger' ? '' : `<button type="button" class="btn" data-act="open" data-id="${d.id}">열기</button>`}<button type="button" class="btn danger" data-act="trash" data-id="${d.id}">휴지통에 버리기</button></div>`;
    box.innerHTML = `<div class="card"><div class="row"><div class="tx"><b>받은 파일 지키기</b><small>실행되는 파일은 받자마자 잠가서, 폴더에서 눌러도 켜지지 않아요. 검사와 만든 곳 확인을 통과하면 저절로 풀려요.</small></div><label class="sw"><input type="checkbox" id="safeon" aria-label="Save Computer 켜기" ${s.on ? 'checked' : ''} ${s.win ? '' : 'disabled'}><i></i></label></div>
      <div class="row"><div class="tx"><b>백신</b><small>${s.engine ? '윈도우 디펜더로 검사해요' : '윈도우 디펜더를 찾지 못했어요. 실행 파일을 잠그기만 하고 검사는 못 해요'}</small></div></div></div>
      <h2>잠긴 파일</h2><div class="card">${s.held.length ? s.held.map(file).join('') : '<div class="row"><div class="tx"><small>잠긴 파일이 없어요.</small></div></div>'}</div>
      <h2>막지 못하는 것</h2><div class="card"><div class="row"><div class="tx"><small>잠금을 풀고 직접 연 파일, 다른 브라우저로 받은 파일, 이미 컴퓨터에 있던 악성 코드는 막지 못해요. 아직 알려지지 않은 악성 코드는 검사에서 안 걸릴 수 있어요.</small></div></div></div>`;
  }
  box.addEventListener('change', async e => { if (e.target.id === 'safeon') { await I('safe-on', e.target.checked); draw(); } });
  box.addEventListener('click', async e => { const b = e.target.closest('button[data-act]'); if (!b) return; b.disabled = true; await I('safe-act', b.dataset.id, b.dataset.act).catch(() => {}); draw(); });
  window.addEventListener('focus', () => draw()); draw();
})();
