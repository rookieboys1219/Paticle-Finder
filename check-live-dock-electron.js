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
 // 카드 안의 작은 화면
 const peek=(id,u,r='{x:300,y:60,width:320,height:172,full:172}')=>pg(`PaticleFinderLive.peek('${id}','${u}',${r})`),last=()=>views().slice(-1)[0][1].v.webContents;
 await peek('p30',V+'/peek');await wait(700);await peek('p30',V+'/peek');const pw=last();ok(await pw.executeJavaScript('innerWidth')===1280&&on()==='p30','작은 화면은 PC 폭 그대로 줄여 보임');ok(pw.isAudioMuted(),'작은 화면은 소리가 안 남');
 await pw.executeJavaScript('window.k=0;onclick=()=>{k++};0');const pane=L.list()[0].pane.webContents;for(const type of ['mouseDown','mouseUp'])pane.sendInputEvent({type,x:40,y:40,button:'left',clickCount:1});await wait(200);
 const tp=await peek('p30',V+'/peek');ok(tp.tap&&W.win.contentView.children.indexOf(L.list()[0].pane)===W.win.contentView.children.indexOf(views().slice(-1)[0][1].v)+1&&await pw.executeJavaScript('k')===0&&!(await peek('p30',V+'/peek')).tap,'눌러도 사이트는 안 눌리고 한 번만 알려 줌');
 ok(await pg(`PaticleFinderLive.open('p30','${V}/next')`)&&!(await pg("PaticleFinderLive.open('p30','file:///c:/')"))&&!(await pg(`PaticleFinderLive.open('p99','${V}/')`)),'같은 화면에서 다음 주소로 감');await wait(700);
 const nx=await peek('p30',V+'/peek');ok(nx.url===V+'/next'&&nx.back&&await pw.executeJavaScript('innerWidth')===1280,'옮겨 가도 뒤로 갈 수 있고 크기가 그대로');
 await peek('p30',V+'/peek','{x:300,y:60,width:320,height:130,full:172}');await wait(200);ok(await pw.executeJavaScript('innerHeight')===688,'아래가 가려져도 크기는 그대로');
 await pg("document.body.style.height='4000px'");await wait(600);pane.sendInputEvent({type:'mouseWheel',x:40,y:40,deltaX:0,deltaY:-200,canScroll:true});await wait(500);ok(await pg('scrollY')>0,'작은 화면 위에서 굴려도 대화가 움직임');await pg('scrollTo(0,0)');
 await show('p30',V+'/peek');await wait(300);ok(await pw.executeJavaScript('innerWidth')===400&&!pw.isAudioMuted()&&!W.win.contentView.children.includes(L.list()[0].pane),'크게 열면 원래 크기와 소리로 돌아옴');
 await pg('PaticleFinderLive.hide(true)');ok(views().length===0,'끝내면 모두 닫힘');
 await show('p1',V+'/one');c('loadUrl',t,U+'/other');await wait(700);ok(views().length===0,'페이지를 떠나면 닫힘');
}catch(e){bad++;console.log('FAIL',e.stack);}console.log(bad?'실패 '+bad:'제어 칸 검사 통과 '+n);app.exit(bad?1:0);},3000);});
