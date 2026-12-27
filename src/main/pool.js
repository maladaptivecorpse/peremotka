'use strict';
// Режим «загадывает игра»: популярные треки по жанрам, исполнителям и годам.
const fs = require('fs');
const { norm, translit, cleanTitle, isAlt } = require('./match');
const { deezer, itunes, fromDeezer, UserError } = require('./music');

const L = (s) => s.split('|').map((x) => x.trim());
// Только узнаваемые артисты: из них берутся самые прослушиваемые треки.
const GENRES = {
  pop: { name: 'Поп', q: 'pop', artists: L('Michael Jackson|Madonna|Britney Spears|Lady Gaga|Katy Perry|Rihanna|Taylor Swift|Ariana Grande|Dua Lipa|Ed Sheeran|Justin Bieber|Bruno Mars|Adele|Billie Eilish|Maroon 5|ABBA|a-ha|Wham!|Backstreet Boys|Spice Girls|Shakira|Miley Cyrus|Harry Styles|Coldplay|Sia|P!nk|OneRepublic|Sabrina Carpenter|Olivia Rodrigo|Justin Timberlake|Kylie Minogue|Whitney Houston') },
  rock: { name: 'Рок', q: 'rock', artists: L('Queen|Nirvana|AC/DC|Linkin Park|The Beatles|The Rolling Stones|Led Zeppelin|Pink Floyd|Red Hot Chili Peppers|Guns N\' Roses|Bon Jovi|Green Day|U2|Aerosmith|Foo Fighters|Muse|System Of A Down|The Offspring|Scorpions|Deep Purple|Oasis|Arctic Monkeys|Radiohead|Imagine Dragons|The Killers|Evanescence|Three Days Grace|blink-182|Journey|Eagles|Dire Straits|The White Stripes') },
  metal: { name: 'Метал', q: 'metal', artists: L('Metallica|Iron Maiden|Black Sabbath|Slipknot|Rammstein|KoЯn|Megadeth|Pantera|Judas Priest|Motörhead|Disturbed|Ozzy Osbourne|Avenged Sevenfold|Nightwish|Slayer|Bring Me The Horizon|Papa Roach|Limp Bizkit|Deftones|Sabaton') },
  rap: { name: 'Хип-хоп', q: 'hip hop', artists: L('Eminem|50 Cent|Drake|Kendrick Lamar|Kanye West|Travis Scott|Snoop Dogg|Dr. Dre|2Pac|The Notorious B.I.G.|JAY-Z|Post Malone|Coolio|Lil Nas X|Macklemore|Cypress Hill|OutKast|Lil Wayne|Nicki Minaj|Wiz Khalifa|A$AP Rocky|Tyler, The Creator|XXXTENTACION|Juice WRLD|Doja Cat|Black Eyed Peas|Flo Rida|Pitbull') },
  electro: { name: 'Электроника', q: 'dance', artists: L('Daft Punk|Avicii|David Guetta|Calvin Harris|The Prodigy|Tiësto|Swedish House Mafia|Martin Garrix|Marshmello|The Chainsmokers|Skrillex|deadmau5|Kygo|Major Lazer|Fatboy Slim|The Chemical Brothers|Gigi D\'Agostino|Eiffel 65|Robin Schulz|Alan Walker|Zedd|Clean Bandit|Benny Benassi|Darude|Moby|Faithless|Fred again..|Disclosure|Alice DJ|Eric Prydz') },
  rnb: { name: 'R&B и соул', q: 'r&b', artists: L('Beyoncé|The Weeknd|Usher|Alicia Keys|SZA|Frank Ocean|Chris Brown|Ne-Yo|Mariah Carey|Destiny\'s Child|TLC|Stevie Wonder|Marvin Gaye|Aretha Franklin|Ray Charles|Amy Winehouse|John Legend|Bill Withers|Earth, Wind & Fire|Ms. Lauryn Hill|R3HAB|James Brown').filter((x) => x !== 'R3HAB') },
  disco: { name: 'Диско и 80-е', q: 'disco 80s', artists: L('Bee Gees|Modern Talking|Boney M.|Donna Summer|Gloria Gaynor|Eurythmics|Depeche Mode|Pet Shop Boys|Cyndi Lauper|Duran Duran|Tears for Fears|Bad Boys Blue|C.C. Catch|Sandra|Alphaville|Rick Astley|Village People|Earth, Wind & Fire|Chic|Soft Cell|Prince|George Michael|Phil Collins|Toto|Bonnie Tyler') },
  indie: { name: 'Инди и альтернатива', q: 'indie', artists: L('Arctic Monkeys|Tame Impala|The Neighbourhood|Lana Del Rey|Hozier|MGMT|Foster The People|Gorillaz|Florence + The Machine|Twenty One Pilots|The 1975|Cigarettes After Sex|The Strokes|Franz Ferdinand|Placebo|The Cranberries|Glass Animals|alt-J|M83|Bastille|Måneskin|Mitski|TV Girl|Beach House') },
  latin: { name: 'Латино', q: 'latin', artists: L('Luis Fonsi|Daddy Yankee|Shakira|Bad Bunny|J Balvin|Enrique Iglesias|KAROL G|Maluma|Rosalía|Ricky Martin|Don Omar|Ozuna|Peso Pluma|Danza Kuduro|Rauw Alejandro|Marc Anthony|Santana|Jennifer Lopez').filter((x) => x !== 'Danza Kuduro') },
  kpop: { name: 'K-pop', q: 'k-pop', artists: L('BTS|BLACKPINK|PSY|Stray Kids|TWICE|EXO|NewJeans|aespa|LE SSERAFIM|IVE|SEVENTEEN|ITZY|BIGBANG|Red Velvet|i-dle|TOMORROW X TOGETHER|ENHYPEN|ROSÉ|JENNIE|Jung Kook') },
  rurap: { name: 'Русский рэп', q: 'русский рэп', ru: true, artists: L('Баста|Каста|Oxxxymiron|Скриптонит|Miyagi & Andy Panda|Макс Корж|Noize MC|MORGENSHTERN|FACE|Pharaoh|Хаски|Тимати|ЛСП|Элджей|Big Baby Tape|Macan|Триагрутрика|Гуф|Centr|Т-Fest|Kizaru|Джизус|Feduk|Смоки Мо|OG Buda|Markul|Jah Khalib') },
  rurock: { name: 'Русский рок', q: 'русский рок', ru: true, artists: L('Кино|Король и Шут|ДДТ|Сплин|Би-2|Земфира|Мумий Тролль|Наутилус Помпилиус|Агата Кристи|Ария|Ленинград|Аквариум|Алиса|Чайф|Машина Времени|Гражданская Оборона|Звери|Ночные Снайперы|Lumen|Порнофильмы|Смысловые Галлюцинации|Танцы Минус|Браво|Сектор Газа|Танцы Плюс|The Чиж & Co|Пилот|Louna').filter((x) => x !== 'Танцы Плюс') },
  rupop: { name: 'Русская поп-музыка', q: 'русские хиты', ru: true, artists: L('Руки Вверх|Иванушки International|ВИА Гра|Ёлка|Дима Билан|МакSим|Zivert|Мот|t.A.T.u.|Serebro|Время и Стекло|Валерий Меладзе|Алла Пугачёва|Филипп Киркоров|Artik & Asti|JONY|HammAli & Navai|Ани Лорак|Винтаж|Градусы|Quest Pistols|IOWA|Little Big|Монеточка|Cream Soda|Мираж|Ласковый май|Комбинация|Hi-Fi|Отпетые Мошенники|Дискотека Авария|ANNA ASTI|Мари Краймбрери') },
  ua: { name: 'Украинские хиты', q: 'українські хіти', ru: true, artists: L('Океан Ельзи|Скрябін|The Hardkiss|KALUSH|Бумбокс|Один в каное|Антитіла|Артем Пивоваров|DOROFEEVA|Jerry Heil|alyona alyona|ТНМК|Тіна Кароль|MONATIK|Друга Ріка|KAZKA|Go_A|Klavdia Petrivna|Wellboy|СКАЙ|Воплі Відоплясова|Без Обмежень|Kola|Ruslana|Время и Стекло|YAKTAK|Христина Соловій|Плач Єремії') },
};

// У старых артистов в каталогах часто стоят даты сборников. Песня, «вышедшая» позже этого года, датирована неверно.
const UNTIL = Object.fromEntries(L('Кино:1991|Ласковый май:1992|Комбинация:1998|Мираж:1992|Сектор Газа:2000|Гражданская Оборона:2007|Наутилус Помпилиус:1997|Агата Кристи:2010|Король и Шут:2013|Иванушки International:2006|Hi-Fi:2005|Отпетые Мошенники:2005|Дискотека Авария:2012|Nirvana:1994|Queen:1995|The Beatles:1970|Led Zeppelin:1982|Wham!:1986|Modern Talking:2003|Bee Gees:2001|Boney M.:1986|2Pac:2006|The Notorious B.I.G.:1999|Michael Jackson:2014|Whitney Houston:2009|Pink Floyd:1994|Marvin Gaye:1985|Ray Charles:2004|Aretha Franklin:1998|Amy Winehouse:2011|Donna Summer:2008|Eurythmics:1999|Dire Straits:1991|Destiny\'s Child:2005|Spice Girls:2000|Black Sabbath:2013|Pantera:2000|a-ha:2009|Bad Boys Blue:1999|C.C. Catch:1989|Village People:1985|Gloria Gaynor:1990').map((x) => { const i = x.lastIndexOf(':'); return [translit(x.slice(0, i)), +x.slice(i + 1)]; }));
const XMAS = /christmas|xmas|x-mas|jingle|santa|let it snow|рождеств|новый год|новогод|ёлочка|різдв|щедрик/i;
const FRENCH = /\b(les|des|je|tu|est|c'est|nous|où|et|une|moi|toi|mon|qui|que|pour|dans|sur|du|au|j'ai|vivants)\b|[èêàùçœ]/i;
const KNOWN = new Map(); // нормализованное имя → русскоязычный ли артист
for (const g of Object.values(GENRES)) for (const a of g.artists) KNOWN.set(translit(a), !!g.ru);

const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const mapLimit = async (list, n, fn) => { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]).catch(() => null); } })); return out; };
const cyr = (s) => /[а-яіїєґ]/i.test(s);
const songKey = (t) => translit(t.artist) + '|' + translit(cleanTitle(t.title).replace(/[([].*$/, ''));

const artistCache = new Map();
async function findArtists(q) {
  const r = await deezer('search/artist?limit=12&q=' + encodeURIComponent(q));
  return (r.data || []).map((a) => ({ id: a.id, name: a.name, fans: a.nb_fan || 0, picture: a.picture_medium || '' }));
}
async function artistByName(name) {
  if (artistCache.has(name)) return artistCache.get(name);
  const list = await findArtists(name);
  const a = list.filter((x) => norm(x.name) === norm(name) || translit(x.name) === translit(name)).sort((x, y) => y.fans - x.fans)[0] || null;
  if (list.length) artistCache.set(name, a);
  return a;
}
const topCache = new Map();
async function topTracks(artist, limit) {
  const key = artist.id + ':' + limit;
  if (!topCache.has(key)) {
    const r = await deezer(`artist/${artist.id}/top?limit=${limit}`);
    const seen = new Set();
    const list = (r.data || []).filter((t) => t.preview && !isAlt(t.title) && !XMAS.test(t.title) && t.artist?.id === artist.id).map(fromDeezer)
      .filter((t) => { const k = songKey(t); return !seen.has(k) && seen.add(k); })
      .sort((a, b) => b.rank - a.rank);
    if (!list.length) return [];
    // Малоизвестные песни даже у известного артиста отсекаем
    const floor = list[Math.min(2, list.length - 1)].rank * 0.55;
    topCache.set(key, list.filter((t) => t.rank >= floor));
  }
  return topCache.get(key);
}

// Год выхода: у переизданий в каталогах стоит поздняя дата, поэтому берём самую раннюю из двух источников.
const yearCache = new Map();
const itunesArtist = new Map();
let itunesPause = 0;
// Годы не меняются, поэтому храним их между запусками
let yearsFile = null, yearsTimer = null;
function useCache(file) {
  yearsFile = file;
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) itunesArtist.set(k, new Map(Object.entries(v))); } catch { /* первого кэша ещё нет */ }
}
function saveYears() {
  if (!yearsFile) return;
  clearTimeout(yearsTimer);
  yearsTimer = setTimeout(() => fs.writeFile(yearsFile, JSON.stringify(Object.fromEntries([...itunesArtist].map(([k, m]) => [k, Object.fromEntries(m)]))), () => {}), 1000);
}
const itunesFlight = new Map();
function itunesYears(artistName) {
  const k = translit(artistName);
  if (itunesArtist.has(k)) return itunesArtist.get(k);
  if (!itunesFlight.has(k)) itunesFlight.set(k, loadYears(artistName, k).finally(() => itunesFlight.delete(k)));
  return itunesFlight.get(k);
}
async function loadYears(artistName, k) {
  if (Date.now() < itunesPause) return new Map();
  const res = await itunes({ term: artistName, attribute: 'artistTerm', limit: 200 }).catch(() => null);
  if (!res) { itunesPause = Date.now() + 60000; return new Map(); }
  const m = new Map();
  for (const t of res) {
    const y = Number((t.releaseDate || '').slice(0, 4));
    const key = translit(cleanTitle(t.trackName).replace(/[([].*$/, ''));
    if (y > 1920 && translit(t.artistName).includes(k)) m.set(key, Math.min(y, m.get(key) || 9999));
  }
  itunesArtist.set(k, m);
  saveYears();
  return m;
}
async function yearOf(t) {
  if (yearCache.has(t.key)) return yearCache.get(t.key);
  const m = await itunesYears(t.artist);
  const a = m.get(translit(t.title.replace(/[([].*$/, ''))) || 9999;
  // Второй источник нужен, только если первый не знает песню
  const d = a === 9999 ? await deezer('track/' + t.deezerId).catch(() => null) : null;
  const y = Math.min(a, Number((d?.release_date || '').slice(0, 4)) || 9999);
  const until = UNTIL[translit(t.artist)] || 9999;
  const r = y === 9999 || y > until ? { year: 0, sure: true } : { year: y, sure: a !== 9999 };
  if (d?.id || a !== 9999) yearCache.set(t.key, r);
  return r;
}

// Хиты года: трек, который встречается в нескольких независимых плейлистах «hits <год>».
const hitsCache = new Map();
const fansCache = new Map();
async function famous(t) {
  if (KNOWN.has(translit(t.artist))) return true;
  if (FRENCH.test(t.title) || FRENCH.test(t.artist)) return false;
  if (cyr(t.artist + t.title)) return t.votes >= 3;
  if (t.votes < 4 || t.rank < 600000) return false;
  if (!fansCache.has(t.artistId)) fansCache.set(t.artistId, (await deezer('artist/' + t.artistId)).nb_fan || 0);
  return fansCache.get(t.artistId) >= 150000;
}
async function yearHits(year, q) {
  const key = year + q;
  if (hitsCache.has(key)) return hitsCache.get(key);
  const r = await deezer(`search/playlist?limit=30&q=${encodeURIComponent(q + ' ' + year)}`);
  const lists = (r.data || []).filter((p) => {
    const ys = p.title.match(/\b(19|20)\d\d\b/g) || [];
    return ys.length === 1 && +ys[0] === year && p.nb_tracks >= 15 && p.nb_tracks <= 400;
  }).slice(0, 6);
  const packs = await mapLimit(lists, 4, (p) => deezer(`playlist/${p.id}/tracks?limit=100`));
  const count = new Map();
  for (const p of packs) {
    const once = new Set();
    for (const raw of p?.data || []) {
      if (!raw.preview || isAlt(raw.title) || XMAS.test(raw.title)) continue;
      const t = fromDeezer(raw), k = songKey(t);
      if (once.has(k)) continue;
      once.add(k);
      const c = count.get(k);
      if (!c) count.set(k, { t, n: 1 }); else { c.n++; if (t.rank > c.t.rank) c.t = t; }
    }
  }
  const out = [...count.values()].filter((c) => c.n >= 2).sort((a, b) => b.n - a.n || b.t.rank - a.t.rank).slice(0, 60).map((c) => ({ ...c.t, hint: year, votes: c.n }));
  const ok = await mapLimit(out, 6, famous);
  const res = out.filter((_, i) => ok[i]);
  if (res.length) hitsCache.set(key, res);
  return res;
}

// opts: { genres:[], artists:[{id,name}], from, to, region:'any'|'world'|'ru', count, exclude:Set }
async function pickAuto(opts) {
  const count = opts.count;
  const now = new Date().getFullYear();
  const from = opts.from || 0, to = opts.to || 0;
  const years = !!(from || to);
  const y0 = from || 1950, y1 = Math.min(to || now, now);
  const exclude = opts.exclude || new Set();
  const chosen = [], keys = new Set(), perArtist = new Map();
  const byArtist = opts.artists?.length > 0;
  const cap = byArtist ? Infinity : 2;

  const take = (t) => {
    const k = songKey(t), a = translit(t.artist);
    if (chosen.length >= count || keys.has(k) || exclude.has(k) || (perArtist.get(a) || 0) >= cap) return;
    keys.add(k); perArtist.set(a, (perArtist.get(a) || 0) + 1);
    chosen.push({ ...t, audio: 'preview' });
  };
  // Проверяет годы пачками и добирает нужное количество
  const takeInYears = async (list, trustHint) => {
    for (let i = 0; i < list.length && chosen.length < count; i += 8) {
      const part = list.slice(i, i + 8);
      const ys = await mapLimit(part, 8, yearOf);
      part.forEach((t, j) => {
        const y = ys[j] || { year: 0, sure: false };
        if (y.year >= y0 && y.year <= y1) take({ ...t, year: y.year });
        // iTunes не ответил, дата Deezer может быть датой переиздания: верим плейлистам.
        else if (trustHint && !y.sure && t.votes >= 3 && y.year > y1) take({ ...t, year: t.hint });
      });
    }
  };

  if (byArtist) {
    const packs = await mapLimit(opts.artists.slice(0, 20), 5, (a) => topTracks(a, years ? 60 : 30));
    // По кругу, чтобы каждому артисту досталось поровну
    const queues = packs.map((p) => shuffle((p || []).slice(0, years ? 60 : Math.max(20, Math.ceil(count / opts.artists.length) + 5))));
    const mixed = [];
    for (let i = 0; queues.some((q) => q[i]); i++) queues.forEach((q) => q[i] && mixed.push(q[i]));
    if (years) await takeInYears(mixed); else mixed.forEach(take);
  } else {
    const allowed = Object.keys(GENRES).filter((g) => opts.region === 'ru' ? GENRES[g].ru : opts.region === 'world' ? !GENRES[g].ru : true);
    let genres = (opts.genres || []).filter((g) => GENRES[g]);
    const anyGenre = !genres.length;
    if (anyGenre) genres = allowed;
    if (years) {
      // Сначала хиты конкретных лет
      const span = shuffle(Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i)).slice(0, 5);
      const names = new Set(genres.flatMap((g) => GENRES[g].artists).map(translit));
      const qs = anyGenre ? (opts.region === 'ru' ? ['русские хиты'] : opts.region === 'world' ? ['hits'] : ['hits', 'русские хиты']) : [...new Set(genres.map((g) => (GENRES[g].ru ? GENRES[g].q : 'hits')))].slice(0, 3);
      const fits = (t) => (anyGenre
        ? (opts.region === 'world' ? !cyr(t.artist + t.title) && !KNOWN.get(translit(t.artist)) : opts.region === 'ru' ? cyr(t.artist + t.title) || KNOWN.get(translit(t.artist)) === true : true)
        : names.has(translit(t.artist)));
      const per = Math.max(3, Math.ceil(count / Math.min(span.length, 3)));
      for (let i = 0; i < span.length && chosen.length < count; i += 2) {
        const packs = await mapLimit(span.slice(i, i + 2).flatMap((y) => qs.map((q) => [y, q])), 3, ([y, q]) => yearHits(y, q));
        await takeInYears(shuffle(packs.flatMap((p) => shuffle((p || []).filter(fits)).slice(0, per + 2))), true);
      }
    }
    // Самые известные треки известных артистов
    const artists = shuffle([...new Set(genres.flatMap((g) => shuffle(GENRES[g].artists).slice(0, anyGenre ? 10 : 99)))]);
    for (let i = 0; i < artists.length && chosen.length < count; i += 8) {
      const found = (await mapLimit(artists.slice(i, i + 8), 4, artistByName)).filter(Boolean);
      const packs = await mapLimit(found, 4, (a) => topTracks(a, years ? 50 : 15));
      if (years) await takeInYears(shuffle(packs.flatMap((p) => shuffle((p || []).slice(0, 24)).slice(0, 8))));
      else {
        const first = packs.map((p) => shuffle((p || []).slice(0, 8)));
        shuffle(first.map((p) => p[0]).filter(Boolean)).forEach(take);
        if (i + 8 >= artists.length) first.forEach((p) => p.slice(1).forEach(take));
      }
    }
  }
  if (!chosen.length) throw new UserError('Не нашлось популярных песен под такие фильтры. Расширь годы или добавь жанр.');
  return shuffle(chosen);
}

const genreList = () => Object.entries(GENRES).map(([id, g]) => ({ id, name: g.name, ru: !!g.ru }));
module.exports = { useCache, pickAuto, findArtists, genreList, songKey, GENRES, artistByName };
