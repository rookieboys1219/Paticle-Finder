// paticle.com 화면에서만 돈다. 확장 프로그램이 있다고 알리고, 사이트를 띄우기 전에 그 사이트의 로그인을 이어 둔다
if (window === top) {
  const root = document.documentElement;
  root.setAttribute('data-paticle-ext', '1');
  root.setAttribute('data-paticle-tabs', '2');   // 예전 "Paticle" 확장과 구별하는 표시. 2 는 로그인을 브라우저 탭으로 열고 돌아올 줄 안다는 뜻
  /* 확장을 새로 고치거나 끄면 이 조각은 더 이상 확장과 말할 수 없다. 그때는 물러나서 웹이 스스로 열게 한다 */
  const alive = () => { try { return !!chrome.runtime.id; } catch (e) { return false; } };
  const mine = new WeakMap();
  const send = m => { try { return chrome.runtime.sendMessage(m).catch(() => {}); } catch (e) { return Promise.resolve(); } };   // 확장을 새로 고친 뒤의 옛 화면에서는 조용히 넘어간다
  const say = (el, name, detail) => el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: JSON.stringify(detail) }));
  const open = async f => {
    const url = f.getAttribute('data-ext-src'); if (!alive() || !url || (f.dataset.extBusy === url && mine.get(f) === url)) return;
    mine.set(f, url); f.dataset.extBusy = url; f.dataset.extKey = Math.random().toString(36).slice(2);   // 어느 틀인지 확장이 알아보는 표
    await Promise.race([send({ type: 'prepare', url, key: f.dataset.extKey }), new Promise(r => setTimeout(r, 2500))]);
    if (f.isConnected && f.getAttribute('data-ext-src') === url) f.src = url;
  };
  const scan = n => { if (n.nodeType !== 1) return; if (n.matches('iframe[data-ext-src]')) open(n); n.querySelectorAll('iframe[data-ext-src]').forEach(open); };
  new MutationObserver(ms => ms.forEach(m => m.type === 'attributes' ? open(m.target) : m.addedNodes.forEach(scan)))
    .observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ext-src'] });
  scan(root);
  document.addEventListener('pt-ext-window', e => {
    let d = {}; try { d = JSON.parse(e.detail); } catch (x) {}
    if (!alive() || !/^https?:/.test(d.url || '')) return;   // 답하지 않으면 웹이 직접 새 탭을 연다
    e.preventDefault(); send({ type: 'window', url: d.url, stay: !!d.stay });
  });
  const frameOf = key => key && [...document.querySelectorAll('iframe[data-ext-src]')].find(f => f.dataset.extKey === key);
  chrome.runtime.onMessage.addListener(m => {
    if (m.type === 'back') { say(document, 'pt-ext-back', { url: m.url || '' }); return; }
    const f = frameOf(m.key); if (!f) return;   // 파티클이 사이트를 띄운 틀만. 광고 같은 다른 틀은 건드리지 않는다
    if (m.type === 'reopen') f.setAttribute('data-ext-src', m.url);   // 다른 사이트로 넘어가다 틀 막기에 걸리면, 파티클이 직접 연 것으로 다시 연다
    if (m.type === 'refused' && f.offsetWidth) { say(f, 'pt-ext-refused', { url: m.url }); send({ type: 'window', url: m.url }); }
    if (m.type === 'blank' || m.type === 'trouble') say(f, 'pt-ext-' + m.type, { url: m.url, login: !!m.login });
  });
}
