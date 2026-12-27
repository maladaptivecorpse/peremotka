'use strict';
// Живая проверка внешних сервисов: npm run test:api
const music = require('../src/main/music'), pool = require('../src/main/pool');
const show = (l) => l.map((t) => `${t.artist} – ${t.title}${t.year ? ' ' + t.year : ''}${t.rank ? ' [' + Math.round(t.rank / 1000) + ']' : ''}`).join('\n   ');
const jobs = {
  search: async () => show((await music.search('кукла колдуна')).slice(0, 3)),
  spotifyPlaylist: async () => { const r = await music.importLink('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=x'); const p = await music.prepare(r.tracks[0]); const a = await music.resolveAudio(p); return `${r.name} ${r.tracks.length}\n   ${show(r.tracks.slice(0, 3))}\n   ${a.type} ${(await music.download(a.url)).byteLength}`; },
  spotifyTrack: async () => { const r = await music.importLink('https://open.spotify.com/intl-ru/track/60a0Rd6pjrkxjPbaKzXjfq'); const d = await music.download(r.tracks[0].preview); return show(r.tracks) + ' ' + r.tracks[0].cover + ' raw ' + d.byteLength; },
  ytPlaylist: async () => { const r = await music.importLink('https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI'); const p = await Promise.all(r.tracks.slice(0, 12).map((t) => music.prepare(t))); return `${r.name} ${r.tracks.length}\n   ${p.map((t, i) => `${r.tracks[i].artist} – ${r.tracks[i].title} => ${t.audio} ${t.artist} – ${t.title}`).join('\n   ')}`; },
  ytVideo: async () => { const r = await music.importLink('https://youtu.be/kXYiU_JCYtU?si=a'); return show(r.tracks) + ' => ' + show([await music.prepare(r.tracks[0])]); },
  yandex: async () => (await Promise.all(['https://music.yandex.ru/users/yamusic-top/playlists/1076', 'https://music.yandex.ru/playlists/ch.448df3eb-daee-408a-a60a-252259db2f3b', 'https://music.yandex.ru/album/4766', 'https://music.yandex.ru/album/4766/track/57730', 'https://music.yandex.ru/artist/9262'].map(async (l) => { const r = await music.importLink(l), p = await music.prepare(r.tracks[0]); return `${r.name} ${r.tracks.length}: ${show([p])} ${p.audio} ${p.cover}`; }))).join('\n   '),
  soundcloud: async () => (await Promise.all(['https://soundcloud.com/forss/sets/soulhack', 'https://soundcloud.com/forss/flickermood', 'https://soundcloud.com/forss', 'https://soundcloud.com/forss/likes', 'https://soundcloud.com/skrillex/tracks'].map(async (l) => { const r = await music.importLink(l), p = await Promise.all(r.tracks.slice(0, 4).map((t) => music.prepare(t))); return `${r.name} ${r.tracks.length}: ` + p.map((t) => t.artist + ' – ' + t.title + ' ' + t.audio).join('; '); }).map((x) => x.catch((e) => 'ОШИБКА ' + e.message)))).join('\n   '),
  full: async () => { const L = (await Promise.all(['queen bohemian rhapsody', 'сплин выхода нет', 'adele hello', 'david guetta titanium', 'miyagi andy panda kosandra', 'кино группа крови', 'eminem lose yourself', 'баста сансара'].map((q) => music.search(q)))).map((r) => r[0]); return (await Promise.all(L.map(async (t) => { const f = await music.findFull(t); return `${t.artist} – ${t.title} ${t.duration} с => ${f.map((x) => x.ytId + ':' + x.duration).join(' ') || 'НЕТ'}`; }))).join('\n   '); },
  autoRock: async () => show(await pool.pickAuto({ genres: ['rock'], count: 10 })),
  autoRuRap: async () => show(await pool.pickAuto({ genres: ['rurap', 'rurock'], count: 10 })),
  auto80: async () => show(await pool.pickAuto({ from: 1980, to: 1989, region: 'world', count: 10 })),
  auto2016: async () => show(await pool.pickAuto({ from: 2016, to: 2016, count: 10 })),
  autoPop00: async () => show(await pool.pickAuto({ genres: ['pop'], from: 2000, to: 2009, count: 10 })),
  autoRu00: async () => show(await pool.pickAuto({ genres: ['rupop'], from: 2000, to: 2009, count: 10 })),
  autoArtist: async () => show(await pool.pickAuto({ artists: [await pool.artistByName('Queen'), await pool.artistByName('Кино')], count: 8 })),
  allArtists: async () => { const miss = []; const all = [...new Set(Object.values(pool.GENRES).flatMap((g) => g.artists))]; let i = 0; await Promise.all(Array.from({ length: 6 }, async () => { while (i < all.length) { const n = all[i++]; const a = await pool.artistByName(n); if (!a || a.fans < 3000) miss.push(n + ':' + (a?.fans ?? '-')); } })); return `${all.length}, слабые: ${miss.join(', ')}`; },
};
(async () => {
  const only = process.argv.slice(2);
  for (const k of only.length ? only : Object.keys(jobs).filter((x) => x !== 'allArtists')) {
    const t = Date.now();
    try { console.log(`# ${k}\n   ${await jobs[k]()}\n   ${Date.now() - t} мс`); } catch (e) { console.log(`# ${k} ОШИБКА ${e.stack}`); process.exitCode = 1; }
  }
})();
