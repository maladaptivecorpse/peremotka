'use strict';
// Общая очередь музыки в мафии. Ведёт её хост: он решает, что играет и с какой секунды, игроки подстраиваются
const { cleanTrack } = require('./game');
const { sameSong } = require('./match');

const MAX = 30, MINE = 5, LEAD = 4000, LONGEST = 600, GIVE_UP = 6000;

class Jukebox {
  constructor(game) { this.g = game; this.queue = []; this.cur = null; this.n = 0; this.ids = 0; }

  // Выбывшие и зрители не подают знаков живым, в том числе песнями
  can(p) { return !this.g.live || !!p.alive; }

  view(p) {
    const c = this.cur, info = (x) => ({ id: x.id, title: x.track.title, artist: x.track.artist, cover: x.track.cover, by: x.by, name: x.name, color: x.color });
    return { can: this.can(p), queue: this.queue.map(info), cur: c && { ...info(c), n: c.n, audio: c.audio || null, len: c.len || 0 }, held: !!c?.heldAt, pos: c?.startedAt ? (c.heldAt || this.g.now()) - c.startedAt : 0 };
  }

  receive(p, m) {
    const host = p.id === this.g.hostId, tell = (text) => this.g.d.send(p.id, { t: 'toast', text });
    if (m.kind === 'state') return this.onState(p, m);
    if (m.kind === 'pause') { if (host) this.pause(!!m.on); return; }
    if (!this.can(p) && !host) return tell('Музыку можно ставить после партии');
    if (m.kind === 'add') {
      const now = this.g.now(), track = cleanTrack(m.track);
      if (!track || now - (p.tuneAt || 0) < 400) return;
      if (!this.can(p)) return tell('Музыку можно ставить после партии');
      if (this.queue.length >= MAX) return tell('Очередь заполнена, подожди пару песен');
      if (this.queue.filter((x) => x.by === p.id).length >= MINE) return tell(`Можно держать в очереди не больше ${MINE} своих песен`);
      if ([this.cur, ...this.queue].some((x) => x && sameSong(x.track, track) && sameSong(track, x.track))) return tell('Эта песня уже в очереди');
      p.tuneAt = now;
      this.queue.push({ id: ++this.ids, track, by: p.id, name: p.name, color: p.color });
      this.g.chat('sys', `${p.name} ставит в очередь: ${track.artist} – ${track.title}`);
      return this.cur ? this.g.sync() : this.next();
    }
    if (m.kind === 'skip') { if (this.cur && m.id === this.cur.id && (host || this.cur.by === p.id)) this.next(); return; }
    if (m.kind === 'remove') {
      const i = this.queue.findIndex((x) => x.id === m.id && (host || x.by === p.id));
      if (i >= 0) { this.queue.splice(i, 1); this.g.sync(); }
    }
  }

  async next() {
    clearTimeout(this.timer); clearTimeout(this.giveUp);
    const c = this.cur = this.queue.shift() || null;
    if (!c) return this.g.sync();
    c.n = ++this.n;
    this.g.sync();
    c.options = await Promise.resolve(this.g.d.resolveMusic(c.track)).catch(() => []);
    if (this.cur === c && !this.g.dead) this.open();
  }

  // Включает песню из следующего источника: видео может не разрешать показ в других программах
  open() {
    const c = this.cur, a = c.options.shift();
    clearTimeout(this.giveUp); this.giveUp = null;
    if (!a) { this.g.chat('sys', `Не удалось включить: ${c.track.artist} – ${c.track.title}`); return this.next(); }
    const { len, ...audio } = a;
    Object.assign(c, { n: ++this.n, audio, len: Math.min(LONGEST, len || 0), ok: false, failed: new Set(), startedAt: this.g.now() + LEAD });
    if (c.heldAt) c.heldAt = c.startedAt;
    this.arm();
    this.g.sync();
  }
  arm() {
    clearTimeout(this.timer);
    const c = this.cur;
    if (c.heldAt) return;
    this.timer = setTimeout(() => this.next(), Math.max(0, c.startedAt + (c.len || LONGEST) * 1000 + 500 - this.g.now()));
  }

  onState(p, m) {
    const c = this.cur;
    if (!c?.audio || m.n !== c.n) return;
    if (m.ok) {
      c.ok = true;
      if (!c.len && m.len > 5) { c.len = Math.min(LONGEST, Math.round(+m.len)); this.arm(); this.g.sync(); }
      return;
    }
    c.failed.add(p.id);
    if (c.ok) return;
    if (c.failed.size >= this.g.online().length) return this.open();
    // Старые версии игры музыку не включают и не ответят, поэтому долго не ждём
    this.giveUp ||= setTimeout(() => { if (this.cur === c && !c.ok) this.open(); }, GIVE_UP);
  }

  pause(on) {
    const c = this.cur;
    if (!c || on === !!c.heldAt) return;
    if (on) { c.heldAt = this.g.now(); clearTimeout(this.timer); }
    else { if (c.startedAt) c.startedAt += this.g.now() - c.heldAt; c.heldAt = 0; if (c.startedAt) this.arm(); }
    this.g.sync();
  }
  destroy() { clearTimeout(this.timer); clearTimeout(this.giveUp); this.queue = []; this.cur = null; }
}
module.exports = { Jukebox };
