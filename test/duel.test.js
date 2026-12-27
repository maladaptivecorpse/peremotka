'use strict';
const test = require('node:test'), assert = require('node:assert');
const { pickDuel, unique } = require('../src/main/duel');
const { Game, cleanSettings, DEFAULTS } = require('../src/main/game');
const T = (artist, title, x = {}) => ({ key: artist + title, artist, title, preview: 'https://p.scdn.co/' + encodeURIComponent(artist + title), ...x });
const src = (o) => ({ lists: Object.keys(o).map((url) => ({ url, name: url })), load: async (u) => { if (!o[u]) throw new Error('закрыт'); return { tracks: o[u] }; }, prepare: async (t) => t });

test('повторы из разных плейлистов считаются за одну песню', () => {
  const same = [[T('Валентин Стрыкало', 'Ты не такая'), T('Valentin Strykalo', 'Ty ne takaya')], [T('ELLA, ХОЛОД', 'SUPERFRESH'), T('Холод & Ella', 'Superfresh')], [T('Gorillaz', 'Feel Good Inc.'), T('Gorillaz, De La Soul', 'Feel Good Inc')], [T('Queen', 'Bohemian Rhapsody - Remastered 2011'), T('Queen', 'Bohemian Rhapsody')], [T('David Guetta', 'Titanium (feat. Sia)'), T('David Guetta, Sia', 'Titanium')]];
  for (const p of same) assert.equal(unique(p).length, 1, p[0].title);
  for (const p of [[T('Naughty Boy, Sam Smith', 'La La La'), T('Shakira', 'La La La')], [T('ELLA', 'Суперфреш 2.0'), T('ELLA', 'Суперфреш')], [T('FACE', 'Лиза'), T('FACE', 'Рэйман')]]) assert.equal(unique(p).length, 2, p[0].title);
});
test('очередь: без повторов, новые песни раньше сыгранных, сломанные пропускаются', async () => {
  const a = 'Пальмира Вселенная Остров Аквариум Цветы Лиза Рэйман Заправка Гной Овердоз Дорадура Исчезаю'.split(' ').map((x, i) => T('Артист' + i, x));
  for (let k = 0; k < 60; k++) {
    const r = await pickDuel({ ...src({ x: a.slice(0, 8), y: a.slice(4), z: a }), count: 10 });
    assert.equal(r.tracks.length, 10); assert.equal(new Set(r.tracks.map((t) => t.key)).size, 10); assert.deepEqual([r.total, r.repeats], [12, 16]);
  }
  const one = await pickDuel({ ...src({ x: a }), count: 5 }), two = await pickDuel({ ...src({ x: a }), count: 7, played: one.tracks });
  assert.equal(new Set([...one.tracks, ...two.tracks].map((t) => t.key)).size, 12, 'вторая партия без песен первой');
  assert.equal((await pickDuel({ ...src({ x: a }), count: 10, played: one.tracks })).tracks.length, 10, 'когда новых мало, добираем старыми');
  const s = src({ x: a, bad: null }); s.prepare = async (t) => { if (t.key === a[0].key) throw new Error(); return { ...t, deezerId: [a[1].key, a[2].key].includes(t.key) ? 77 : undefined }; };
  const r = await pickDuel({ ...s, count: 12 });
  assert.equal(r.tracks.length, 10, 'без сломанной и без второй записи той же песни'); assert.deepEqual(r.failed, ['bad']);
  await assert.rejects(pickDuel({ ...src({ bad: null }), count: 5 }), /закрыт/);
});
test('хвосты в названиях из плейлиста не мешают ответу', () => {
  const { checkGuess, cleanTitle } = require('../src/main/match');
  assert.equal(cleanTitle('Enemy - from the series Arcane League of Legends'), 'Enemy');
  for (const [g, t] of [['enemy', 'Enemy - from the series Arcane League of Legends'], ['tokyo', 'Tokyo - Sped Up'], ['worldstar money', 'worldstar money - interlude'], ['sunflower', 'Sunflower - Spider-Man: Into the Spider-Verse'], ['sweet dreams', 'Sweet Dreams (Sky like Dreams) - Sped up']]) assert.equal(checkGuess(g, { title: cleanTitle(t), artist: '' }).title, 'yes', t);
  assert.notEqual(checkGuess('sped up', { title: 'Tokyo - Sped Up', artist: '' }).title, 'yes');
});
test('песни из файла', () => {
  const { parseList } = require('../src/main/listfile'), p = (s) => parseList(Buffer.from(s)).map((t) => [t.artist, t.title, t.duration]);
  assert.deepEqual(p('\ufeff"Track URI","Track Name","Album Name","Artist Name(s)","Release Date","Duration (ms)"\r\n"spotify:track:1","Say ""Hi"", ok","A","Ann;Bob","2020","61000"\r\n"spotify:track:2","Лиза","B","FACE","2020","120000"\r\n'), [['Ann, Bob', 'Say "Hi", ok', 61], ['FACE', 'Лиза', 120]]);
  assert.deepEqual(p('Track name;Artist name\nNumb;Linkin Park\n;\n'), [['Linkin Park', 'Numb', 0]]);
  assert.deepEqual(p('1. Кино - Группа крови\nмусор\n\nJay-Z — 99 Problems'), [['Кино', 'Группа крови', 0], ['Jay-Z', '99 Problems', 0]]);
  assert.deepEqual(parseList(Buffer.from([0xca, 0xe8, 0xed, 0xee, 32, 45, 32, 0xcb, 0xe5, 0xf2, 0xee])).map((t) => t.title), ['Лето'], 'кодировка Windows');
  assert.deepEqual(p('просто текст\nбез песен'), []); assert.equal(p('a - b\n'.repeat(6000)).length, 5000);
});
test('настройки дуэли', () => {
  const s = cleanSettings({ mode: 'duel', lists: [{ url: 'http://evil.com' }], duel: ['a', 'b', 'c'] }, DEFAULTS);
  assert.deepEqual([s.mode, s.lists, s.duel], ['duel', undefined, ['a', 'b']]);
  const { parseLink } = require('../src/main/music');
  for (const l of require('../src/main/playlists.json')) {
    if (!l.url.startsWith('file:')) { assert.ok(parseLink(l.url)?.kind === 'playlist', l.name); continue; }
    const file = require('fs').readFileSync(require('path').join(__dirname, '../src/main', l.url.slice(5))), t = require('../src/main/listfile').parseList(file);
    const need = { 'peremotka.csv': 1828, 'brat_summer.csv': 128, 'silent_hill_core.csv': 59, 'kpop.csv': 87, 'melancholy.csv': 92 }[l.url.slice(5)];
    assert.equal(t.length, need, 'весь плейлист на месте: ' + l.name); assert.equal(file.toString().split('\n', 1)[0].trim(), 'Artist,Title,Duration (ms)'); assert.ok(!/spotify:|T\d\d:\d\d/.test(file.toString()), 'без личных данных');
  }
});
function rig(n, over = {}) {
  const box = {}, clock = { t: 1e6 };
  const g = new Game('p0', { send: (id, m) => (box[id] ||= []).push(m), now: () => clock.t, songKey: (t) => t.title, resolveAudio: async () => ({ type: 'url', url: 'u', start: 0 }), pickDuel: async () => ({ tracks: [T('Кино', 'Группа крови'), T('Queen', 'Bohemian Rhapsody')], total: 2, repeats: 0, failed: [] }), ...over });
  for (let i = 0; i < n; i++) g.receive('p' + i, { t: 'hello', name: 'P' + i });
  g.receive('p0', { t: 'settings', settings: { mode: 'duel', rounds: 3 } });
  const loaded = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); for (const p of g.online()) g.receive(p.id, { t: 'loaded', round: g.index, ok: true }); };
  return { g, box, clock, loaded, st: (id) => box[id].filter((m) => m.t === 'state').at(-1), heard: (id, x) => box[id].some((m) => m.t === 'chat' && m.text === x) };
}
test('играют двое, остальные смотрят', async () => {
  const r = rig(3), { g } = r;
  assert.deepEqual(r.st('p1').duel, ['p0', 'p1']);
  g.receive('p0', { t: 'settings', settings: { duel: ['p2', 'p0'] } }); assert.deepEqual(r.st('p1').duel, ['p2', 'p0']);
  g.receive('p0', { t: 'start' }); await r.loaded(); assert.equal(g.phase, 'playing');
  assert.deepEqual(['p0', 'p1', 'p2'].map((id) => r.st(id).round.watch), [false, true, false]);
  assert.ok(!JSON.stringify(r.box.p1).includes('Группа крови'), 'зритель не видит ответа');
  g.receive('p1', { t: 'chat', text: 'группа крови' });
  assert.equal(g.players.get('p1').score, 0); assert.ok(!r.heard('p0', 'группа крови') && !r.heard('p2', 'группа крови'));
  r.clock.t += 1000; g.receive('p0', { t: 'chat', text: 'группа крови' }); assert.equal(g.phase, 'playing');
  g.receive('p2', { t: 'chat', text: 'группа крови' }); assert.equal(g.phase, 'reveal', 'ответили оба: раунд закончен');
  g.leave('p1'); assert.equal(g.phase, 'reveal', 'зритель может уйти');
  g.leave('p2'); assert.equal(g.phase, 'final', 'без соперника дуэль заканчивается');
  g.destroy();
});
test('готовый плейлист: те же песни, но угадывают все', async () => {
  const r = rig(3), { g } = r;
  g.receive('p0', { t: 'settings', settings: { mode: 'auto', ready: true } }); g.receive('p0', { t: 'start' }); await r.loaded();
  assert.equal(g.phase, 'playing'); assert.equal(g.cur.title, 'Группа крови');
  assert.deepEqual(['p0', 'p1', 'p2'].map((id) => r.st(id).round.watch), [false, false, false]); assert.equal(r.st('p1').pair, undefined);
  r.clock.t += 1000; for (const id of ['p0', 'p1', 'p2']) g.receive(id, { t: 'chat', text: 'группа крови' });
  assert.equal(g.phase, 'reveal'); g.leave('p2'); assert.equal(g.phase, 'reveal', 'уход игрока не заканчивает игру'); g.destroy();
  const one = rig(1); one.g.receive('p0', { t: 'settings', settings: { mode: 'auto', ready: true } }); one.g.receive('p0', { t: 'start' }); await one.loaded(); assert.equal(one.g.phase, 'playing', 'можно и одному'); one.g.destroy();
});
test('дуэль не начинается без пары', async () => {
  const r = rig(1); r.g.receive('p0', { t: 'start' }); assert.equal(r.g.phase, 'lobby'); r.g.destroy();
  const q = rig(2); q.g.leave('p1'); q.g.receive('p0', { t: 'start' }); assert.equal(q.g.phase, 'lobby'); q.g.destroy();
  const f = rig(2, { pickDuel: async () => { throw new Error('закрыт'); } }); f.g.receive('p0', { t: 'start' }); for (let i = 0; i < 5; i++) await new Promise((x) => setImmediate(x)); assert.equal(f.g.phase, 'lobby'); f.g.destroy();
});
test('короткое название у версий и двуязычных песен', () => {
  const { checkGuess } = require('../src/main/match'), ok = (title, g) => checkGuess(g, { title, artist: 'X' }).title;
  for (const [t, g] of [['러시안 룰렛 Russian Roulette', 'russian roulette'], ['Dove - Doll Ver', 'dove'], ['FANTASTIC BABY - Japanese ver.', 'fantastic baby'], ['Love Potions Slowed and Reverbed', 'love potions'], ['Cupid (Twin Ver.) - Live Studio Version OT4', 'cupid'], ['How - demo', 'how']]) assert.equal(ok(t, g), 'yes', t);
  assert.notEqual(ok('Love Me Not', 'love'), 'yes'); assert.notEqual(ok('Forever - Never Over', 'forever'), 'yes'); assert.notEqual(ok('Russian Roulette', 'russian'), 'yes');
});
