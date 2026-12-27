'use strict';
// Полный путь обновления: node test/update.check.js <старый exe> <новый exe> <папка>
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), http = require('http'), path = require('path'), WebSocket = require('ws');
const [oldExe, newExe] = process.argv.slice(2, 4).map((f) => path.resolve(f)), dir = path.resolve(process.argv[4]), home = path.join(dir, 'игра');
const ver = (f) => f.match(/(\d+\.\d+\.\d+)\.exe$/)[1], T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1), ...a), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
let bad = true;
const srv = http.createServer((q, s) => {
  if (q.url === '/s') return s.end(`<div data-post="test/3"><div class="tgme_widget_message_text js-message_text" dir="auto">Перемотка ${ver(newExe)}<br/>Мафия и новые жесты<br/><a href="http://127.0.0.1:9499/Peremotka-${ver(newExe)}.exe">Скачать</a></div>`);
  const b = fs.readFileSync(newExe); if (bad) b[5e6] ^= 1; s.writeHead(200, { 'content-length': b.length }); s.end(b);
}).listen(9499, '127.0.0.1');
const env = { ...process.env, PEREMOTKA_HOME: home, PEREMOTKA_DATA: path.join(dir, 'data'), PEREMOTKA_NOSTEAM: '1', PEREMOTKA_UPDATE_PAGE: 'http://127.0.0.1:9499/s' };
// Только процессы из тестовой папки
const pids = () => execFileSync('powershell.exe', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Process Peremotka -EA 0 | ? { $_.Path -eq $env:X } | % { $_.Id }; exit 0'], { env: { ...process.env, X: path.join(home, 'Peremotka.exe') } }).toString().trim().split(/\s+/).filter(Boolean).map(Number);
const stop = () => pids().forEach((p) => { try { process.kill(p); } catch { /* уже закрыт */ } });
const installed = () => { try { return fs.readFileSync(path.join(home, 'installed.txt'), 'utf8').split(' ')[0]; } catch { return ''; } };
async function open(exe, port) {
  const t = Date.now(); spawn(exe, ['--remote-debugging-port=' + port, '--mute-audio'], { env, stdio: 'ignore' });
  let p; while (!p && Date.now() - t < 50000) { await sleep(150); p = (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).catch(() => [])).find((x) => x.type === 'page' && x.url.startsWith('http')); }
  const ws = new WebSocket(p.webSocketDebuggerUrl); ws.setMaxListeners(0); await new Promise((r) => ws.on('open', r));
  const ev = (x) => new Promise((ok, no) => { const id = Math.random() * 1e9 | 0; ws.on('message', (d) => { const m = JSON.parse(d); if (m.id === id) m.result.exceptionDetails ? no(new Error(m.result.exceptionDetails.exception.description)) : ok(m.result.result.value); }); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(async()=>{${x}})()`, awaitPromise: true, returnByValue: true } })); });
  const until = async (x, ms = 20000) => { const s = Date.now(); while (Date.now() - s < ms) { if (await ev('return ' + x).catch(() => 0)) return; await sleep(100); } throw new Error('не дождались ' + x); };
  const shot = (n) => new Promise((ok) => { ws.on('message', (d) => { const m = JSON.parse(d); if (m.id === 7) { fs.writeFileSync(path.join(dir, n), Buffer.from(m.result.data, 'base64')); ok(); } }); ws.send(JSON.stringify({ id: 7, method: 'Page.captureScreenshot' })); setTimeout(ok, 2000); });
  await until('typeof boot==="object"&&!!document.querySelector(".home")');
  return { ev, until, shot, ms: Date.now() - t };
}
const must = (x, t) => { if (!x) throw new Error(t); log('ок:', t); };
(async () => {
  let g = await open(oldExe, 9491); log(`первый запуск с распаковкой ${g.ms} мс`);
  must(installed() === ver(oldExe) && await g.ev('return boot.version') === ver(oldExe), 'установлена старая версия');
  await g.until('!!document.querySelector(".update")'); await g.ev('save("name","Влад")'); await g.shot('card.png');
  await g.ev('document.querySelector(".update .btn").click()'); await g.until('document.querySelector("#toast").textContent.includes("подменён")');
  must(await g.ev('return !document.querySelector(".update .btn").disabled') && installed() === ver(oldExe), 'подменённый файл не запущен');
  bad = false; const before = pids(); await g.ev('document.querySelector(".update .btn").click()');
  for (let i = 0; i < 300 && !(installed() === ver(newExe) && pids().some((p) => !before.includes(p))); i++) await sleep(150);
  must(installed() === ver(newExe), 'обновилась по кнопке'); await sleep(1500); must(pids().length, 'новая версия открылась сама');
  stop(); await sleep(800);
  g = await open(oldExe, 9492); log(`обычный запуск ${g.ms} мс`);
  must(await g.ev('return boot.version') === ver(newExe), 'старый exe не откатывает игру');
  must(await g.ev('return boot.store.name') === 'Влад', 'профиль сохранился');
  await sleep(1500); must(!await g.ev('return !!document.querySelector(".update")'), 'обновление больше не предлагается');
  must(!fs.existsSync(home + '.old') && !fs.existsSync(home + '.new'), 'лишних папок не осталось');
  log('ГОТОВО');
})().catch((e) => { log('СБОЙ', e.message); process.exitCode = 1; }).finally(() => { stop(); srv.close(); setTimeout(() => process.exit(), 500); });
