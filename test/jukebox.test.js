'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Mafia } = require('../src/main/mafia');
const { Game } = require('../src/main/game');
const T = (title, x = {}) => ({ title, artist: 'Артист ' + title, ytId: 'AAAAAAAAAAA', duration: 200, ...x });
const NAMES = 'Пальмира Вселенная Остров Аквариум Цветы Лиза Рэйман Заправка'.split(' ');
const tick = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
function rig(n = 4, over = {}) {
  const box = {}, clock = { t: 1e6 };
  const g = new Mafia('p0', { send: (id, m) => (box[id] ||= []).push(JSON.parse(JSON.stringify(m))), now: () => clock.t, deal: () => ['mafia', 'sheriff', 'doctor', 'town'], resolveMusic: async (t) => [{ type: 'yt', id: 'one', len: t.duration }, { type: 'url', url: 'u', len: 30 }], ...over });
  for (let i = 0; i < n; i++) g.receive('p' + i, { t: 'hello', name: 'P' + i });
  const mu = (i, kind, o) => { clock.t += 1000; g.receive('p' + i, { t: 'music', kind, ...o }); };
  return { g, box, clock, mu, add: (i, k, x) => mu(i, 'add', { track: T(NAMES[k], x) }), m: (i) => box['p' + i].filter((x) => x.t === 'state').at(-1).music, toast: (i) => box['p' + i].filter((x) => x.t === 'toast').at(-1)?.text };
}
test('общая очередь: порядок, пределы, повторы', async () => {
  const r = rig(); r.add(0, 0); r.add(1, 1); r.add(2, 2); await tick();
  assert.equal(r.m(3).cur.title, 'Пальмира'); assert.deepEqual(r.m(3).queue.map((x) => [x.title, x.name]), [['Вселенная', 'P1'], ['Остров', 'P2']]);
  assert.deepEqual([r.m(3).cur.audio.id, r.m(3).cur.len, r.m(3).pos < 0], ['one', 200, true]);
  r.add(3, 1); assert.match(r.toast(3), /уже в очереди/);
  for (let k = 3; k < 8; k++) r.add(1, k); assert.match(r.toast(1), /не больше 5/); assert.equal(r.m(0).queue.length, 6);
  r.mu(3, 'add', { track: { title: 'x' } }); assert.equal(r.m(0).queue.length, 6, 'мусор не проходит');
  r.g.destroy();
});
test('переключают и убирают хост и тот, кто поставил', async () => {
  const r = rig(); r.add(1, 0); r.add(2, 1); r.add(1, 2); await tick();
  const id = r.m(0).cur.id, q = r.m(0).queue.map((x) => x.id);
  r.mu(2, 'skip', { id }); assert.equal(r.m(0).cur.id, id, 'чужую не переключить'); r.mu(1, 'remove', { id: q[0] }); assert.equal(r.m(0).queue.length, 2);
  r.mu(1, 'skip', { id }); await tick(); assert.equal(r.m(0).cur.title, 'Вселенная'); r.mu(0, 'skip', { id }); assert.equal(r.m(0).cur.title, 'Вселенная', 'двойной клик не пропускает лишнего');
  r.mu(0, 'remove', { id: q[1] }); assert.equal(r.m(0).queue.length, 0); r.mu(0, 'skip', { id: r.m(0).cur.id }); assert.equal(r.m(0).cur, null);
  r.g.destroy();
});
test('пауза хоста, запасной источник и длина от игрока', async () => {
  const r = rig(); r.add(0, 0, { duration: 0 }); await tick(); r.clock.t += 14000;
  const n = r.m(0).cur.n; r.mu(1, 'state', { n, ok: true, len: 180 }); assert.equal(r.m(0).cur.len, 180);
  r.mu(1, 'pause', { on: true }); assert.equal(r.m(0).held, false, 'паузу ставит только хост'); r.mu(0, 'pause', { on: true }); const pos = r.m(0).pos;
  r.clock.t += 60000; r.g.sync(); assert.equal(r.m(0).pos, pos); r.mu(0, 'pause', { on: false }); assert.equal(r.m(0).pos, pos + 0, 'продолжается с того же места');
  r.mu(0, 'skip', { id: r.m(0).cur.id }); r.add(0, 1); await tick();
  for (const i of [0, 1, 2, 3]) r.mu(i, 'state', { n: r.m(0).cur.n, ok: false }); assert.equal(r.m(0).cur.audio.type, 'url', 'не открылось ни у кого: следующий источник');
  for (const i of [0, 1, 2, 3]) r.mu(i, 'state', { n: r.m(0).cur.n, ok: false }); assert.equal(r.m(0).cur, null, 'источники кончились: песня пропущена');
  r.g.destroy();
});
test('во время партии выбывшие и зрители песен не ставят, музыка переживает смену этапов', async () => {
  const r = rig(); r.add(0, 0); await tick(); r.g.receive('p0', { t: 'settings', settings: { firstKill: true } }); r.g.receive('p0', { t: 'start' });
  assert.equal(r.g.phase, 'roles'); assert.equal(r.m(1).cur.title, 'Пальмира'); r.g.receive('p9', { t: 'hello', name: 'P9' });
  r.g.players.get('p3').alive = false; r.g.sync(); r.add(3, 1); assert.match(r.toast(3), /после партии/); r.mu(9, 'add', { track: T('Лиза') }); assert.equal(r.g.juke.queue.length, 0);
  assert.deepEqual([r.m(3).can, r.m(9).can, r.m(1).can], [false, false, true]);
  r.add(1, 1); assert.equal(r.m(3).queue.length, 1); assert.ok(!/"role":"(mafia|sheriff|doctor)"/.test(JSON.stringify(r.m(3))));
  r.g.receive('p0', { t: 'lobby' }); assert.equal(r.m(1).cur.title, 'Пальмира'); assert.equal(r.m(3).can, true);
  r.g.destroy(); assert.equal(r.g.juke.cur, null);
});
test('музыкальная игра и старый хост о музыке не знают', () => {
  const box = []; const g = new Game('a', { send: (id, m) => box.push(m) }); g.receive('a', { t: 'hello', name: 'A' }); g.receive('a', { t: 'music', kind: 'add', track: T('Лиза') });
  assert.equal(box.filter((m) => m.t === 'state').at(-1).music, undefined); g.destroy();
});
