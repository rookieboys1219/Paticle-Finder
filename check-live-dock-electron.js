'use strict';
/* 리노드 제어 칸의 진짜 사이트 (실제 창): electron check-live-dock-electron.js */
const fs=require('fs'),os=require('os'),path=require('path'),http=require('http'),Module=require('module');const {app}=require('electron');const D=__dirname;
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'ld-')));process.env.PATICLE_FINDER_TEST='1';const main=path.join(D,'main.js'),js=Module._extensions['.js'];
Module._extensions['.js']=(m,f)=>f===main?m._compile(fs.readFileSync(f,'utf8')+'\n;global.__F={ev:x=>eval(x)};',f):js(m,f);
const srv=http.createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<title>'+q.url+'</title><a id=a href="/two">x</a><a id=b target=_blank href="/three">y</a>');});
let bad=0,n=0;const ok=(v,m)=>{n++;if(!v){bad++;console.log('FAIL',m);}else console.log('통과',m);},wait=ms=>new Promise(r=>setTimeout(r,ms));
srv.listen(0,'0.0.0.0',()=>{const P=srv.address().port,U='http://127.0.0.1:'+P,V='http://localhost:'+P;process.env.PATICLE_STYLES_ORIGIN=U;require(main);setTimeout(async()=>{try{
 const ev=global.__F.ev,W=[...ev('wins').values()][0],c=(f,...a)=>{global.__a=a;return ev(f+'(...__a)');},L=ev('LDOCK');
 const t=c('newTab',W,U+'/apps/aiser/',true);await wait(900);const pg=x=>t.view.webContents.executeJavaScript(x),R='{x:300,y:60,width:400,height:400}',show=(id,u,r=R)=>pg(`PaticleFinderLive.show('${id}','${u}',${r})`);
 const views=()=>L.list().flatMap(d=>[...d.views]),on=()=>L.list().map(d=>d.on).join();
 ok((await show('p1',V+'/one')).ok,'붙임');await wait(500);const s=await show('p1',V+'/one');ok(s.url===V+'/one'&&s.title==='/one'&&!s.back,'주소와 제목을 알려 줌');
 const b=t.view.getBounds(),v=views()[0][1].v,vb=v.getBounds();ok(vb.x===b.x+300&&vb.y===b.y+60&&vb.width<=400,'자리가 맞음');
 await v.webContents.executeJavaScript("document.getElementById('a').click()",true);await wait(400);ok((await show('p1',V+'/one')).back,'누르면 뒤로 갈 수 있음');
 await pg("PaticleFinderLive.act('p1','back')");await wait(400);ok((await show('p1',V+'/one')).url===V+'/one','뒤로');
 const tabs=W.tabs.size;await v.webContents.executeJavaScript("document.getElementById('b').click()",true);await wait(500);ok((await show('p1',V+'/one')).url===V+'/three'&&W.tabs.size===tabs,'새 탭 링크도 같은 칸');
 ok(!(await show('p2','file:///c:/')).ok&&!(await show('p2','javascript:1')).ok&&!(await show('zz',V)).ok,'이상한 주소는 막음');
 const o=c('newTab',W,V+'/x',true);await wait(500);ok(on()==='','다른 탭으로 가면 숨김');ok((await show('p1',V+'/one')).hidden,'안 보이는 탭은 못 띄움');c('activateTab',W,t.id);await wait(200);await show('p1',V+'/one');ok(on()==='p1','돌아오면 다시 뜸');
 ok(await o.view.webContents.executeJavaScript('typeof PaticleFinderLive')==='undefined','다른 사이트에는 다리가 없음');
 for(let i=2;i<10;i++)await show('p'+i,V+'/'+i);ok(views().length<=6,'여섯 개까지만 둠');
 const e=(await show('p20','http://127.0.0.1:1/'),await wait(900),await show('p20','http://127.0.0.1:1/'));ok(e.bad&&on()==='','못 연 사이트를 알려 줌');
 await pg('PaticleFinderLive.hide(true)');ok(views().length===0,'끝내면 모두 닫힘');
 await show('p1',V+'/one');c('loadUrl',t,U+'/other');await wait(700);ok(views().length===0,'페이지를 떠나면 닫힘');
}catch(e){bad++;console.log('FAIL',e.stack);}console.log(bad?'실패 '+bad:'제어 칸 검사 통과 '+n);app.exit(bad?1:0);},3000);});
