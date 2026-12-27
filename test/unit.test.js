'use strict';
const test = require('node:test'), assert = require('node:assert');
const { featOf, joinArtists, checkGuess, cleanTitle, parseVideoTitle } = require('../src/main/match');
const Stats = require('../src/ui/stats');
const { Game, cleanTrack, interleave } = require('../src/main/game');
const { parseLink, safeAudio, rankFull } = require('../src/main/music');
const { encodeCode, decodeCode } = require('../src/main/net');

test('проверка ответов', () => {
  const yes = [
    ['намб', 'Numb', 'Linkin Park'], ['numb', 'Numb', ''], ['билли джин', 'Billie Jean', ''], ['хеллоу', 'Hello', 'Adele'], ['linkin park numb', 'Numb', 'Linkin Park'], ['numb - linkin park', 'Numb', 'Linkin Park'],
    ['сансара', 'Sansara', 'Баста'], ['кукла калдуна', 'Кукла колдуна', 'Король и Шут'], ['bohemian rapsody', 'Bohemian Rhapsody - Remastered 2011', 'Queen'],
    ['знаешь ли ты', 'Znaesh` Li Ty', 'Maksim'], ['звезда по имени солнце', 'Звезда по имени Солнце', 'Кино'], ['old town road', 'Old Town Road (feat. Billy Ray Cyrus) (Remix)', 'Lil Nas X'],
    ["dont stop me now", "Don't Stop Me Now", 'Queen'], ['satisfaction', "(I Can't Get No) Satisfaction", 'The Rolling Stones'], ['мой рокнролл', 'Мой рок-н-ролл', 'Би-2'],
    ['елка', 'Ёлка', ''], ['1000 miles', '1000 miles', ''], ['smells like teen spirit', 'Smells Like Teen Spirit', 'Nirvana'],
  ];
  for (const [g, title, artist] of yes) assert.equal(checkGuess(g, { title, artist }).title, 'yes', `${g} → ${title}`);
  const no = [['numbers', 'Numb', ''], ['help', 'Hello', ''], ['1989', '1999', 'Prince'], ['a', 'Halo', ''], ['summer of 68', 'Summer of 69', ''], ['linkin park', 'Numb', 'Linkin Park'], ['да', 'Нет', ''], ['хелп', 'Hello', ''], ['намбер', 'Numb', '']];
  for (const [g, title, artist] of no) assert.notEqual(checkGuess(g, { title, artist }).title, 'yes', `${g} ≠ ${title}`);
  assert.equal(checkGuess('линкин парк', { title: 'Numb', artist: 'Linkin Park' }).artist, true);
  assert.equal(checkGuess('andy panda', { title: 'X', artist: 'Miyagi & Andy Panda' }).artist, true);
});

test('случайные слова не засчитываются', () => {
  const words = 'привет не для чтобы данные хз лол хуйло хили банка решение именно обманом перейдите basis below love the hello123 собака солнце дом я'.split(' ');
  const songs = [['Smooth Criminal', 'Michael Jackson'], ['Hello', 'Adele'], ['Halo', 'Beyoncé'], ['Paradise', 'Coldplay'], ['Yellow', 'Coldplay'], ['Wonderwall', 'Oasis'], ['Umbrella', 'Rihanna'], ['Stan', 'Eminem'], ['Bohemian Rhapsody - Remastered 2011', 'Queen'], ['Stay', 'The Kid LAROI & Justin Bieber'], ['Smells Like Teen Spirit', 'Nirvana'], ['Звезда по имени Солнце', 'Кино']];
  for (const [title, artist] of songs) for (const w of words) assert.deepEqual([w, title, checkGuess(w, { title, artist }).title, checkGuess(w, { title, artist }).artist], [w, title, checkGuess(w, { title, artist }).title === 'near' ? 'near' : 'no', false]);
  for (const [g, title, artist] of [['linkin park nu', 'Numb', 'Linkin Park'], ['abba son', 'SOS', 'ABBA'], ['acoustic', 'Numb (Acoustic)', 'Linkin Park']]) assert.notEqual(checkGuess(g, { title, artist }).title, 'yes', g);
  const heard = [['смус криминал', 'Smooth Criminal'], ['парадайз', 'Paradise'], ['амбрелла', 'Umbrella'], ['беливер', 'Believer'], ['токсик', 'Toxic'], ['зомби', 'Zombie'], ['крип', 'Creep'], ['бэд гай', 'Bad Guy'], ['покер фейс', 'Poker Face'], ['майкл джексон', 'Michael Jackson'], ['эминем', 'Eminem'], ['колдплей', 'Coldplay'], ['рианна', 'Rihanna'], ['нирвана', 'Nirvana'], ['йестердей', 'Yesterday'], ['майкл джексон смус криминал', 'Smooth Criminal']];
  const miss = heard.filter(([g, title]) => checkGuess(g, { title, artist: 'Michael Jackson' }).title !== 'yes').map((x) => x[0]);
  assert.deepEqual(miss, []);
});

test('приглашённые артисты', () => {
  for (const [raw, want] of [['Titanium (feat. Sia)', 'Sia'], ['Titanium (feat. Sia) [Remix]', 'Sia'], ['Song ft. A & B (Official Video)', 'A & B'], ['Stay (with Justin Bieber)', 'Justin Bieber'], ['With Or Without You', ''], ['Left Outside', ''], ['Song (with lyrics)', '']]) assert.equal(featOf(raw), want, raw);
  assert.equal(joinArtists('David Guetta', ['Sia', 'David Guetta', 'Sia']), 'David Guetta, Sia');
  assert.equal(joinArtists('Miyagi & Andy Panda', ['Miyagi', 'Andy Panda']), 'Miyagi & Andy Panda');
  assert.equal(joinArtists('A1', ['A1 & Sia']), 'A1, Sia');
  for (const raw of ['David Guetta - Titanium ft. Sia (Official Video)', 'David Guetta ft. Sia - Titanium', 'David Guetta - Titanium (feat. Sia)']) assert.deepEqual(parseVideoTitle(raw, 'David Guetta'), { artist: 'David Guetta, Sia', title: 'Titanium' }, raw);
  const t = { title: 'Titanium', artist: 'David Guetta, Sia' };
  for (const g of ['sia', 'Сия', 'david guetta', 'david guetta ft. sia', 'sia david guetta']) assert.deepEqual(checkGuess(g, t), { title: 'no', artist: true }, g);
  for (const g of ['sia titanium', 'titanium ft sia', 'david guetta ft. sia - titanium', 'david guetta titanium']) assert.deepEqual(checkGuess(g, t), { title: 'yes', artist: true }, g);
});

test('артисты из каталога доходят до хоста, но не до игроков', async () => {
  const { g, box, last, loadAll } = rig(2, { resolveAudio: async () => ({ type: 'url', url: 'u', start: 0, artists: ['Queen', 'Sia'] }) });
  g.receive('p0', { t: 'settings', settings: { mode: 'auto', rounds: 3 } });
  g.receive('p0', { t: 'start' });
  await loadAll();
  assert.equal(g.phase, 'playing');
  assert.ok(!JSON.stringify(box).includes('Sia'), 'утечка');
  g.receive('p1', { t: 'chat', text: 'sia' });
  assert.equal(g.players.get('p1').score, 200);
  g.reveal();
  assert.equal(last('p1').answer.artist, 'Queen, Sia');
  g.destroy();
});

test('чистка названий', () => {
  assert.equal(cleanTitle('Song - Radio Edit'), 'Song');
  assert.equal(cleanTitle('With Or Without You - Remastered 2007'), 'With Or Without You');
  assert.deepEqual(parseVideoTitle('U2 - With Or Without You (Official Music Video)', 'U2VEVO'), { artist: 'U2', title: 'With Or Without You' });
  assert.deepEqual(parseVideoTitle('Oasis - Live Forever', 'Oasis'), { artist: 'Oasis', title: 'Live Forever' });
  assert.deepEqual(parseVideoTitle('Becky G - POR EL CONTRARIO (Performance Video) ft. Ángela Aguilar', 'x'), { artist: 'Becky G, Ángela Aguilar', title: 'POR EL CONTRARIO' });
  assert.deepEqual(parseVideoTitle('ITZY "BORN TO BE" M/V @ITZY', 'JYP'), { artist: 'ITZY', title: 'BORN TO BE' });
  assert.deepEqual(parseVideoTitle('BELLAKEO (Video Oficial) - Peso Pluma, Anitta', 'Peso Pluma'), { artist: 'Peso Pluma, Anitta', title: 'BELLAKEO' });
  assert.deepEqual(parseVideoTitle('Кукушка', 'Кино - Topic'), { artist: 'Кино', title: 'Кукушка' });
});

test('ссылки и коды', () => {
  assert.equal(parseLink('https://open.spotify.com/intl-ru/playlist/37i9dQZF1DXcBWIGoYBM5M?si=1').kind, 'playlist');
  assert.equal(parseLink('https://music.youtube.com/watch?v=kXYiU_JCYtU&list=RDAMVM123456789').kind, 'track');
  assert.equal(parseLink('https://www.youtube.com/watch?v=kXYiU_JCYtU&list=PLFgquLnL59alCl_2').kind, 'playlist');
  assert.equal(parseLink('https://evil.com/watch?v=kXYiU_JCYtU'), null);
  for (const [url, service, kind, id] of [
    ['https://music.yandex.ru/album/4766/track/57730?utm=1', 'yandex', 'track', '57730'], ['music.yandex.com/album/4766', 'yandex', 'album', '4766'], ['https://music.yandex.ru/artist/9262/tracks', 'yandex', 'artist', '9262'],
    ['https://music.yandex.ru/users/a.b@ya.ru/playlists/3', 'yandex', 'playlist', 'users/a.b%40ya.ru/playlists/3'], ['https://music.yandex.ru/playlists/ch.448df3eb-daee-408a-a60a-252259db2f3b', 'yandex', 'playlist', 'playlist/ch.448df3eb-daee-408a-a60a-252259db2f3b'],
    ['https://m.soundcloud.com/forss/flickermood?si=1', 'soundcloud', 'track', 'forss/flickermood'], ['https://soundcloud.com/forss/sets/soulhack', 'soundcloud', 'playlist', 'forss/sets/soulhack'], ['soundcloud.com/forss', 'soundcloud', 'user', 'forss'], ['https://soundcloud.com/forss/likes', 'soundcloud', 'likes', 'forss'],
  ]) assert.deepEqual(parseLink(url), { service, kind, id }, url);
  for (const u of ['https://yandex.ru.evil.com/album/1', 'https://soundcloud.com/discover', 'https://soundcloud.com/a/../b%2f', 'https://music.yandex.ru/home']) assert.equal(parseLink(u), null, u);
  assert.equal(cleanTrack({ title: 'x', scId: 293, audio: 'sc' }).audio, 'sc');
  assert.equal(safeAudio('https://cdnt-preview.dzcdn.net/a.mp3'), true);
  for (const u of ['http://dzcdn.net/a', 'https://dzcdn.net.evil.com/', 'https://127.0.0.1/', 'file:///c:/x']) assert.equal(safeAudio(u), false, u);
  const id = 0x0186000000000000n | 123456789n;
  assert.equal(decodeCode(encodeCode(id)), id);
  assert.equal(decodeCode(encodeCode(id).toLowerCase().replace('-', ' ')), id);
  assert.equal(decodeCode('привет'), null);
  assert.equal(cleanTrack({ title: 'x', preview: 'https://evil.com/a.mp3' }), null);
});

const T = (n, artist = 'Queen') => ({ title: n, artist, deezerId: 5, audio: 'preview' });
function rig(n, over = {}) {
  const box = {}, clock = { t: 1e6 };
  const g = new Game('p0', { send: (id, m) => (box[id] ||= []).push(m), resolveAudio: async () => ({ type: 'url', url: 'u', start: 0 }), pickAuto: async (o) => Array.from({ length: o.count }, (_, i) => T('Song ' + 'abcdefghijklmnop'[i].repeat(6))), songKey: (t) => t.title, now: () => clock.t, ...over });
  for (let i = 0; i < n; i++) g.receive('p' + i, { t: 'hello', name: 'P' + i });
  const last = (id) => box[id].filter((m) => m.t === 'state').at(-1);
  const loadAll = async () => { await new Promise((r) => setTimeout(r, 5)); for (const p of g.online()) g.receive(p.id, { t: 'loaded', round: g.index, ok: true }); };
  return { g, box, clock, last, loadAll };
}

test('партия с загадыванием: все этапы, секретность, очки', async () => {
  const { g, box, clock, last, loadAll } = rig(3);
  g.receive('p1', { t: 'settings', settings: { clip: 5 } });
  assert.equal(g.settings.clip, 10, 'настройки меняет только хост');
  g.receive('p0', { t: 'settings', settings: { clip: 5, extra: 5, picks: 1 } });
  g.receive('p0', { t: 'start' });
  assert.equal(g.phase, 'picking');
  g.receive('p0', { t: 'picks', tracks: [T('Bohemian Rhapsody')] });
  g.receive('p1', { t: 'picks', tracks: [T('Somebody To Love')] });
  assert.equal(g.phase, 'picking', 'ждём всех');
  assert.ok(!JSON.stringify(box.p2).includes('Bohemian'), 'песни не утекают при загадывании');
  g.receive('p2', { t: 'picks', tracks: [T('Radio Ga Ga')] });
  await loadAll();
  assert.equal(g.phase, 'playing');
  const owner = g.cur.owner, [a, b] = ['p0', 'p1', 'p2'].filter((x) => x !== owner);
  assert.ok(last(owner).answer && !last(a).answer, 'ответ видит только загадавший');
  assert.ok(!JSON.stringify(box[a]).includes(g.cur.title));
  const nb = box[b].length;
  g.receive(owner, { t: 'chat', text: g.cur.title });
  assert.equal(box[b].length, nb, 'подсказка загадавшего не видна остальным');
  clock.t += 1000;
  g.receive(a, { t: 'chat', text: g.cur.title });
  assert.equal(g.players.get(a).score, 930);
  assert.ok(!JSON.stringify(box[b]).includes(g.cur.title), 'верный ответ не показан');
  g.receive(a, { t: 'chat', text: g.cur.title });
  assert.equal(g.players.get(a).score, 930, 'второй раз очки не даются');
  g.reveal();
  assert.equal(g.players.get(owner).score, 500);
  assert.equal(last(b).answer.title, g.cur.title);
  for (let i = 0; i < 2; i++) { g.next(); await loadAll(); assert.equal(g.phase, 'playing'); g.reveal(); }
  g.next();
  assert.equal(g.phase, 'final');
  assert.equal(last('p1').history.length, 3);
  g.receive('p0', { t: 'lobby' });
  assert.equal(g.phase, 'lobby');
  g.destroy();
});

test('пауза: только хост, время стоит, ответы не принимаются', async () => {
  const { g, box, clock, last, loadAll } = rig(3);
  g.receive('p0', { t: 'settings', settings: { mode: 'auto', rounds: 3, clip: 10, extra: 5 } });
  g.receive('p0', { t: 'start' });
  g.receive('p0', { t: 'pause', on: true });
  assert.equal(g.pausedAt, 0, 'вне раунда паузы нет');
  await loadAll();
  clock.t += 1000;
  g.receive('p1', { t: 'pause', on: true });
  assert.equal(last('p1').paused, false);
  g.receive('p0', { t: 'pause', on: true });
  clock.t += 60000;
  g.receive('p1', { t: 'chat', text: g.cur.title });
  g.receive('p1', { t: 'chat', text: 'queen' });
  assert.equal(g.players.get('p1').score, 0);
  assert.ok(!JSON.stringify(box.p2).includes(g.cur.title), 'ответ не показан остальным');
  g.sync();
  assert.deepEqual([last('p1').paused, last('p1').left, last('p1').round.played], [true, 14000, 1000]);
  g.receive('p0', { t: 'pause', on: false });
  assert.deepEqual([last('p1').paused, last('p1').left, last('p1').round.played], [false, 14000, 1000]);
  g.receive('p1', { t: 'chat', text: g.cur.title });
  assert.equal(g.players.get('p1').score, 950, 'пауза не съедает очки');
  g.receive('p0', { t: 'chat', text: g.cur.title });
  g.receive('p0', { t: 'pause', on: true });
  g.leave('p2');
  assert.equal(g.phase, 'playing', 'на паузе раунд не закрывается');
  g.receive('p0', { t: 'pause', on: false });
  assert.equal(g.phase, 'reveal');
  g.receive('p0', { t: 'pause', on: true });
  assert.equal(last('p0').paused, true);
  g.receive('p0', { t: 'skip' });
  assert.deepEqual([g.phase, g.pausedAt], ['loading', 0]);
  await loadAll();
  g.receive('p0', { t: 'pause', on: true });
  g.receive('p0', { t: 'lobby' });
  assert.deepEqual([g.phase, last('p0').paused], ['lobby', false]);
  g.destroy();
});

test('аватарки: чужие данные проверяются и доходят до всех', () => {
  const { g, box, last } = rig(2);
  const img = 'data:image/webp;base64,AAAA', facesOf = (id) => box[id].filter((m) => m.t === 'face');
  g.receive('p1', { t: 'look', face: img, look: { frame: 'neon', name: 5, title: '<b>' } });
  assert.deepEqual(facesOf('p0'), [{ t: 'face', id: 'p1', img }]);
  assert.deepEqual(last('p0').players[1].look, { frame: 'neon' });
  g.receive('p2', { t: 'hello', name: 'P2', face: 'https://evil.com/a.png' });
  assert.deepEqual(facesOf('p2'), [{ t: 'face', id: 'p1', img }], 'новичок получает аватарки остальных');
  for (const bad of ['data:image/svg+xml;base64,AAAA', 'data:image/webp;base64,' + 'A'.repeat(30001), {}, 'x']) g.receive('p2', { t: 'look', face: bad });
  assert.equal(g.players.get('p2').face, '');
  for (const bad of ['a9x4000;' + img, 'a6x4000;' + img + 'A'.repeat(160000), 'a6x4000;https://evil.com']) { g.receive('p2', { t: 'look', face: bad }); assert.equal(g.players.get('p2').face, ''); }
  g.receive('p2', { t: 'look', face: 'a6x4000;' + img });
  assert.equal(facesOf('p0').at(-1).img, 'a6x4000;' + img);
  assert.ok(!JSON.stringify(last('p0')).includes('base64'), 'картинки не едут в каждом состоянии');
  g.destroy();
});

test('профиль другого игрока: только числа, без монет', () => {
  const { g, box } = rig(2);
  g.receive('p1', { t: 'stats', stats: { wins: 3, hits: 7.4, coins: 999, ms: '<b>', games: -5, evil: 1 } });
  g.receive('p0', { t: 'who', id: 'p1' });
  const { stats } = box.p0.at(-1);
  assert.deepEqual([stats.wins, stats.hits, stats.ms, stats.games, 'coins' in stats, 'evil' in stats], [3, 7, 0, 0, false, false]);
  g.receive('p1', { t: 'who', id: 'p0' });
  assert.equal(box.p1.at(-1).stats, null, 'старая версия статистику не присылает');
  g.receive('p1', { t: 'who', id: 'нет' });
  g.destroy();
});

test('поцелуи и пощёчины', () => {
  const { g, box, clock, last } = rig(3);
  const got = () => box.p2.filter((m) => m.t === 'react');
  g.receive('p0', { t: 'react', kind: 'kiss', to: 'p1' });
  assert.deepEqual(got(), [{ t: 'react', kind: 'kiss', from: 'p0', to: 'p1' }]);
  g.receive('p0', { t: 'react', kind: 'kiss', to: 'p1' });
  assert.equal(got().length, 1, 'не чаще раза в 0,6 с');
  const kissed = (who, by) => last(who).players.find((x) => x.id === by).kissed;
  assert.deepEqual([kissed('p1', 'p0'), kissed('p0', 'p1')], [true, false]);
  clock.t += 700;
  for (const m of [{ kind: 'evil', to: 'p1' }, { kind: 'slap', to: 'p0' }, { kind: 'slap', to: 'нет' }]) g.receive('p0', { t: 'react', ...m });
  assert.equal(got().length, 1);
  g.receive('p0', { t: 'react', kind: 'slap', to: 'p1' });
  assert.equal(got().length, 1, 'без поцелуя пощёчины нет');
  const act = (from, kind, to) => { clock.t += 700; g.receive(from, { t: 'react', kind, to }); return got().length; };
  assert.equal(act('p1', 'slap', 'p2'), 1, 'только тому, кто целовал');
  assert.equal(act('p1', 'slap', 'p0'), 2);
  assert.equal(kissed('p1', 'p0'), false);
  assert.equal(act('p1', 'slap', 'p0'), 2, 'одна на поцелуй');
  act('p0', 'kiss', 'p1'); assert.equal(act('p0', 'kiss', 'p1'), 4);
  assert.equal(act('p1', 'slap', 'p0'), 5);
  assert.equal(act('p1', 'slap', 'p0'), 5, 'два поцелуя не дают двух пощёчин');
  g.destroy();
});

test('жесты: всем сразу, «дай пять», реакции', () => {
  const { g, box, clock, last } = rig(3);
  const got = () => box.p2.filter((m) => m.t === 'react').map(({ t, ...m }) => m);
  const act = (from, m) => { clock.t += 3100; const n = got().length; g.receive(from, { t: 'react', ...m }); return got().length > n ? got().at(-1) : null; };
  assert.deepEqual(act('p0', { kind: 'kiss', to: 'all' }), { kind: 'kiss', from: 'p0', to: 'all' });
  for (const id of ['p1', 'p2']) assert.equal(last(id).players[0].kissed, true);
  clock.t += 1000; g.receive('p0', { t: 'react', kind: 'kiss', to: 'all' });
  assert.equal(got().length, 1, 'всех сразу не чаще раза в 3 с');
  assert.deepEqual(act('p2', { kind: 'slap', to: 'p0' }), { kind: 'slap', from: 'p2', to: 'p0' });
  assert.equal(act('p1', { kind: 'slap', to: 'all' }), null);
  assert.equal(act('p1', { kind: 'clap', to: 'p0' }), null, 'нечего отбивать');
  assert.ok(act('p0', { kind: 'five', to: 'p1' }));
  assert.equal(act('p2', { kind: 'clap', to: 'p0' }), null, 'протянули не ему');
  assert.equal(act('p1', { kind: 'clap', to: 'p0' }), null, 'опоздал');
  assert.ok(act('p0', { kind: 'five', to: 'p1' }));
  assert.ok(act('p1', { kind: 'clap', to: 'p0' }));
  assert.equal(act('p1', { kind: 'clap', to: 'p0' }), null, 'один раз');
  for (const kind of ['hug', 'tomato']) assert.ok(act('p0', { kind, to: 'p1' }));
  assert.ok(act('p0', { kind: 'wave' }));
  assert.deepEqual(act('p0', { kind: 'emote', e: 3, to: '<b>' }), { kind: 'emote', from: 'p0', e: 3 });
  for (const m of [{ kind: 'emote', e: 9 }, { kind: 'emote', e: '1' }, { kind: 'constructor', to: 'p1' }, { kind: 'hug', to: 'p0' }]) assert.equal(act('p0', m), null);
  g.destroy();
});

test('серия растёт за верные ответы подряд, места игроков постоянны', async () => {
  const { g, last, loadAll } = rig(2);
  g.receive('p0', { t: 'settings', settings: { mode: 'auto', rounds: 3 } });
  g.receive('p0', { t: 'start' });
  const streaks = [];
  for (let i = 0; i < 3; i++) { await loadAll(); if (i < 2) g.receive('p1', { t: 'chat', text: g.cur.title }); g.reveal(); streaks.push(g.players.get('p1').streak); assert.deepEqual(last('p0').players.map((p) => p.id), ['p0', 'p1']); g.next(); }
  assert.deepEqual(streaks, [1, 2, 0]);
  g.destroy();
});

test('полная версия: та же песня и длина, без каверов и концертов', () => {
  const v = (ytId, raw, duration, artist = 'Queen', title = 'Bohemian Rhapsody') => ({ ytId, raw, duration, artist, title });
  const t = { title: 'Bohemian Rhapsody', artist: 'Queen', duration: 354 };
  const list = [v('live', 'Queen - Bohemian Rhapsody (Live Aid)', 354), v('kar', 'Queen - Bohemian Rhapsody karaoke', 354), v('clip', 'Queen – Bohemian Rhapsody (Official Video)', 361), v('other', 'Queen - Radio Ga Ga', 354, 'Queen', 'Radio Ga Ga'), v('audio', 'Bohemian Rhapsody', 355), v('hour', 'Bohemian Rhapsody', 3600)];
  assert.deepEqual(rankFull(t, list).map((x) => x.ytId), ['audio', 'clip']);
});

test('подсказок нет ни у старой, ни у новой версии игры', async () => {
  const { g, box, loadAll } = rig(2);
  g.receive('p0', { t: 'settings', settings: { mode: 'auto', hints: true } }); g.receive('p0', { t: 'start' }); await loadAll();
  g.receive('p1', { t: 'hint', kind: 'letter' });
  assert.equal(g.settings.hints, undefined); assert.ok(!box.p1.some((m) => m.t === 'hint')); assert.equal(Stats.buy(Stats.load({ coins: 500 }), 'hint', 'letter'), false);
  g.destroy();
});

test('профиль: места, монеты, статистика и покупки', () => {
  const P = (id, score, o) => ({ id, score, in: true, guessed: false, artist: false, ms: 0, ...o });
  const four = [P('a', 900), P('b', 900), P('c', 300), P('d', 0)];
  assert.deepEqual(four.map((p) => [Stats.place(four, p.id), Stats.prize(four, p.id)]), [[1, 100], [1, 100], [3, 30], [4, 0]]);
  assert.equal(Stats.prize([P('a', 900)], 'a'), 0, 'в одиночку монет нет');
  assert.equal(Stats.prize([P('a', 900), P('b', 0)], 'b'), 0, 'без очков монет нет');
  const p = Stats.load({ coins: 'x', look: { frame: 'gold' }, hints: null, owned: 5 });
  assert.deepEqual([p.coins, p.look, p.hints, p.owned], [0, {}, undefined, []]);
  const back = Stats.load({ coins: 10, hints: { letter: 2, replay: 1 } });
  assert.deepEqual([back.coins, Stats.load(JSON.parse(JSON.stringify(back))).coins], [80, 80], 'монеты за подсказки возвращаются один раз');
  const s = (phase, n, me, mine) => ({ you: 'a', game: 'g1', phase, round: { n, mine }, players: [P('a', 900, me), P('b', 300, { guessed: true })] });
  assert.equal(Stats.track(p, s('reveal', 1, { guessed: true, ms: 2000, artist: true }), 1), true);
  assert.equal(Stats.track(p, s('reveal', 1, { guessed: true, ms: 2000 }), 1), false, 'раунд считается один раз');
  Stats.track(p, s('reveal', 2, {}, true), 1); Stats.track(p, s('reveal', 3, {}), 1); Stats.track(p, s('final', 0), 1);
  assert.equal(Stats.track(p, s('final', 0), 1), false, 'монеты начисляются один раз');
  assert.equal(Stats.track(Stats.load(JSON.parse(JSON.stringify(p))), s('final', 0), 1), false, 'и после перезапуска тоже');
  assert.deepEqual([p.rounds, p.hits, p.artists, p.best, p.maxStreak, p.streak, p.mine, p.mineGot, p.games, p.wins, p.coins], [2, 1, 1, 2000, 1, 0, 1, 1, 1, 1, 100]);
  assert.equal(Stats.track(Stats.load(), { ...s('final', 0, { in: false }), game: 'g2' }, 1), false, 'зашёл на итоги: не играл');
  assert.equal(Stats.buy(p, 'frame', 'gold'), false, 'не хватает');
  assert.equal(Stats.buy(p, 'frame', 'neon'), true);
  assert.deepEqual([p.coins, p.look.frame, Stats.buy(p, 'frame', 'neon'), Stats.buy(p, 'nope', 'x')], [20, 'neon', false, false]);
});

test('раунд закрывается, когда угадали все; выход игрока не вешает игру', async () => {
  const { g, loadAll } = rig(3);
  g.receive('p0', { t: 'settings', settings: { mode: 'auto', rounds: 3 } });
  g.receive('p0', { t: 'start' });
  await loadAll();
  assert.equal(g.phase, 'playing');
  g.receive('p0', { t: 'chat', text: g.cur.title });
  g.receive('p1', { t: 'chat', text: g.cur.title });
  assert.equal(g.phase, 'playing');
  g.leave('p2');
  assert.equal(g.phase, 'reveal');
  g.receive('p2', { t: 'hello', name: 'P2' });
  assert.equal(g.online().length, 3);
  g.destroy();
});

test('авторежим: в одиночку можно, ошибка подбора возвращает в лобби, исполнитель +200', async () => {
  const bad = rig(1, { pickAuto: async () => { throw new Error('пусто'); } });
  bad.g.receive('p0', { t: 'settings', settings: { mode: 'auto' } });
  await bad.g.start();
  assert.equal(bad.g.phase, 'lobby');
  assert.ok(bad.box.p0.some((m) => m.text === 'пусто'));
  const { g, loadAll } = rig(1);
  g.receive('p0', { t: 'settings', settings: { mode: 'auto', rounds: 3 } });
  g.receive('p0', { t: 'start' });
  await loadAll();
  g.receive('p0', { t: 'chat', text: 'queen' });
  assert.equal(g.players.get('p0').score, 200);
  g.destroy();
});

test('трек без аудио пропускается', async () => {
  let n = 0;
  const { g, loadAll } = rig(1, { resolveAudio: async () => (n++ ? { type: 'url', url: 'u' } : null) });
  g.receive('p0', { t: 'settings', settings: { mode: 'auto', rounds: 3 } });
  g.receive('p0', { t: 'start' });
  await loadAll(); await loadAll();
  assert.equal(g.index, 1);
  assert.equal(g.phase, 'playing');
  g.destroy();
});

test('порядок песен: один игрок не идёт подряд, если можно', () => {
  for (let k = 0; k < 50; k++) {
    const o = interleave([['a', 'a', 'a'], ['b', 'b', 'b'], ['c', 'c', 'c']]);
    assert.equal(o.length, 9);
    for (let i = 1; i < 9; i++) assert.notEqual(o[i], o[i - 1]);
  }
});
