const $ = id => document.getElementById(id);
async function draw() {
  const { sites = [] } = await chrome.storage.local.get('sites');
  $('l').replaceChildren(...sites.map(s => Object.assign(document.createElement('li'), { textContent: s })));
  if (sites.length) $('t').textContent = '이 사이트의 로그인을 파티클 탭에서도 써요. 지워도 크롬의 로그인은 그대로예요.';
  else $('t').textContent = '아직 없어요. paticle.com 에서 사이트를 열면 여기에 보여요.';
  $('b').disabled = !sites.length;
}
$('b').onclick = async () => { $('b').disabled = true; await chrome.runtime.sendMessage({ type: 'forget' }); draw(); };
draw();
