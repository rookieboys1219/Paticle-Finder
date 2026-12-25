'use strict';
const $ = id => document.getElementById(id);
let I = null, mode = '', busy = false, tick = 0;
const span = ms => { const s = Math.ceil(ms / 1000); return s < 60 ? s + '초' : Math.floor(s / 60) + '분' + (s % 60 ? ' ' + (s % 60) + '초' : ''); };
const forgot = () => (I.store
  ? '비밀번호는 저장하지 않아서 찾아 드릴 수 없고, 앱 안에서 대신 풀 방법도 없어요. 새로 만들려면 Windows 설정의 설치된 앱에서 Paticle Finder를 골라 고급 옵션의 초기화를 눌러야 해요. 그러면 북마크, 방문 기록, 저장한 비밀번호, 설정도 함께 지워져요.'
  : '비밀번호는 저장하지 않아서 찾아 드릴 수 없고, 앱 안에서 대신 풀 방법도 없어요. 새로 만들려면 Finder를 모두 끄고 이 파일을 지워 주세요. 북마크와 방문 기록은 그대로예요. ' + I.file);
const NOTE = '시크릿 창을 여는 것만 막아요. PC나 파일을 암호화하지 않고, 이 PC의 Windows 계정을 쓰는 사람은 앱 밖에서 이 잠금을 지울 수 있어요. 비밀번호는 이 PC에만 해당돼요.';
const SAY = {
  short: () => `${I.min}자 이상으로 만들어 주세요.`, long: () => `${I.max}자까지 쓸 수 있어요.`, differ: () => '두 번 입력한 비밀번호가 서로 달라요.', empty: () => '비밀번호를 입력해 주세요.',
  save: () => '이 PC에 저장하지 못했어요. 디스크 공간을 확인하고 다시 해 주세요.', exists: () => '이미 비밀번호가 있어요. 창을 닫고 다시 열어 주세요.', gone: () => '창을 닫고 다시 열어 주세요.', none: () => '창을 닫고 다시 열어 주세요.',
  broken: () => '잠금 파일을 읽지 못했어요.', wrong: r => '비밀번호가 맞지 않아요.' + (r.tries ? ` ${r.tries}번 더 틀리면 잠시 기다려야 해요.` : ''),
};
function show(m) {
  mode = m; const made = m === 'create', ch = m === 'change', broken = m === 'broken';
  $('t').textContent = broken ? '시크릿 창을 열 수 없어요' : made ? '시크릿 창 비밀번호 만들기' : ch ? '시크릿 창 비밀번호 바꾸기' : '시크릿 창 열기';
  $('d').textContent = broken ? '비밀번호 잠금 파일이 망가졌거나 이 Windows 계정에서 풀 수 없어요. 확인할 수 없어서 열지 않았어요.' : made ? `처음이라 비밀번호를 정해요. ${I.min}자 이상이면 돼요. 앞으로 시크릿 창을 열 때마다 물어봐요.` : ch ? '지금 비밀번호를 확인한 뒤 새 비밀번호로 바꿔요.' : '비밀번호를 입력해 주세요.';
  $('lo').hidden = !ch; $('lp').hidden = broken; $('la').hidden = !(made || ch); $('ls').hidden = broken;
  $('lpt').textContent = ch ? '새 비밀번호' : '비밀번호';
  $('ok').textContent = made ? (I.mode === 'open' ? '만들고 열기' : '만들기') : ch ? (I.mode === 'open' ? '바꾸고 열기' : '바꾸기') : '열기'; $('ok').hidden = broken; $('no').textContent = broken ? '닫기' : '취소';
  $('ch').hidden = m !== 'open'; $('fg').hidden = made; $('fg').open = broken; $('fgt').textContent = forgot();
  $('n').hidden = !made; $('n').textContent = NOTE + ' 잊으면 찾을 수 없으니 기억해 주세요.';
  $('m').textContent = ''; for (const id of ['o', 'p', 'a']) $(id).value = '';
  const first = ch ? 'o' : 'p'; if (!broken) $(first).focus(); else $('no').focus();
}
function hold(ms, was = '') {   // 여러 번 틀린 뒤 기다리는 동안
  clearInterval(tick); const end = performance.now() + ms;
  const paint = () => {
    const l = end - performance.now(), on = l > 0; for (const id of ['o', 'p', 'a', 'ok']) $(id).disabled = on || busy;
    if (on) $('m').textContent = (was ? was + ' ' : '') + span(l) + ' 뒤에 다시 할 수 있어요.'; else { clearInterval(tick); $('m').textContent = ''; (mode === 'change' ? $('o') : $('p')).focus(); }
  };
  if (ms > 0) { paint(); tick = setInterval(paint, 500); }
}
$('f').addEventListener('submit', async e => {
  e.preventDefault(); if (busy || mode === 'broken') return;
  const v = { o: $('o').value, p: $('p').value, a: $('a').value }; busy = true; $('ok').disabled = true; $('m').textContent = '';
  let r; try { r = mode === 'create' ? await lock.create(v.p, v.a) : mode === 'change' ? await lock.change(v.o, v.p, v.a) : await lock.check(v.p); } catch (x) { r = { ok: false, why: 'gone' }; }
  busy = false; $('ok').disabled = false; if (r.ok) return;
  if (r.why === 'broken') { show('broken'); return; }
  const said = r.why === 'wait' ? '' : (SAY[r.why] || SAY.gone)(r); $('m').textContent = said;
  const at = r.why === 'differ' ? 'a' : mode === 'change' && (r.why === 'wrong' || r.why === 'empty') ? 'o' : 'p'; if (r.why === 'wrong' || at === 'a') $(at).value = ''; $(at).focus();
  if (r.wait) hold(r.wait, said);
});
$('s').addEventListener('change', () => { for (const id of ['o', 'p', 'a']) $(id).type = $('s').checked ? 'text' : 'password'; });
$('no').addEventListener('click', () => lock.close());
$('ch').addEventListener('click', () => { show('change'); lock.info().then(i => { if (i && i.wait) hold(i.wait); }); });
addEventListener('keydown', e => { if (e.key === 'Escape') lock.close(); });
new ResizeObserver(() => lock.fit($('f').offsetHeight)).observe($('f'));
lock.info().then(i => { if (!i) return; I = i; show(i.state === 'none' ? 'create' : i.state === 'broken' ? 'broken' : i.mode === 'open' ? 'open' : 'change'); if (i.wait) hold(i.wait); });
