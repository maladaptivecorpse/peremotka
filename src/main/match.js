'use strict';
// Нормализация названий и проверка ответов.

const TR = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ж:'zh',з:'z',и:'i',й:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sh',ъ:'',ы:'i',ь:'',э:'e',ю:'u',я:'a',і:'i',ї:'i',є:'e',ґ:'g',ў:'u' };

const strip = (s) => String(s || '').toLowerCase()
  .replace(/й/g, 'и').normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
  .replace(/ё/g, 'е').replace(/&/g, ' and ').replace(/\$/g, 's').replace(/['’`´"«»“”]/g, '');

const norm = (s) => strip(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Приводит кириллицу и латиницу к одному грубому виду: «Намб» ~ «namb», «Sansara» = «Сансара».
const translit = (s) => norm(s).replace(/[а-яіїєґў]/g, (c) => TR[c] ?? c)
  .replace(/y/g, 'i').replace(/kh/g, 'h').replace(/ts/g, 'c').replace(/ph/g, 'f').replace(/ck/g, 'k')
  .replace(/iu/g, 'u').replace(/ia/g, 'a').replace(/(.)\1+/g, '$1').replace(/ /g, '');

const JUNK = /\b(official|video|audio|lyrics?|lyric|remaster(ed)?|version|edit|mix|remix|live|hd|hq|4k|mv|m\/v|feat\.?|ft\.?|featuring|bonus|explicit|clean|mono|stereo|deluxe|visuali[sz]er|soundtrack|ost|prod\.?|премьера|клип|трек|текст|аудио|видео|версия|при уч\w*|кліп|прем.?єра)\b|премьера|клип|кліп|аудио|видео|прем.?єра|(19|20)\d\d/i;

// Хвост после тире: «- Remastered 2011», «- Radio Edit», «- Live at…», но не «- With Or Without You».
const TAIL = /^(?:(?:19|20)\d\d\s+)?(?:remaster|live\s+(?:at|from|in|on|version)|live$|bonus|from\s+["“«]|from\s+the\s+(?:series|movie|film|motion|original)\b|feat|ft\.|official|lyric|audio|video|radio|single|album|acoustic|prod)|(?:version|edit|mix|remix|remaster(?:ed)?(?:\s+\d{4})?|video|audio|lyrics|soundtrack|клип|видео|аудио|премьера.*)$/i;
const START = /^[([{]\s*(?:with|from|из)\b|^[([{]\s*из\s/i;

function cleanTitle(raw) {
  let t = String(raw || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/[([{][^)\]}]*[)\]}]/g, (m) => (JUNK.test(m) || START.test(m) ? ' ' : m)).replace(/\s+/g, ' ').trim();
  t = t.replace(/\s+(feat\.?|ft\.?|featuring|при уч\S*)\s.*$/i, '');
  t = t.replace(/\s+[-–—|/]\s+([^-–—|]*)$/, (m, tail) => (TAIL.test(tail.trim()) ? '' : m));
  t = t.replace(/\s+(official\s+)?(music\s+|lyrics?\s+|performance\s+)?(video|audio|m\/v|mv)(\s+@\S+)?$/i, '').replace(/\s+/g, ' ').trim();
  return t || String(raw || '').trim();
}

const cleanArtist = (a) => String(a || '').replace(/\s*-\s*topic$/i, '').replace(/\s*(VEVO|Official|Oficial|Music)$/, '').trim();

// Приглашённые артисты из сырого названия: «Titanium (feat. Sia)» → «Sia»
function featOf(raw) {
  const s = String(raw || '');
  const m = s.match(/(?:^|[\s([{])(?:feat\.?|ft\.?|featuring|при уч\S*)\s+([^()[\]{}|"«»“”]+)/i) || s.match(/[([{]\s*with\s+([^()[\]{}]+)[)\]}]/i);
  const name = m ? m[1].replace(/\s+[-–—]\s.*$/, '').replace(/[\s,.&-]+$/, '').trim() : '';
  return JUNK.test(name) ? '' : name;
}

// Дописывает к исполнителю тех, кого в строке ещё нет
function joinArtists(artist, more) {
  let out = String(artist || '').trim();
  for (const a of more.filter(Boolean)) {
    const known = new Set(splitArtists(out).map(translit));
    const fresh = known.has(translit(a)) ? [] : splitArtists(a).slice(2).filter((x) => !known.has(translit(x)));
    const whole = splitArtists(a).slice(2).length === fresh.length;
    const add = whole ? a : fresh.join(', ');
    if (add && !known.has(translit(a))) out = out ? out + ', ' + add : add;
  }
  return out;
}

// «Artist - Title (Official Video)» → { artist, title }
function parseVideoTitle(raw, channel) {
  const full = String(raw || '').replace(/\s+/g, ' ').trim();
  const t = full.replace(/\s*[|｜].*$/, '').trim() || full;
  const ch = cleanArtist(channel), feat = featOf(full);
  const unq = (s) => s.replace(/^["«“‘'](.+?)["»”’'].*$/, '$1').trim();
  const m = t.match(/^(.+?)(?:\s+[-–—]\s*|\s*[–—]\s*)(.+)$/);
  if (m) {
    let artist = m[1].replace(/\s+(feat\.?|ft\.?)\s.*$/i, ''), title = unq(cleanTitle(m[2]));
    // Иногда наоборот: «BELLAKEO - Peso Pluma»: узнаём артиста по каналу.
    const c = translit(ch);
    if (c.length > 2 && translit(title).includes(c) && !translit(artist).includes(c)) [artist, title] = [title, cleanTitle(artist)];
    if (artist.trim() && title) return { artist: joinArtists(artist, [feat]), title };
  }
  const q = t.match(/^(.{2,}?)\s*:?\s*[«"“‘](.+?)[»"”’]/);
  if (q) return { artist: joinArtists(q[1].replace(/\s+(feat\.?|ft\.?)\s.*$/i, ''), [feat]), title: cleanTitle(q[2]) };
  return { artist: joinArtists(ch, [feat]), title: unq(cleanTitle(t)) };
}

// Расстояние Левенштейна для строк или массивов; больше max не считает и возвращает Infinity.
function lev(a, b, max, same = (x, y) => x === y) {
  if (Math.abs(a.length - b.length) > max) return Infinity;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (same(a[i - 1], b[j - 1]) ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return Infinity;
    prev = cur;
  }
  return prev[b.length] <= max ? prev[b.length] : Infinity;
}

// Звуки слова: согласные по одной, подряд идущие гласные вместе.
const sounds = (s) => translit(s).replace(/ks|x/g, 'ks').replace(/c(?=[ei])/g, 's').replace(/[qc](?!h)/g, 'k').replace(/w/g, 'v').replace(/dzh|j/g, 'j').replace(/th/g, 't').replace(/z(?!h)/g, 's').match(/[aeiou]+|[^aeiou]/g) || [];
// Какой гласной русский игрок может записать английскую букву: numb → намб, baby → бейби, love → лав
const HEARD = { a: 'aeo', e: 'ei', i: 'ia', o: 'oau', u: 'ua' };
const sameSound = (g, t) => g === t || (HEARD[t[0]] !== undefined && [...t].some((v) => HEARD[v].includes(g[0])));

const tolerance = (n) => (n < 5 ? 0 : n < 10 ? 1 : n < 17 ? 2 : 3);

function variants(title) {
  const out = new Set();
  const add = (s) => { if (norm(s)) out.add(s); };
  const c = cleanTitle(title);
  add(c); add(title);
  add(c.replace(/[([{][^)\]}]*[)\]}]/g, ' ')); // без скобок
  // «Tokyo - Sped Up»: достаточно назвать саму песню
  const v = c.match(/^(.+?)\s+[-–—]\s+(?:sped|speed|slowed|instrumental|lo-?fi|interlude|original|оригинал|studio|(?:[^\s\-–—]+\s+)?ver\.?$|demo$|live studio\b|remix|spider-man|.* flip$)/i);
  if (v) { add(v[1]); add(v[1].replace(/[([{][^)\]}]*[)\]}]/g, ' ')); }
  const slow = c.match(/^(.+?)\s+(?:slowed|sped up)(?:\s*(?:and|&|\+)\s*reverb(?:ed)?)?$/i);
  if (slow) add(slow[1]);
  // «러시안 룰렛 Russian Roulette»: название записано на двух языках, хватит одного
  if (/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(c) && /[a-zа-яё]{3}/i.test(c)) add(c.replace(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+/g, ' ').replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim());
  for (const m of c.matchAll(/[([{]([^)\]}]{3,})[)\]}]/g)) if (!ALT.test(m[1])) add(m[1]);
  return [...out];
}

const digits = (s) => (s.match(/\d+/g) || []).join();

function compare(guess, target) {
  const g = norm(guess), t = norm(target);
  if (!g || !t) return 'no';
  if (g === t) return 'yes';
  const g1 = g.replace(/ /g, ''), t1 = t.replace(/ /g, '');
  if (g1 === t1) return 'yes';
  const sameDigits = digits(g) === digits(t);
  let near = false;
  for (const [a, b] of [[g1, t1], [translit(guess), translit(target)]]) {
    if (!a || !b) continue;
    if (a === b && b.length >= 2) return 'yes';
    const tol = tolerance(b.length);
    const d = lev(a, b, tol + 2);
    // В коротком слове другая первая буква — это другое слово: oasis / basis
    if (d <= tol && sameDigits && (b.length >= 10 || a[0] === b[0])) return 'yes';
    if (b.length >= 4 && d <= tol + 1) near = true;
  }
  // Английское название, записанное кириллицей на слух
  if (/[а-яё]/i.test(guess) && !/[а-яёіїєґ]/i.test(target) && sameDigits) {
    const a = sounds(guess), full = sounds(norm(target).replace(/\bmichael/g, 'maikl'));
    const forms = [full];
    if (/[^aeiou\s]e$/i.test(String(target).trim())) forms.push(full.slice(0, -1)); // немая e: paradise → парадайз
    const quiet = norm(target).replace(/([aeiou])h(?=[aeiou])/g, '$1'); // rihanna → рианна
    if (quiet !== norm(target)) forms.push(sounds(quiet));
    for (const b of forms) {
      if (b.length < 4) continue;
      const tol = Math.floor(b.length / 9), d = lev(a, b, tol + 1, sameSound);
      if (d <= tol) return 'yes';
      if (b.length >= 5 && d <= tol + 1) near = true;
    }
  }
  const words = t.split(' ').filter((w) => w.length >= 4);
  const gw = new Set(g.split(' '));
  if (words.length >= 2 && words.some((w) => gw.has(w))) near = true;
  return near ? 'near' : 'no';
}

function best(guess, targets) {
  let r = 'no';
  for (const t of targets) {
    const c = compare(guess, t);
    if (c === 'yes') return 'yes';
    if (c === 'near') r = 'near';
  }
  return r;
}

const splitArtists = (a) => {
  const s = String(a || '');
  return [s, s.replace(/[&,]/g, ' '), ...s.split(/\s*(?:,|&|;|\bfeat\.?|\bft\.?|\bx\b|\/)\s*/i)].filter((x) => norm(x));
};

// → { title: 'yes'|'near'|'no', artist: bool }
function checkGuess(raw, track) {
  const guess = String(raw).replace(/(^|\s)(feat|ft|featuring|фит|при участии)\.?(?=\s)/gi, ' ');
  const titles = variants(track.title);
  const artists = splitArtists(track.artist);
  let title = best(guess, titles);
  let artist = best(guess, artists) === 'yes';
  if (title !== 'yes') {
    // «Артист - Название» и «Название артист» одной строкой: обе части должны быть верными сами по себе
    const w = norm(guess).split(' ');
    for (let i = 1; i < w.length; i++) {
      const l = w.slice(0, i).join(' '), r = w.slice(i).join(' ');
      if (best(l, artists) === 'yes' && best(r, artists) === 'yes') artist = true;
      if ((best(l, artists) === 'yes' && best(r, titles) === 'yes') || (best(l, titles) === 'yes' && best(r, artists) === 'yes')) { title = 'yes'; artist = true; break; }
    }
  }
  return { title, artist };
}

// Один ли это трек (для поиска соответствия в каталоге)
function sameSong(a, b) {
  const t = variants(a.title).some((x) => best(x, variants(b.title)) === 'yes');
  if (!t) return false;
  if (!norm(a.artist)) return true;
  return splitArtists(a.artist).some((x) => best(x, splitArtists(b.artist)) === 'yes');
}

const ALT = /\b(live|remix|karaoke|sped up|slowed|nightcore|acoustic|instrumental|cover|tribute|demo|mixed|reprise|a cappella|8d|commentary|medley|interlude|intro|skit)\b|концерт|караоке|ремикс|акустик|наживо/i;
const isAlt = (s) => ALT.test(String(s || ''));

module.exports = { featOf, joinArtists, norm, translit, cleanTitle, cleanArtist, parseVideoTitle, checkGuess, sameSong, isAlt, compare };
