'use strict';
// Два экземпляра игры по локальной сети, управление через отладочный порт: node test/e2e.js <папка для скриншотов> <custom|auto|yt|sc|profile|mafia|duel|ready|juke|mixed|steam> [exe]
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), WebSocket = require('ws');
const out = path.resolve(process.argv[2] || 'shots'); fs.mkdirSync(out, { recursive: true });
const part = process.argv[3] || 'custom', base = { custom: 9333, auto: 9343, yt: 9353, sc: 9373, profile: 9383, mafia: 9403, ready: 9443, juke: 9463, mixed: 9483, duel: 9423, steam: 9363 }[part];
const exe = process.argv[4] || require('electron'), args = process.argv[4] ? [] : [path.join(__dirname, '..')];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [], T0 = Date.now();
const log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1), ...a);

async function launch(name, port, bin = exe) {
  const data = path.join(out, 'data-' + part + name); fs.rmSync(data, { recursive: true, force: true }); fs.mkdirSync(data);
  const p = spawn(bin, [...(bin === exe ? args : []), '--remote-debugging-port=' + port, '--mute-audio'], { env: { ...process.env, PEREMOTKA_DATA: data, ...(part === 'steam' ? {} : { PEREMOTKA_NOSTEAM: '1' }), PEREMOTKA_PORT: String(base + 18000) } });
  p.stderr.on('data', (d) => /Uncaught|TypeError|UnhandledPromise|ReferenceError/.test(d) && log(name, 'STDERR', String(d).slice(0, 400)));
  procs.push(p);
  let t;
  for (let i = 0; i < 80 && !t; i++) { await sleep(150); t = (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => [])).find((x) => x.type === 'page' && x.url.startsWith('http')); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => ws.on('open', r));
  let id = 0; const wait = new Map();
  ws.on('message', (d) => { const m = JSON.parse(d); if (m.id) wait.get(m.id)?.(m); else if (m.method === 'Runtime.exceptionThrown') { log(name, 'EXCEPTION', m.params.exceptionDetails.exception?.description?.slice(0, 400)); process.exitCode = 1; } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') log(name, 'LOG', m.params.entry.text.slice(0, 200)); });
  const cdp = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await cdp('Runtime.enable'); await cdp('Log.enable');
  const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: `(async()=>{${x}})()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(name + ': ' + r.result.exceptionDetails.exception.description); return r.result.result.value; };
  const until = async (x, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await ev(`return ${x}`).catch(() => 0); if (v) return v; await sleep(100); } throw new Error(`${name}: не дождались ${x}`); };
  const shot = async (n) => { const r = await Promise.race([cdp('Page.captureScreenshot', { format: 'png' }), sleep(1500)]); if (!r) return log(name, 'снимок не готов:', n); fs.writeFileSync(path.join(out, n + '.png'), Buffer.from(r.result.data, 'base64')); };
  const click = (text) => ev(`const b=[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&b.textContent.trim().startsWith(${JSON.stringify(text)}))[0]; if(!b) throw new Error('нет кнопки '+${JSON.stringify(text)}); if(b.disabled) throw new Error('кнопка неактивна '+${JSON.stringify(text)}); b.click()`);
  const type = (ph, v, submit) => ev(`const i=[...document.querySelectorAll('input')].find(i=>i.offsetParent&&i.placeholder.startsWith(${JSON.stringify(ph)})); if(!i) throw new Error('нет поля '+${JSON.stringify(ph)}); i.value=${JSON.stringify(v)}; i.dispatchEvent(new Event('input',{bubbles:true})); ${submit ? 'i.form.requestSubmit()' : ''}`);
  await until('typeof boot==="object"&&!!document.querySelector(".home")');
  return { name, cdp, ev, until, shot, click, type };
}
// Пауза на 3 с посреди отрывка: часы и звук стоят у обоих, потом идут дальше
async function pauseCheck(A, B, r, tag) {
  const st = (p) => p.ev(`return {left:S.left,clock:document.querySelector('.clock').textContent,off:document.querySelector('.guess input').disabled,t:Sound.time(${r - 1}),dance:[...document.querySelectorAll('.players .ava')].filter(a=>getComputedStyle(a).animationName!=='none').length}`);
  await A.click('Пауза'); await Promise.all([A, B].map((p) => p.until('S.paused'))); await sleep(700);
  const a = await Promise.all([A, B].map(st)); await A.shot(tag + '-pause'); await sleep(2300);
  const b = await Promise.all([A, B].map(st));
  await A.click('Продолжить'); await Promise.all([A, B].map((p) => p.until('!S.paused'))); await sleep(1200);
  const c = await Promise.all([A, B].map(st));
  const ok = [0, 1].every((i) => b[i].clock === 'Пауза' && b[i].off && b[i].dance === 0 && c[i].dance === 2 && Math.abs(b[i].t - a[i].t) < 0.3 && c[i].t > b[i].t + 0.4 && /^\d+$/.test(c[i].clock)) && await A.ev(`return S.phase`) === 'playing';
  log('пауза', ok ? 'ок' : 'СБОЙ', JSON.stringify([a, b, c])); if (!ok) process.exitCode = 1;
}
const pickYes = async (p) => { await p.until(`document.querySelector('dialog[open] .btn.main')&&!document.querySelector('dialog[open] .btn.main').disabled`, 20000).catch(async (e) => { log(p.name, 'окно:', await p.ev(`return document.querySelector('#dlg').innerText.replace(/\\s+/g,' ')+' | '+document.querySelector('#toast').textContent+' | '+document.querySelector('#dlg').open`)); throw e; }); };

async function yt() {
  const A = await launch('A', base);
  // Обычная песня из поиска: открывается целиком, момент из середины доходит до раунда; без YouTube игрок слышит фрагмент
  const w = await A.ev(`const L=await Promise.all(['queen bohemian rhapsody','сплин выхода нет','adele hello','miyagi andy panda kosandra'].map(async q=>(await api.search(q))[0]));return Promise.all(L.map(async t=>{const f=await api.full(t);const b=document.createElement('div');b.style.cssText='position:fixed;left:0;top:0;width:320px;height:200px';document.body.append(b);let n=0;for(const v of f){n++;try{const p=await Sound.framePlayer('yt',b,v.ytId,45,8000);const d=p.getDuration();p.destroy();b.remove();return [t.title,f.length,'с попытки '+n,Math.round(d)]}catch{b.replaceChildren()}}b.remove();return [t.title,f.length,'НЕТ']}))`);
  log('полные версии', JSON.stringify(w)); if (w.filter((x) => x[2] !== 'НЕТ').length < 3) process.exitCode = 1;
  const alt = await A.ev(`const t=(await api.search('queen bohemian rhapsody'))[0];const a=await api.audio({...t,audio:'yt',ytId:'AAAAAAAAAAA',start:120});const b=document.createElement('div');document.body.append(b);await Sound.load(0,a,b);return [a.type,a.start,!!a.alt,Sound.isYt(0)]`);
  log('запасной звук', JSON.stringify(alt)); if (JSON.stringify(alt) !== '["yt",120,true,false]') process.exitCode = 1;
  for (const id of process.env.YT_IDS?.split(',') || ['kXYiU_JCYtU', 'jNQXAC9IVRw', 'dQw4w9WgXcQ', 'M7lc1UVf-VE']) {
    log(id, await A.ev(`const b=document.createElement('div');b.style.cssText='position:fixed;left:0;top:0;width:320px;height:200px';document.body.append(b);const t=performance.now();try{const p=await Sound.ytPlayer(b,'${id}',10);const r=Math.round(performance.now()-t);Sound.playYt(p,12,2);await new Promise(r=>setTimeout(r,1500));const s=p.getCurrentTime();await new Promise(r=>setTimeout(r,1500));const o='готов за '+r+' мс, позиция '+s.toFixed(1)+' → '+p.getCurrentTime().toFixed(1)+' состояние '+p.getPlayerState();p.destroy();b.remove();return o}catch(e){return 'ОШИБКА '+e.message+' '+(e.stack||'').slice(0,700)}`));
  }
  await A.shot('yt');
}
async function sc() {
  const A = await launch('A', base);
  for (const id of process.env.SC_IDS?.split(',') || ['293', '290']) {
    const r = await A.ev(`const b=document.createElement('div');b.style.cssText='position:fixed;left:0;top:0;width:320px;height:200px';document.body.append(b);const t=performance.now();try{const p=await Sound.framePlayer('sc',b,'${id}',45);const r=Math.round(performance.now()-t);await new Promise(r=>setTimeout(r,1200));const q=p.getCurrentTime();Sound.playYt(p,60,2);await new Promise(r=>setTimeout(r,1600));const s=p.getCurrentTime();await new Promise(r=>setTimeout(r,1500));const e=p.getCurrentTime();await new Promise(r=>setTimeout(r,700));return {r,q,s,e,z:p.getCurrentTime(),len:p.getDuration()}}catch(e){return {err:e.message}}finally{b.remove()}`);
    log(id, JSON.stringify(r));
    if (r.err || !(r.s > 60 && r.s < 62) || r.z > 62.8) process.exitCode = 1;
  }
  // Полная цепочка: ссылка → редактор → раунд
  const B = await launch('B', base + 1);
  for (const p of [A, B]) await p.click('Играть без Steam');
  await A.type('Как тебя', 'А'); await B.type('Как тебя', 'Б'); await A.click('Создать'); await A.until('stageKey==="lobby"');
  await B.type('IP', '127.0.0.1', true); await A.until('S.players.length===2');
  await A.ev(`[...document.querySelectorAll('.field')].find(f=>f.textContent.startsWith('Песен')).querySelectorAll('button')[0].click()`); await B.until('S.settings.picks===1');
  await A.click('Начать игру'); await Promise.all([A.until('stageKey==="picking"'), B.until('stageKey==="picking"')]);
  await A.click('По ссылке'); await A.type('Ссылка', 'https://soundcloud.com/forss/flickermood', true); await pickYes(A);
  if (await A.ev(`return [...document.querySelectorAll('dialog button')].some(b=>b.offsetParent&&b.textContent==='Вся песня')`)) { await A.click('Вся песня'); await sleep(300); await pickYes(A); }
  await A.shot('sc-edit'); await A.click('Загадать'); await A.until('myPicks.length===1'); log('SoundCloud:', JSON.stringify(await A.ev('return myPicks[0]'))); await A.click('Готово');
  await B.click('По ссылке'); await B.type('Ссылка', 'https://music.yandex.ru/users/yamusic-top/playlists/1076', true); await B.until(`document.querySelectorAll('.list .item').length>20`, 20000); await sleep(1500); log('обложек Яндекса загружено:', await B.ev(`return [...document.querySelectorAll('.list img')].filter(i=>i.naturalWidth).length`)); await B.shot('sc-yandex');
  await B.click('Добрать'); await B.until('myPicks.length===1', 20000); await B.click('Готово');
  for (let r = 1; r <= 2; r++) {
    await Promise.all([A, B].map((p) => p.until(`S.phase==='playing'&&S.round.n===${r}`, 25000)));
    const own = await A.ev('return S.round.mine') ? A : B, g = own === A ? B : A, ans = await own.ev('return S.answer');
    log(`раунд ${r}: ${ans.artist} – ${ans.title}; плеер: ${await g.ev(`return Sound.isYt(${r - 1})`)}`);
    await sleep(1300); await pauseCheck(A, B, r, 'sc' + r); await g.shot('sc-round' + r); log('плеер прикрыт:', await g.ev(`return getComputedStyle($('#yt'),'::after').display!=='none'`)); await g.type('Название песни', ans.title, true);
    await Promise.all([A, B].map((p) => p.until(`S.phase==='reveal'`, 14000))); await sleep(900); await g.shot('sc-reveal' + r); await A.click('Дальше');
  }
  await A.until(`S.phase==='final'`);
}
async function steam() {
  const A = await launch('A', base);
  log('Steam подключён:', await A.ev('return boot.steam.ok'));
  await A.type('Как тебя', 'Тест'); await A.click('Создать'); await A.until('stageKey==="lobby"', 20000);
  log('код комнаты корректен:', await A.ev('return /^[0-9A-Z]{4}-[0-9A-Z]{3}$/.test(room.code)'));
  await A.click('Загадывает игра'); await sleep(150); await A.click('Поп'); await A.click('Начать игру');
  await A.until(`S.phase==='playing'`, 40000); log('раунд идёт'); await sleep(500);
  await A.click('Пропустить'); await A.until(`S.phase==='reveal'`); log('ответ:', JSON.stringify(await A.ev('return [S.answer.artist,S.answer.title]')));
  await A.click('Выйти'); await A.until(`!!document.querySelector('.home')`);
}
async function room() {
  const [A, B] = await Promise.all([launch('A', base), launch('B', base + 1)]);
  await A.shot('01-home');
  for (const p of [A, B]) await p.click('Играть без Steam');
  await A.type('Как тебя', 'Влад'); await B.type('Как тебя', 'Маша');
  await A.click('Создать'); await A.until('stageKey==="lobby"');
  await B.type('IP', '127.0.0.1', true); await B.until('stageKey==="lobby"'); await A.until('S.players.length===2');
  log('оба в комнате; цвета кружков:', await A.ev(`return [...document.querySelectorAll('.players .ava')].map(x=>getComputedStyle(x).backgroundColor).join(' ')`)); await A.shot('02-lobby');
  return [A, B];
}
async function prof() {
  const check = (what, ok, x) => { log(ok ? 'ок:' : 'СБОЙ:', what, x === undefined ? '' : JSON.stringify(x)); if (!ok) process.exitCode = 1; };
  const [A, B] = await room();
  const face = (p, col) => p.ev(`const c=document.createElement('canvas');c.width=900;c.height=600;const g=c.getContext('2d');const r=g.createLinearGradient(0,0,900,600);r.addColorStop(0,'${col}');r.addColorStop(1,'#123');g.fillStyle=r;g.fillRect(0,0,900,600);g.font='300px serif';g.fillStyle='#fff';g.fillText('😎',280,410);const b=await new Promise(r=>c.toBlob(r,'image/png'));const i=document.querySelector('#me input[type=file]');const d=new DataTransfer();d.items.add(new File([b],'a.png',{type:'image/png'}));i.files=d.files;i.dispatchEvent(new Event('change'))`);
  for (const [p, col] of [[A, '#f64'], [B, '#48f']]) { await p.click('Профиль и магазин'); await face(p, col); await p.until(`!!document.querySelector('#me canvas')`); if (p === A) await p.shot('p1-crop'); await p.click('Поставить'); await p.click('Закрыть'); }
  await Promise.all([A, B].map((p) => p.until(`[...document.querySelectorAll('.players .ava img')].filter(i=>i.naturalWidth===128).length===2`)));
  check('аватарки видны обоим', true, await A.ev('return profile.face.length'));
  // Гифка у А, H.264-видео с началом не с нуля у Б; файлы делает ffmpeg
  const { execFileSync } = require('child_process'), src = 'testsrc2=size=640x360:rate=25:duration=10';
  const gif = path.join(out, 'a.gif'), mp4 = path.join(out, 'a.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=300x300:rate=15:duration=2', gif]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', src, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mp4]);
  await Promise.all([[A, gif, 'image/gif', 0], [B, mp4, 'video/mp4', 5]].map(async ([p, file, type, from]) => {
    await p.click('Профиль и магазин');
    await p.ev(`const b=Uint8Array.from(atob('${fs.readFileSync(file).toString('base64')}'),c=>c.charCodeAt(0));const i=document.querySelector('#me input[type=file]');const d=new DataTransfer();d.items.add(new File([b],'x',{type:'${type}'}));i.files=d.files;i.dispatchEvent(new Event('change'))`);
    await p.until(`!!document.querySelector('#me canvas')`, 8000); await sleep(500);
    if (from) await p.ev(`const r=[...document.querySelectorAll('#me input[type=range]')].at(-1);r.value=${from}`);
    await sleep(300); await p.shot('p1-film-' + p.name);
    const t = Date.now(); await p.click('Поставить'); await p.until(`profile.face[0]==='a'`, 25000);
    log('живая аватарка', p.name, 'за', Date.now() - t, 'мс,', await p.ev('return profile.face.length+" символов, "+profile.face.slice(0,12)')); await p.shot('p1-prof-' + p.name); await p.click('Закрыть');
  }));
  const films = `[...document.querySelectorAll('.players .film')]`;
  await Promise.all([A, B].map((p) => p.until(films + '.length===2')));
  for (const p of [A, B]) {
    const pos = `return ${films}.map(f=>getComputedStyle(f).backgroundPosition)`, one = await p.ev(pos); await sleep(230); const two = await p.ev(pos);
    check('аватарки движутся у ' + p.name, one.every((v, i) => v !== two[i]), [one, two]);
  }
  await A.shot('p1-films');
  // Нажатие настоящей мышью на друга внизу экрана
  const peek = async (p, tag, want) => {
    const at = await p.ev(`const l=[...document.querySelectorAll('.players li')].find(l=>l.dataset.id!==S.you).getBoundingClientRect();return [l.x+l.width/2,l.y+l.height/2]`);
    const tap = async (n) => { for (const type of ['mousePressed', 'mouseReleased']) await p.cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: n }); };
    await tap(1); await sleep(600); check('один клик: меню, а не профиль', await p.ev(`return !document.querySelector('#me').open&&document.querySelectorAll('.react button').length===5`)); await p.shot('p8-menu-' + tag);
    const other = p === A ? B : A;
    const fly = async (name, n) => { await Promise.all([p, other].map((q) => q.until(`document.querySelectorAll('.fly').length>=${n}`, 1500))); check(name + ' видят оба', true); };
    const slapOff = () => p.ev(`return document.querySelector('.react [data-kind=slap]').disabled`);
    check('без поцелуя пощёчина недоступна', await slapOff());
    await p.click('Поцелуй'); await fly('поцелуй', 7);
    await Promise.all([p, other].map((q) => q.until(`!!document.querySelector('.players .blush')`, 2500))); check('аватарка краснеет', true);
    await sleep(1150); check('и бледнеет обратно', await p.ev(`return !document.querySelector('.players .blush')`));
    await other.ev(`send({t:'react',kind:'kiss',to:${JSON.stringify(await p.ev('return S.you'))}})`); await p.until('S.players.some(x=>x.kissed)');
    await p.ev(`window.slaps=[];const o=window.slapO||=Sound.slap;Sound.slap=async()=>{const d=await o();slaps.push(d);return d}`);
    await tap(1); check('после поцелуя доступна', !(await slapOff())); await p.click('Пощёчина'); await p.until(`document.querySelectorAll('.fly svg [fill="#FFC79A"]').length>0`, 1500);
    await p.until('slaps.length===1&&slaps[0]>0.05', 3000); check('звук пощёчины сыграл', true, await p.ev('return slaps'));
    await sleep(600); await tap(1); check('вторая без нового поцелуя недоступна', await slapOff()); await sleep(600);
    await tap(1); await p.ev('renderPlayers()'); await tap(2);
    await p.until(`document.querySelector('#me[open] [data-player] .nums')`, 4000);
    const t = await p.ev(`return document.querySelector('#me').innerText.replace(/\\s+/g,' ')`);
    check('профиль друга, ' + tag, want.test(t), t.slice(0, 110)); await p.shot('p7-' + tag); await p.click('Закрыть');
  };
  await peek(A, 'лобби', /^Маша.*Игр с друзьями 0/);
  // Новые жесты: каждый должен появиться у обоих
  const both = (x, ms = 2500) => Promise.all([A, B].map((p) => p.until(x, ms))).then(() => true, () => false);
  const ids = [await A.ev('return S.you'), await B.ev('return S.you')], calm = () => both(`document.querySelectorAll('.fly').length===0`, 7000);
  await calm(); await A.click('Поцеловать всех'); check('поцелуй всем', await both(`document.querySelectorAll('.fly').length>=4`) && await B.until('S.players[0].kissed'));
  await calm(); await A.click('Волна'); check('волна', await both(`[...document.querySelectorAll('.players .ava')].some(a=>a.getAnimations().some(x=>!x.animationName))`));
  await sleep(1500); await B.ev(`document.querySelectorAll('.emotes button')[1].click()`); check('реакция', await both(`document.querySelectorAll('.fly.emo').length===4`));
  for (const kind of ['hug', 'tomato']) { await calm(); await A.ev(`send({t:'react',kind:'${kind}',to:'${ids[1]}'})`); check(kind, await both(kind === 'hug' ? `!!document.querySelector('.fly .ava')` : 'Party.count()>10')); }
  await calm(); await A.ev(`send({t:'react',kind:'five',to:'${ids[1]}'})`); await both(`!!document.querySelector('.fly.offer')`); check('отбить может только тот, кому протянули', await A.ev(`return !document.querySelector('.offer button')`));
  await sleep(800); await B.click('Отбей'); check('дай пять', await both(`!document.querySelector('.offer')&&Party.count()>10`));
  // Системная настройка «без анимации» игру больше не останавливает, свой переключатель работает
  await calm(); await B.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const spin = () => B.ev(`document.querySelector('.players').classList.add('dance');return [matchMedia('(prefers-reduced-motion:reduce)').matches,getComputedStyle(document.querySelector('.players .ava')).animationName]`);
  const on = await spin(); await B.ev(`document.querySelector('.check input').click()`); const off = await spin(); await B.ev(`document.querySelector('.check input').click()`);
  check('анимации при выключенных эффектах Windows', on[0] && on[1] !== 'none' && off[1] === 'none', [on, off]);
  const play = async (hint) => {
    await A.ev(`send({t:'settings',settings:{picks:1,mode:'custom'}})`); await B.until('S.settings.picks===1'); await A.ev(`send({t:'start'})`);
    await Promise.all([[A, 'queen bohemian rhapsody'], [B, 'adele hello']].map(async ([p, q]) => { await p.until('stageKey==="picking"'); await p.type('Название или', q); await p.until(`document.querySelectorAll('.list .item').length>1`); await p.ev(`document.querySelector('.list .item').click()`); await pickYes(p); await p.click('Загадать'); await p.until('myPicks.length===1'); await p.click('Готово'); }));
    for (let r = 1; r <= 2; r++) {
      await Promise.all([A, B].map((p) => p.until(`S.phase==='playing'&&S.round.n===${r}`, 25000)));
      const own = await A.ev('return S.round.mine') ? A : B, g = own === A ? B : A, ans = await own.ev('return S.answer');
      if (hint && g === A) await peek(A, 'раунд', /^Маша Легенда караоке.*0 1 место 1 2 место.*Игр с друзьями 1/);
      if (hint && g === B) check('подсказок нет', !await B.ev(`return [...document.querySelectorAll('button')].some(b=>/^(Первая буква|Ещё раз) ×/.test(b.textContent))`));
      await g.type('Название песни', g === A ? ans.title : ans.artist, true); await sleep(400);
      await A.until(`S.phase==='reveal'||(document.querySelector('.stage .link:not([hidden])')?.click(),0)`); await sleep(500); await A.click('Дальше');
    }
    await Promise.all([A, B].map((p) => p.until(`S.phase==='final'`))); await sleep(200);
  };
  await play(false); await A.shot('p2-final');
  const pr = (p) => p.ev('return [profile.coins,profile.wins,profile.second,profile.hits,profile.rounds,profile.artists,profile.mine,profile.mineGot]');
  check('монеты за 1 и 2 место', JSON.stringify([await pr(A), await pr(B)]) === '[[100,1,0,1,1,0,1,0],[60,0,1,0,1,1,1,1]]', [await pr(A), await pr(B)]);
  await A.click('В магазин'); await A.ev(`[...document.querySelectorAll('.good')].find(g=>g.textContent.startsWith('Неон')).querySelector('button').click()`);
  await B.until(`!!document.querySelector('.players .f-neon')`); check('рамку видит друг, осталось монет', await A.ev('return profile.coins===20'));
  await B.ev(`profile.coins=2000;for(const [k,i] of [['frame','rainbow'],['name','mark'],['title','legend'],['tape','gold']])Stats.buy(profile,k,i);lookChanged();openProfile('shop')`); check('в магазине нет подсказок', !await B.ev(`return document.querySelector('#dlg,dialog[open]').innerText.includes('Подсказ')`)); await sleep(300); await B.shot('p3-shop');
  await B.ev(`document.querySelector('.body2').scrollTop=9999`); await sleep(200); await B.shot('p3-shop2'); await B.click('Статистика'); await sleep(100); await B.shot('p3-stats'); await B.click('Закрыть');
  await play(true); await B.shot('p5-final');
  await sleep(200); const f = JSON.parse(fs.readFileSync(path.join(out, 'data-profileB', 'store.json'))).profile; check('профиль сохранён на диск', f.games === 2 && f.look.tape === 'gold' && /^a6x4000;/.test(f.face));
  await B.click('Выйти'); await B.until(`!!document.querySelector('.home')`); await sleep(200); await B.shot('p6-home');
}
async function custom() {
  const [A, B] = await room();
  await A.click('5 с'); await A.ev(`[...document.querySelectorAll('.field')].find(f=>f.textContent.startsWith('Песен')).querySelectorAll('button')[1].click()`);
  await B.until('S.settings.picks===2&&S.settings.clip===5');
  await A.click('Начать игру'); await Promise.all([A.until('stageKey==="picking"'), B.until('stageKey==="picking"')]);

  // A: поиск + ссылка YouTube с воспроизведением самого видео
  const sideA = (async () => {
    await A.type('Название или', 'сплин выхода нет'); await A.until(`document.querySelectorAll('.list .item').length>1`); await A.shot('03-search');
    await A.ev(`document.querySelector('.list .item').click()`); await pickYes(A); await A.shot('04-edit'); await A.click('Загадать');
    await A.click('По ссылке'); await A.type('Ссылка', 'https://www.youtube.com/watch?v=kXYiU_JCYtU', true);
    await pickYes(A); await A.click('Вся песня'); await sleep(300);
    let yt = true; try { await pickYes(A); } catch { yt = false; await A.click('Фрагмент'); await pickYes(A); }
    log('YouTube-плеер в редакторе:', yt); await A.shot('05-youtube'); await A.click('Загадать');
    await A.until('myPicks.length===2'); await A.click('Готово');
  })();
  // B: плейлист Spotify, случайные
  const sideB = (async () => {
    await B.click('По ссылке'); await B.type('Ссылка', 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', true);
    await B.until(`document.querySelectorAll('.list .item').length>20`, 20000); await B.shot('06-spotify');
    await B.click('Добрать'); await B.until('myPicks.length===2', 20000); await B.click('Готово');
  })();
  await Promise.all([sideA, sideB]);
  log('песни загаданы');
  for (let r = 1; r <= 4; r++) {
    await Promise.all([A, B].map((p) => p.until(`S.phase==='playing'&&S.round.n===${r}`, 25000)));
    const own = await A.ev('return S.round.mine') ? A : B, g = own === A ? B : A;
    const ans = await own.ev('return S.answer'), leak = await g.ev('return !!S.answer');
    log(`раунд ${r}: ${ans.artist} – ${ans.title}; утечка: ${leak}; звук загружен: ${await g.ev(`return Sound.isYt(${r - 1})?'youtube':'превью'`)}`);
    if (leak) process.exitCode = 1;
    await sleep(1300); if (await g.ev(`return Sound.isYt(${r - 1})`)) await pauseCheck(A, B, r, 'yt' + r);
    await g.type('Название песни', 'абракадабра', true); await sleep(200); await g.shot(`07-round${r}`);
    if (r !== 2) { await g.type('Название песни', ans.title, true); }
    await Promise.all([A, B].map((p) => p.until(`S.phase==='reveal'`, 14000)));
    await sleep(900); await g.shot(`08-reveal${r}`);
    await A.click('Дальше');
  }
  await Promise.all([A, B].map((p) => p.until(`S.phase==='final'`))); await sleep(200); await B.shot('09-final');
  log('итог', JSON.stringify(await A.ev('return S.players.map(p=>[p.name,p.score,p.hits])')));

  await A.click('Изменить'); await A.until('stageKey==="lobby"');
}
// Партия в мафию четырьмя окнами: роли, ночь, утро, голосование, итог
async function mafia() {
  const P = await Promise.all(['A', 'B', 'C', 'D'].map((n, i) => launch(n, base + i))), [A] = P, fail = (t) => { log('СБОЙ', t); process.exitCode = 1; };
  const all = (x, ms) => Promise.all(P.map((p) => p.until(x, ms)));
  const tap = (p, id) => p.ev(`const l=document.querySelector('.players li[data-id="${id}"]');l.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0}))`);
  for (const p of P) await p.click('Играть без Steam');
  for (const [i, p] of P.entries()) await p.type('Как тебя', ['Аня', 'Боря', 'Вера', 'Глеб'][i]);
  await A.click('Мафия'); await sleep(100); await A.click('Создать'); await A.until('stageKey==="mafia-lobby"');
  if (!await A.ev(`return [...document.querySelectorAll('.foot .btn')][0].disabled`)) fail('один игрок может начать');
  for (const [i, p] of P.slice(1).entries()) { await p.type('IP', '127.0.0.1', true); await A.until(`S.players.length===${i + 2}`); }
  await all('stageKey==="mafia-lobby"&&S.players.length===4'); await A.shot('m1-lobby');
  await A.ev(`[...document.querySelectorAll('.field')].find(f=>f.textContent.startsWith('Партия')).querySelectorAll('button')[1].click()`); await A.until('S.settings.firstKill');
  await A.click('Раздать роли'); await all('stageKey==="mafia"&&S.phase==="roles"');
  const role = {}; for (const p of P) { const r = await p.ev('return {me:S.you,role:S.me.role,seen:S.players.filter(x=>x.role).length,html:document.body.innerText}'); role[r.role] = p; p.id = r.me; if (r.seen !== 1) fail('видны чужие роли'); }
  if (Object.keys(role).sort().join() !== 'doctor,mafia,sheriff,town') fail('роли ' + Object.keys(role));
  await A.shot('m2-role'); for (const p of P) await p.click('Понятно');
  await all('S.phase==="night"'); const { mafia: M, sheriff: C, doctor: D, town: T } = role;
  await T.type('Город спит', 'я не сплю', true); await M.type('Шёпот', 'тихо', true); await sleep(300);
  if (await C.ev(`return /тихо|я не сплю/.test(document.querySelector('.log').innerText)`)) fail('ночной чат слышен');
  await tap(M, T.id); await M.until(`S.me.act.kill==='${T.id}'`); await tap(C, M.id); await sleep(150); await C.click('Проверить'); await C.until('S.me.checks.length===1&&S.me.checks[0].yes');
  if (await T.ev(`return !!S.kills||S.players.some(p=>p.role&&p.id!==S.you)`)) fail('мирный видит ход мафии');
  await C.shot('m3-sheriff'); await tap(D, D.id); await sleep(150); await D.click('Лечить');
  await all('S.phase==="morning"', 14000); await T.shot('m4-morning');
  if (await A.ev(`return S.news.id`) !== T.id) fail('погиб не тот');
  await A.click('Дальше'); await all('S.phase==="day"');
  await T.type('Чат выбывших', 'это он', true); await sleep(250); if (await A.ev(`return S.you!=='${T.id}'&&document.querySelector('.log').innerText.includes('это он')`)) fail('выбывшего слышно');
  // Днём клик по игроку открывает жесты, как раньше
  await tap(C, D.id); if (!await C.ev(`return !!document.querySelector('.react')`)) fail('днём нет жестов'); await C.ev('Act.close()');
  for (const p of [M, C, D]) await p.click('К голосованию');
  await all('S.phase==="vote"'); await tap(C, M.id); await tap(D, M.id); await A.until('S.votes.length===2'); await C.shot('m5-vote'); await M.click('Воздержаться');
  await all('S.phase==="verdict"', 5000); await M.click('Договорить'); await all('stageKey==="mafia-final"'); await sleep(600); await C.shot('m6-final');
  const w = await Promise.all(P.map((p) => p.ev('return [S.winner,profile.mGames,profile.mWins,profile.coins]')));
  log('итог', JSON.stringify(w)); if (w.some((x) => x[0] !== 'town' || x[1] !== 1) || w.filter((x) => x[3] === 60).length !== 3) fail('итог неверный');
  await A.click('Ещё раз'); await all('S.phase==="roles"&&stageKey==="mafia"'); await A.click('Дальше'); await all('S.phase==="night"');
  await A.click('Пауза'); await all('S.paused'); await A.click('Продолжить'); await all('!S.paused');
  await A.click('Закончить'); await sleep(200); await A.click('Точно'); await all('stageKey==="mafia-lobby"');
}
// Дуэль: песни из плейлиста Spotify и Яндекса, третий игрок смотрит
async function duel() {
  const P = await Promise.all(['A', 'B', 'C'].map((n, i) => launch(n, base + i))), [A, B, C] = P, fail = (t) => { log('СБОЙ', t); process.exitCode = 1; };
  const all = (x, ms) => Promise.all(P.map((p) => p.until(x, ms)));
  for (const p of P) await p.click('Играть без Steam');
  for (const [i, p] of P.entries()) await p.type('Как тебя', ['Аня', 'Боря', 'Вера'][i]);
  await A.click('Создать'); await A.until('stageKey==="lobby"');
  for (const [i, p] of [B, C].entries()) { await p.type('IP', '127.0.0.1', true); await A.until(`S.players.length===${i + 2}`); }
  await A.click('1 на 1'); await all('S.settings.mode==="duel"');
  if (await A.ev(`return !!document.querySelector('input[placeholder^="Ссылка"],input[accept*=csv]')`)) fail('в лобби остались плейлисты');
  await A.click('Вера'); await A.until('S.duel.length===2&&S.duel.includes(S.players[2].id)'); await A.click('Аня'); await sleep(200); if (await A.ev('return S.duel.map(i=>S.players.find(p=>p.id===i).name).sort().join()') !== 'Аня,Вера') await A.click('Аня');
  log('играют', await A.ev('return S.duel.map(i=>S.players.find(p=>p.id===i).name).join()')); await A.shot('d1-lobby');
  await A.ev(`[...document.querySelectorAll('.field')].filter(f=>f.offsetParent&&f.textContent.startsWith('Раундов'))[0].querySelectorAll('button')[0].click()`); await A.until('S.settings.rounds===5');
  await A.click('Начать игру'); const t = Date.now(); await all('S.phase==="playing"', 45000); log('подбор и загрузка', Date.now() - t, 'мс');
  const seen = [];
  for (let r = 1; r <= 5; r++) {
    await all(`S.phase==='playing'&&S.round.n===${r}`, 25000);
    const st = await Promise.all(P.map((p) => p.ev(`return {name:me().name,watch:S.round.watch,form:!document.querySelector('.guess').hidden,on:Sound.on(),answer:!!S.answer}`)));
    for (const x of st) if (x.watch !== (x.name === 'Боря') || x.form === x.watch || x.answer) fail(JSON.stringify(x));
    if (r === 1) {
      await B.type('Сообщение', 'подсказка от зрителя', true); await sleep(300); await B.shot('d2-watch'); await A.shot('d3-play');
      if (await A.ev(`return document.querySelector('.log').innerText.includes('подсказка от зрителя')`)) fail('игрок видит чат зрителя');
    }
    await A.click('Пропустить'); await all('S.phase==="reveal"'); seen.push(await A.ev('return S.answer.artist+" – "+S.answer.title'));
    if (r < 5) await A.click('Дальше');
  }
  log('песни:', seen.join(' | ')); if (new Set(seen).size !== 5) fail('повтор');
  await A.click('Дальше'); await all('S.phase==="final"'); await sleep(300); if (await A.ev(`return document.querySelectorAll('.rank li').length`) !== 2) fail('в итогах не двое'); await A.shot('d4-final');
}
// Общая музыка в мафии: очередь видят все, песня звучит у всех с одного места
async function juke() {
  const [A, B] = await Promise.all(['A', 'B'].map((n, i) => launch(n, base + i))), fail = (t) => { log('СБОЙ', t); process.exitCode = 1; };
  for (const [i, p] of [A, B].entries()) { await p.click('Играть без Steam'); await p.type('Как тебя', ['Аня', 'Боря'][i]); }
  await A.click('Мафия'); await sleep(100); await A.click('Создать'); await A.until('stageKey==="mafia-lobby"'); await B.type('IP', '127.0.0.1', true); await A.until('S.players.length===2');
  const put = async (p, q, n) => { await p.type('Название, артист', q); await sleep(600); await p.until(`document.querySelectorAll('.tunes .item').length>0&&!document.querySelector('.tunes .list').innerText.includes('Ищу')`); await p.ev(`document.querySelector('.tunes .item').click()`); await p.until(`(S.music.cur?1:0)+S.music.queue.length===${n}`, 20000); };
  await A.click('Музыка'); await A.ev(`[...document.querySelectorAll('.juke .btn')][0].click()`); if (await A.ev('return document.querySelector(".tunes").hidden')) await A.ev(`document.querySelector('.juke .btn').click()`);
  await B.ev(`document.querySelector('.juke .btn').click()`);
  await put(A, 'queen bohemian rhapsody', 1); await put(B, 'adele hello', 2); await put(B, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 3);
  const heard = async (tag) => {
    await Promise.all([A, B].map((p) => p.until('Juke.on()&&Juke.state().time>1.5', 30000)));
    const x = await Promise.all([A, B].map((p) => p.ev('const s=Juke.state();return {title:S.music.cur.title,type:S.music.cur.audio.type,len:S.music.cur.len,time:+s.time.toFixed(1),at:+s.at.toFixed(1),spare:!!s.spare}'))); log(tag, JSON.stringify(x));
    if (x.some((y) => Math.abs(y.time - y.at) > 2.5) || Math.abs(x[0].at - x[1].at) > 1 || x[0].len < 60) fail('не в такт');
  };
  await heard('первая'); await A.shot('j1-panel'); await B.shot('j2-panel');
  if (!await A.ev(`return document.querySelector('.players').classList.contains('dance')`)) fail('не танцуют');
  await A.click('Пауза'); await B.until('S.music.held'); await sleep(400); const t = await B.ev('return Juke.state().time'); await sleep(1200); if (Math.abs(await B.ev('return Juke.state().time') - t) > 0.3 || await B.ev('return Juke.on()')) fail('пауза не держит'); await A.click('Включить'); await heard('после паузы');
  await A.click('Следующая'); await B.until('S.music.cur?.title!==undefined&&S.music.queue.length===1'); await heard('вторая');
  await B.click('Следующая'); await A.until('S.music.queue.length===0&&S.music.cur?.audio', 20000); await heard('по ссылке');
  await A.ev(`[...document.querySelectorAll('.tunes .btn')].find(b=>b.textContent==='Закрыть').click()`); await A.shot('j3-bar');
  await A.click('Выйти'); await B.until(`!!document.querySelector('.home')`); if (await B.ev('return Juke.on()||S')) fail('музыка осталась после выхода');
}
// Разные версии в одной комнате: OLD=<старый Peremotka.exe>. Сначала хост новый, потом старый
async function mixed() {
  const old = process.env.OLD, fail = (t) => { log('СБОЙ', t); process.exitCode = 1; };
  const N = await Promise.all([launch('N1', base), launch('N2', base + 1)]), O = await Promise.all([launch('O1', base + 2, old), launch('O2', base + 3, old)]);
  for (const [i, p] of [...N, ...O].entries()) { await p.click('Играть без Steam'); await p.type('Как тебя', ['Новый1', 'Новый2', 'Старый1', 'Старый2'][i]); }
  log('версии', await N[0].ev('return boot.version'), await O[0].ev('return boot.version'));
  for (const P of [[...N, ...O], [...O, ...N]]) {
    const [H] = P, tag = H === N[0] ? 'хост новый' : 'хост старый', all = (x, ms) => Promise.all(P.map((p) => p.until(x, ms)));
    const enter = async (type) => { await H.click(type); await sleep(100); await H.click('Создать'); await H.until('!!S'); for (const [i, p] of P.slice(1).entries()) { await p.type('IP', '127.0.0.1', true); await H.until(`S.players.length===${i + 2}`); } await all('S&&S.players.length===4'); };
    const exit = async () => { await H.click('Выйти'); await all(`!!document.querySelector('.home')`); await sleep(500); for (const p of P) await p.click('Играть без Steam'); };
    await enter('Музыка');
    for (const mode of H === N[0] ? ['auto', 'duel'] : ['auto']) {
      await H.ev(`send({t:'settings',settings:{...S.settings,mode:'${mode}',ready:${mode === 'auto' && H === N[0]},rounds:3}})`); await all(`S.settings.mode==='${mode}'`); await H.ev(`send({t:'start'})`);
      await all(`S.phase==='playing'`, 60000); const on = await Promise.all(P.map((p) => p.ev('return Sound.on()'))); if (on.includes(false)) fail(tag + ' нет звука ' + on);
      await P[1].ev(`send({t:'chat',text:'привет'})`); await H.ev(`send({t:'skip'})`); await all(`S.phase==='reveal'&&!!S.answer`); await H.ev(`send({t:'lobby'})`); await all('S.phase==="lobby"&&stageKey==="lobby"');
    }
    log(tag, 'музыка ок'); await exit(); await enter('Мафия');
    if (H === N[0]) {
      await N[1].ev(`api.search('adele hello').then(r=>api.prepare(r[0])).then(track=>send({t:'music',kind:'add',track}))`); await Promise.all(N.map((p) => p.until('Juke.on()&&Juke.state().time>1', 40000))); log('музыка в мафии у новых играет');
    } else if (!await N[0].ev(`return document.querySelector('.juke').hidden`)) fail('у старого хоста есть полоска музыки');
    await H.ev(`send({t:'settings',settings:{...S.settings,firstKill:true}})`); await H.ev(`send({t:'start'})`); await all('S.phase==="roles"&&stageKey==="mafia"'); for (const p of P) await p.ev(`send({t:'ready',on:true})`); await all('S.phase==="night"');
    for (const p of P) await p.ev(`send({t:'pass'})`); await all('S.phase==="morning"', 15000); await H.ev(`send({t:'skip'})`); await all('S.phase==="day"'); await O[1].shot('x-' + (H === N[0] ? 'new' : 'old'));
    log(tag, 'мафия ок'); await exit();
  }
}
async function ready() {
  const [A, B] = await room(), fail = (t) => { log('СБОЙ', t); process.exitCode = 1; };
  await A.click('Загадывает игра'); await A.until('S.settings.mode==="auto"'); await A.click('Готовый плейлист'); await B.until('S.settings.ready'); await sleep(200); await A.shot('r1-lobby');
  if (await A.ev(`return [...document.querySelectorAll('.field')].some(f=>f.offsetParent&&/^(Жанры|Артисты|Годы|Язык)/.test(f.textContent))`)) fail('фильтры видны');
  await A.click('Начать игру'); const seen = [];
  for (let r = 1; r <= 3; r++) {
    await Promise.all([A, B].map((p) => p.until(`S.phase==='playing'&&S.round.n===${r}`, 45000)));
    for (const p of [A, B]) if (!await p.ev(`return !S.round.watch&&!S.answer&&!document.querySelector('.guess').hidden`)) fail(p.name + ' не угадывает');
    await A.click('Пропустить'); await A.until('S.phase==="reveal"'); seen.push(await A.ev('return S.answer.artist+" – "+S.answer.title')); await A.click('Дальше');
  }
  log('песни:', seen.join(' | ')); if (new Set(seen).size !== 3) fail('повтор');
}
async function auto() {
  const [A, B] = await room();
  await A.click('Загадывает игра'); await sleep(200); await A.click('Рок'); await A.click('80-е'); await sleep(200); await A.shot('10-auto');
  await A.click('Начать игру'); await A.until(`S.phase==='preparing'`); await sleep(400); await A.shot('11-preparing');
  await Promise.all([A, B].map((p) => p.until(`S.phase==='playing'`, 60000)));
  log('авторежим играет; утечка у хоста:', await A.ev('return !!S.answer'));
  await sleep(500); await pauseCheck(A, B, 1, 'auto'); await A.click('Пропустить'); await A.until(`S.phase==='reveal'`);
  await sleep(400); await A.click('Пауза'); await sleep(8000); log('ответ на паузе не уходит:', await B.ev(`return S.phase==='reveal'&&S.paused`)); await A.shot('auto-reveal-pause'); await A.click('Продолжить');
  log('было:', JSON.stringify(await B.ev('return S.answer')));
  await A.click('Выйти'); await B.until(`!!document.querySelector('.home')`); await B.shot('12-host-left');
}
({ custom, auto, yt, mafia, duel, ready, juke, mixed, sc, profile: prof, steam })[part]().then(() => log('ГОТОВО', part)).catch(async (e) => { log('СБОЙ', e.message); process.exitCode = 1; }).finally(() => { procs.forEach((p) => p.kill()); setTimeout(() => process.exit(), 500); });
