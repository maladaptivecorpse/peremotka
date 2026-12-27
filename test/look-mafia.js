'use strict';
// Снимки мафии без сети: electron test/look-mafia.js <папка>
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path');
const out = path.resolve(process.argv.at(-1)); fs.mkdirSync(out, { recursive: true });
app.setPath('userData', path.join(out, 'data'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stub = `window.api=new Proxy({on(){},boot:async()=>({store:{name:'Влад',gameType:'mafia'},steam:{ok:false},genres:[]}),save:async()=>{}},{get:(t,k)=>t[k]||(async()=>{})});`;
const CASES = {
  roles: `S.phase='roles';S.players[2].ready=true`, nightDon: `S.phase='night';S.me.act={kill:'4'};S.kills=[['0','4'],['1','5']];S.me.checks=[{id:'3',yes:false}]`,
  nightSheriff: `S.phase='night';S.me={role:'sheriff',alive:true,checks:[{id:'1',yes:true}],act:{}};S.players.forEach(p=>delete p.role);S.players[0].role='sheriff'`,
  day: `S.phase='day'`, speech: `S.phase='day';S.speaker='3'`, vote: `S.phase='vote';S.votes=[['0','3'],['1','3'],['2','0'],['4','']]`, defense: `S.phase='defense';S.votes=[];S.among=['0','2']`,
  morning: `S.phase='morning';S.news={id:'5'};S.players[5]&&Object.assign(S.players[5],{alive:false,role:'town'})`, final: `S.phase='final';S.winner='town';S.players.forEach((p,i)=>p.role=['don','mafia','sheriff','doctor'][i]||'town');S.log=['Ночь 1: мафия стреляла в Петя, доктор лечил Маша. Погиб Петя.','День 1: Влад 4, Оля 2. Город выгнал игрока Влад.']`, lobby: `S.phase='lobby'`,
};
app.whenReady().then(async () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/ui/index.html'), 'utf8').replace('<script src="audio.js">', `<script>${stub}</script><script src="audio.js">`).replace(/(src|href)="/g, '$1="file:///' + path.join(__dirname, '../src/ui/').replace(/\\/g, '/'));
  fs.writeFileSync(path.join(out, 'x.html'), html);
  await Promise.all([[1240, 800], [900, 620], [1920, 1040]].map(async ([w, h]) => {
    const win = new BrowserWindow({ width: w, height: h, show: false, useContentSize: true, webPreferences: { offscreen: true } }); win.removeMenu();
    await win.loadFile(path.join(out, 'x.html')); await sleep(400);
    const snap = async (n) => fs.writeFileSync(path.join(out, `${w}-${n}.png`), (await win.webContents.capturePage().catch(() => sleep(400).then(() => win.webContents.capturePage()))).toPNG());
    await snap('home');
    for (const n of [6, 10]) for (const [name, js] of Object.entries(CASES)) {
      const r = await win.webContents.executeJavaScript(`(async()=>{
        const N=['Влад','Маша','Константин Константинович','Оля','Петя','Рома','Света','Юра','Артём','Ника'],C=['#FFD23F','#FF6B57','#5FE0B0','#7CC4FF','#F59BE0','#C3F04A','#FFA64D','#B9A6FF','#4FE3E3','#F2F2E9'];
        room={code:'01AB-2CD',kind:'steam'};
        S={t:'state',type:'mafia',you:'0',host:'0',game:'g',phase:'day',paused:false,day:2,left:75000,settings:{mafia:0,don:true,sheriff:true,doctor:true,talk:120,circle:false,turn:60,reveal:true,firstKill:false},me:{role:'don',alive:true,checks:[],act:{},done:false},
          players:N.slice(0,${n}).map((name,i)=>({id:''+i,name,color:C[i],on:true,score:0,gained:0,streak:0,ready:false,plays:true,alive:true,role:['don','mafia'][i],look:[{},{frame:'neon'},{frame:'gold',name:'mark'}][i%3]}))};
        ${js};view=null;stage?.leave?.();render();
        onChat({kind:'mafia',text:'давай Петю',from:S.players[1]});onChat({kind:'dead',text:'Город просыпается без игрока Рома (мирный житель).'});
        await new Promise(r=>setTimeout(r,1100));
        const st=document.querySelector('.stage'),q=e=>e.getBoundingClientRect(),c=document.querySelector('.center'),L=[...document.querySelectorAll('.seats li')].map(q),hit=(a,b)=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1;
        const room2=q(document.querySelector('.room')),chat=q(document.querySelector('.chat'));let over=0;L.forEach((a,i)=>L.slice(i+1).forEach(b=>over+=hit(a,b)));
        return {scroll:st.scrollHeight-st.clientHeight,seatsOverlap:over,centerHits:c?L.filter(a=>[...c.children].some(k=>hit(a,q(k)))).length:0,outside:L.filter(a=>a.top<-2||a.bottom>innerHeight+2||a.left<-2||a.right>chat.left+2).length}})()`);
      if ((name !== 'lobby' && name !== 'final' && r.scroll > 0) || r.seatsOverlap || r.centerHits || r.outside) console.log(`${w}x${h}`, n, name, JSON.stringify(r));
      await snap(`${n}-${name}`);
    }
    win.destroy();
  }));
  console.log('готово'); app.exit();
}).catch((e) => { console.log('СБОЙ', e); app.exit(1); });
app.on('window-all-closed', () => {});
