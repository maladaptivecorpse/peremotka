'use strict';
// Очередь для режима «1 на 1»: песни из указанных плейлистов, каждая не больше одного раза
const { translit, cleanTitle, sameSong, norm } = require('./match');

const titleKey = (t) => { const c = cleanTitle(t.title), s = c.replace(/[([{][^)\]}]*[)\]}]/g, ' ').replace(/\s+[-–—]\s+.*$/, ''); return translit(norm(s) ? s : c) || norm(c); };
const twin = (a, b) => (a.deezerId && a.deezerId === b.deezerId) || (sameSong(a, b) && sameSong(b, a));

// Одна песня из разных плейлистов и сервисов считается за одну. Сравниваем только песни с одинаковым названием: у разных артистов оно может совпасть
function unique(tracks, groups = new Map()) {
  const out = [];
  for (const t of tracks) {
    const k = titleKey(t), g = groups.get(k) || [];
    if (g.some((x) => twin(x, t))) continue;
    g.push(t); groups.set(k, g); out.push(t);
  }
  return out;
}

function shuffle(a, rnd) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// load(url) → { tracks }, prepare(track) → трек со звуком. played: песни прошлых партий, они идут в ход, только когда новых не осталось
async function pickDuel({ lists, count, played = [], load, prepare, rnd = Math.random }) {
  const got = await Promise.allSettled(lists.map((l) => load(l.url)));
  const failed = lists.filter((_, i) => got[i].status === 'rejected').map((l) => l.name);
  const all = got.flatMap((r) => (r.status === 'fulfilled' ? r.value.tracks : []));
  if (!all.length) throw got.find((r) => r.status === 'rejected')?.reason || new Error('В плейлистах нет песен.');
  const songs = unique(all), old = new Map();
  unique(played, old);
  const isOld = (t) => (old.get(titleKey(t)) || []).some((x) => twin(x, t));
  const queue = [...shuffle(songs.filter((t) => !isOld(t)), rnd), ...shuffle(songs.filter(isOld), rnd)];
  const chosen = [];
  for (let i = 0; i < queue.length && chosen.length < count;) {
    const part = queue.slice(i, i += Math.min(6, count - chosen.length));
    const ready = await Promise.all(part.map((t) => prepare(t).catch(() => null)));
    // Каталог мог привести две разные записи к одной песне, поэтому сверяем ещё раз
    ready.forEach((t, k) => { if (t && !chosen.some((x) => twin(x, t) || twin(x, part[k]))) chosen.push({ ...t, start: 0 }); });
    if (i >= 150 && !chosen.length) break;
  }
  if (!chosen.length) throw new Error('Для песен из этих плейлистов не нашлось звука. Попробуй другой плейлист.');
  return { tracks: chosen, total: songs.length, repeats: all.length - songs.length, failed };
}
module.exports = { pickDuel, unique };
