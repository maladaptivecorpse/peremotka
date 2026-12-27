'use strict';
// Транспорт: Steam (лобби + P2P через Spacewar, AppID 480) и запасной вариант по локальной сети.
// Общий вид: onMessage(fromId, msg), onLeave(id), onClosed(reason); send(id, msg); close().
const crypto = require('crypto');

const APP_ID = 480;
// PROTO не менять: игроки на разных версиях должны играть вместе. Новое в сообщениях только добавляем, старые версии незнакомого не замечают
const MAGIC = 'peremotka', PROTO = '1';
const LOBBY_BASE = 0x0186000000000000n;
const LAN_PORT = Number(process.env.PEREMOTKA_PORT) || 27480;

const encodeCode = (id) => {
  if ((id >> 32n) !== (LOBBY_BASE >> 32n)) return id.toString();
  const s = (id & 0xffffffffn).toString(36).toUpperCase().padStart(7, '0');
  return s.slice(0, 4) + '-' + s.slice(4);
};
function decodeCode(text) {
  const s = String(text || '').trim();
  const link = s.match(/joinlobby\/480\/(\d{15,20})/);
  if (link) return BigInt(link[1]);
  if (/^\d{17,19}$/.test(s)) return BigInt(s);
  const c = s.toLowerCase().replace(/[\s-]/g, '');
  if (!/^[0-9a-z]{7}$/.test(c)) return null;
  let n = 0n;
  for (const ch of c) n = n * 36n + BigInt(parseInt(ch, 36));
  return n <= 0xffffffffn ? LOBBY_BASE | n : null;
}

const parse = (buf) => { try { const m = JSON.parse(buf.toString('utf8')); return m && typeof m.t === 'string' ? m : null; } catch { return null; } };

let steam = null;
function initSteam() {
  if (steam) return steam;
  const sw = require('steamworks.js');
  steam = { api: sw.init(APP_ID), CB: sw.SteamCallback };
  steam.id = steam.api.localplayer.getSteamId().steamId64;
  return steam;
}
const steamName = () => steam?.api.localplayer.getName();
const onSteamInvite = (fn) => steam.api.callback.register(steam.CB.GameLobbyJoinRequested, (e) => fn(BigInt(e.lobby_steam_id)));

const withTimeout = (p, ms, text) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error(text)), ms))]);

class SteamNet {
  constructor() { this.handles = []; this.kind = 'steam'; }
  get selfId() { return steam.id.toString(); }

  async host() {
    this.lobby = await withTimeout(steam.api.matchmaking.createLobby(1 /* друзья */, 10), 15000, 'Steam не создал лобби. Проверь, что Steam в сети.');
    this.lobby.mergeFullData({ game: MAGIC, proto: PROTO, host: this.selfId });
    this.isHost = true;
    this.hostId = this.selfId;
    this.start();
    return encodeCode(this.lobby.id);
  }

  async join(lobbyId) {
    try { this.lobby = await withTimeout(steam.api.matchmaking.joinLobby(lobbyId), 15000, 'timeout'); }
    catch { throw new Error('Не удалось войти: комната закрыта, заполнена или код неверный.'); }
    if (this.lobby.getData('game') !== MAGIC) { this.lobby.leave(); throw new Error('Это комната другой игры в Spacewar.'); }
    if (this.lobby.getData('proto') !== PROTO) { this.lobby.leave(); throw new Error('У вас с хостом разные версии игры.'); }
    this.hostId = this.lobby.getData('host') || this.lobby.getOwner().steamId64.toString();
    this.isHost = false;
    this.start();
    return encodeCode(this.lobby.id);
  }

  isMember(id) { return this.lobby.getMembers().some((m) => m.steamId64.toString() === id); }

  start() {
    const { api, CB } = steam;
    this.handles.push(api.callback.register(CB.P2PSessionRequest, (e) => this.accept(BigInt(e.remote), 0)));
    this.handles.push(api.callback.register(CB.LobbyChatUpdate, (e) => {
      if (this.closed || BigInt(e.lobby) !== this.lobby.id) return;
      const id = BigInt(e.user_changed).toString();
      if (this.isMember(id)) return; // вошёл
      if (!this.isHost && id === this.hostId) this.onClosed?.('Хост закрыл комнату.');
      else this.onLeave?.(id);
    }));
    this.poll = setInterval(() => this.drain(), 25);
  }

  accept(id, tries) {
    if (this.closed) return;
    // Уведомление о входе в лобби может прийти чуть позже первого пакета
    if (this.isMember(id.toString())) steam.api.networking.acceptP2PSession(id);
    else if (tries < 10) setTimeout(() => this.accept(id, tries + 1), 300);
  }

  drain() {
    const n = steam.api.networking;
    for (let i = 0; i < 200; i++) {
      const size = n.isP2PPacketAvailable();
      if (!size) return;
      const p = n.readP2PPacket(size);
      const from = p.steamId.steamId64.toString();
      if (this.closed) return;
      if (this.isHost ? !this.isMember(from) : from !== this.hostId) continue;
      const m = size <= 262144 && parse(p.data);
      if (m) this.onMessage?.(from, m);
    }
  }

  send(id, msg) {
    if (this.closed) return;
    try { steam.api.networking.sendP2PPacket(BigInt(id), 2, Buffer.from(JSON.stringify(msg))); } catch { /* игрок уже отключился */ }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.poll);
    this.handles.forEach((h) => h.disconnect());
    try { this.lobby?.leave(); } catch { /* уже вышли */ }
  }
}

function localIps() {
  return Object.values(require('os').networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address)
    .sort((a, b) => /^192\.168\./.test(b) - /^192\.168\./.test(a));
}

class LanNet {
  constructor() { this.kind = 'lan'; this.selfId = 'lan' + crypto.randomBytes(5).toString('hex'); this.peers = new Map(); }

  host() {
    const { WebSocketServer } = require('ws');
    this.isHost = true; this.hostId = this.selfId;
    return new Promise((ok, fail) => {
      this.wss = new WebSocketServer({ port: LAN_PORT, maxPayload: 262144 });
      this.wss.on('error', () => fail(new Error(`Порт ${LAN_PORT} занят: похоже, комната на этом компьютере уже открыта.`)));
      this.wss.on('listening', () => ok(localIps()[0] || '127.0.0.1'));
      this.wss.on('connection', (ws) => {
        const id = 'lan' + crypto.randomBytes(5).toString('hex');
        this.peers.set(id, ws);
        ws.on('message', (d) => { const m = parse(d); if (m) this.onMessage?.(id, m); });
        ws.on('close', () => { this.peers.delete(id); this.onLeave?.(id); });
        ws.on('error', () => ws.terminate());
      });
      this.beat = setInterval(() => this.peers.forEach((ws) => { if (ws.dead) return ws.terminate(); ws.dead = true; ws.once('pong', () => { ws.dead = false; }); ws.ping(); }), 8000);
    });
  }

  join(addr) {
    const WebSocket = require('ws');
    const ip = String(addr).trim();
    this.hostId = 'host';
    return new Promise((ok, fail) => {
      if (!/^[\w.-]{1,100}$/.test(ip)) return fail(new Error('Введи IP-адрес хоста, например 192.168.0.12.'));
      const ws = this.ws = new WebSocket(`ws://${ip}:${LAN_PORT}`, { handshakeTimeout: 6000, maxPayload: 1048576 });
      let open = false;
      ws.on('open', () => { open = true; ok(ip); });
      ws.on('message', (d) => { const m = parse(d); if (m) this.onMessage?.('host', m); });
      ws.on('error', () => { if (!open) fail(new Error(`По адресу ${ip} комнаты нет. Проверь адрес и брандмауэр у хоста.`)); });
      ws.on('close', () => { if (open && !this.closed) this.onClosed?.('Связь с хостом потеряна.'); });
    });
  }

  send(id, msg) {
    const ws = this.isHost ? this.peers.get(id) : this.ws;
    if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
  }

  close() { this.closed = true; clearInterval(this.beat); this.peers.forEach((w) => w.terminate()); this.wss?.close(); this.ws?.close(); }
}

module.exports = { initSteam, steamName, onSteamInvite, SteamNet, LanNet, encodeCode, decodeCode, LAN_PORT };
