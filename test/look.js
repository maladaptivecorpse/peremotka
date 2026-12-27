'use strict';
// Снимки экрана комнаты без сети: node test/look.js <папка>
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path');
const out = path.resolve(process.argv.at(-1)); fs.mkdirSync(out, { recursive: true });
app.setPath('userData', path.join(out, 'data'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stub = `window.api=new Proxy({on(){},boot:async()=>({store:{name:'Влад'},steam:{ok:false},genres:[]}),save:async()=>{}},{get:(t,k)=>t[k]||(async()=>{})});`;
app.whenReady().then(async () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/ui/index.html'), 'utf8').replace('<script src="audio.js">', `<script>${stub}</script><script src="audio.js">`).replace(/(src|href)="/g, '$1="file:///' + path.join(__dirname, '../src/ui/').replace(/\\/g, '/'));
  fs.writeFileSync(path.join(out, 'x.html'), html);
  for (const [w, h] of [[1240, 800], [900, 620], [1920, 1040]]) {
    const win = new BrowserWindow({ width: w, height: h, show: false, useContentSize: true, webPreferences: { offscreen: true } }); win.removeMenu();
    await win.loadFile(path.join(out, 'x.html')); await new Promise((r) => setTimeout(r, 300));
    if (process.env.FILM) await win.webContents.executeJavaScript(`window.FILM=${JSON.stringify(JSON.parse(fs.readFileSync(process.env.FILM, "utf8")).profile.face)};0`);
    for (const n of [3, 10]) for (const phase of ['playing', 'reveal', 'lobby']) {
      const r = await win.webContents.executeJavaScript(`(async()=>{
        const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d');
        const N=['Влад','Маша','Константин Константинович','Оля','Петя','Рома','Света','Юра','Артём','Ника'],C=['#FFD23F','#FF6B57','#5FE0B0','#7CC4FF','#F59BE0','#C3F04A','#FFA64D','#B9A6FF','#4FE3E3','#F2F2E9'];
        room={code:'01AB-2CD',kind:'steam'};
        S={you:'0',host:'0',phase:'${phase}',paused:false,settings:{mode:'auto',clip:10,extra:5,picks:3,rounds:10,artistBonus:true,genres:[],artists:[],from:0,to:0,region:'any'},left:12000,
          players:N.slice(0,${n}).map((name,i)=>({id:''+i,name,color:C[i],on:true,score:900-i*70,gained:i==2?930:0,guessed:i==2,hits:1,in:true,look:[{},{frame:'neon',title:'legend'},{frame:'gold',name:'mark'}][i%3]})),
          round:{n:2,total:10,mine:false,clip:10,extra:5,played:3000},answer:'${phase}'==='reveal'?{title:'Bohemian Rhapsody',artist:'Queen',cover:'',year:1975,owner:'Маша'}:undefined};
        for(let i=0;i<${n};i+=2){g.fillStyle=C[i];g.fillRect(0,0,128,128);g.font='80px serif';g.fillText('😎',10,95);faces.set(''+i,openFace(c.toDataURL('image/webp')))}
        if(window.FILM)faces.set("2",openFace(window.FILM));view=null;stage?.leave?.();render();
        for(const i of [0,1,2])onChat({kind:'msg',text:'Кажется, я знаю эту песню, но вспомнить не могу',from:S.players[i]});
        await new Promise(r=>setTimeout(r,250));const st=document.querySelector('.stage'),pl=document.querySelector('.players');
        return {stageOver:st.scrollHeight-st.clientHeight,plOver:pl.scrollWidth-pl.clientWidth,pageOver:document.documentElement.scrollHeight-innerHeight,deck:document.querySelector('.deck')?.clientWidth}})()`);
      console.log(w + 'x' + h, n, phase, JSON.stringify(r));
      fs.writeFileSync(path.join(out, `${w}-${n}-${phase}.png`), (await win.webContents.capturePage().catch(() => sleep(400).then(() => win.webContents.capturePage()))).toPNG());
    }
    // Меню и полёт: поцелуй от первого ко второму, пощёчина обратно
    await win.webContents.executeJavaScript(`S.players=S.players.slice(0,4);S.phase='playing';S.answer=undefined;render();Act.open('1');0`);
    const snap = async (n) => fs.writeFileSync(path.join(out, w + '-fx-' + n + '.png'), (await win.webContents.capturePage()).toPNG());
    await sleep(200); await snap('menu');
    for (const [kind, from, to, times] of [['kiss', '0', '3', [500, 1000, 1650]], ['slap', '3', '0', [380, 640, 860]]]) for (const t of times) {
      await win.webContents.executeJavaScript(`Act.close();document.querySelectorAll('.fly').forEach(e=>e.remove());Act.show({kind:'${kind}',from:'${from}',to:'${to}'});0`);
      await sleep(t); await snap(kind + t); await sleep(1500);
    }
    for (const [m, t] of [[{ kind: 'hug', from: '0', to: '2' }, 1100], [{ kind: 'five', from: '1', to: '0' }, 900], [{ kind: 'tomato', from: '0', to: '3' }, 820], [{ kind: 'emote', from: '1', e: 1 }, 550]]) {
      await win.webContents.executeJavaScript(`document.querySelectorAll('.fly').forEach(e=>e.remove());S.players[3].streak=4;render();Act.show(${JSON.stringify(m)});0`);
      await sleep(t); await snap(m.kind); await sleep(1800);
    }
    await win.webContents.executeJavaScript(`S.phase='final';S.history=[];render();0`); await sleep(2300); await snap('final');
    if (w === 1240) { win.destroy(); break; }
    win.destroy();
  }
  app.exit();
}).catch((e) => { console.log('СБОЙ', e); app.exit(1); });
app.on('window-all-closed', () => {});
