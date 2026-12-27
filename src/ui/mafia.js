'use strict';
// Мафия: настройки комнаты, круглый стол и итоги. Всё, чего игроку знать нельзя, сюда просто не приходит
const Mafia = (() => {
  const svg = (s) => `<svg viewBox="0 0 64 64" aria-hidden="true">${s}</svg>`;
  const HAT = '<path d="M16 34C16 14 24 9 32 13C40 9 48 14 48 34Z" fill="#20262E"/><path d="M15.500 28H48.500V36H15.500Z" fill="BAND"/><path d="M4 37C14 43 50 43 60 37C57 49 44 52 32 52S7 49 4 37Z" fill="#20262E"/>';
  const ROLES = {
    town: { name: 'Мирный житель', bg: '#7CC4FF', about: 'Ночью ты спишь. Днём слушай, кто врёт, и голосуй против мафии.', art: '<path d="M10 32L32 12L54 32V54H10Z" fill="#17384F"/><path d="M4 34L32 8L60 34" fill="none" stroke="#17384F" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M27 54V40H37V54Z" fill="#FFD23F"/>' },
    mafia: { name: 'Мафия', bg: '#FF6B57', about: 'Ночью выбираешь жертву вместе со своими, днём притворяешься мирным.', art: HAT.replace('BAND', '#FFF1E2') },
    don: { name: 'Дон мафии', bg: '#FFD23F', about: 'Ты глава мафии: при споре решает твой выстрел. Ещё каждую ночь ищешь комиссара.', art: HAT.replace('BAND', '#C94A3A') },
    sheriff: { name: 'Комиссар', bg: '#B9A6FF', about: 'Каждую ночь узнаёшь об одном игроке, мафия он или нет.', art: '<path d="M32 5L39.500 22L58 23.500L44 36L48.500 54L32 44.500L15.500 54L20 36L6 23.500L24.500 22Z" fill="#2B1F5C" stroke="#2B1F5C" stroke-width="4" stroke-linejoin="round"/><circle cx="32" cy="31" r="7" fill="#FFD23F"/>' },
    doctor: { name: 'Доктор', bg: '#5FE0B0', about: 'Каждую ночь спасаешь одного игрока. Одного и того же нельзя лечить две ночи подряд, себя можно один раз за игру.', art: '<path d="M24 8H40V24H56V40H40V56H24V40H8V24H24Z" fill="#0F4A3A"/>' },
  };
  const bad = (r) => r === 'mafia' || r === 'don';
  const badge = (role, cls = '') => { const e = h('i.role' + cls, { title: ROLES[role].name, c: ROLES[role].bg }); e.innerHTML = svg(ROLES[role].art); return e; };
  const who = (id) => S.players.find((p) => p.id === id);
  const seated = () => S.players.filter((p) => p.plays);
  const seat = (id) => seated().findIndex((p) => p.id === id) + 1;
  const table = () => S.type === 'mafia' && !['lobby', 'final'].includes(S.phase);

  // ---------- Места за столом ----------
  // Ты всегда внизу, остальные по кругу в порядке входа. До конца партии никто не пересаживается
  let don = 'kill', mark = '';
  const task = () => { // что сейчас можно выбрать кликом по игроку
    const m = S.me;
    if (!m?.alive || S.paused) return '';
    if (S.phase === 'vote') return 'vote';
    if (S.phase !== 'night' || !m.act || m.act.pass) return '';
    if (m.role === 'mafia') return 'kill';
    if (m.role === 'don') return don === 'seek' && S.settings.sheriff && !m.act.seek ? 'seek' : 'kill';
    if (m.role === 'sheriff') return m.act.check ? '' : 'check';
    if (m.role === 'doctor') return m.act.heal ? '' : 'heal';
    return '';
  };
  const allowed = (p, t) => p.alive && (t === 'vote' ? p.id !== S.you && (!S.among || S.among.includes(p.id)) : t === 'heal' ? !S.me.noHeal?.includes(p.id) : t === 'check' ? p.id !== S.you : !bad(p.role));
  function seats() {
    const all = seated(), n = all.length, me0 = Math.max(0, all.findIndex((p) => p.id === S.you)), t = task();
    const votes = S.phase === 'vote' ? S.votes : S.kills || [], sum = (id) => (S.votes || []).filter((v) => v[1] === id).length;
    view.players.className = 'players seats' + (n > 8 ? ' many' : '');
    view.players.replaceChildren(...all.map((p, i) => {
      const a = Math.PI / 2 + (i - me0) / n * Math.PI * 2, to = votes.find((v) => v[0] === p.id), chk = S.me.checks.find((c) => c.id === p.id), out = !p.alive;
      const cls = (out ? '.dead' : '') + (!p.on ? '.off' : '') + (S.speaker === p.id ? '.talk' : '') + (t && allowed(p, t) ? '.can' : '') + (mark === p.id || (t === 'vote' || t === 'kill') && votes.some((v) => v[0] === S.you && v[1] === p.id) ? '.sel' : '') + (S.news?.id === p.id ? '.news' : '');
      const says = to ? (to[1] ? `против ${seat(to[1])}, ${who(to[1])?.name}` : 'воздержался') : chk ? (S.me.role === 'don' ? (chk.yes ? 'комиссар!' : 'не комиссар') : chk.yes ? 'мафия!' : 'не мафия') : out ? 'выбыл' : ['day', 'roles'].includes(S.phase) && p.ready ? 'готов' : '';
      const cell = playerAva(p, 96); Act.tint(p.id, cell);
      const li = h('li' + cls, { 'data-id': p.id, tabIndex: 0, role: 'button', title: ROLES[p.role]?.name || '' }, cell, h('i.num', null, i + 1), p.role && badge(p.role), S.votes && sum(p.id) > 0 && h('i.votes', { title: 'Голосов против' }, sum(p.id)),
        h('b' + nameCls(p.look), { c: p.color, title: p.name }, p.name), h('small' + (chk?.yes && !to ? '.hot' : ''), null, says));
      li.style.left = `calc(50% + ${Math.cos(a).toFixed(4)}*(50% - 70px))`; li.style.top = `calc(50% + ${Math.sin(a).toFixed(4)}*(50% - var(--h)))`;
      return li;
    }));
  }

  // Клик по игроку: ход, если он сейчас возможен. false отдаёт клик обычным жестам
  function pick(id) {
    if (!table()) return false;
    const t = task(), p = who(id);
    if (t && p) {
      if (!allowed(p, t)) toast(!p.alive ? 'Этот игрок уже выбыл' : t === 'heal' ? 'Этого игрока сейчас лечить нельзя' : id === S.you ? 'Себя выбрать нельзя' : t === 'vote' ? 'Голосуем только между спорными' : 'Это свой', true);
      else if (t === 'vote') send({ t: 'vote', to: id });
      else if (t === 'kill') { send({ t: 'act', kind: 'kill', to: id }); if (S.me.role === 'don' && S.settings.sheriff && !S.me.act.seek) { don = 'seek'; mark = ''; render(); } }
      else { mark = mark === id ? '' : id; render(); } // проверка и лечение необратимы, поэтому с подтверждением
      return true;
    }
    return !S.me.alive || ['roles', 'night'].includes(S.phase);
  }

  // ---------- Центр стола ----------
  function play() {
    const head = h('h2'), clock = h('div.clock', { role: 'timer' }), body = h('div.mid'), live = h('p.dim.small'), mine = h('div.mine'), host = h('div.row.hostrow');
    const el = h('div.center', null, head, clock, body, live, mine, host);
    let end = 0, sig = '', was = '', sure = false;
    const tick = () => { if (S?.paused) { clock.textContent = 'Пауза'; clock.classList.remove('hot'); return; } const s = Math.max(0, Math.ceil((end - performance.now()) / 1000)); clock.textContent = s > 59 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : s; clock.classList.toggle('hot', s < 6); };
    const iv = setInterval(tick, 200);
    const say = (text) => h('p', null, text), big = (text, fn) => h('button.btn.main', { onclick: fn }, text), plain = (text, fn) => h('button.btn', { onclick: fn }, text);
    const ready = (on, a, b) => (on ? plain(b, () => send({ t: 'ready', on: false })) : big(a, () => send({ t: 'ready', on: true })));
    const pass = (text) => h('button.link', { onclick: () => send({ t: 'pass' }) }, text);

    function night() {
      const m = S.me, t = task(), name = (id) => who(id)?.name;
      if (!m.role) return [say('Город спит. Ты смотришь партию со стороны.')];
      if (!m.alive) return [say('Город спит, а тебе видно всё.')];
      if (m.role === 'town') return [say('Город спит. Дождись утра.')];
      if (m.act.pass) return [say('Этой ночью ты больше ничего не делаешь.')];
      const out = [];
      if (m.role === 'don' && S.settings.sheriff) out.push(h('div.seg', null, [['kill', 'Выстрел'], ['seek', 'Поиск комиссара']].map(([k, x]) => h('button', { 'aria-pressed': String((t || 'kill') === k), disabled: k === 'seek' && !!m.act.seek, onclick: () => { don = k; mark = ''; render(); } }, x))));
      if (t === 'kill') out.push(say(m.act.kill ? `Цель: ${name(m.act.kill)}. Можно передумать.` : 'Нажми на игрока, в которого стреляет мафия.'), S.players.filter((p) => p.alive && bad(p.role)).length > 1 && h('p.dim.small', null, 'Договоритесь в чате: ночью его видит только мафия.'));
      const ask = { check: ['Кого проверить? Нажми на игрока.', 'Проверить'], heal: ['Кого спасти? Нажми на игрока.', 'Лечить'], seek: ['Кто из них комиссар? Нажми на игрока.', 'Проверить'] }[t];
      if (ask) out.push(say(mark ? `Выбор: ${name(mark)}` : ask[0]), mark && big(ask[1], () => { send({ t: 'act', kind: t, to: mark }); mark = ''; }));
      const c = m.checks.at(-1), made = m.act.check || m.act.seek;
      if (made && c?.id === made) out.push(h('p.answer', null, m.role === 'don' ? `${name(made)}: ${c.yes ? 'это комиссар!' : 'не комиссар'}` : `${name(made)}: ${c.yes ? 'это мафия!' : 'не мафия'}`));
      if (m.act.heal) out.push(say(`Этой ночью ты спасаешь: ${name(m.act.heal)}.`));
      if (!m.done) out.push(pass(m.role === 'don' || m.role === 'mafia' ? 'Не стрелять' : 'Пропустить ход'));
      return out;
    }
    const views = {
      roles: () => [S.me.role ? h('div.rolecard', { c: ROLES[S.me.role].bg }, badge(S.me.role), h('h3', null, ROLES[S.me.role].name), h('p', null, ROLES[S.me.role].about)) : say('Партия уже идёт, ты зритель.'), S.me.alive && ready(who(S.you).ready, 'Понятно', 'Ждём остальных')],
      night,
      morning: () => { const p = who(S.news.id); return [say(p ? 'Этой ночью погиб' : 'Этой ночью никто не погиб.'), p && h('p.answer', null, p.name), p?.role && h('p.dim', null, ROLES[p.role].name)]; },
      day: () => (S.speaker ? [say(S.speaker === S.you ? 'Сейчас говоришь ты.' : `Говорит ${who(S.speaker).name}.`), S.speaker === S.you && big('Закончить речь', () => send({ t: 'pass' }))]
        : [say('Обсудите, кто из вас мафия.'), S.me.alive && ready(who(S.you).ready, 'К голосованию', 'Ещё поговорить')]),
      vote: () => [say(S.me.alive ? 'Нажми на того, кого выгоняем.' : 'Город выбирает, кого выгнать.'), S.me.alive && plain('Воздержаться', () => send({ t: 'vote', to: '' }))],
      defense: () => [say('Поровну голосов. Оправдываются:'), h('p.answer', null, S.among.map((id) => who(id)?.name).join(', '))],
      verdict: () => { const p = who(S.news.id); return p ? [say('Город выгоняет'), h('p.answer', null, p.name), say('Последнее слово.'), p.id === S.you && big('Договорить', () => send({ t: 'pass' }))] : [say('Голоса разошлись, никого не выгнали.')]; },
    };
    const NAMES = { roles: 'Знакомство', night: 'Ночь', morning: 'Утро', day: 'День', vote: 'Голосование', defense: 'Оправдание', verdict: 'Приговор' };
    tick();
    return { el, leave: () => clearInterval(iv), pick,
      update() {
        if (was !== S.phase + S.game + S.day) { was = S.phase + S.game + S.day; don = 'kill'; mark = ''; sure = false; seats(); }
        end = performance.now() + S.left; tick();
        // Кнопки пересобираем, только если они изменились: иначе чужой голос съедал бы твой клик
        const s = JSON.stringify([S.phase, S.day, S.me, S.speaker, S.among, S.news, S.paused, don, mark, sure, who(S.you)?.ready, S.players.map((p) => [p.name, p.alive, p.role])]);
        if (s !== sig) {
          sig = s;
          head.textContent = NAMES[S.phase] + (S.phase === 'day' ? ' ' + S.day : '');
          body.replaceChildren(...views[S.phase]().flat().filter(Boolean));
          mine.replaceChildren(...(S.phase === 'roles' ? [] : S.me.role ? [badge(S.me.role), h('span', null, 'Ты: ' + ROLES[S.me.role].name.toLowerCase() + (S.me.alive ? '' : ', выбыл из игры'))] : [h('span.dim', null, 'Ты зритель')]));
          host.replaceChildren(...(isHost() ? [S.phase !== 'roles' && plain(S.paused ? 'Продолжить' : 'Пауза', () => send({ t: 'pause', on: !S.paused })),
            !['night', 'vote'].includes(S.phase) && !S.paused && h('button.link', { onclick: () => send({ t: 'skip' }) }, 'Дальше'),
            S.phase !== 'roles' && h('button.link', { onclick: () => { if (sure) return send({ t: 'lobby' }); sure = true; render(); } }, sure ? 'Точно закончить?' : 'Закончить партию')].filter(Boolean) : []));
        }
        const a = S.players.filter((p) => p.alive), n = a.length;
        live.textContent = S.phase === 'vote' ? `Проголосовали: ${S.votes.length} из ${n}` : S.phase === 'roles' || (S.phase === 'day' && !S.speaker) ? `Готовы: ${a.filter((p) => p.ready).length} из ${n}` : `В игре: ${n}`;
      } };
  }

  // Подписи чата и кнопок под ним зависят от этапа
  function room() {
    const on = table(), r = view.room, quiet = on && (!S.me.alive || ['roles', 'night'].includes(S.phase));
    r.className = 'room' + (on ? ' table ph-' + S.phase : '');
    view.party.querySelectorAll('button').forEach((b) => { b.disabled = quiet; });
    view.input.placeholder = S.type !== 'mafia' ? 'Сообщение или ответ' : !on ? 'Сообщение' : !S.me.alive ? 'Чат выбывших и зрителей' : ['roles', 'night'].includes(S.phase) ? (bad(S.me.role) ? 'Шёпот мафии' : 'Город спит') : 'Сообщение';
  }

  // ---------- Лобби ----------
  function lobby(ticket) {
    const set = (o) => { if (!isHost()) return; const s = { ...S.settings, ...o }; save('mafia', s); send({ t: 'settings', settings: s }); };
    const segs = [], sg = (key, opts) => { const e = seg(opts, () => S.settings[key], (v) => set({ [key]: v })); segs.push(e); return e; };
    const field = (name, ...kids) => h('div.field', null, h('span', null, name), h('div', null, ...kids));
    const yes = [[true, 'Есть'], [false, 'Нет']], turn = field('Время на речь', sg('turn', [[30, '30 с'], [60, '1 мин'], [90, '1,5 мин']])), talk = field('Время обсуждения', sg('talk', [[60, '1 мин'], [120, '2 мин'], [180, '3 мин'], [300, '5 мин']]));
    const start = h('button.btn.main.big', { onclick: () => send({ t: 'start' }) }, 'Раздать роли'), hint = h('span.dim');
    const cast = h('div.cast');
    return { el: h('div.lobby', null, ticket, h('div', null, h('h2', null, 'Мафия'), h('p.dim', { style: 'margin-top:8px;max-width:62ch' }, 'Ночью мафия убирает одного жителя, днём город спорит и выгоняет подозреваемого. Мирные побеждают, когда мафии не осталось, мафия побеждает, когда её не меньше, чем остальных. Удобнее играть с голосовой связью, например в Discord.')), cast,
      h('div.set', null, field('Сколько мафии', sg('mafia', [[0, 'Сама решит'], [1, 1], [2, 2], [3, 3]])), field('Комиссар', sg('sheriff', yes)), field('Доктор', sg('doctor', yes)), field('Дон мафии', sg('don', yes)),
        field('Обсуждение', sg('circle', [[false, 'Все сразу'], [true, 'По кругу']])), talk, turn,
        field('Роль выбывшего', sg('reveal', [[true, 'Показывать'], [false, 'Скрывать']])), field('Партия начинается', sg('firstKill', [[false, 'С дня'], [true, 'С ночи']]))),
      h('div.foot', null, start, hint)),
    update() {
      const s = S.settings, n = S.players.length, few = n < 4;
      segs.forEach((x) => x.paint());
      talk.hidden = s.circle; turn.hidden = !s.circle;
      const m = Math.min(s.mafia || (n >= 9 ? 3 : n >= 6 ? 2 : 1), Math.floor((n - 1) / 2)), d = s.don && m > 1 ? 1 : 0, c = +s.sheriff, h2 = +s.doctor;
      cast.replaceChildren(...(few ? [h('span.dim', null, `За столом ${n}. Нужно хотя бы 4 игрока, а интереснее от 6 до 10.`)] : [['don', d], ['mafia', m - d], ['sheriff', c], ['doctor', h2], ['town', n - m - c - h2]].filter((x) => x[1] > 0).map(([r, k]) => h('span.who', null, badge(r), k > 1 ? `${ROLES[r].name} ×${k}` : ROLES[r].name))));
      start.hidden = !isHost(); start.disabled = few;
      hint.textContent = !isHost() ? 'Роли раздаст хост' : few ? `Не хватает игроков: ${4 - n}` : '';
    } };
  }

  // ---------- Итоги ----------
  function final() {
    setTimeout(() => Act.finale(), 250);
    const mine = who(S.you), won = mine?.plays && bad(mine.role) === (S.winner === 'mafia'), side = (m) => seated().filter((p) => bad(p.role) === m);
    const col = (title, list, w) => h('div.side' + (w ? '.won' : ''), null, h('h3', null, title), list.map((p) => h('div.row', null, badge(p.role), h('b', { c: p.color }, p.name), h('span.dim.small', null, ROLES[p.role].name + (p.alive ? '' : ', выбыл')))));
    return { el: h('div.final', null, h('h2', null, S.winner === 'mafia' ? 'Мафия захватила город' : 'Город победил мафию'),
      h('div.sides', null, col('Мафия', side(true), S.winner === 'mafia'), col('Мирные', side(false), S.winner === 'town')),
      mine?.plays && h('div.row', null, h('span', null, won ? `Твоя команда победила: +${Stats.MAFIA} монет. Теперь у тебя ${profile.coins}.` : 'В этот раз не вышло.'), won && h('button.btn', { onclick: () => openProfile('shop') }, 'В магазин')),
      isHost() ? h('div.row', null, h('button.btn.main.big', { onclick: () => send({ t: 'start' }) }, 'Ещё раз'), h('button.btn', { onclick: () => send({ t: 'lobby' }) }, 'Изменить настройки')) : h('p.dim', null, 'Хост может начать новую партию.'),
      h('div', null, h('h3', { style: 'margin-bottom:8px' }, 'Как всё было'), h('ol.story', null, (S.log || []).map((x) => h('li', null, x))))) };
  }
  return { ROLES, badge, bad, table, seats, room, play, lobby, final, pick };
})();
