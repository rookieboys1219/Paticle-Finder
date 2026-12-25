'use strict';
/* 시크릿 창 비밀번호의 규칙 검사 (창 없이): node check-secret-lock.js */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { createLock, waitFor } = require('./secret-lock.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finder-lock-')), cost = { N: 1024, r: 8, p: 1 };
let n = 0, clock = 0, id = 0;
const flip = s => Buffer.from(s, 'utf8').map(b => b ^ 0x5a);
const seal = t => flip(t).toString('base64'), unseal = d => Buffer.from(d, 'base64').map(b => b ^ 0x5a).toString('utf8');
const fresh = () => path.join(dir, 'l' + (++id) + '.json');
const open = (file, o = {}) => createLock({ file, seal, unseal, now: () => clock, cost, ...o });
const is = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
(async () => {
  { // 만들기
    const f = fresh(), L = open(f); is(L.info().state, 'none');
    is((await L.check('아무거나')).why, 'none'); is((await L.create('123', '123')).why, 'short'); is((await L.create('1234', '1235')).why, 'differ'); is((await L.create('가'.repeat(129), '가'.repeat(129))).why, 'long');
    is(fs.existsSync(f), false, '실패하면 파일을 만들지 않는다');
    is(await L.create('비밀 글자12', '비밀 글자12'), { ok: true }); is(L.info().state, 'set'); is((await L.create('5678', '5678')).why, 'exists', '이미 있으면 다시 만들 수 없다');
    is((await L.check('비밀 글자12')).ok, true); is((await L.check('비밀 글자12'.normalize('NFD'))).ok, true, '한글 자모가 풀려 들어와도 같은 비밀번호'); is((await L.check('')).why, 'empty');
    const raw = fs.readFileSync(f, 'utf8'), inner = unseal(JSON.parse(raw).data); for (const t of [raw, inner]) for (const p of ['비밀 글자12', Buffer.from('비밀 글자12').toString('base64'), Buffer.from('비밀 글자12').toString('hex')]) is(t.includes(p), false, '원문이 파일에 없다');
    const g = fresh(); await open(g).create('비밀 글자12', '비밀 글자12'); is(JSON.parse(unseal(JSON.parse(fs.readFileSync(g, 'utf8')).data)).hash === JSON.parse(inner).hash, false, '같은 비밀번호라도 소금이 달라 해시가 다르다');
  }
  { // 여러 번 틀리기
    const f = fresh(); let L = open(f); await L.create('맞는것1', '맞는것1');
    for (let i = 1; i <= 4; i++) { const r = await L.check('틀림' + i); is([r.ok, r.why, r.wait, r.tries], [false, 'wrong', 0, 5 - i]); }
    is((await L.check('틀림5')).wait, 30000); is((await L.check('맞는것1')).why, 'wait', '기다리는 동안은 맞아도 열리지 않는다');
    clock += 29999; is((await L.check('맞는것1')).why, 'wait'); L = open(f); is(L.info().wait, 30000, '다시 켜면 처음부터 다시 기다린다'); is((await L.check('맞는것1')).why, 'wait');
    clock += 30000; is((await L.check('틀림6')).wait, 60000); clock += 60000; is((await L.check('틀림7')).wait, 300000); clock += 300000; is((await L.check('틀림8')).wait, 900000); clock += 900000; is((await L.check('틀림9')).wait, 900000);
    clock += 900000; is((await L.check('맞는것1')).ok, true); is((await L.check('틀림')).tries, 4, '맞히면 처음부터 센다'); is(waitFor(4), 0);
    const g = fresh(), G = open(g); await G.create('맞는것1', '맞는것1'); const many = await Promise.all(Array.from({ length: 20 }, (_, i) => G.check('동시' + i))); is([many.filter(r => r.why === 'wrong').length, many.filter(r => r.why === 'wait').length], [5, 15], '한꺼번에 보내도 다섯 번만 본다');
  }
  { // 바꾸기
    const f = fresh(), L = open(f); await L.create('처음것1', '처음것1');
    is((await L.change('처음것1', '123', '123')).why, 'short'); is((await L.change('처음것1', '새것12', '새것13')).why, 'differ'); is((await L.change('틀린것', '새것12', '새것12')).why, 'wrong'); is((await L.check('처음것1')).ok, true, '실패하면 그대로다');
    is((await L.change('처음것1', '새것12', '새것12')).ok, true); is((await L.check('처음것1')).why, 'wrong'); is((await open(f).check('새것12')).ok, true);
    for (let i = 0; i < 5; i++) await L.change('틀림' + i, '새것34', '새것34'); is((await L.change('새것12', '새것34', '새것34')).why, 'wait', '바꾸기로 기다림을 피할 수 없다');
  }
  { // 깨진 파일, 못 푸는 파일, 못 쓰는 자리: 열지도, 새로 만들게 하지도 않는다
    const f = fresh(); await open(f).create('맞는것1', '맞는것1'); const good = fs.readFileSync(f, 'utf8');
    for (const text of ['', '{', 'null', '{"v":1,"sealed":true,"data":"zz"}', good.slice(0, -20), JSON.stringify({ v: 1, sealed: false, data: '{"v":1,"salt":"","hash":"","fails":0}' })]) { fs.writeFileSync(f, text); const L = open(f); is(L.info().state, 'broken', text); is((await L.check('맞는것1')).why, 'broken'); is((await L.create('5678', '5678')).why, 'broken'); is((await L.change('맞는것1', '5678', '5678')).ok, false); }
    fs.writeFileSync(f, good); is(open(f, { unseal: () => { throw new Error('다른 계정'); } }).info().state, 'broken'); is((await open(f).check('맞는것1')).ok, true);
    const d = fresh(); fs.mkdirSync(d); is(open(d).info().state, 'broken'); is((await open(path.join(dir, '없는폴더', 'a.json')).create('1234', '1234')).why, 'save');
    const K = open(f); K.info(); fs.rmSync(f); fs.mkdirSync(f); is((await K.check('맞는것1')).why, 'save', '틀린 횟수를 못 적으면 확인하지 않는다');
    const p = fresh(), P = open(p, { seal: () => null }); await P.create('1234', '1234'); is([P.info().sealed, (await open(p).check('1234')).ok], [false, true], '안전한 저장소가 없으면 없다고 알린다');
  }
  { // 실제로 쓰는 세기: 느린지
    const f = fresh(), L = open(f, { cost: undefined }), t = performance.now(); is((await L.create('1234', '1234')).ok, true); const ms = performance.now() - t; is(ms > 80, true, '해시가 너무 빠르다 ' + ms); console.log('해시 한 번 ' + Math.round(ms) + 'ms');
  }
  { // 시크릿 창을 여는 길이 모두 비밀번호를 거치는지 (코드에서)
    const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && !f.startsWith('check-') && f !== 'secret-lock.js');
    for (const f of files) for (const m of fs.readFileSync(path.join(__dirname, f), 'utf8').matchAll(/createWindow\(\{[^)]*\bincognito\b/g)) assert.fail(f + ' 가 비밀번호 없이 시크릿 창을 연다: ' + m[0]);
    const s = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'); is((s.match(/SECRET\.open\(/g) || []).length >= 5, true);
    for (const f of ['secret-lock.js', 'secret-lock-page.js', 'secret-lock-preload.js']) is(/console\.|localStorage/.test(fs.readFileSync(path.join(__dirname, f), 'utf8')), false, f + ' 에 기록하는 곳이 없다');
  }
  fs.rmSync(dir, { recursive: true, force: true }); console.log('시크릿 비밀번호 규칙 ' + n + '개 통과');
})().catch(e => { console.error('FAIL', e); process.exit(1); });
