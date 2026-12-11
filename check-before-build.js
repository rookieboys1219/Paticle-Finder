// Paticle Finder PC 빌드 전 자동 점검
// npm run build:store 를 하면 먼저 저절로 돌아가요 (package.json 의 prebuild:store).
// 따로 돌리려면: npm run check   (창 띄워 보는 테스트 빼고 빠르게: npm run check -- --quick)
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process'), vm = require('vm');
const dir = __dirname, quick = process.argv.includes('--quick');
if (process.argv.includes('--after')) {           // 빌드가 끝난 뒤: 결과물 확인하고 이번 버전을 기록
  const v = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
  const d = path.join(dir, 'dist'), f = fs.existsSync(d) && fs.readdirSync(d).find(x => x.endsWith('.appx') && x.includes(v));
  if (!f) { console.log('[실패] dist 에 ' + v + ' .appx 가 없어요'); process.exit(1); }
  const mb = fs.statSync(path.join(d, f)).size / 1048576;
  console.log((mb < 50 ? '[주의] ' : '[통과] ') + f + ' ' + mb.toFixed(0) + 'MB' + (mb < 50 ? ' (평소보다 너무 작아요. 번역·받아쓰기 폴더가 빠졌는지 보세요)' : ''));
  fs.writeFileSync(path.join(dir, '.last-built-version'), v);
  process.exit(0);
}
let fail = 0, warn = 0;
const ok = m => console.log('  [통과] ' + m);
const bad = m => { fail++; console.log('  [실패] ' + m); };
const wn = m => { warn++; console.log('  [주의] ' + m); };
const rd = f => fs.readFileSync(path.join(dir, f), 'utf8');
const ex = f => fs.existsSync(path.join(dir, f));
const pkg = JSON.parse(rd('package.json'));
const SELF = /^(check-before-build|check-smoke)\.js$/;
const jsFiles = fs.readdirSync(dir).filter(f => f.endsWith('.js') && !SELF.test(f));
const htmlFiles = fs.readdirSync(dir).filter(f => f.endsWith('.html'));

console.log('Paticle Finder ' + pkg.version + ' 빌드 전 점검\n');

console.log('1. 스크립트 문법');
for (const f of jsFiles) {
  const r = cp.spawnSync(process.execPath, ['--check', path.join(dir, f)], { encoding: 'utf8' });
  r.status === 0 ? ok(f) : bad(f + '\n' + (r.stderr || '').split('\n').slice(0, 5).map(l => '      ' + l).join('\n'));
}
for (const f of htmlFiles) {
  let n = 0, good = 0;
  for (const m of rd(f).matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/type=["'](?!text\/javascript)/i.test(m[1])) continue;
    n++;
    try { new vm.Script(m[2], { filename: f }); good++; } catch (e) { bad(f + ' 안의 스크립트 ' + n + ': ' + e.message); }
  }
  if (n === good) ok(f + (n ? ' (스크립트 ' + n + '개)' : ''));
}

console.log('2. 연결된 파일');
{
  const miss = [];
  for (const f of htmlFiles) for (const m of rd(f).matchAll(/(?:src|href)=["']([^"':?#]+\.(?:js|css|png|jpg|svg|ico|html))["']/g))
    if (!/^(https?:)?\/\//.test(m[1]) && !ex(m[1].replace(/^\.?\//, ''))) miss.push(f + ' → ' + m[1]);
  for (const f of jsFiles) {
    const s = rd(f);
    for (const m of s.matchAll(/path\.join\(__dirname,\s*'([^']+\.(?:js|html|css|png|ico|jpg))'\)/g)) if (!ex(m[1])) miss.push(f + ' → ' + m[1]);
    for (const m of s.matchAll(/require\('(\.\/[^']+)'\)/g)) if (!ex(m[1].slice(2)) && !ex(m[1].slice(2) + '.js')) miss.push(f + ' → ' + m[1]);
  }
  miss.length ? miss.forEach(m => bad('없는 파일: ' + m)) : ok('html, js 가 부르는 파일이 모두 있어요');
}

console.log('3. 라이브러리');
{
  const builtin = new Set(require('module').builtinModules.concat(['electron']));
  const deps = pkg.dependencies || {}, dev = pkg.devDependencies || {};
  const used = new Set();
  for (const f of jsFiles) for (const m of rd(f).matchAll(/require\('([^'.][^']*)'\)/g)) {
    const name = m[1].startsWith('@') ? m[1].split('/').slice(0, 2).join('/') : m[1].split('/')[0];
    if (!builtin.has(name) && !builtin.has(name.replace(/^node:/, ''))) used.add(name);
  }
  for (const n of used) {
    if (dev[n] && !deps[n]) bad(n + ' 이 devDependencies 에만 있어요. 빌드된 앱에는 안 들어가서 켜자마자 오류가 나요');
    else if (!deps[n]) bad(n + ' 을 쓰는데 package.json dependencies 에 없어요');
    else if (!ex(path.join('node_modules', n))) bad(n + ' 이 설치 안 됐어요 (npm install)');
    else ok(n);
  }
}

console.log('4. 빌드에 꼭 필요한 것');
for (const r of (pkg.build && pkg.build.extraResources) || []) ex(r.from) ? ok(r.from + ' 폴더') : bad(r.from + ' 폴더가 없어요. "빌드 방법.txt" 1번을 보세요 (없으면 번역·받아쓰기가 안 돼요)');
ex(pkg.build.win.icon) ? ok('아이콘 ' + pkg.build.win.icon) : bad('아이콘 ' + pkg.build.win.icon + ' 없음');
{
  const files = (pkg.build && pkg.build.files) || [];
  const glob = files.some(f => /\*\*/.test(f));
  (!glob && !files.some(f => /^check-/.test(f))) || files.some(f => /check-\*/.test(f)) ? ok('점검 파일은 앱에 안 들어가요') : wn('build.files 에 "!check-*" 가 없어서 점검 파일이 앱에 같이 들어가요');
  // build.files 가 이름을 하나씩 적는 방식이면, require 하는 파일이 목록에 빠졌는지 본다 (빠지면 설치한 앱이 켜지지 않는다)
  if (!glob) for (const f of jsFiles) if (!files.includes(f) && jsFiles.some(j => rd(j).includes("require('./" + f + "')"))) bad(f + ' 를 require 하는데 build.files 에 없어서 빌드된 앱에서 빠져요');
}

console.log('5. 버전');
{
  const last = ex('.last-built-version') ? rd('.last-built-version').trim() : '';
  if (last && last === pkg.version) wn('package.json 버전이 지난 빌드와 같아요 (' + pkg.version + '). Store 는 같은 버전을 다시 받지 않아요');
  else ok(pkg.version + (last ? ' (지난 빌드 ' + last + ')' : ''));
  const note = fs.readdirSync(dir).find(f => f.startsWith(pkg.version + ' ') && f.endsWith('.txt'));
  note ? ok('변경 내용: ' + note) : wn('"' + pkg.version + ' 변경 내용.txt" 가 없어요');
}

function smoke() {
  console.log('6. 실제로 켜 보기 (12초쯤 걸려요)');
  let electronPath;
  try { electronPath = require(path.join(dir, 'node_modules', 'electron')); } catch (e) { wn('electron 이 설치 안 돼서 건너뜀 (npm install)'); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'finder-smoke-'));
  const args = [path.join(dir, 'check-smoke.js')]; if (process.getuid && process.getuid() === 0) args.push('--no-sandbox');
  const r = cp.spawnSync(electronPath, args, {
    cwd: dir, encoding: 'utf8', timeout: 60000,
    env: Object.assign({}, process.env, { FINDER_SMOKE_DIR: tmp, ELECTRON_ENABLE_LOGGING: '' })
  });
  const out = (r.stdout || '') + (r.stderr || '');
  const m = out.match(/SMOKE_RESULT (\{.*\})/);
  if (!m) { bad('앱이 결과를 못 내고 끝났어요' + (r.error ? ' (' + r.error.message + ')' : '') + '\n' + out.split('\n').slice(-8).map(l => '      ' + l).join('\n')); return; }
  const res = JSON.parse(m[1]);
  res.loaded.includes('ui.html') ? ok('주 화면(ui.html)이 떴어요') : bad('주 화면(ui.html)이 안 떴어요');
  res.windows > 0 ? ok('창 ' + res.windows + '개') : bad('창이 하나도 안 열렸어요');
  res.crashed.length ? res.crashed.forEach(c => bad('화면이 죽었어요: ' + c)) : ok('죽은 화면 없음');
  res.preloadErrors.length ? res.preloadErrors.forEach(c => bad('preload 오류: ' + c)) : ok('preload 오류 없음');
  res.failedLoads.length ? res.failedLoads.forEach(c => bad('불러오기 실패: ' + c)) : ok('앱 안 화면 불러오기 모두 성공');
  const errs = res.consoleErrors.filter(e => !/net::|Failed to load resource|ERR_INTERNET|ERR_NAME|Autofill/i.test(e));
  errs.length ? errs.slice(0, 5).forEach(c => bad('화면 오류: ' + c)) : ok('앱 화면 스크립트 오류 없음');
  const log = res.errorLog.trim();
  log ? bad('메인 프로세스 오류 (finder-errors.log):\n' + log.split('\n').slice(0, 8).map(l => '      ' + l).join('\n')) : ok('메인 프로세스 오류 없음');
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
}
if (!quick) smoke();

console.log('\n' + (fail ? '실패 ' + fail + '건. 빌드를 멈췄어요. 위 [실패] 를 고친 뒤 다시 하세요.' : '빌드해도 좋아요.' + (warn ? ' (주의 ' + warn + '건 확인)' : '')));
process.exit(fail ? 1 : 0);
