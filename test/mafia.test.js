'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Mafia, cleanMafia, deal, mafiaCount } = require('../src/main/mafia');
const Stats = require('../src/ui/stats');

const SIX = ['don', 'mafia', 'sheriff', 'doctor', 'town', 'town'];
function rig(roles = SIX, settings = {}) {
  const box = {}, clock = { t: 1e6 };
  const g = new Mafia('p0', { send: (id, m) => (box[id] ||= []).push(JSON.parse(JSON.stringify(m))), now: () => clock.t, deal: () => roles });
  roles.forEach((_, i) => g.receive('p' + i, { t: 'hello', name: 'P' + i }));
  g.receive('p0', { t: 'settings', settings });
  const st = (id) => box[id].filter((m) => m.t === 'state').at(-1);
  const go = () => { clearTimeout(g.timer); clock.t = Math.max(clock.t, g.deadline); g.step(); }; // этап кончился по времени
  const act = (i, kind, to) => g.receive('p' + i, { t: 'act', kind, to: 'p' + to });
  const vote = (i, to) => g.receive('p' + i, { t: 'vote', to: to === '' ? '' : 'p' + to });
  const chat = (id) => box[id].filter((m) => m.t === 'chat').map((m) => m.text);
  g.receive('p0', { t: 'start' });
  return { g, box, clock, st, go, act, vote, chat };
}
const phase = (r, p) => assert.equal(r.g.phase, p);

test('раздача: мафии меньше половины, все роли на месте', () => {
  assert.deepEqual([4, 5, 6, 8, 9, 10].map((n) => mafiaCount(n, 0)), [1, 1, 2, 2, 3, 3]);
  assert.equal(mafiaCount(4, 3), 1);
  const s = cleanMafia({ mafia: 9, talk: 'x', evil: 1 }, cleanMafia({}, { don: true, sheriff: true, doctor: true }));
  assert.deepEqual([s.mafia, s.talk, 'evil' in s], [0, 120, false]);
  for (let n = 4; n <= 10; n++) {
    const r = deal(n, s), c = (x) => r.filter((y) => y === x).length;
    assert.deepEqual([r.length, c('don') + c('mafia'), c('sheriff'), c('doctor')], [n, mafiaCount(n, 0), 1, 1]);
    assert.equal(c('don'), mafiaCount(n, 0) > 1 ? 1 : 0);
  }
  const first = new Set(Array.from({ length: 200 }, () => deal(6, s)[0]));
  assert.equal(first.size, 5, 'хосту достаются разные роли');
});

test('тайна ролей: каждый видит только положенное', () => {
  const r = rig(), seen = (id) => r.st(id).players.map((p) => p.role || '-');
  phase(r, 'roles');
  assert.deepEqual(seen('p0'), ['don', 'mafia', '-', '-', '-', '-'], 'мафия знает своих');
  for (const i of [2, 3, 4]) assert.deepEqual(seen('p' + i).filter((x) => x !== '-'), [SIX[i]]);
  r.go(); phase(r, 'day'); r.go(); phase(r, 'vote'); r.go(); phase(r, 'verdict'); r.go(); phase(r, 'night');
  r.act(0, 'kill', 4); r.act(2, 'check', 1); r.act(3, 'heal', 5); r.act(0, 'seek', 2);
  // Мирному ночью не приходит ничего о чужих ходах
  for (const m of r.box.p5) assert.ok(!/"(kills|act|seek|heal|checks":\[\{)/.test(JSON.stringify(m)) || m.me?.act && !Object.keys(m.me.act).length, JSON.stringify(m));
  assert.deepEqual(r.st('p2').me.checks, [{ id: 'p1', yes: true }]);
  assert.deepEqual(r.st('p0').me.checks, [{ id: 'p2', yes: true }]);
  assert.deepEqual(r.st('p1').me.checks, []);
  assert.deepEqual(r.st('p1').kills, [['p0', 'p4']]);
  r.g.destroy();
});

test('ночь: выстрел, лечение, запреты, ночь кончается, когда все сходили', () => {
  const r = rig(SIX, { firstKill: true });
  r.go(); phase(r, 'night');
  r.act(4, 'kill', 5); r.act(0, 'kill', 1); r.act(2, 'check', 2); r.act(2, 'heal', 4); r.act(3, 'check', 0);
  assert.deepEqual(r.g.list().map((p) => p.act), [{}, {}, {}, {}, {}, {}], 'чужие ходы не принимаются');
  r.act(0, 'kill', 4); r.act(1, 'kill', 5); r.act(0, 'seek', 5); r.act(2, 'check', 4); r.act(3, 'heal', 4);
  assert.equal(r.g.locked, false, 'мафия не договорилась');
  r.act(1, 'kill', 4);
  assert.equal(r.g.locked, true);
  assert.equal(r.g.deadline - r.clock.t, 9000, 'короткая ночь ничего не выдаёт');
  r.act(1, 'kill', 5); r.go();
  phase(r, 'morning'); assert.equal(r.st('p5').news.id, '', 'доктор спас');
  r.go(); phase(r, 'day'); r.go(); r.go(); r.go(); phase(r, 'night');
  r.act(3, 'heal', 4); assert.equal(r.g.players.get('p3').act.heal, undefined, 'того же подряд нельзя');
  r.act(3, 'heal', 3); r.act(0, 'kill', 4); r.act(1, 'kill', 5); r.go();
  assert.equal(r.g.players.get('p4').alive, false, 'при равенстве решает дон');
  assert.equal(r.st('p5').players[4].role, 'town', 'роль погибшего раскрыта');
  assert.equal(r.st('p4').players[0].role, 'don', 'погибший видит всех');
  r.go(); r.go(); r.go(); r.go(); phase(r, 'night');
  r.act(3, 'heal', 3); assert.equal(r.g.players.get('p3').act.heal, undefined, 'себя только раз');
  r.g.destroy();
});

test('голосование: большинство, ничья с оправданием, последнее слово, победа города', () => {
  const r = rig(['mafia', 'sheriff', 'doctor', 'town'], { reveal: false });
  r.go(); phase(r, 'day');
  for (const i of [0, 1, 2, 3]) r.g.receive('p' + i, { t: 'ready', on: true });
  phase(r, 'vote');
  r.vote(0, 0); r.vote(0, 9); assert.equal(r.g.votes.size, 0, 'за себя нельзя');
  r.vote(0, 1); r.vote(1, 0); r.vote(2, 0); r.vote(3, 1); r.go();
  phase(r, 'defense'); assert.deepEqual(r.st('p3').among, ['p1', 'p0']);
  r.go(); phase(r, 'vote');
  r.vote(3, 2); assert.equal(r.g.votes.size, 0, 'только из спорных');
  r.vote(0, 1); r.vote(1, 0); r.vote(2, 0); r.vote(3, ''); r.go();
  phase(r, 'verdict'); assert.equal(r.st('p3').news.id, 'p0'); assert.equal(r.g.players.get('p0').alive, true);
  r.g.receive('p1', { t: 'pass' }); phase(r, 'verdict');
  r.g.receive('p0', { t: 'pass' }); phase(r, 'final');
  assert.equal(r.st('p1').winner, 'town');
  assert.deepEqual(r.st('p1').players.map((p) => p.role), ['mafia', 'sheriff', 'doctor', 'town']);
  assert.equal(r.st('p1').log.length, 2);
  r.g.receive('p0', { t: 'lobby' }); phase(r, 'lobby'); assert.ok(!JSON.stringify(r.st('p1')).includes('sheriff"'.replace('"', '')+'","'));
  r.g.destroy();
});

test('победа мафии, выход игроков, роли скрыты по настройке', () => {
  const r = rig(['mafia', 'sheriff', 'doctor', 'town', 'town'], { reveal: false, firstKill: true });
  r.go(); r.act(0, 'kill', 3); r.act(1, 'check', 0); r.act(2, 'heal', 1); r.go();
  phase(r, 'morning'); assert.equal(r.st('p4').players[3].role, undefined);
  r.go(); phase(r, 'day');
  r.g.leave('p4'); phase(r, 'day');
  r.g.leave('p2'); phase(r, 'final');
  assert.equal(r.st('p0').winner, 'mafia');
  r.g.destroy();
});

test('чат: ночью говорит только мафия, выбывшие между собой', () => {
  const r = rig(SIX, { firstKill: true }), say = (i, text) => { r.clock.t += 1000; r.g.receive('p' + i, { t: 'chat', text }); };
  const heard = (text) => [0, 1, 2, 3, 4, 5].filter((i) => r.chat('p' + i).includes(text)).join('');
  r.go(); say(0, 'стреляем в четвёртого'); say(5, 'я не сплю');
  assert.equal(heard('стреляем в четвёртого'), '01'); assert.equal(heard('я не сплю'), '');
  r.g.receive('p5', { t: 'react', kind: 'wave' }); assert.ok(!r.box.p0.some((m) => m.t === 'react'), 'ночью без жестов');
  r.act(0, 'kill', 4); r.act(1, 'kill', 4); r.go(); r.go(); phase(r, 'day');
  say(5, 'это нулевой'); say(4, 'меня убил нулевой');
  assert.equal(heard('это нулевой'), '012345'); assert.equal(heard('меня убил нулевой'), '4');
  r.g.receive('p9', { t: 'hello', name: 'Зритель' }); say(4, 'привет');
  assert.ok(r.chat('p9').includes('привет')); assert.ok(!r.st('p9').players.slice(0, 4).some((p) => p.role), 'зритель ролей не видит');
  r.g.destroy();
});

test('круг, пауза, полномочия хоста', () => {
  const r = rig(SIX, { circle: true, turn: 30 });
  r.go(); assert.equal(r.st('p3').speaker, 'p0');
  r.g.receive('p1', { t: 'pass' }); assert.equal(r.g.speaker, 'p0');
  r.g.receive('p0', { t: 'pass' }); assert.equal(r.g.speaker, 'p1');
  r.clock.t += 10000; r.g.receive('p0', { t: 'pause', on: true }); r.clock.t += 99000;
  assert.equal(r.g.snapshot(r.g.players.get('p2')).left, 20000);
  r.g.receive('p1', { t: 'pass' }); assert.equal(r.g.speaker, 'p1', 'на паузе всё стоит');
  r.g.receive('p0', { t: 'pause', on: false }); assert.equal(r.st('p2').left, 20000);
  r.g.leave('p1'); assert.equal(r.g.speaker, 'p2', 'говорящий вышел');
  for (let i = 0; i < 4; i++) r.go();
  phase(r, 'vote');
  r.g.receive('p0', { t: 'skip' }); phase(r, 'vote');
  r.g.destroy();
  const few = rig(['mafia', 'town', 'town']); phase(few, 'lobby'); assert.ok(few.chat('p0').some((t) => /хотя бы 4/.test(t)));
  few.g.destroy();
});

test('сто случайных партий доигрываются до конца', () => {
  for (let k = 0; k < 100; k++) {
    const n = 4 + k % 7, r = rig(deal(n, { mafia: 0, don: true, sheriff: true, doctor: true }), { circle: k % 2 === 0, firstKill: k % 3 === 0 });
    let i = 0;
    for (; i < 2000 && r.g.phase !== 'final'; i++) {
      const a = r.g.alive(), pick = () => +a[Math.floor(Math.random() * a.length)].id.slice(1);
      if (r.g.phase === 'night') for (const p of a) for (const kind of ['kill', 'check', 'heal', 'seek']) r.act(+p.id.slice(1), kind, pick());
      if (r.g.phase === 'vote') for (const p of a) r.vote(+p.id.slice(1), pick());
      if (r.g.phase !== 'final') r.go();
    }
    assert.equal(r.g.phase, 'final', `партия ${k} не кончилась`);
    r.g.destroy();
  }
});

test('монеты и статистика мафии', () => {
  const p = Stats.load(), s = (game, role, winner) => ({ type: 'mafia', phase: 'final', game, you: 'a', winner, players: [{ id: 'a', role, plays: !!role, alive: false }] });
  assert.equal(Stats.track(p, s('g1', 'don', 'mafia'), 1), true);
  assert.equal(Stats.track(p, s('g1', 'don', 'mafia'), 1), false);
  Stats.track(p, s('g2', 'town', 'mafia'), 1);
  assert.equal(Stats.track(p, s('g3', '', 'town'), 1), false, 'зритель не играл');
  assert.deepEqual([p.mGames, p.mWins, p.coins, p.games, p.wins], [2, 1, 60, 0, 0]);
});
