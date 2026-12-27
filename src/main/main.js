'use strict';
const { app, BrowserWindow, ipcMain, clipboard, shell, Menu } = require('electron');
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const music = require('./music'), pool = require('./pool');
const { Game } = require('./game');
const { Mafia } = require('./mafia');
const { pickDuel } = require('./duel');
const { parseList } = require('./listfile');
const net = require('./net');
const update = require('./update');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Иначе системная плашка громкости Windows покажет название играющего видео
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,MediaSessionService,CalculateNativeWinOcclusion');
// CalculateNativeWinOcclusion выше и эта строка: игра не засыпает, когда её закрывает другое окно, иначе плееры не стартуют
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
if (process.env.PEREMOTKA_DATA) app.setPath('userData', process.env.PEREMOTKA_DATA);

let win, origin, session = null, steamError = null, inviteHooked = false;
const toUi = (m) => { if (win && !win.isDestroyed()) win.webContents.send('msg', m); };

// --- Локальные данные (имя, библиотека) ---
const storeFile = () => path.join(app.getPath('userData'), 'store.json');
let store = {};
const loadStore = () => { try { store = JSON.parse(fs.readFileSync(storeFile(), 'utf8')); } catch { store = {}; } };
const saveStore = () => { const tmp = storeFile() + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(store)); fs.renameSync(tmp, storeFile()); };

function trySteam() {
  if (process.env.PEREMOTKA_NOSTEAM) { steamError = 'Steam отключён'; return { ok: false, error: steamError }; }
  try {
    net.initSteam();
    steamError = null;
    if (!inviteHooked) {
      inviteHooked = true;
      net.onSteamInvite((id) => { win?.show(); win?.focus(); toUi({ t: 'invite', code: net.encodeCode(id) }); });
    }
    return { ok: true, name: net.steamName() };
  } catch (e) {
    steamError = String(e.message || e);
    return { ok: false, error: steamError };
  }
}

// --- Обновления ---
let upd = null;
function updater() {
  // PEREMOTKA_UPDATE_PAGE нужна тестам: вместо канала локальная страница. Подпись файла проверяется всегда
  return upd ||= update.create({ version: app.getVersion(), channel: process.env.PEREMOTKA_UPDATE_PAGE ? 'test' : require('./channel.json').channel, github: process.env.PEREMOTKA_UPDATE_PAGE ? '' : require('./channel.json').github, page: process.env.PEREMOTKA_UPDATE_PAGE,
    fetch: (u, o) => require('electron').net.fetch(u, o), dir: path.join(app.getPath('userData'), 'update'), pem: fs.readFileSync(path.join(__dirname, 'update-key.pem')) });
}
async function runUpdate() {
  const file = await updater().download((p) => toUi({ t: 'update', p }));
  await new Promise((ok, no) => { const c = spawn(file, [], { cwd: path.dirname(file), env: { ...process.env, PEREMOTKA_FROM: path.dirname(process.execPath) }, detached: true, stdio: 'ignore' }); c.once('spawn', () => { c.unref(); ok(); }); c.once('error', () => no(new music.UserError('Windows не дала запустить обновление. Нажми «Открыть страницу» и скачай файл вручную.'))); });
  closeSession();
  setTimeout(() => app.quit(), 300);
}

// --- Плейлисты режима «1 на 1» зашиты в игру: playlists.json. Полчаса не скачиваем заново ---
const lists = new Map();
function loadList(url) {
  // file:имя.csv лежит рядом с этим файлом
  if (url.startsWith('file:')) return fs.promises.readFile(path.join(__dirname, path.basename(url.slice(5)))).then((b) => ({ tracks: parseList(b) }));
  const x = lists.get(url);
  if (x && Date.now() - x.at < 18e5) return x.job;
  const job = music.importLink(url);
  lists.set(url, { at: Date.now(), job });
  job.catch(() => lists.delete(url));
  return job;
}

// --- Комната ---
function closeSession() {
  const s = session;
  session = null;
  if (!s) return;
  clearInterval(s.hello);
  s.game?.destroy();
  s.net.close();
}

async function openRoom(kind, fn) {
  closeSession();
  if (kind === 'steam') { const s = trySteam(); if (!s.ok) throw new music.UserError('Steam не отвечает. Запусти Steam, войди в аккаунт и попробуй ещё раз.'); }
  const n = kind === 'steam' ? new net.SteamNet() : new net.LanNet();
  try { return await fn(n); } catch (e) { n.close(); throw e; }
}

const handlers = {
  boot: () => ({ store, steam: trySteam(), genres: pool.genreList(), version: app.getVersion() }),
  steam: trySteam,
  save: (k, v) => { if (!['name', 'library', 'volume', 'settings', 'profile', 'motion', 'mafia', 'gameType'].includes(k)) return; store[k] = v; saveStore(); },
  host: ({ kind, type, name, settings, face, look, stats }) => openRoom(kind, async (n) => {
    const code = await n.host();
    const s = session = { net: n, kind, code };
    s.game = new (type === 'mafia' ? Mafia : Game)(n.selfId, {
      send: (id, m) => (id === n.selfId ? toUi(m) : n.send(id, m)),
      resolveAudio: music.resolveAudio, resolveMusic: music.forQueue, pickAuto: pool.pickAuto, pickDuel: (o) => pickDuel({ ...o, lists: require('./playlists.json'), load: loadList, prepare: music.prepare }), songKey: pool.songKey,
    });
    n.onMessage = (id, m) => s.game.receive(id, m);
    n.onLeave = (id) => s.game.leave(id);
    s.game.receive(n.selfId, { t: 'hello', name, face, look, stats });
    if (settings) s.game.receive(n.selfId, { t: 'settings', settings });
    return { code, kind };
  }),
  join: ({ kind, code, name, face, look, stats }) => openRoom(kind, async (n) => {
    const target = kind === 'steam' ? net.decodeCode(code) : code;
    if (!target) throw new music.UserError('Код комнаты состоит из 7 символов, например 01AB-2CD.');
    const shown = await n.join(target);
    const s = session = { net: n, kind, code: shown };
    // Повторяем приветствие, пока хост не ответит: P2P-соединение устанавливается не мгновенно
    return new Promise((ok, fail) => {
      let tries = 0, done = false;
      const hi = () => {
        if (++tries > 25) { closeSession(); return fail(new music.UserError('Хост не отвечает. Попробуй войти ещё раз.')); }
        n.send(n.hostId, { t: 'hello', name, look, stats });
      };
      n.onMessage = (_, m) => {
        if (m.t === 'full') { closeSession(); return fail(new music.UserError('В комнате уже 10 игроков.')); }
        if (!done) { done = true; clearInterval(s.hello); if (face) n.send(n.hostId, { t: 'look', face, look }); ok({ code: shown, kind }); }
        toUi(m);
      };
      n.onClosed = (why) => { if (session === s) closeSession(); if (done) toUi({ t: 'closed', why }); else fail(new music.UserError(why)); };
      s.hello = setInterval(hi, 1000);
      hi();
    });
  }),
  leave: closeSession,
  send: (m) => { const s = session; if (!s) return; if (s.game) s.game.receive(s.net.selfId, m); else s.net.send(s.net.hostId, m); },
  search: music.search,
  import: music.importLink,
  prepare: music.prepare,
  full: music.findFull,
  audio: music.resolveAudio,
  fetchAudio: music.download,
  artists: async (q) => (await pool.findArtists(String(q).slice(0, 80))).filter((a) => a.fans >= 1000).slice(0, 6),
  friends: () => shell.openExternal('steam://open/friends'),
  update: () => updater().check().catch(() => null),
  updateRun: runUpdate,
  updatePost: () => { const u = updater().post(); if (u) shell.openExternal(u); },
  copy: (t) => clipboard.writeText(String(t).slice(0, 500)),
};
for (const [ch, fn] of Object.entries(handlers)) {
  ipcMain.handle(ch, async (e, ...a) => {
    if (e.senderFrame !== win?.webContents.mainFrame) return { error: 'forbidden' };
    try { return { ok: await fn(...a) }; } catch (err) {
      if (!(err instanceof music.UserError)) console.error(ch, err);
      return { error: err.message || 'Что-то пошло не так' };
    }
  });
}

// YouTube-плеер не работает со страниц file://, поэтому интерфейс отдаёт маленький локальный сервер.
const UI = path.join(__dirname, '..', 'ui');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mp3': 'audio/mpeg' };
const CSP = "default-src 'self'; script-src 'self' https://www.youtube.com https://w.soundcloud.com; frame-src https://www.youtube.com https://www.youtube-nocookie.com https://w.soundcloud.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'";
function serve() {
  return new Promise((ok) => {
    const srv = http.createServer((req, res) => {
      const name = path.basename(new URL(req.url, 'http://x').pathname) || 'index.html';
      const type = TYPES[path.extname(name)];
      fs.readFile(path.join(UI, name), (err, data) => {
        if (err || !type) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': type, 'content-security-policy': CSP, 'referrer-policy': 'strict-origin-when-cross-origin', 'cache-control': 'no-store' });
        res.end(data);
      });
    });
    srv.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${srv.address().port}`));
  });
}

app.whenReady().then(async () => {
  loadStore();
  pool.useCache(path.join(app.getPath('userData'), 'years.json'));
  Menu.setApplicationMenu(null);
  setTimeout(() => fs.rm(path.join(app.getPath('userData'), 'update'), { recursive: true, force: true }, () => {}), 8000); // скачанный установщик уже отработал
  origin = await serve();
  win = new BrowserWindow({
    width: 1240, height: 800, minWidth: 900, minHeight: 620, backgroundColor: '#0D2B2E', title: 'Перемотка', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(origin)) e.preventDefault(); });
  win.webContents.session.setPermissionRequestHandler((_, __, cb) => cb(false));
  // Приложения должны представляться YouTube идентификатором в Referer: https://developers.google.com/youtube/terms/required-minimum-functionality
  win.webContents.session.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/embed/*'] }, (d, cb) => {
    cb({ requestHeaders: { ...d.requestHeaders, Referer: 'https://app.peremotka.game' } });
  });
  win.loadURL(origin + '/');
});
app.on('window-all-closed', () => { closeSession(); app.quit(); });
