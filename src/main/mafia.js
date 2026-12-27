'use strict';
// Мафия. Как и музыкальная игра, вся логика живёт у хоста: игрокам уходит только то, что положено знать их роли.
const crypto = require('crypto');
const { Game } = require('./game');
const { Jukebox } = require('./jukebox');

const DEFAULTS = { mafia: 0, don: true, sheriff: true, doctor: true, talk: 120, circle: false, turn: 60, reveal: true, firstKill: false };
const MIN = 4;
const T = { roles: 20000, night: 45000, nightMin: 9000, settle: 1500, morning: 8000, vote: 40000, defense: 30000, word: 20000, calm: 6000 };
const NAMES = { don: 'дон', mafia: 'мафия', sheriff: 'комиссар', doctor: 'доктор', town: 'мирный житель' };
const isMafia = (p) => p?.role === 'mafia' || p?.role === 'don';

const one = (v, list, d) => (list.includes(v) ? v : d);
function cleanMafia(s, cur) {
  const n = { ...cur, ...(s && typeof s === 'object' ? s : {}) };
  return {
    mafia: one(n.mafia, [0, 1, 2, 3], 0), don: !!n.don, sheriff: !!n.sheriff, doctor: !!n.doctor,
    talk: one(n.talk, [60, 120, 180, 300], 120), circle: !!n.circle, turn: one(n.turn, [30, 60, 90], 60), reveal: !!n.reveal, firstKill: !!n.firstKill,
  };
}
// Мафии всегда меньше половины, иначе партия закончилась бы сразу
const mafiaCount = (n, want) => Math.min(want || (n >= 9 ? 3 : n >= 6 ? 2 : 1), Math.floor((n - 1) / 2));
function deal(n, s) {
  const m = mafiaCount(n, s.mafia), r = Array.from({ length: m }, (_, i) => (i === 0 && s.don && m > 1 ? 'don' : 'mafia'));
  if (s.sheriff) r.push('sheriff');
  if (s.doctor && r.length < n) r.push('doctor');
  while (r.length < n) r.push('town');
  for (let i = r.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}

class Mafia extends Game {
  constructor(hostId, deps) {
    super(hostId, deps);
    this.type = 'mafia';
    this.settings = { ...DEFAULTS };
    // lobby | roles | night | morning | day | vote | defense | verdict | final
    this.deal = deps.deal || deal;
    this.log = [];
    this.juke = new Jukebox(this);
  }
  destroy() { this.juke.destroy(); super.destroy(); }
  clean(s) { return cleanMafia(s, this.settings); }

  alive() { return this.list().filter((p) => p.alive); }
  get live() { return !['lobby', 'final'].includes(this.phase); }

  // Один таймер на этап; пауза просто сдвигает его
  after(ms, fn) {
    clearTimeout(this.timer);
    this.step = fn; this.deadline = this.now() + ms;
    if (!this.pausedAt) this.timer = setTimeout(fn, ms);
  }
  enter(phase, ms, fn) {
    this.phase = phase; this.locked = false; this.startedAt = this.now();
    for (const p of this.list()) p.ready = false;
    this.after(ms, fn);
  }
  setPause(on) {
    if (on === !!this.pausedAt || !this.live) return;
    clearTimeout(this.timer);
    if (on) this.pausedAt = this.now();
    else {
      const d = this.now() - this.pausedAt;
      this.pausedAt = 0; this.startedAt += d;
      this.after(Math.max(0, this.deadline + d - this.now()), this.step);
    }
    this.chat('sys', on ? 'Пауза' : 'Продолжаем');
    this.sync();
    this.progress();
  }

  snapshot(v) {
    const now = this.pausedAt || this.now(), end = this.phase === 'final', ghost = !!v.role && !v.alive, night = this.phase === 'night';
    const sees = (p) => p.role && (p === v || end || ghost || (isMafia(v) && isMafia(p)) || (!p.alive && this.settings.reveal));
    const s = {
      t: 'state', type: 'mafia', you: v.id, host: this.hostId, phase: this.phase, game: this.gameId, paused: !!this.pausedAt, settings: this.settings,
      players: this.list().map((p) => ({
        id: p.id, name: p.name, color: p.color, on: p.on, look: p.look, kissed: v.kissedBy.has(p.id), score: 0, gained: 0, streak: 0, ready: p.ready,
        plays: !!p.role, alive: !!p.alive, ...(sees(p) && { role: p.role }),
      })),
      left: this.deadline && this.live ? Math.max(0, this.deadline - now) : 0, day: this.day || 0,
    };
    s.music = this.juke.view(v);
    if (!this.live && !end) return s;
    s.me = { role: v.role || '', alive: !!v.alive, checks: v.checks || [], done: night && this.finished(v) };
    if (night && v.alive) {
      s.me.act = v.act;
      if (v.role === 'doctor') s.me.noHeal = [v.lastHeal, v.selfHeal && v.id].filter(Boolean);
      if (isMafia(v)) s.kills = this.alive().filter((p) => isMafia(p) && p.act.kill).map((p) => [p.id, p.act.kill]);
    }
    if (['vote', 'verdict', 'defense'].includes(this.phase)) { s.votes = [...this.votes]; s.among = this.among; }
    if (this.phase === 'day') s.speaker = this.speaker || '';
    if (this.phase === 'morning' || this.phase === 'verdict') s.news = this.news;
    if (end) { s.winner = this.winner; s.log = this.log; }
    return s;
  }

  receive(id, m) {
    const p = this.players.get(id);
    if (this.dead || !m || typeof m !== 'object') return;
    if (p?.on) {
      switch (m.t) {
        case 'music': return this.juke.receive(p, m);
        case 'act': return this.onAct(p, m);
        case 'vote': return this.onVote(p, m.to);
        case 'ready': if (['roles', 'day'].includes(this.phase) && p.alive && !this.pausedAt) { p.ready = !!m.on; this.sync(); this.progress(); } return;
        case 'pass': return this.onPass(p);
        // Ночь и голосование хост не торопит: он и сам играет
        case 'skip': if (id === this.hostId && !this.pausedAt && ['roles', 'morning', 'day', 'defense', 'verdict'].includes(this.phase)) this.step(); return;
        // Ночью жесты выдали бы, кто не спит, а выбывшие не подают знаков живым
        case 'react': if (this.live && (!p.alive || ['roles', 'night'].includes(this.phase))) return; break;
      }
    }
    super.receive(id, m);
  }

  start() {
    const on = this.online();
    if (on.length < MIN) return this.chat('err', `Для мафии нужно хотя бы ${MIN} игрока, а лучше от шести.`, null, [this.players.get(this.hostId)]);
    for (const p of this.list()) if (!p.on) this.players.delete(p.id);
    const roles = this.deal(on.length, this.settings);
    on.forEach((p, i) => Object.assign(p, { role: roles[i], alive: true, checks: [], act: {}, lastHeal: '', selfHeal: false }));
    this.gameId = crypto.randomBytes(6).toString('hex');
    this.day = 0; this.nightN = 0; this.log = []; this.votes = new Map(); this.among = null; this.news = null; this.winner = '';
    const m = on.filter(isMafia).length;
    this.enter('roles', T.roles, () => (this.settings.firstKill ? this.night() : this.beginDay()));
    this.chat('sys', `Роли розданы. Мафии в городе: ${m}.`);
    this.sync();
  }

  // ---------- Ночь ----------
  night() {
    for (const p of this.list()) p.act = {};
    this.speaker = ''; this.nightN++;
    this.enter('night', T.night, () => this.dawn());
    this.chat('sys', 'Город засыпает.');
    this.sync();
    this.progress();
  }
  onAct(p, { kind, to }) {
    if (this.phase !== 'night' || this.pausedAt || this.locked || !p.alive || p.act.pass) return;
    const x = this.players.get(to);
    if (!x?.alive) return;
    if (kind === 'kill') { if (!isMafia(p) || isMafia(x)) return; p.act.kill = x.id; }
    else if (kind === 'heal') {
      // Нельзя лечить одного и того же две ночи подряд, себя можно один раз за игру
      if (p.role !== 'doctor' || p.act.heal || x.id === p.lastHeal || (x === p && p.selfHeal)) return;
      p.act.heal = x.id;
    } else if (kind === 'check') {
      if (p.role !== 'sheriff' || p.act.check || x === p) return;
      p.act.check = x.id; p.checks.push({ id: x.id, yes: isMafia(x) });
    } else if (kind === 'seek') {
      if (p.role !== 'don' || p.act.seek || isMafia(x)) return;
      p.act.seek = x.id; p.checks.push({ id: x.id, yes: x.role === 'sheriff' });
    } else return;
    for (const q of this.online()) if (q === p || (isMafia(p) && isMafia(q)) || (q.role && !q.alive)) this.d.send(q.id, this.snapshot(q));
    this.progress();
  }
  // Сделал ли игрок всё, что может этой ночью
  finished(p) {
    if (!p.alive || p.act.pass) return true;
    if (p.role === 'don') return !!p.act.kill && (!this.settings.sheriff || !!p.act.seek);
    return p.role === 'mafia' ? !!p.act.kill : p.role === 'sheriff' ? !!p.act.check : p.role === 'doctor' ? !!p.act.heal : true;
  }
  // Больше голосов мафии решает; при равенстве решает дон, без него жребий
  target() {
    const n = new Map(), team = this.alive().filter((p) => isMafia(p) && p.act.kill);
    for (const p of team) n.set(p.act.kill, (n.get(p.act.kill) || 0) + 1);
    const max = Math.max(0, ...n.values()), top = [...n].filter((x) => x[1] === max).map((x) => x[0]);
    if (top.length < 2) return top[0] || '';
    const don = team.find((p) => p.role === 'don');
    return don && top.includes(don.act.kill) ? don.act.kill : top[crypto.randomInt(top.length)];
  }
  dawn() {
    const hit = this.players.get(this.target()), doc = this.list().find((p) => p.role === 'doctor' && p.alive), cured = this.players.get(doc?.act.heal), name = (p) => p?.name;
    if (doc) { doc.lastHeal = doc.act.heal || ''; if (cured === doc) doc.selfHeal = true; }
    const dead = hit && hit.alive && hit !== cured ? hit : null;
    const cop = this.list().find((p) => p.role === 'sheriff' && p.act?.check && p.alive), boss = this.list().find((p) => p.role === 'don' && p.act?.seek && p.alive);
    this.log.push(`Ночь ${this.nightN}: ` + [hit ? `цель мафии ${name(hit)}` : 'мафия никого не выбрала', cured && `доктор выбрал: ${name(cured)}`, cop && `комиссар проверил: ${name(this.players.get(cop.act.check))}`, boss && `дон проверил: ${name(this.players.get(boss.act.seek))}`].filter(Boolean).join(', ') + (dead ? `. Выбывает ${name(dead)}` : '. Все живы') + '.');
    this.news = { id: dead?.id || '' };
    if (dead) dead.alive = false;
    this.enter('morning', T.morning, () => this.win() || this.beginDay());
    this.chat(dead ? 'dead' : 'sys', dead ? `Город просыпается без ${this.tell(dead)}` : 'Город просыпается. Этой ночью никто не погиб.');
    this.sync();
  }
  tell(p) { return `игрока ${p.name}` + (this.settings.reveal ? ` (${NAMES[p.role]}).` : '.'); }

  // ---------- День ----------
  beginDay() {
    this.day++; this.among = null; this.votes = new Map(); this.news = null;
    if (this.settings.circle) {
      // Каждый день круг начинает следующий по месту
      const all = this.list().filter((p) => p.role), from = (this.day - 1) % all.length;
      this.turns = [...all.slice(from), ...all.slice(0, from)].map((p) => p.id);
      this.chat('sys', `День ${this.day}. Говорим по кругу.`);
      return this.nextSpeaker();
    }
    this.enter('day', this.settings.talk * 1000, () => this.vote());
    this.chat('sys', `День ${this.day}. Обсуждение.`);
    this.sync();
  }
  nextSpeaker() {
    let p;
    while (this.turns.length && !p) { const x = this.players.get(this.turns.shift()); if (x?.alive) p = x; }
    if (!p) { this.speaker = ''; return this.vote(); }
    this.speaker = p.id;
    this.enter('day', this.settings.turn * 1000, () => this.nextSpeaker());
    this.sync();
  }
  onPass(p) {
    if (this.pausedAt || !p.alive) return;
    if (this.phase === 'day' && this.speaker === p.id) return this.nextSpeaker();
    if (this.phase === 'verdict' && this.news.id === p.id) return this.execute();
    if (this.phase === 'night' && !this.locked && ['don', 'mafia', 'sheriff', 'doctor'].includes(p.role)) { p.act.pass = true; this.d.send(p.id, this.snapshot(p)); this.progress(); }
  }
  vote() {
    this.speaker = ''; this.votes = new Map();
    this.enter('vote', T.vote, () => this.count());
    this.chat('sys', this.among ? 'Повторное голосование.' : 'Голосование. Кого выгоняем?');
    this.sync();
  }
  onVote(p, to) {
    if (this.phase !== 'vote' || this.pausedAt || this.locked || !p.alive) return;
    if (to !== '' && (to === p.id || !this.players.get(to)?.alive || (this.among && !this.among.includes(to)))) return;
    this.votes.set(p.id, to);
    this.sync();
    this.progress();
  }
  count() {
    const n = new Map(), name = (id) => this.players.get(id)?.name;
    for (const [who, to] of this.votes) if (to && this.players.get(who)?.alive && this.players.get(to)?.alive) n.set(to, (n.get(to) || 0) + 1);
    const max = Math.max(0, ...n.values()), top = [...n].filter((x) => x[1] === max).map((x) => x[0]);
    const line = [...n].sort((a, b) => b[1] - a[1]).map(([id, k]) => `${name(id)} ${k}`).join(', ') || 'голосов нет';
    if (top.length > 1 && !this.among) {
      this.among = top; this.log.push(`День ${this.day}: ничья (${line}).`);
      this.enter('defense', T.defense, () => this.vote());
      this.chat('sys', `Поровну голосов: ${top.map(name).join(', ')}. Время оправдаться.`);
      return this.sync();
    }
    const out = top.length === 1 ? this.players.get(top[0]) : null;
    this.news = { id: out?.id || '' };
    this.log.push(`День ${this.day}: ${line}. ${out ? `Город выгнал игрока ${out.name}` : 'Никого не выгнали'}.`);
    this.enter('verdict', out ? T.word : T.calm, () => this.execute());
    this.chat('sys', out ? `Город выгоняет игрока ${out.name}. Последнее слово.` : 'Город никого не выгнал.');
    this.sync();
  }
  execute() {
    const p = this.players.get(this.news?.id);
    if (p?.alive) { p.alive = false; this.chat('dead', `Город прощается: уходит ${this.tell(p).replace('игрока ', '')}`); }
    if (!this.win()) this.night();
  }

  // ---------- Итог ----------
  win() {
    const a = this.alive(), m = a.filter(isMafia).length;
    if (m && m < a.length - m) return false;
    this.winner = m ? 'mafia' : 'town';
    clearTimeout(this.timer);
    this.phase = 'final'; this.deadline = 0; this.pausedAt = 0; this.speaker = '';
    this.chat('hit', m ? 'Мафия захватила город!' : 'Город победил мафию!');
    this.sync();
    return true;
  }
  progress() {
    if (this.pausedAt || !this.live || this.locked) return;
    const a = this.alive();
    const soon = (fn, min = 0) => { this.locked = true; this.after(Math.max(T.settle, min - (this.now() - this.startedAt)), fn); this.sync(); };
    if (this.phase === 'roles') { if (a.every((p) => p.ready)) this.step(); }
    else if (this.phase === 'day') { if (!this.speaker && a.every((p) => p.ready)) this.vote(); }
    else if (this.phase === 'vote') { if (a.every((p) => this.votes.has(p.id))) soon(() => this.count()); }
    else if (this.phase === 'night') {
      const want = new Set(a.filter((p) => isMafia(p) && p.act.kill).map((p) => p.act.kill));
      // Пока мафия не договорилась, ночь идёт до конца. Слишком короткая ночь выдала бы, что ходить некому
      if (want.size < 2 && a.every((p) => this.finished(p))) soon(() => this.dawn(), T.nightMin);
    }
  }
  leave(id) {
    const p = this.players.get(id), was = p?.on && p.alive && this.live;
    if (was) { p.alive = false; this.votes?.delete(id); this.log.push(`${p.name} выходит из игры.`); }
    super.leave(id);
    if (!was || this.win() || this.pausedAt) return;
    if (this.phase === 'day' && this.speaker === id) this.nextSpeaker();
    else if (this.phase === 'verdict' && this.news.id === id) this.execute();
  }
  toLobby(note) {
    this.speaker = ''; this.step = null;
    for (const p of this.list()) Object.assign(p, { role: '', alive: false, act: {}, checks: [] });
    super.toLobby(note);
  }

  onChat(p, text) {
    if (!text) return;
    const now = this.now();
    p.msgs = p.msgs.filter((t) => now - t < 5000);
    if (p.msgs.length >= 12) return this.chat('sys', 'Слишком часто, передохни пару секунд.', null, [p]);
    p.msgs.push(now);
    if (!this.live) return this.chat('msg', text, p);
    const ghosts = this.online().filter((x) => x.role && !x.alive);
    // Зрители и выбывшие говорят между собой, живые их не слышат
    if (!p.role) return this.chat('ghost', text, p, this.online().filter((x) => !x.role).concat(ghosts));
    if (!p.alive) return this.chat('ghost', text, p, ghosts.concat(this.online().filter((x) => !x.role)));
    if (['roles', 'night'].includes(this.phase)) {
      if (!isMafia(p)) return this.chat('sys', 'Город спит, сейчас говорить нельзя.', null, [p]);
      return this.chat('mafia', text, p, this.online().filter((x) => isMafia(x) || (x.role && !x.alive)));
    }
    this.chat('msg', text, p);
  }
}

module.exports = { Mafia, cleanMafia, deal, mafiaCount, MAFIA_TIME: T };
