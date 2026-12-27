'use strict';
// Профиль игрока: статистика, монеты, покупки. Без обращений к странице, чтобы проверять тестами.
const Stats = (() => {
  const PRIZES = [100, 60, 30], MAFIA = 60;
  const OLD = { letter: 25, replay: 20 }; // подсказок больше нет, за неиспользованные возвращаем монеты
  const SHOP = {
    frame: { name: 'Рамки аватарки', items: { stripe: ['Лента', 60], neon: ['Неон', 80], vinyl: ['Винил', 150], gold: ['Золото', 300], rainbow: ['Радуга', 500] } },
    name: { name: 'Стиль имени', items: { hand: ['От руки', 60], mark: ['Маркер', 120], glow: ['Вывеска', 200], gold: ['Золотое', 300] } },
    title: { name: 'Звания', items: { fan: ['Меломан', 50], dj: ['Диджей', 100], ear: ['Абсолютный слух', 200], legend: ['Легенда караоке', 400] } },
    tape: { name: 'Кассеты', items: { coral: ['Коралл', 80], night: ['Полночь', 120], clear: ['Прозрачная', 200], gold: ['Золотая', 400] } },
  };
  const NUM = ['coins', 'earned', 'games', 'solo', 'wins', 'second', 'third', 'rounds', 'hits', 'artists', 'ms', 'best', 'top', 'streak', 'maxStreak', 'mine', 'mineGot', 'mGames', 'mWins'];
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

  // Восстанавливает профиль из файла, даже если там чего-то не хватает
  function load(raw) {
    const r = obj(raw), p = {};
    for (const k of NUM) p[k] = Number.isFinite(r[k]) && r[k] > 0 ? r[k] : 0;
    p.owned = Array.isArray(r.owned) ? r.owned : [];
    p.look = {}; for (const k of Object.keys(SHOP)) { const id = obj(r.look)[k]; if (id && p.owned.includes(k + ':' + id)) p.look[k] = id; }
    for (const k of Object.keys(OLD)) p.coins += OLD[k] * Math.min(1000, Math.max(0, Math.floor(+obj(r.hints)[k] || 0)));
    p.face = typeof r.face === 'string' ? r.face : '';
    p.hist = Array.isArray(r.hist) ? r.hist.slice(0, 10) : [];
    p.lastRound = r.lastRound || ''; p.lastGame = r.lastGame || '';
    return p;
  }

  // То, что видят другие игроки: без остатка монет и покупок. Приходит с чужих компьютеров, поэтому только числа
  const pub = (raw) => (raw && typeof raw === 'object' ? Object.fromEntries(NUM.filter((k) => k !== 'coins' && k !== 'streak').map((k) => [k, Number.isFinite(raw[k]) ? Math.min(1e9, Math.max(0, Math.round(raw[k]))) : 0])) : null);

  // Места по очкам: при равенстве место общее. Без очков или в одиночку призов нет
  const place = (players, id) => { const me = players.find((x) => x.id === id); return me ? 1 + players.filter((x) => x.score > me.score).length : 0; };
  const prize = (players, id) => { const me = players.find((x) => x.id === id); return me && me.score > 0 && players.length > 1 ? PRIZES[place(players, id) - 1] || 0 : 0; };

  // Учитывает состояние комнаты. Возвращает true, если профиль изменился
  function track(p, s, now) {
    const me = s.players.find((x) => x.id === s.you);
    if (!s.game || !me) return false;
    if (s.type === 'mafia') {
      if (s.phase !== 'final' || !me.plays || p.lastGame === s.game) return false;
      const won = (s.winner === 'mafia') === ['don', 'mafia'].includes(me.role), coins = won ? MAFIA : 0;
      p.lastGame = s.game; p.mGames++; p.mWins += +won; p.coins += coins; p.earned += coins;
      p.hist = [{ at: now, mafia: me.role, won, coins }, ...p.hist].slice(0, 10);
      return true;
    }
    if (s.phase === 'reveal' && me.in && p.lastRound !== s.game + ':' + s.round.n) {
      p.lastRound = s.game + ':' + s.round.n;
      if (s.round.mine) { p.mine++; if (s.players.some((x) => x.id !== me.id && x.guessed)) p.mineGot++; return true; }
      p.rounds++;
      if (me.artist) p.artists++;
      if (me.guessed) {
        p.hits++; p.ms += me.ms || 0; p.streak++;
        if (me.ms && (!p.best || me.ms < p.best)) p.best = me.ms;
        p.maxStreak = Math.max(p.maxStreak, p.streak);
      } else p.streak = 0;
      return true;
    }
    // Кто зашёл уже на экран итогов, в партии не участвовал
    if (s.phase === 'final' && me.in && p.lastGame !== s.game) {
      p.lastGame = s.game;
      const n = place(s.players, me.id), coins = prize(s.players, me.id), many = s.players.length > 1;
      if (many) p.games++; else p.solo++;
      if (many && me.score > 0 && n <= 3) p[['wins', 'second', 'third'][n - 1]]++;
      p.coins += coins; p.earned += coins; p.top = Math.max(p.top, me.score);
      p.hist = [{ at: now, place: many ? n : 0, of: s.pair ? 2 : s.players.length, score: me.score, coins }, ...p.hist].slice(0, 10);
      return true;
    }
    return false;
  }

  function buy(p, kind, id) {
    const price = SHOP[kind]?.items[id]?.[1];
    if (!price || p.coins < price || p.owned.includes(kind + ':' + id)) return false;
    p.coins -= price;
    p.owned.push(kind + ':' + id); p.look[kind] = id;
    return true;
  }
  return { SHOP, PRIZES, MAFIA, load, pub, place, prize, track, buy };
})();
if (typeof module !== 'undefined') module.exports = Stats;
