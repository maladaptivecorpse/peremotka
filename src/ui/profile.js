'use strict';
// Аватарки, окно профиля и магазин
let profile = null;
const faces = new Map(); // id игрока → { url, rows, ms }; rows и ms есть только у движущихся
const FACE = /^(?:a([2-6])x(\d{3,4});)?(data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+)$/;
const isFace = (s) => typeof s === 'string' && s.length <= (s[0] === 'a' ? 160000 : 30000) && FACE.test(s);
function openFace(s) {
  const [, rows, ms, url] = s.match(FACE);
  if (!rows) return { url };
  // Большую сетку кадров держим отдельным файлом в памяти, а не строкой в каждом элементе
  const bin = atob(url.slice(url.indexOf(',') + 1)), buf = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return { url: URL.createObjectURL(new Blob([buf], { type: 'image/webp' })), rows: +rows, ms: Math.max(300, +ms) };
}
const dropFace = (f) => { if (f?.rows) URL.revokeObjectURL(f.url); };
let mine = { s: '', f: null };
const myFace = () => { if (mine.s !== profile.face) { dropFace(mine.f); mine = { s: profile.face, f: isFace(profile.face) ? openFace(profile.face) : null }; } return mine.f; };
const saveProfile = () => save('profile', profile);
const coinsText = (n) => h('span.coins', null, h('i.coin'), String(n));

function moving(f, still) {
  const e = h('span.film' + (still ? '.still' : ''));
  e.style.backgroundImage = `url("${f.url}")`; e.style.backgroundSize = `800% ${f.rows * 100}%`;
  if (!still) {
    const t = -(performance.now() % f.ms);
    e.style.animation = `filmx ${f.ms / f.rows}ms steps(8,jump-none) ${t}ms infinite, filmy ${f.ms}ms steps(${f.rows},jump-none) ${t}ms infinite`;
  }
  return e;
}
function ava(img, color, frame, size) {
  const known = frame && Stats.SHOP.frame.items[frame];
  return h('span.ava' + (img ? '.pic' : '') + (known ? '.framed.f-' + frame : ''), { style: `--s:${size}px`, c: color }, h('span.in', null, img && (img.rows ? moving(img, size < 30) : h('img', { src: img.url, alt: '' }))));
}
const playerAva = (p, size) => ava(faces.get(p.id), p.color, p.look?.frame, size);
const nameCls = (look) => (look?.name && Stats.SHOP.name.items[look.name] ? '.n-' + look.name : '');
const titleOf = (look) => (look?.title && Stats.SHOP.title.items[look.title]?.[0]) || '';
const myAva = (size) => ava(myFace(), (S && me()?.color) || '#FFD23F', profile.look.frame, size);

function lookChanged() {
  saveProfile();
  if (S) send({ t: 'look', face: profile.face, look: profile.look });
  document.querySelectorAll('#app .tape').forEach((t) => t.setAttribute('class', tapeCls()));
  view?.card?.();
}
const tapeCls = (id = profile?.look.tape) => 'tape' + (id ? ' k-' + id : '');

// ---------- Выбор аватарки: картинка, гифка или видео. Можно двигать, приближать и выбрать момент ----------
const FILM = 4; // секунд в движущейся аватарке
const pack = (canvas, head = '') => { for (const q of [0.88, 0.75, 0.6, 0.45, 0.3, 0.15]) { const s = head + canvas.toDataURL('image/webp', q); if (isFace(s)) return s; } return null; };
const once = (el, ok, bad, ms) => new Promise((y, n) => { const t = setTimeout(() => n(new Error('timeout')), ms); el.addEventListener(ok, () => { clearTimeout(t); y(); }, { once: true }); el.addEventListener(bad, () => { clearTimeout(t); n(new Error(bad)); }, { once: true }); });

// Источник: размеры, длительность (0 у неподвижной), кадр в момент t и живой просмотр с момента start
async function openVideo(file) {
  const v = document.createElement('video'), url = URL.createObjectURL(file);
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try { await once(v, 'loadeddata', 'error', 15000); if (!v.videoWidth) throw new Error('нет изображения'); } catch (e) { URL.revokeObjectURL(url); throw e; }
  const len = Number.isFinite(v.duration) ? v.duration : FILM;
  return {
    w: v.videoWidth, h: v.videoHeight, len,
    at: async (t) => { v.pause(); const to = Math.min(t, Math.max(0, len - 0.05)); if (Math.abs(v.currentTime - to) > 0.001) { v.currentTime = to; await once(v, 'seeked', 'error', 5000); } return v; },
    live: (start) => { if (!v.seeking && (v.currentTime < start - 0.3 || v.currentTime >= start + FILM || v.ended)) v.currentTime = start; if (v.paused) v.play().catch(() => {}); return v; },
    close: () => { v.pause(); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); },
  };
}
async function openImage(file) {
  if (/gif|webp|png|avif/.test(file.type) && await ImageDecoder.isTypeSupported(file.type)) {
    const dec = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
    try {
      await dec.tracks.ready; await dec.completed;
      const n = Math.min(dec.tracks.selectedTrack.frameCount, 600);
      if (n > 1) {
        const list = []; let end = 0;
        for (let i = 0; i < n && end < 20; i++) {
          const { image } = await dec.decode({ frameIndex: i }), k = Math.min(1, 360 / Math.min(image.displayWidth, image.displayHeight));
          end += (image.duration || 100000) / 1e6;
          list.push({ end, bmp: await createImageBitmap(image, { resizeWidth: Math.max(1, Math.round(image.displayWidth * k)), resizeHeight: Math.max(1, Math.round(image.displayHeight * k)), resizeQuality: 'high' }) });
          image.close();
        }
        const get = (t) => (list.find((f) => t < f.end) || list.at(-1)).bmp;
        return { w: list[0].bmp.width, h: list[0].bmp.height, len: end, at: async (t) => get(t), live: (start) => get(start + performance.now() / 1000 % Math.min(FILM, end - start)), close: () => list.forEach((f) => f.bmp.close()) };
      }
    } finally { dec.close(); }
  }
  const b = await createImageBitmap(file);
  return { w: b.width, h: b.height, len: 0, live: () => b, close: () => b.close() };
}

async function cropFace(file, done) {
  const d = $('#me');
  if (file.size > 300e6) return toast('Файл слишком большой, нужен до 300 МБ', true);
  d.replaceChildren(h('div.crop', null, h('p', null, 'Открываю файл…')));
  let src;
  try { src = await (file.type.startsWith('video/') ? openVideo : openImage)(file); }
  catch { toast('Не получилось открыть файл. Подойдут JPG, PNG, WebP, GIF, MP4 и WebM.', true); return done(); }
  const N = 256, base = N / Math.min(src.w, src.h), film = src.len > 0, len = Math.min(FILM, src.len);
  let z = 1, x = (N - src.w * base) / 2, y = (N - src.h * base) / 2, drag = null, busy = false, over = false;
  const cv = h('canvas', { width: N, height: N }), g = cv.getContext('2d');
  const draw = (c, size, pic) => { const k = size / N; c.imageSmoothingQuality = 'high'; c.fillStyle = '#143A3D'; c.fillRect(0, 0, size, size); c.drawImage(pic, x * k, y * k, src.w * base * z * k, src.h * base * z * k); };
  const clamp = () => { x = Math.min(0, Math.max(N - src.w * base * z, x)); y = Math.min(0, Math.max(N - src.h * base * z, y)); };
  const from = h('input', { type: 'range', min: 0, max: Math.max(0, src.len - len), step: 0.1, value: 0 });
  const zoom = h('input', { type: 'range', min: 1, max: 4, step: 0.01, value: 1, oninput: () => { const k = +zoom.value / z; x = N / 2 - (N / 2 - x) * k; y = N / 2 - (N / 2 - y) * k; z = +zoom.value; clamp(); } });
  cv.onpointerdown = (e) => { if (busy) return; drag = [e.clientX - x, e.clientY - y]; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = (e) => { if (drag) { x = e.clientX - drag[0]; y = e.clientY - drag[1]; clamp(); } };
  cv.onpointerup = cv.onpointercancel = () => { drag = null; };
  const end = (img) => { if (over) return; over = true; src.close(); if (d.open) done(img); };
  const tick = () => {
    if (over) return;
    if (!d.open || !cv.isConnected) return end(); // окно закрыли
    if (!busy) draw(g, N, src.live(+from.value));
    requestAnimationFrame(tick);
  };
  const okB = h('button.btn.main', null, 'Поставить'), no = h('button.btn', { onclick: () => end() }, 'Отмена');
  okB.onclick = async () => {
    busy = true; drag = null; okB.disabled = zoom.disabled = from.disabled = true;
    try {
      let img;
      if (!film) { const o = h('canvas', { width: 128, height: 128 }); draw(o.getContext('2d'), 128, src.live(0)); img = pack(o); }
      else {
        const P = 112, rows = Math.min(6, Math.max(2, Math.round(len * 1.5))), n = rows * 8;
        const sheet = h('canvas', { width: P * 8, height: P * rows }), cell = h('canvas', { width: P, height: P }), sg = sheet.getContext('2d'), cg = cell.getContext('2d');
        for (let i = 0; i < n; i++) {
          const pic = await src.at(+from.value + i / n * len);
          if (over) return;
          draw(cg, P, pic); sg.drawImage(cell, i % 8 * P, Math.floor(i / 8) * P);
          g.drawImage(cell, 0, 0, N, N); okB.textContent = `Готовлю… ${Math.round((i + 1) / n * 100)}%`;
        }
        for (const p of [112, 88, 64]) {
          let o = sheet;
          if (p !== P) { o = h('canvas', { width: p * 8, height: p * rows }); const og = o.getContext('2d'); og.imageSmoothingQuality = 'high'; og.drawImage(sheet, 0, 0, o.width, o.height); }
          if (img = pack(o, `a${rows}x${Math.min(9999, Math.max(100, Math.round(len * 1000)))};`)) break;
        }
      }
      if (!img) throw new Error('Не получилось сжать, попробуй другой файл');
      end(img);
    } catch (e) { if (!over) { toast(e.message === 'timeout' || e.message === 'error' ? 'Видео не читается, попробуй другой файл' : errText(e), true); end(); } }
  };
  d.replaceChildren(h('div.crop', null, h('h2', null, film ? 'Какой кусочек взять?' : 'Как обрезать?'), cv,
    h('label', null, 'Приближение', zoom), src.len > FILM + 0.1 && h('label', null, 'Начало', from),
    h('p.dim.small', null, 'Двигай картинку мышкой.' + (src.len > FILM + 0.1 ? ` В аватарку войдут ${FILM} секунды, они будут повторяться.` : '')), h('div.row', null, no, okB)));
  tick();
}

// ---------- Окно профиля ----------
function statRows(p, my) {
  const sec = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' с', pct = (a, b) => (b ? Math.round(a / b * 100) + '%' : '–');
  const row = (k, v) => h('div', null, h('dt', null, k), h('dd', null, v));
  return [
    h('div.podium', null, [['wins', '1 место'], ['second', '2 место'], ['third', '3 место']].map(([k, t], i) => h('div.p' + (i + 1), null, h('b', null, p[k]), h('span', null, t)))),
    h('dl.nums', null,
      row('Игр с друзьями', p.games), row('Игр в одиночку', p.solo), row('Угадано песен', `${p.hits} из ${p.rounds}`), row('Точность', pct(p.hits, p.rounds)),
      row('Среднее время ответа', p.hits ? sec(p.ms / p.hits) : '–'), row('Самый быстрый ответ', p.best ? sec(p.best) : '–'), row('Угадано исполнителей', p.artists), row('Лучшая серия', p.maxStreak ? plural(p.maxStreak, 'песня', 'песни', 'песен') + ' подряд' : '–'),
      row('Рекорд очков за игру', p.top || '–'), row(my ? 'Мои загадки узнали' : 'Загадки узнали', p.mine ? `${p.mineGot} из ${p.mine}` : '–'), row('Заработано монет', p.earned), row('Партий в мафию', p.mGames), row('Побед в мафии', p.mGames ? `${p.mWins} (${pct(p.mWins, p.mGames)})` : '–')),
  ];
}

// Профиль другого игрока: статистику хранит хост, спрашиваем её при открытии
let watching = null;
function openPlayer(id) {
  if (id === S.you) return openProfile();
  const p = S.players.find((x) => x.id === id), d = $('#me');
  if (!p) return;
  watching = id;
  const body = h('div.body2', null, h('p.dim', null, 'Загружаю…'));
  d.replaceChildren(h('div.prof', { 'data-player': id },
    h('header', null, playerAva(p, 92), h('div.who', null, h('h2' + nameCls(p.look), { c: p.color }, p.name), titleOf(p.look) && h('span.dim', null, titleOf(p.look))), h('button.btn', { onclick: () => d.close() }, 'Закрыть')), body));
  if (!d.open) d.showModal();
  send({ t: 'who', id });
  setTimeout(() => { if (body.isConnected && body.textContent === 'Загружаю…') body.textContent = 'Статистика не пришла. Возможно, у хоста старая версия игры.'; }, 4000);
}
function showPlayer(m) {
  const box = $('#me .prof[data-player]'), s = Stats.pub(m.stats);
  if (!$('#me').open || watching !== m.id || !box) return;
  box.querySelector('.body2').replaceChildren(...(s ? statRows(s, false) : [h('p.dim', null, 'У этого игрока старая версия игры, статистики в ней нет.')]));
}

function openProfile(tab = 'stats') {
  const d = $('#me');
  const file = h('input', { type: 'file', accept: 'image/*,video/mp4,video/webm,video/quicktime,video/x-m4v', hidden: true, onchange: () => { if (file.files[0]) cropFace(file.files[0], (img) => { if (img) { profile.face = img; lookChanged(); } paint(); }); } });

  function stats() {
    const p = profile;
    return [
      ...statRows(p, true),
      h('h3', null, 'Последние игры'),
      p.hist.length ? h('ul.games', null, p.hist.map((g) => h('li', null, h('b', null, g.mafia ? (g.won ? 'Мафия: победа' : 'Мафия: проигрыш') : g.place ? `${g.place} место из ${g.of}` : 'В одиночку'), h('span', null, g.mafia ? Mafia.ROLES[g.mafia]?.name || '' : plural(g.score, 'очко', 'очка', 'очков')), h('span.dim', null, new Date(g.at).toLocaleDateString('ru', { day: 'numeric', month: 'long' })), g.coins ? coinsText('+' + g.coins) : h('span'))))
        : h('p.dim', null, 'Сыграй первую игру, и она появится здесь.'),
    ];
  }

  function shop() {
    const get = (kind, id) => { if (Stats.buy(profile, kind, id)) { lookChanged(); toast('Куплено'); paint(); } };
    const wear = (kind, id) => { if (profile.look[kind] === id) delete profile.look[kind]; else profile.look[kind] = id; lookChanged(); paint(); };
    const nick = (S && me()?.name) || boot.store.name || 'Игрок';
    const demo = { frame: (id) => ava(myFace(), '#FFD23F', id, 56), name: (id) => h('b.n-' + id, { c: '#FFD23F' }, nick), title: () => null,
      tape: (id) => { const c = cassette(''); c.setAttribute('class', tapeCls(id)); c.wind(0.3); return c; } };
    const priceBtn = (kind, id, price) => h('button.btn', { disabled: profile.coins < price, 'aria-label': `Купить за ${plural(price, 'монету', 'монеты', 'монет')}`, onclick: () => get(kind, id) }, coinsText(price));
    return [
      h('p.dim', null, `Монеты дают за места в игре с друзьями: ${Stats.PRIZES.join(', ')} за первое, второе и третье. За победу в мафии: ${Stats.MAFIA}.`),
      ...Object.entries(Stats.SHOP).flatMap(([kind, g]) => [h('h3', null, g.name), h('div.goods', null, Object.entries(g.items).map(([id, [name, price]]) => {
        const own = profile.owned.includes(kind + ':' + id), on = profile.look[kind] === id;
        return h('div.good' + (on ? '.on' : ''), null, h('div.demo', null, demo[kind](id) || h('b', null, name)), kind !== 'title' && h('span', null, name),
          own ? h('button.btn', { 'aria-pressed': String(on), onclick: () => wear(kind, id) }, on ? 'Снять' : 'Надеть') : priceBtn(kind, id, price));
      }))]),
    ];
  }

  function paint() {
    const top = d.querySelector('.body2')?.scrollTop || 0;
    d.replaceChildren(h('div.prof', null,
      h('header', null, myAva(92), h('div.who', null, h('h2' + nameCls(profile.look), { c: (S && me()?.color) || '#FFD23F' }, (S && me()?.name) || boot.store.name || 'Игрок'), titleOf(profile.look) && h('span.dim', null, titleOf(profile.look)),
        h('div.row', null, h('button.link', { onclick: () => file.click() }, profile.face ? 'Сменить аватарку' : 'Поставить картинку, гифку или видео'), profile.face && h('button.link', { onclick: () => { profile.face = ''; lookChanged(); paint(); } }, 'Убрать'))), coinsText(profile.coins)),
      h('div.row', null, h('div.seg.grow', null, [['stats', 'Статистика'], ['shop', 'Магазин']].map(([v, t]) => h('button', { 'aria-pressed': String(tab === v), onclick: () => { tab = v; paint(); d.querySelector('.body2').scrollTop = 0; } }, t))), h('button.btn', { onclick: () => d.close() }, 'Закрыть')),
      h('div.body2', null, tab === 'stats' ? stats() : shop()), file));
    d.querySelector('.body2').scrollTop = top;
  }
  paint();
  if (!d.open) d.showModal();
}
