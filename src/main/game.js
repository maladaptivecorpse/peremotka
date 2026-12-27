'use strict';
// Вся логика партии. Работает только у хоста; остальные получают готовое состояние без ответа.
const { checkGuess, joinArtists } = require('./match');
const { safeAudio } = require('./music');
const Stats = require('../ui/stats');

const DEFAULTS = {
  mode: 'custom', clip: 10, extra: 5, picks: 3, rounds: 10, artistBonus: true,
  genres: [], artists: [], from: 0, to: 0, region: 'any',
  duel: [], ready: false, // ready: «Загадывает игра» берёт песни из готовых плейлистов, а не по фильтрам
};
const COLORS = ['#FFD23F', '#FF6B57', '#5FE0B0', '#7CC4FF', '#F59BE0', '#C3F04A', '#FFA64D', '#B9A6FF', '#4FE3E3', '#F2F2E9'];
const MAX_PLAYERS = 10;
const LOAD_TIMEOUT = 12000, REVEAL = 7000;

const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const int = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, Math.round(+v))) : d);
const COVER = /^https:\/\/([\w-]+\.)*(dzcdn\.net|mzstatic\.com|scdn\.co|spotifycdn\.com|ytimg\.com|sndcdn\.com|avatars\.yandex\.net)\//;

function cleanSettings(s, cur) {
  const n = { ...cur, ...s };
  return {
    mode: ['auto', 'duel'].includes(n.mode) ? n.mode : 'custom',
    clip: int(n.clip, 5, 15, 10), extra: int(n.extra, 0, 20, 5),
    picks: int(n.picks, 1, 10, 3), rounds: int(n.rounds, 3, 30, 10), artistBonus: !!n.artistBonus,
    genres: (Array.isArray(n.genres) ? n.genres : []).slice(0, 20).map((x) => str(x, 20)),
    artists: (Array.isArray(n.artists) ? n.artists : []).slice(0, 20).map((a) => ({ id: int(a?.id, 1, 1e12, 0), name: str(a?.name, 80) })).filter((a) => a.id),
    from: n.from ? int(n.from, 1950, 2100, 0) : 0, to: n.to ? int(n.to, 1950, 2100, 0) : 0,
    ready: !!n.ready,
    duel: (Array.isArray(n.duel) ? n.duel : []).slice(0, 2).map((x) => str(x, 40)),
    region: ['any', 'world', 'ru'].includes(n.region) ? n.region : 'any',
  };
}

// Внешность игрока приходит с чужого компьютера, поэтому пропускаем только картинку и короткие имена украшений
const cleanFace = (s) => (typeof s === 'string' && s.length <= (s[0] === 'a' ? 160000 : 30000) && /^(a[2-6]x\d{3,4};)?data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '');
const cleanLook = (l) => Object.fromEntries(['frame', 'name', 'title'].filter((k) => typeof l?.[k] === 'string' && /^[a-z]{1,12}$/.test(l[k])).map((k) => [k, l[k]]));
function cleanTrack(t) {
  if (!t || typeof t !== 'object') return null;
  const r = {
    title: str(t.title, 120), artist: str(joinArtists(str(t.artist, 120), [str(t.feat, 120)]), 200), cover: COVER.test(t.cover) ? String(t.cover).slice(0, 400) : '', duration: int(t.duration, 0, 36000, 0),
    deezerId: int(t.deezerId, 1, 1e12, 0) || undefined, preview: safeAudio(t.preview) ? String(t.preview).slice(0, 600) : undefined,
    ytId: /^[\w-]{11}$/.test(t.ytId || '') ? t.ytId : undefined, scId: int(t.scId, 1, 1e12, 0) || undefined, audio: ['yt', 'sc'].includes(t.audio) ? t.audio : 'preview',
    start: Math.max(0, Math.min(7200, +t.start || 0)),
  };
  return r.title && (r.deezerId || r.preview || r.ytId || r.scId) ? r : null;
}

// Перемешивает так, чтобы песни одного игрока по возможности не шли подряд
function interleave(lists, rnd = Math.random) {
  const qs = lists.map((l) => [...l].sort(() => rnd() - 0.5));
  const out = [];
  let last = null;
  for (;;) {
    const left = qs.filter((q) => q.length);
    if (!left.length) return out;
    const other = left.filter((q) => q !== last);
    const from = other.length ? other : left;
    const max = Math.max(...from.map((q) => q.length));
    const top = from.filter((q) => q.length === max);
    last = top[Math.floor(rnd() * top.length)];
    out.push(last.pop());
  }
}

class Game {
  // deps: send(id, msg), resolveAudio(track), pickAuto(opts), songKey(track)
  constructor(hostId, deps) {
    this.hostId = hostId;
    this.d = deps;
    this.players = new Map();
    this.settings = { ...DEFAULTS };
    this.phase = 'lobby'; // lobby | picking | preparing | loading | playing | reveal | final
    this.used = new Set();
    this.timer = null;
    this.pausedAt = 0;
    this.gen = 0; // отменяет устаревшие асинхронные шаги
    this.now = deps.now || Date.now;
  }

  clean(s) { return cleanSettings(s, this.settings); }
  list() { return [...this.players.values()]; }
  online() { return this.list().filter((p) => p.on); }
  guessers() { return this.online().filter((p) => p.id !== this.cur?.owner && p.inRound); }

  // Кто играет в «1 на 1»: выбранные хостом, пустые места занимают первые по порядку входа
  duelists() {
    const on = this.online().map((p) => p.id), want = this.settings.duel.filter((id) => on.includes(id));
    return [...new Set([...want, ...on])].slice(0, 2);
  }
  isDuel() { return !!this.pair; }

  destroy() { clearTimeout(this.timer); this.gen++; this.players.clear(); this.dead = true; }

  sendAll(m) { for (const p of this.online()) this.d.send(p.id, m); }
  chat(kind, text, from, to) {
    const m = { t: 'chat', kind, text, from: from && { id: from.id, name: from.name, color: from.color } };
    for (const p of to || this.online()) this.d.send(p.id, m);
  }

  snapshot(viewer) {
    const c = this.cur, now = this.pausedAt || this.now();
    const s = {
      t: 'state', you: viewer.id, host: this.hostId, phase: this.phase, game: this.gameId, paused: !!this.pausedAt, settings: this.settings,
      players: this.list().map((p) => ({
        id: p.id, name: p.name, color: p.color, on: p.on, score: p.score, gained: p.gained, ready: p.ready,
        picked: p.picks.length, guessed: p.guessed, artist: p.gotArtist, hits: p.hits, best: p.best, ms: p.ms, in: !!p.inRound, look: p.look, kissed: viewer.kissedBy.has(p.id), streak: p.streak,
      })),
      left: this.deadline ? Math.max(0, this.deadline - now) : 0,
    };
    if (this.settings.mode === 'duel' && ['lobby', 'final'].includes(this.phase)) s.duel = this.duelists();
    if (this.pair) s.pair = this.pair;
    if (c) {
      const owner = this.players.get(c.owner);
      s.round = { n: this.index + 1, total: this.queue.length, mine: c.owner === viewer.id, watch: this.isDuel() && !this.pair.includes(viewer.id), clip: this.settings.clip, extra: this.settings.extra, played: this.startedAt ? now - this.startedAt : 0 };
      if (this.phase === 'reveal' || (this.phase === 'playing' && (viewer.guessed || c.owner === viewer.id))) {
        s.answer = { title: c.title, artist: c.artist, cover: c.cover, year: c.year || 0, owner: owner?.name || c.ownerName || '', ownerColor: owner?.color || '' };
      }
    }
    if (this.phase === 'final') s.history = this.history;
    return s;
  }
  sync() { for (const p of this.online()) this.d.send(p.id, this.snapshot(p)); }

  setLook(p, m) {
    p.look = cleanLook(m.look);
    const face = cleanFace(m.face);
    if (face === p.face) return;
    p.face = face;
    this.sendAll({ t: 'face', id: p.id, img: face });
  }

  join(id, name, m = {}) {
    let p = this.players.get(id);
    if (!p) {
      if (this.online().length >= MAX_PLAYERS) { this.d.send(id, { t: 'full' }); return; }
      const used = new Set(this.list().map((x) => x.color));
      p = { id, color: COLORS.find((c) => !used.has(c)) || COLORS[0], score: 0, gained: 0, ready: false, picks: [], guessed: false, gotArtist: false, hits: 0, best: 0, ms: 0, msgs: [], look: {}, face: '', stats: null, kissedBy: new Set(), fives: new Map(), streak: 0 };
      this.players.set(id, p);
    }
    const fresh = !p.on;
    p.on = true;
    p.name = str(name, 24) || 'Игрок';
    p.stats = Stats.pub(m.stats) || p.stats;
    this.setLook(p, m);
    // Живые аватарки тяжёлые, поэтому новичку они уходят по одной
    this.list().filter((x) => x !== p && x.face).forEach((x, i) => {
      const give = () => { if (!this.dead && p.on && x.face) this.d.send(id, { t: 'face', id: x.id, img: x.face }); };
      if (i) setTimeout(give, i * 250); else give();
    });
    if (fresh) {
      this.chat('sys', `${p.name} в игре`);
      if (this.audio && (this.phase === 'loading' || this.phase === 'reveal') && this.audioMsg) this.d.send(id, this.audioMsg);
    }
    this.sync();
  }

  leave(id) {
    const p = this.players.get(id);
    if (!p?.on) return;
    p.on = false;
    if (this.phase === 'lobby') this.players.delete(id);
    this.chat('sys', `${p.name} выходит`);
    if (this.pair?.includes(id) && ['loading', 'playing', 'reveal'].includes(this.phase)) { this.chat('sys', 'Соперник вышел, дуэль окончена.'); return this.finish(); }
    this.sync();
    this.progress();
  }

  // Двигает партию, если ждать больше некого
  progress() {
    if (this.pausedAt) return; // проверим, когда паузу снимут
    if (this.phase === 'picking') {
      const on = this.online();
      if (on.length >= 2 && on.every((p) => p.ready)) this.beginCustom();
    } else if (this.phase === 'loading') this.maybePlay();
    else if (this.phase === 'playing') {
      const g = this.guessers();
      if (!g.length || g.every((p) => p.guessed)) this.reveal();
    }
  }

  receive(id, m) {
    if (this.dead || !m || typeof m !== 'object') return;
    if (m.t === 'hello') return this.join(id, m.name, m);
    const p = this.players.get(id);
    if (!p?.on) return;
    const host = id === this.hostId;
    switch (m.t) {
      case 'chat': return this.onChat(p, str(m.text, 200));
      case 'picks': return this.onPicks(p, m.tracks);
      case 'unready': if (this.phase === 'picking') { p.ready = false; p.picks = []; this.sync(); } return;
      case 'loaded': return this.onLoaded(p, m);
      case 'settings': if (host && (this.phase === 'lobby' || this.phase === 'final')) { this.settings = this.clean(m.settings); this.sync(); } return;
      case 'start': if (host && (this.phase === 'lobby' || this.phase === 'final')) this.start(); return;
      case 'force': if (host && this.phase === 'picking') this.beginCustom(); return;
      case 'skip': if (host && this.phase === 'playing') this.reveal(); else if (host && this.phase === 'reveal') this.next(); return;
      case 'look': this.setLook(p, m); this.sync(); return;
      case 'stats': p.stats = Stats.pub(m.stats); return;
      case 'who': { const x = this.players.get(m.id); if (x) this.d.send(id, { t: 'profile', id: x.id, stats: x.stats }); return; }
      case 'react': return this.onReact(p, m);
      case 'pause': if (host) this.setPause(!!m.on); return;
      case 'lobby': if (host) this.toLobby(); return;
    }
  }

  // Останавливает часы раунда у всех. Время на паузе не идёт ни в очки, ни в отсчёт
  setPause(on) {
    if (on === !!this.pausedAt || !['playing', 'reveal'].includes(this.phase)) return;
    clearTimeout(this.timer);
    if (on) this.pausedAt = this.now();
    else {
      const d = this.now() - this.pausedAt;
      this.pausedAt = 0; this.startedAt += d; this.deadline += d;
      this.timer = setTimeout(() => (this.phase === 'playing' ? this.reveal() : this.next()), Math.max(0, this.deadline - this.now()));
    }
    this.sendAll({ t: 'pause', on });
    this.chat('sys', on ? 'Пауза' : 'Продолжаем');
    this.sync();
    this.progress();
  }

  toLobby(note) {
    clearTimeout(this.timer); this.gen++; this.pausedAt = 0;
    this.pair = null;
    this.phase = 'lobby'; this.cur = null; this.audio = null; this.audioMsg = null; this.deadline = 0; this.startedAt = 0;
    for (const p of this.list()) { if (!p.on) this.players.delete(p.id); else Object.assign(p, { ready: false, picks: [], guessed: false, gained: 0 }); }
    this.sendAll({ t: 'stop' });
    if (note) this.chat('err', note);
    this.sync();
  }

  async start() {
    if (this.settings.mode === 'custom' && this.online().length < 2) {
      return this.chat('err', 'Чтобы загадывать друг другу, нужно хотя бы двое. Позови друга или включи режим «Загадывает игра».', null, [this.players.get(this.hostId)]);
    }
    const duel = this.settings.mode === 'duel';
    if (duel && this.online().length < 2) return this.chat('err', 'Для игры 1 на 1 нужен второй игрок.', null, [this.players.get(this.hostId)]);
    for (const p of this.list()) if (!p.on) this.players.delete(p.id);
    this.pair = duel ? this.duelists() : null;
    for (const p of this.players.values()) Object.assign(p, { score: 0, gained: 0, ready: false, picks: [], guessed: false, gotArtist: false, hits: 0, best: 0, streak: 0, inRound: false });
    this.gameId = Math.random().toString(36).slice(2, 12);
    this.history = []; this.cur = null; this.deadline = 0;
    if (this.settings.mode === 'custom') { this.phase = 'picking'; return this.sync(); }

    this.phase = 'preparing';
    this.sync();
    const gen = ++this.gen;
    try {
      if (duel || this.settings.ready) {
        const r = await this.d.pickDuel({ count: this.settings.rounds, played: this.played ||= [] });
        if (gen !== this.gen) return;
        if (this.pair && !this.pair.every((id) => this.players.get(id)?.on)) throw new Error('Соперник вышел, дуэль отменена.');
        this.played = [...this.played, ...r.tracks].slice(-1500);
        if (r.failed.length) this.chat('err', 'Не открылись плейлисты: ' + r.failed.join(', ') + '. Играем без них.');
        if (r.tracks.length < this.settings.rounds) this.chat('sys', `Песен хватило на раундов: ${r.tracks.length}`);
        return this.begin(r.tracks.map(cleanTrack).filter(Boolean));
      }
      let list;
      try { list = await this.d.pickAuto({ ...this.settings, count: this.settings.rounds, exclude: this.used }); }
      catch (e) { if (!this.used.size) throw e; this.used.clear(); list = await this.d.pickAuto({ ...this.settings, count: this.settings.rounds, exclude: this.used }); }
      if (gen !== this.gen) return;
      list.forEach((t) => this.used.add(this.d.songKey(t)));
      if (list.length < this.settings.rounds) this.chat('sys', `Под фильтры нашлось песен: ${list.length}`);
      this.begin(list);
    } catch (e) {
      if (gen === this.gen) this.toLobby(e.message);
    }
  }

  onPicks(p, tracks) {
    if (this.phase !== 'picking' || !Array.isArray(tracks)) return;
    const ok = tracks.slice(0, this.settings.picks).map(cleanTrack).filter(Boolean);
    if (!ok.length) return;
    p.picks = ok.map((t) => ({ ...t, owner: p.id, ownerName: p.name }));
    p.ready = true;
    this.sync();
    this.progress();
  }

  beginCustom() {
    const lists = this.list().filter((p) => p.picks.length).map((p) => p.picks);
    if (!lists.length) return this.chat('err', 'Пока никто не загадал ни одной песни.', null, [this.players.get(this.hostId)]);
    this.begin(interleave(lists));
  }

  begin(queue) {
    this.queue = queue; this.index = -1;
    this.gen++;
    this.prepared = new Map();
    this.next();
  }

  // Заранее раздаёт звук следующего раунда, чтобы не ждать загрузки
  prepare(i) {
    if (i >= this.queue.length) return null;
    if (!this.prepared.has(i)) {
      const gen = this.gen;
      const slot = { loaded: new Set(), failed: new Set() };
      slot.promise = Promise.resolve(this.d.resolveAudio(this.queue[i])).catch(() => null).then((found) => {
        // Имена артистов остаются у хоста: в сообщении игрокам они выдали бы ответ
        const { artists, ...rest } = found || {}, audio = found ? rest : null, track = this.queue[i];
        if (artists?.length && track) track.artist = str(joinArtists(track.artist, artists.slice(0, 8)), 200);
        slot.audio = audio;
        slot.msg = { t: 'load', round: i, audio };
        if (gen === this.gen && audio) this.sendAll(slot.msg);
        return audio;
      });
      this.prepared.set(i, slot);
    }
    return this.prepared.get(i);
  }

  async next() {
    clearTimeout(this.timer); this.pausedAt = 0;
    this.index++;
    if (this.index >= this.queue.length) return this.finish();
    this.cur = this.queue[this.index];
    this.phase = 'loading'; this.startedAt = 0; this.deadline = 0;
    this.audio = null; this.audioMsg = null;
    for (const p of this.players.values()) Object.assign(p, { guessed: false, gotArtist: false, gained: 0, ms: 0, inRound: !this.pair || this.pair.includes(p.id) });
    this.sync();
    const gen = this.gen, idx = this.index;
    const slot = this.prepare(idx);
    const audio = await slot.promise;
    if (gen !== this.gen || idx !== this.index || this.phase !== 'loading') return;
    if (!audio) { this.chat('sys', `Раунд ${idx + 1}: аудио пропало, пропускаем.`); return this.next(); }
    this.audio = audio; this.audioMsg = slot.msg;
    this.timer = setTimeout(() => this.play(), LOAD_TIMEOUT);
    this.maybePlay();
  }

  onLoaded(p, m) {
    const slot = this.prepared?.get(m.round);
    if (!slot) return;
    (m.ok ? slot.loaded : slot.failed).add(p.id);
    if (this.phase === 'loading' && m.round === this.index) this.maybePlay();
  }

  maybePlay() {
    const slot = this.prepared?.get(this.index);
    if (!slot || !this.audio) return;
    const on = this.online();
    if (!on.length || !on.every((p) => slot.loaded.has(p.id) || slot.failed.has(p.id))) return;
    if (!slot.loaded.size) {
      this.chat('sys', `Раунд ${this.index + 1}: трек не загрузился ни у кого, пропускаем.`);
      return this.next();
    }
    this.play();
  }

  play() {
    clearTimeout(this.timer);
    if (this.phase !== 'loading') return;
    this.phase = 'playing';
    const total = (this.settings.clip + this.settings.extra) * 1000;
    this.startedAt = this.now(); this.deadline = this.startedAt + total;
    this.sendAll({ t: 'play', round: this.index, clip: this.settings.clip });
    this.sync();
    this.timer = setTimeout(() => this.reveal(), total);
    this.progress();
  }

  points(ms) {
    const total = (this.settings.clip + this.settings.extra) * 1000;
    return Math.round((1000 - 700 * Math.min(1, ms / total)) / 10) * 10;
  }

  // Жесты между игроками. На счёт не влияют, хост только следит за правилами и частотой
  onReact(p, m) {
    const now = this.now(), x = this.players.get(m.to), all = m.kind === 'kiss' && m.to === 'all';
    const [key, gap] = all || m.kind === 'wave' ? ['bigAt', 3000] : m.kind === 'emote' ? ['emoteAt', 300] : ['reactAt', 600];
    if (now - (p[key] || 0) < gap) return;
    const out = { t: 'react', kind: m.kind, from: p.id };
    if (m.kind === 'emote') { if (![0, 1, 2, 3, 4, 5].includes(m.e)) return; out.e = m.e; }
    else if (all) {
      const others = this.online().filter((o) => o !== p);
      if (!others.length) return;
      others.forEach((o) => o.kissedBy.add(p.id)); out.to = 'all';
    } else if (m.kind !== 'wave') {
      if (!x?.on || x === p) return;
      if (m.kind === 'kiss') x.kissedBy.add(p.id);
      // Пощёчина только в ответ: один поцелуй даёт право на одну, поцелуи не копятся
      else if (m.kind === 'slap') { if (!p.kissedBy.delete(x.id)) return; }
      else if (m.kind === 'five') x.fives.set(p.id, now);
      // «Отбить» можно, пока протянутая ладонь висит
      else if (m.kind === 'clap') { const at = p.fives.get(x.id); if (!at || now - at > 6000) return; p.fives.delete(x.id); }
      else if (!['tomato', 'hug'].includes(m.kind)) return;
      out.to = x.id;
    }
    p[key] = now;
    this.sendAll(out);
    if (all) this.sync(); else if (m.kind === 'kiss' || m.kind === 'slap') { const who = m.kind === 'kiss' ? x : p; this.d.send(who.id, this.snapshot(who)); }
  }

  onChat(p, text) {
    if (!text) return;
    const now = this.now();
    p.msgs = p.msgs.filter((t) => now - t < 5000);
    if (p.msgs.length >= 12) return this.chat('sys', 'Слишком часто, передохни пару секунд.', null, [p]);
    p.msgs.push(now);
    const c = this.cur;
    const secret = c && (this.phase === 'playing' || this.phase === 'loading');
    if (!secret) return this.chat('msg', text, p);

    // Те, кто уже знает ответ, пишут только друг другу
    // Зрители дуэли тоже говорят отдельно, чтобы не подсказать
    const knows = (x) => x.guessed || x.id === c.owner || (this.isDuel() && !this.pair.includes(x.id));
    if (knows(p)) return this.chat('whisper', text, p, this.online().filter(knows));
    const r = checkGuess(text, c);
    if (this.phase === 'loading') {
      // До старта звука ответы не засчитываются и не показываются, если вдруг верные
      return r.title === 'no' && !r.artist ? this.chat('msg', text, p) : undefined;
    }
    if (this.pausedAt) {
      if (r.title === 'no' && !r.artist) return this.chat('msg', text, p);
      return this.chat('sys', 'Сейчас пауза, ответы не принимаются. Напиши ещё раз, когда игра продолжится.', null, [p]);
    }
    const ms = now - this.startedAt;
    let handled = false;
    if (r.artist && !p.gotArtist) {
      p.gotArtist = true; handled = true;
      if (this.settings.artistBonus && !(this.settings.mode === 'auto' && !this.settings.ready && this.settings.artists.length === 1)) {
        p.score += 200; p.gained += 200;
        this.chat('artist', `${p.name} угадывает исполнителя +200`, p);
      } else if (r.title !== 'yes') this.chat('sys', 'Исполнитель верный. А как называется песня?', null, [p]);
    }
    if (r.title === 'yes') {
      const pts = this.points(ms);
      p.guessed = true; p.score += pts; p.gained += pts; p.hits++;
      p.ms = ms;
      if (!p.best || ms < p.best) p.best = ms;
      this.chat('hit', `${p.name} угадывает за ${(ms / 1000).toFixed(1).replace('.', ',')} с  +${pts}`, p);
      this.sync();
      return this.progress();
    }
    if (handled) return this.sync();
    if (r.artist) return;
    if (r.title === 'near') return this.chat('near', `${text}: очень близко!`, p, [p]);
    this.chat('guess', text, p);
  }

  reveal() {
    if (this.phase !== 'playing') return;
    clearTimeout(this.timer); this.pausedAt = 0;
    this.phase = 'reveal';
    const c = this.cur, owner = this.players.get(c.owner);
    const others = this.list().filter((p) => p.inRound && p.id !== c.owner);
    const got = others.filter((p) => p.guessed);
    for (const p of others) p.streak = p.guessed ? p.streak + 1 : 0;
    // Загадавший получает очки, если песню узнали, но не все: выгодно загадывать не слишком легко и не слишком сложно
    if (owner && got.length && got.length < others.length) {
      owner.score += 500; owner.gained += 500;
      this.chat('sys', `${owner.name} +500: песню узнали, но не все`);
    }
    this.history.push({ title: c.title, artist: c.artist, cover: c.cover, owner: owner?.name || c.ownerName || '', got: got.map((p) => p.name) });
    this.deadline = this.now() + REVEAL;
    this.sync();
    this.prepare(this.index + 1);
    this.timer = setTimeout(() => this.next(), REVEAL);
  }

  finish() {
    clearTimeout(this.timer); this.pausedAt = 0;
    this.phase = 'final'; this.cur = null; this.deadline = 0; this.audio = null; this.audioMsg = null;
    this.sendAll({ t: 'stop' });
    this.sync();
  }
}

module.exports = { Game, cleanTrack, cleanSettings, interleave, DEFAULTS };
