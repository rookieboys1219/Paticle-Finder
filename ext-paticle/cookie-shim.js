// 파티클 탭 안의 틀에서만: 사이트가 스크립트로 만드는 쿠키도 이 자리(파티클 안)에 남게 한다
(() => {
  const a = location.ancestorOrigins; if (!a || !a.length || a[a.length - 1] !== 'https://paticle.com') return;
  const d = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie'); if (!d || !d.set) return;
  Object.defineProperty(Document.prototype, 'cookie', { ...d, set(v) {
    const s = String(v).replace(/;\s*(?:samesite=[^;]*|secure|partitioned)(?=;|$)/gi, '');
    d.set.call(this, s + '; SameSite=None; Secure; Partitioned');
  } });
})();
