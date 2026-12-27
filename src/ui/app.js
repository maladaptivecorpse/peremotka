'use strict';
const $ = (s, r = document) => r.querySelector(s);
function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const e = document.createElement(name || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'c') e.style.setProperty('--c', v);
    else if (k in e && k !== 'list' && k !== 'form') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
}
const plural = (n, a, b, c) => { const d = n % 10, t = n % 100; return n + ' ' + (d === 1 && t !== 11 ? a : d >= 2 && d <= 4 && (t < 12 || t > 14) ? b : c); };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const errText = (e) => String(e.message || e);
let toastT;
function toast(text, bad) { const t = $('#toast'); t.textContent = text; if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); t.className = bad ? 'on bad' : 'on'; clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), bad ? 5000 : 2200); }

let boot, S = null, room = null, view = null, stage = null, stageKey = '';
let myPicks = [];
const library = () => (boot.store.library ||= []);
const save = (k, v) => { boot.store[k] = v; api.save(k, v).catch(() => {}); };
const send = (m) => api.send(m);
const me = () => S.players.find((p) => p.id === S.you);
const isHost = () => S && S.host === S.you;

// ---------- Кассета: лента перематывается с левой катушки на правую, пока звучит отрывок ----------
let tapeN = 0;
function cassette(label) {
  const box = h('div'), clip = 'w' + ++tapeN;
  box.innerHTML = `<svg class="${tapeCls()}" viewBox="0 0 560 330" role="img" aria-label="Кассета">
    <rect x="4" y="4" width="552" height="322" rx="20" class="shell" stroke-width="3"/>
    <rect x="34" y="28" width="492" height="214" rx="10" class="label"/>
    <rect x="34" y="196" width="492" height="16" class="s1"/><rect x="34" y="212" width="492" height="16" class="s2"/>
    <path d="M58 82H502" stroke="#9DBDB6" stroke-width="1.5"/>
    <text class="hand" x="280" y="72" text-anchor="middle"></text>
    <text class="print" x="58" y="183">A</text>
    <rect x="118" y="98" width="324" height="104" rx="52" fill="#0B2224"/>
    <clipPath id="${clip}"><rect x="118" y="98" width="324" height="104" rx="52"/></clipPath>
    <g clip-path="url(#${clip})"><circle class="wl" cx="186" cy="150" r="80" fill="#5A3A2E"/><circle class="wr" cx="374" cy="150" r="30" fill="#5A3A2E"/></g>
    ${[186, 374].map((x) => `<g class="hub" data-x="${x}"><circle cx="${x}" cy="150" r="27" fill="#EAF4EE"/><circle cx="${x}" cy="150" r="17" fill="#0B2224"/>${[0, 60, 120, 180, 240, 300].map((a) => `<rect x="${x - 3}" y="131" width="6" height="9" fill="#EAF4EE" transform="rotate(${a} ${x} 150)"/>`).join('')}</g>`).join('')}
    <path d="M110 326L128 262H432L450 326" class="foot2" stroke-width="3"/>
    <circle cx="172" cy="298" r="9" fill="#0B2224"/><circle cx="388" cy="298" r="9" fill="#0B2224"/><rect x="236" y="288" width="88" height="20" rx="4" fill="#0B2224"/>
    ${[[22, 22], [538, 22], [22, 308], [538, 308]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="#0B2224"/>`).join('')}
  </svg>`;
  const svg = box.firstChild, hubs = svg.querySelectorAll('.hub');
  svg.set = (text) => {
    const el = svg.querySelector('.hand');
    el.textContent = text.length > 34 ? text.slice(0, 33) + '…' : text;
  };
  svg.wind = (k, spin) => {
    k = Math.max(0, Math.min(1, k));
    // площадь ленты постоянна
    const A = 78 * 78, B = 32 * 32;
    svg.querySelector('.wl').setAttribute('r', Math.sqrt(A - (A - B) * k));
    svg.querySelector('.wr').setAttribute('r', Math.sqrt(B + (A - B) * k));
    if (spin != null) hubs.forEach((g) => g.setAttribute('transform', `rotate(${-spin} ${g.dataset.x} 150)`));
  };
  svg.set(label); svg.wind(0);
  return svg;
}

// ---------- Обновление ----------
let news = null, updating = false; // что нашлось в канале
function updateCard() {
  if (!news) return h('div', { hidden: true });
  const go = h('button.btn.main', null, updating ? 'Скачиваю…' : news.auto ? 'Обновить' : 'Скачать в Telegram');
  go.disabled = updating;
  go.onclick = async () => {
    if (!news.auto) return api.updatePost();
    updating = true; go.disabled = true; go.textContent = 'Скачиваю…';
    try { await api.updateRun(); go.textContent = 'Перезапускаю…'; } catch (e) { updating = false; go.disabled = false; go.textContent = 'Обновить'; toast(errText(e), true); }
  };
  return h('div.update', null, h('div.grow', null, h('b', null, 'Вышла версия ' + news.version), news.notes && h('p.small', null, news.notes)), h('div.ubtns', null, go, news.auto && h('button.link', { onclick: () => api.updatePost() }, 'Открыть страницу')));
}

// ---------- Вход ----------
function home(note) {
  stage?.leave?.();
  faces.forEach(dropFace); faces.clear(); $('#me').close(); Act.close();
  S = null; room = null; stage = null; stageKey = ''; Sound.clear(); Juke.clear();
  let kind = 'steam';
  const name = h('input', { type: 'text', maxLength: 24, value: boot.store.name || boot.steam.name || '', placeholder: 'Как тебя зовут?' });
  const code = h('input.code-in', { type: 'text', maxLength: 100, placeholder: 'Код от друга', spellcheck: false });
  let type = boot.store.gameType === 'mafia' ? 'mafia' : 'music';
  const games = h('div.modes.games2', { role: 'group', 'aria-label': 'Какая игра' });
  const paintGames = () => games.replaceChildren(...[['music', 'Музыка', 'Угадать песню по отрывку'], ['mafia', 'Мафия', 'Ночь, день и голосование']].map(([v, t, d]) => h('button.mode', { 'aria-pressed': String(type === v), onclick: () => { type = v; save('gameType', v); paintGames(); } }, h('h3', null, t), h('span.dim.small', null, d))));
  const create = h('button.btn.main.big', { onclick: () => go('host') }, 'Создать комнату');
  const joinB = h('button.btn', { type: 'submit' }, 'Войти');
  const status = h('div.steam');
  const card = h('button.card', { 'aria-label': 'Профиль и магазин', onclick: () => { save('name', name.value.trim()); openProfile(); } });
  const paintCard = () => card.replaceChildren(myAva(52), h('span.t', null, h('b', null, 'Профиль и магазин'), h('span', null, titleOf(profile.look) || 'Аватарка, статистика, украшения')), coinsText(profile.coins));
  const alt = h('button.link', { onclick: () => { kind = kind === 'steam' ? 'lan' : 'steam'; paint(); } });
  function paint() {
    const ok = boot.steam.ok;
    if (kind === 'steam') status.replaceChildren(h(ok ? 'span.dot.ok' : 'span.dot'), ok ? 'Steam подключён, игра идёт через Spacewar' : 'Steam не найден. Запусти его и войди в аккаунт.',
      ...(ok ? [] : [h('button.link', { onclick: async () => { boot.steam = await api.steam(); if (boot.steam.ok && !name.value) name.value = boot.steam.name; paint(); } }, 'Проверить снова')]));
    else status.replaceChildren(h('span.dot.ok'), 'Без Steam: все должны быть в одной сети (Wi-Fi, Radmin VPN, Hamachi)');
    alt.textContent = kind === 'steam' ? 'Играть без Steam, по локальной сети' : 'Вернуться к игре через Steam';
    code.placeholder = kind === 'steam' ? 'Код от друга' : 'IP-адрес хоста';
    create.disabled = joinB.disabled = kind === 'steam' && !ok;
  }
  async function go(what, c) {
    const n = name.value.trim();
    if (!n) { name.focus(); return toast('Сначала напиши имя', true); }
    save('name', n);
    create.disabled = joinB.disabled = true;
    const mine = { face: profile.face, look: profile.look, stats: Stats.pub(profile) };
    try {
      const r = what === 'host' ? await api.host({ kind, type, name: n, settings: type === 'mafia' ? boot.store.mafia : boot.store.settings, ...mine }) : await api.join({ kind, name: n, code: c || code.value, ...mine });
      room = r; if (S) render();
    } catch (e) { S = null; toast(errText(e), true); }
    paint();
  }
  const upBox = h('div.upbox', null, updateCard());
  view = { news: () => upBox.replaceChildren(updateCard()), card: paintCard, invite: (c) => { kind = 'steam'; code.value = c; paint(); go('join', c); } };
  paint(); paintCard(); paintGames();
  $('#app').replaceChildren(h('div.home', null,
    h('div', null, h('h1', null, 'Перемотка'),
      h('p.lead', null, 'Две игры для компании до 10 человек: угадывайте песни друг друга по короткому отрывку или садитесь за стол и ищите мафию.'),
      cassette('угадай меня')),
    h('div.entry', null, upBox, card, h('label', null, 'Имя в игре', name), games, create,
      h('form', { onsubmit: (e) => { e.preventDefault(); if (code.value.trim()) go('join'); else code.focus(); } }, h('div.row', null, h('div.grow', null, code), joinB)),
      h('div', null, status, alt, h('span.dim.small.ver', null, 'Версия ' + boot.version)))));
  if (note) toast(note, true);
}

// ---------- Комната ----------
function buildRoom() {
  // Список перерисовывается прямо под курсором, и обычный dblclick теряется: считаем два нажатия на одного игрока сами
  let hit = { id: '', at: 0 };
  const players = h('ul.players', { onpointerup: (e) => { const li = e.target.closest('li'); if (!li || e.button) return; const id = li.dataset.id, now = performance.now(); if (hit.id === id && now - hit.at < 500) { hit = { id: '', at: 0 }; Act.close(); openPlayer(id); } else { hit = { id, at: now }; if (!stage?.pick?.(id)) Act.open(id); } }, onmousedown: (e) => e.preventDefault(), onkeydown: (e) => { const li = e.target.closest('li'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); if (e.key === ' ') { if (!stage?.pick?.(li.dataset.id)) Act.open(li.dataset.id, true); } else openPlayer(li.dataset.id); } } }), log = h('div.log'), st = h('section.stage');
  const input = h('input', { type: 'text', maxLength: 200, placeholder: 'Сообщение или ответ', 'aria-label': 'Чат' });
  const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: boot.store.volume ?? 0.7, oninput: () => Sound.setVolume(+vol.value), onchange: () => save('volume', +vol.value) });
  const calm = h('input', { type: 'checkbox', checked: Act.motion(), onchange: () => Act.motion(calm.checked) });
  const big = (name, m) => { const b = h('button.btn', { onclick: () => { send(m); b.disabled = true; setTimeout(() => { b.disabled = false; }, 3000); } }, name); return b; };
  // Нажатия не забирают курсор из поля ответа
  const party = h('div.party', { onmousedown: (e) => e.preventDefault() }, h('div.emotes', null, EMOTES.map((x, e) => h('button', { 'aria-label': 'Реакция ' + x, onclick: () => send({ t: 'react', kind: 'emote', e }) }, x))),
    h('div.row', null, big('Поцеловать всех', { t: 'react', kind: 'kiss', to: 'all' }), big('Волна', { t: 'react', kind: 'wave' })));
  const card = h('button.card');
  card.onclick = () => openProfile();
  view = { players, log, st, input, party, card: () => card.replaceChildren(h('span.t', null, h('b', null, 'Профиль и магазин')), coinsText(profile.coins)) };
  view.card();
  $('#app').replaceChildren(view.room = h('div.room', null,
    st, players,
    h('aside.chat', null, h('div.menu', null, card, h('label.vol', null, 'Громкость', vol), h('div.row.ends', null, h('label.check', null, calm, 'Анимации'), h('button.link', { onclick: leave }, 'Выйти из комнаты'))), ...Juke.build(), log, party, h('form', { onsubmit: (e) => { e.preventDefault(); say(input); } }, input))),
    h('div', { id: 'yt', 'aria-hidden': 'true' }), h('div', { id: 'juke', 'aria-hidden': 'true' }));
  stageKey = '';
}
async function leave() { await api.leave(); home(); }
function say(input) { const text = input.value.trim(); if (!text) return; send({ t: 'chat', text }); input.value = ''; }

function onChat(m) {
  if (!view?.log) return;
  const from = m.from && S?.players.find((p) => p.id === m.from.id);
  const line = m.from && ['msg', 'guess', 'whisper', 'near', 'mafia', 'ghost'].includes(m.kind)
    ? h('div.' + m.kind, null, from && faces.has(from.id) && playerAva(from, 28), h('b' + nameCls(from?.look), { c: m.from.color }, m.from.name), ' ', m.text) : h('div.' + m.kind, null, m.text);
  const l = view.log, stick = l.scrollHeight - l.scrollTop - l.clientHeight < 60;
  l.append(line);
  while (l.children.length > 200) l.firstChild.remove();
  if (stick) l.scrollTop = l.scrollHeight;
  if (m.kind === 'near') stage?.near?.();
}

// Список перерисовывается часто, поэтому танец продолжается с той же фазы, а не с начала
function dancer(p) {
  const i = S.players.indexOf(p), a = playerAva(p, 96);
  a.classList.add('d' + i % 3);
  Act.tint(p.id, a);
  a.style.animationDelay = -((performance.now() + i * 170) % 2000) + 'ms';
  return a;
}
function renderPlayers() {
  if (Mafia.table()) { const at = document.activeElement?.closest?.('.players li')?.dataset.id; Mafia.seats(); Act.refresh(); if (at) [...view.players.children].find((li) => li.dataset.id === at)?.focus(); return; }
  const ph = S.phase, n = S.players.length, focus = document.activeElement?.closest?.('.players li')?.dataset.id;
  view.players.className = 'players' + (n > 7 ? ' many' : n > 5 ? ' some' : '') + (Sound.on() || Juke.on() ? ' dance' : '');
  const lead = ['lobby', 'picking', 'preparing'].includes(ph) ? 0 : Math.max(...S.players.map((p) => p.score));
  view.players.replaceChildren(...S.players.map((p) => { // места постоянные: порядок входа в комнату, очки его не меняют
    let sub = [p.id === S.host && 'хост', titleOf(p.look)].filter(Boolean).join(', ');
    if (!p.on) sub = 'не в сети';
    else if (ph === 'picking') sub = p.ready ? 'готово: ' + plural(p.picked, 'песню', 'песни', 'песен') : 'выбирает';
    else if (ph === 'playing' || ph === 'reveal') sub = p.gained ? h('span.plus', null, '+' + p.gained) : p.guessed ? 'знает ответ' : titleOf(p.look);
    const watch = S.pair && !S.pair.includes(p.id);
    if (watch && p.on) sub = 'зритель';
    if (S.type === 'mafia' && ph === 'final') sub = Mafia.ROLES[p.role]?.name || 'зритель';
    return h('li' + (p.on ? '' : '.off') + (watch ? '.watch' : '') + (p.guessed && ph === 'playing' ? '.guessed' : ''), { 'data-id': p.id, tabIndex: 0, role: 'button', title: p.id === S.you ? 'Два клика: твой профиль' : 'Клик: поцелуй и другие жесты. Два клика: профиль' }, p.on && p.streak >= 3 && h('i.flame', { title: `Серия: ${p.streak}` }), dancer(p), lead > 0 && p.score === lead && h('i.crown'), h('b' + nameCls(p.look), { c: p.color, title: p.name }, p.name), h('span.pts', null, S.type === 'mafia' || ph === 'lobby' || ph === 'picking' || watch ? '' : p.score), h('small', null, sub));
  }));
  Act.refresh(); Act.watch();
  if (focus) [...view.players.children].find((li) => li.dataset.id === focus)?.focus();
}

function render() {
  if (!view?.st) buildRoom();
  Juke.update(S.music);
  renderPlayers();
  Mafia.room();
  const maf = S.type === 'mafia', key = maf ? (Mafia.table() ? 'mafia' : 'mafia-' + S.phase) : ['loading', 'playing', 'reveal'].includes(S.phase) ? 'round' : S.phase;
  if (key !== stageKey) {
    stage?.leave?.();
    stageKey = key;
    // Хост на более новой версии мог начать то, чего здесь ещё нет
    const newer = () => ({ el: h('div.final', null, h('h2', null, 'Хост играет в то, чего нет в твоей версии'), h('p.dim', null, 'Обнови игру, чтобы присоединиться.')) });
    stage = ({ lobby, picking, preparing, round, final, mafia: Mafia.play, 'mafia-lobby': () => Mafia.lobby(ticket()), 'mafia-final': Mafia.final }[key] || newer)();
    view.st.replaceChildren(stage.el);
    view.st.scrollTop = 0;
  }
  stage.update?.();
}

// ---------- Лобби и настройки ----------
function seg(options, get, set) {
  const el = h('div.seg');
  el.paint = () => el.replaceChildren(...options.map(([v, text]) => h('button', { type: 'button', disabled: !isHost(), 'aria-pressed': String(get() === v), onclick: () => set(v) }, text)));
  return el;
}
const ticket = () => h('div.ticket', null, h('span.code', null, room?.code || ''),
  h('p', null, room?.kind === 'lan' ? 'Адрес комнаты. Друзья вводят его на первом экране.' : 'Код комнаты. Или пригласи через список друзей Steam: правый клик по другу → «Пригласить в игру».'),
  h('div.row', null, h('button.btn', { onclick: () => { api.copy(room.code); toast('Код скопирован'); } }, 'Копировать'), room?.kind === 'steam' && h('button.btn', { onclick: () => api.friends() }, 'Друзья Steam')));
function lobby() {
  const set = (o) => { if (!isHost()) return; const s = { ...S.settings, ...o }; save('settings', s); send({ t: 'settings', settings: s }); };
  const field = (name, ...kids) => h('div.field', null, h('span', null, name), h('div', null, ...kids));
  const segs = [];
  const sg = (key, opts) => { const e = seg(opts, () => S.settings[key], (v) => set({ [key]: v })); segs.push(e); return e; };
  const modeBtn = (v, t, d) => h('button.mode', { onclick: () => set({ mode: v }) }, h('h3', null, t), h('span.dim', null, d));
  const mC = modeBtn('custom', 'Загадываем сами', 'Каждый выбирает песни, потом все угадывают.');
  const mA = modeBtn('auto', 'Загадывает игра', 'Известные песни по фильтрам или готовый плейлист.');

  const mD = modeBtn('duel', '1 на 1', 'Дуэль двоих. Песни выбирает игра.');
  const pair = h('div.seg'), pairField = field('Кто играет', pair);
  const genres = h('div.seg'), chips = h('div.chips'), found = h('div.chips');
  const q = h('input', { type: 'text', placeholder: 'Например, Queen', maxLength: 60 });
  let qn = 0;
  const find = debounce(async () => {
    const n = ++qn, v = q.value.trim();
    if (!v) return found.replaceChildren();
    try {
      const r = await api.artists(v);
      if (n !== qn) return;
      found.replaceChildren(...(r.length ? r.map((a) => h('button.chip', { onclick: () => { if (!S.settings.artists.some((x) => x.id === a.id)) set({ artists: [...S.settings.artists, { id: a.id, name: a.name }] }); q.value = ''; found.replaceChildren(); q.focus(); } }, '+ ' + a.name)) : [h('span.dim', null, 'Такого артиста не нашлось')]));
    } catch (e) { toast(errText(e), true); }
  }, 350);
  q.addEventListener('input', find);
  const from = h('input', { type: 'number', min: 1950, max: 2100, placeholder: 'с', 'aria-label': 'Год с' }), to = h('input', { type: 'number', min: 1950, max: 2100, placeholder: 'по', 'aria-label': 'Год по' });
  const years = () => { let a = +from.value || 0, b = +to.value || 0; if (a && b && a > b) [a, b] = [b, a]; set({ from: a, to: b }); };
  from.onchange = to.onchange = years;
  const decades = h('div.seg', null);
  const custom = h('div.set', null, field('Песен от каждого', sg('picks', [1, 2, 3, 5, 7, 10].map((n) => [n, n]))));
  const region = field('Язык песен', sg('region', [['any', 'Любой'], ['world', 'Зарубежные'], ['ru', 'Русские и украинские']]));
  const genreF = field('Жанры', genres);
  const artistF = field('Артисты', q, found, chips), yearF = field('Годы', decades, h('div.row.years', { style: 'margin-top:8px' }, from, to));
  const auto = h('div.set', null, field('Откуда песни', sg('ready', [[false, 'По фильтрам'], [true, 'Готовый плейлист']])), field('Раундов', sg('rounds', [5, 10, 15, 20, 30].map((n) => [n, n]))), genreF, region, artistF, yearF);
  const duel = h('div.set', null, pairField, field('Раундов', sg('rounds', [5, 10, 15, 20, 30].map((n) => [n, n]))));
  const start = h('button.btn.main.big', { onclick: () => send({ t: 'start' }) }, 'Начать игру');
  const hint = h('span.dim');
  const el = h('div.lobby', null,
    ticket(),
    h('div.modes', null, mC, mA, mD), custom, auto, duel,
    h('div.set', null, field('Длина отрывка', sg('clip', [[5, '5 с, блиц'], [10, '10 с, обычный'], [15, '15 с, лёгкий']])),
      field('Время дописать', sg('extra', [[0, 'Нет'], [5, '+5 с'], [10, '+10 с'], [20, '+20 с']])),
      field('Очки за артиста', sg('artistBonus', [[true, '+200'], [false, 'Нет']]))),
    h('div.foot', null, start, hint));
  return { el, update() {
    const s = S.settings, host = isHost();
    segs.forEach((x) => x.paint());
    for (const [b, v] of [[mC, 'custom'], [mA, 'auto'], [mD, 'duel']]) { b.setAttribute('aria-pressed', String(s.mode === v)); b.disabled = !host; if (s.mode === v) b.style.opacity = 1; else b.style.opacity = ''; }
    custom.hidden = s.mode !== 'custom'; auto.hidden = s.mode !== 'auto'; duel.hidden = s.mode !== 'duel';
    if (!duel.hidden) {
      const two = S.duel || [];
      pair.replaceChildren(...S.players.map((p) => h('button', { disabled: !host, 'aria-pressed': String(two.includes(p.id)), onclick: () => { if (!two.includes(p.id)) set({ duel: [two[1], p.id].filter(Boolean) }); } }, p.name)));
      pairField.hidden = S.players.length < 3; // когда в комнате двое, выбирать некого
    }
    const one = s.artists.length > 0;
    genreF.hidden = region.hidden = one;
    region.hidden ||= s.genres.length > 0;
    artistF.hidden = yearF.hidden = s.ready;
    if (s.ready) genreF.hidden = region.hidden = true;
    genres.replaceChildren(h('button', { disabled: !host, 'aria-pressed': String(!s.genres.length), onclick: () => set({ genres: [] }) }, 'Все'),
      ...boot.genres.map((g) => h('button', { disabled: !host, 'aria-pressed': String(s.genres.includes(g.id)), onclick: () => set({ genres: s.genres.includes(g.id) ? s.genres.filter((x) => x !== g.id) : [...s.genres, g.id] }) }, g.name)));
    chips.replaceChildren(...s.artists.map((a) => h('button.chip', { disabled: !host, title: 'Убрать', onclick: () => set({ artists: s.artists.filter((x) => x.id !== a.id) }) }, a.name + ' ×')));
    q.hidden = !host;
    const y = new Date().getFullYear();
    decades.replaceChildren(...[['Любые', 0, 0], ['80-е', 1980, 1989], ['90-е', 1990, 1999], ['2000-е', 2000, 2009], ['2010-е', 2010, 2019], ['2020-е', 2020, y]].map(([t, a, b]) => h('button', { disabled: !host, 'aria-pressed': String(s.from === a && s.to === b), onclick: () => set({ from: a, to: b }) }, t)));
    for (const [i, v] of [[from, s.from], [to, s.to]]) { i.disabled = !host; if (document.activeElement !== i) i.value = v || ''; }
    const alone = s.mode !== 'auto' && S.players.length < 2;
    start.hidden = !host; start.disabled = alone;
    hint.textContent = !host ? 'Игру начнёт хост' : alone ? 'Нужен хотя бы ещё один игрок' : '';
  } };
}

// ---------- Загадывание ----------
const cover = (t) => (t.cover ? h('img.cov', { src: t.cover, alt: '', loading: 'lazy' }) : null);
const names = (t) => h('span.t', null, h('b', null, t.title), h('span', null, t.artist + (t.feat ? ', ' + t.feat : '')));

function picking() {
  myPicks = [];
  let tab = 'search', results = null, busy = false, open = null, filter = '', qn = 0;
  const slots = h('div.slots'), list = h('div.list'), bar = h('div'), tabs = h('div.seg');
  const ready = h('button.btn.main.big'), hint = h('span.dim'), force = h('button.link', { onclick: () => send({ t: 'force' }) }, 'Начать без остальных');
  const title = h('h2'), sub = h('p.dim', { style: 'margin-top:6px' });
  const need = () => S.settings.picks, locked = () => me().ready;

  const add = (t) => { if (myPicks.length >= need()) return toast('Все места заняты, сначала убери песню', true); myPicks.push(t); paint(); };
  const choose = (t) => { if (locked()) return; if (myPicks.length >= need()) return toast('Все места заняты, сначала убери песню', true); editTrack(t, add); };
  const item = (t) => h('button.item', { onclick: () => choose(t) }, cover(t), names(t), h('span.go', null, 'Выбрать'));

  const q = h('input', { type: 'text', placeholder: 'Название или артист', maxLength: 100, oninput: () => search() });
  const search = debounce(async () => {
    const n = ++qn, v = q.value.trim();
    if (!v) { results = null; return paintList(); }
    try { const r = await api.search(v); if (n === qn) { results = r; if (tab === 'search') paintList(); } } catch (e) { toast(errText(e), true); }
  }, 350);
  const link = h('input', { type: 'text', placeholder: 'Ссылка на трек, альбом или плейлист', maxLength: 500 });
  const linkBtn = h('button.btn', { type: 'submit' }, 'Импорт');
  const linkForm = h('form.row', { onsubmit: async (e) => {
    e.preventDefault();
    if (busy || !link.value.trim()) return;
    busy = linkBtn.disabled = true; linkBtn.textContent = 'Загружаю…';
    try {
      const r = await api.importLink(link.value);
      link.value = '';
      if (r.single) choose(r.tracks[0]);
      else {
        const lib = [{ name: r.name, service: r.service, tracks: r.tracks }, ...library().filter((x) => x.name !== r.name || x.service !== r.service)].slice(0, 20);
        save('library', lib); tab = 'lib'; open = 0; filter = ''; paint();
        toast(`Импортировано: ${plural(r.tracks.length, 'песня', 'песни', 'песен')}`);
      }
    } catch (err) { toast(errText(err), true); }
    busy = linkBtn.disabled = false; linkBtn.textContent = 'Импорт';
  } }, h('div.grow', null, link), linkBtn);
  const flt = h('input', { type: 'text', placeholder: 'Найти в плейлисте', oninput: () => { filter = flt.value.toLowerCase(); paintList(); } });

  async function randomFill(tracks) {
    if (busy) return;
    busy = true;
    const pool = [...tracks].sort(() => Math.random() - 0.5);
    for (const t of pool.slice(0, 25)) {
      if (myPicks.length >= need()) break;
      if (myPicks.some((x) => x.key === t.key)) continue;
      try { const p = await api.prepare(t); myPicks.push({ ...p, start: p.audio === 'preview' ? 0 : p.duration ? Math.max(0, Math.min(45, p.duration - 40)) : 45 }); paint(); } catch { /* нет аудио, берём следующую */ }
    }
    busy = false;
  }

  function paintList() {
    if (tab === 'search') list.replaceChildren(...(results ? (results.length ? results.map(item) : [h('p.empty', null, 'Ничего не нашлось. Попробуй короче или вставь ссылку с YouTube или SoundCloud.')]) : [h('p.empty', null, 'Начни вводить название. Перед тем как загадать, сможешь послушать отрывок и выбрать, с какой секунды он начнётся.')]));
    else if (tab === 'link') list.replaceChildren(h('p.empty', null, 'Подойдут ссылки Spotify, YouTube, Яндекс Музыки и SoundCloud: трек, альбом, плейлист или страница артиста. Плейлист должен быть открыт для всех или по ссылке. Из одного плейлиста Spotify приходит не больше 100 песен.'));
    else if (open == null) list.replaceChildren(...(library().length ? library().map((l, i) => h('div.row', null,
      h('button.item', { onclick: () => { open = i; filter = flt.value = ''; paint(); } }, cover(l.tracks.find((t) => t.cover) || {}), h('span.t', null, h('b', null, l.name), h('span', null, `${SERVICES[l.service] || 'YouTube'}, ${plural(l.tracks.length, 'песня', 'песни', 'песен')}`))),
      h('button.x', { title: 'Убрать из библиотеки', onclick: () => { save('library', library().filter((_, k) => k !== i)); paint(); } }, 'Убрать'))) : [h('p.empty', null, 'Здесь появятся импортированные плейлисты. Они сохранятся до следующих игр.')]));
    else list.replaceChildren(...library()[open].tracks.filter((t) => !filter || (t.title + ' ' + t.artist).toLowerCase().includes(filter)).map(item));
  }
  function paint() {
    const n = need(), lock = locked();
    title.textContent = lock ? 'Песни загаданы' : `Загадай ${plural(n, 'песню', 'песни', 'песен')}`;
    sub.textContent = lock ? 'Ждём остальных. Как только все будут готовы, начнётся угадывание.' : 'Друзья увидят их только после раунда. За песню, которую узнали не все, ты получишь +500.';
    slots.replaceChildren(...Array.from({ length: n }, (_, i) => { const t = myPicks[i]; return t
      ? h('div.slot.full', null, cover(t), names(t), !lock && h('button.x', { 'aria-label': 'Убрать ' + t.title, onclick: () => { myPicks.splice(i, 1); paint(); } }, '×')) : h('div.slot', null, `Песня ${i + 1}`); }));
    tabs.replaceChildren(...[['search', 'Поиск'], ['link', 'По ссылке'], ['lib', 'Мои плейлисты']].map(([v, t]) => h('button', { 'aria-pressed': String(tab === v), onclick: () => { tab = v; open = null; paint(); ({ search: q, link })[v]?.focus(); } }, t)));
    bar.replaceChildren(...(tab === 'search' ? [q] : tab === 'link' ? [linkForm] : open != null ? [h('div.row', null, h('button.btn', { onclick: () => { open = null; paint(); } }, 'Назад'), h('div.grow', null, flt), h('button.btn', { onclick: () => randomFill(library()[open].tracks) }, 'Добрать случайные'))] : []));
    tabs.hidden = bar.hidden = list.hidden = lock;
    ready.textContent = lock ? 'Изменить выбор' : 'Готово';
    ready.className = lock ? 'btn' : 'btn main big';
    ready.disabled = !lock && !myPicks.length;
    ready.onclick = () => (lock ? send({ t: 'unready' }) : send({ t: 'picks', tracks: myPicks }));
    hint.textContent = !lock && myPicks.length && myPicks.length < n ? `Можно добавить ещё ${n - myPicks.length}` : '';
    force.hidden = !(isHost() && lock && S.players.some((p) => p.on && !p.ready));
    paintList();
  }
  let sig = '';
  return { el: h('div.pick', null, h('div', null, title, sub), slots, tabs, bar, list, h('div.row', null, ready, hint, force)),
    update() { const s = [me().ready, S.players.map((p) => p.ready + '' + p.on)].join(); if (s !== sig) { sig = s; paint(); } }, leave: () => closeDlg() };
}

const SERVICES = { spotify: 'Spotify', youtube: 'YouTube', yandex: 'Яндекс Музыка', soundcloud: 'SoundCloud' };
let closeDlg = () => {};
async function editTrack(raw, done) {
  const d = $('#dlg');
  let t = null, buf = null, player = null, alive = true;
  closeDlg = () => { if (!alive) return; alive = false; Sound.stop(); player?.destroy?.(); if (d.open) d.close(); };
  d.oncancel = () => closeDlg();
  d.onclose = () => { if (!d.open) closeDlg(); }; // событие прошлого окна может прийти, когда открыто уже новое
  d.replaceChildren(h('p', null, 'Ищу аудио…'), h('p', { style: 'margin-top:14px' }, h('button.btn', { onclick: () => closeDlg() }, 'Отмена')));
  d.showModal();
  try { t = await api.prepare(raw); } catch (e) { if (alive) { closeDlg(); toast(errText(e), true); } return; }
  if (!alive) return;
  const clip = S.settings.clip;
  const title = h('input', { type: 'text', maxLength: 120, value: t.title }), artist = h('input', { type: 'text', maxLength: 120, value: t.artist });
  const range = h('input', { type: 'range', min: 0, step: 1, value: 0 }), at = h('span');
  const vid = h('div.vid', { hidden: true }), src = h('div.seg'), play = h('button.btn', { type: 'button' }, 'Послушать отрывок');
  const okB = h('button.btn.main', { type: 'submit' }, 'Загадать');
  const mm = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const label = () => { at.textContent = `Отрывок: ${mm(+range.value)} – ${mm(+range.value + clip)}` + (t.audio !== 'preview' ? '' : ' (из 30-секундного фрагмента)'); };
  let ln = 0, full = null;
  // Вся песня: своё видео или трек SoundCloud, а для песен из каталога подбираем запись на YouTube
  const whole = t.ytId ? 'yt' : t.scId ? 'sc' : 'yt', canPart = !!(t.deezerId || t.preview);
  async function openWhole(alive2) {
    // Плеер на чужом сайте может замолчать и не сообщить об ошибке
    const within = (job, ms) => Promise.race([job, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
    if (whole === 'sc') return Sound.framePlayer('sc', vid, t.scId, 45);
    full ||= t.ytId ? [{ ytId: t.ytId }] : await api.full({ title: title.value, artist: artist.value, duration: t.duration });
    const t0 = performance.now();
    for (const v of [...full]) {
      if (!alive2() || performance.now() - t0 > 7000) break;
      vid.replaceChildren();
      try { const p = await within(Sound.framePlayer('yt', vid, v.ytId, 45, 6000), 9000); t.ytId = v.ytId; full = [v]; return p; } catch { full = full.filter((x) => x !== v); }
    }
    full = null;
    throw new Error('Полная версия не нашлась');
  }
  async function loadAudio() {
    const n = ++ln;
    Sound.stop(); play.disabled = okB.disabled = true; buf = null; player?.destroy?.(); player = null;
    vid.replaceChildren(); vid.hidden = t.audio === 'preview';
    src.replaceChildren(...[[whole, 'Вся песня'], ['preview', 'Фрагмент 30 с']].map(([v, x]) => h('button', { type: 'button', 'aria-pressed': String(t.audio === v), onclick: () => { if (t.audio !== v) { t.audio = v; loadAudio(); } } }, x)));
    try {
      if (t.audio !== 'preview') {
        at.textContent = 'Открываю всю песню…';
        const p = await openWhole(() => alive && n === ln);
        if (!alive || n !== ln) return p.destroy();
        player = p; range.max = Math.max(0, Math.floor(p.getDuration() || t.duration || 240) - clip); range.value = Math.min(45, range.max);
      } else {
        const a = await api.audio(t);
        if (!a || a.type !== 'url') throw new Error('Для этой песни нет фрагмента');
        const b = await Sound.decode(a.url);
        if (!alive || n !== ln) return;
        buf = b; range.max = Math.max(0, Math.floor(b.duration - clip)); range.value = 0;
      }
      play.disabled = okB.disabled = false; label();
    } catch (e) {
      if (!alive || n !== ln) return;
      at.textContent = '';
      if (t.audio === 'preview' || !canPart) return toast(errText(e), true);
      toast('Вся песня не открылась, можно выбрать момент из фрагмента');
      t.audio = 'preview'; loadAudio();
    }
  }
  const listen = () => (player ? Sound.playYt(player, +range.value, clip) : buf && Sound.playBuffer(buf, +range.value, clip));
  play.onclick = listen;
  range.oninput = label; range.onchange = listen;
  d.replaceChildren(h('form', { onsubmit: (e) => {
    e.preventDefault();
    if (!title.value.trim()) return title.focus();
    const res = { ...t, title: title.value.trim(), artist: artist.value.trim(), start: +range.value };
    closeDlg(); done(res);
  } },
    h('h2', null, 'Какой отрывок загадать?'),
    h('label', null, 'Правильный ответ', title), h('label', null, 'Исполнитель', artist),
    canPart && src, vid,
    h('div', null, range, h('div.row.dim.small', null, at)),
    h('div.row', null, play, h('span.grow'), h('button.btn', { type: 'button', onclick: () => closeDlg() }, 'Отмена'), okB)));
  t.audio = whole;
  loadAudio();
}

// ---------- Подбор ----------
function preparing() {
  const c = cassette('подбираю песни…');
  let run = true, a = 0;
  const tick = () => { if (!run) return; a += 3; c.wind((Math.sin(a / 90) + 1) / 2, a); requestAnimationFrame(tick); };
  tick();
  return { el: h('div.round', null, h('div.deck', null, c), h('p.dim', null, S.settings.mode === 'duel' ? 'Выбираю песни для дуэли.' : S.settings.ready ? 'Выбираю песни из готового плейлиста.' : 'Ищу известные песни под ваши фильтры. С годами это может занять до минуты.'), isHost() && h('button.link', { onclick: () => send({ t: 'lobby' }) }, 'Отмена')), leave: () => { run = false; } };
}

// ---------- Раунд ----------
function round() {
  const top = h('div.top'), deck = h('div.deck'), clock = h('div.clock', { role: 'timer' }), note = h('div.note'), rev = h('div.reveal');
  const c = cassette('???');
  deck.append(c);
  const input = h('input', { type: 'text', maxLength: 200, placeholder: 'Название песни', 'aria-label': 'Название песни', autocomplete: 'off', spellcheck: false });
  const form = h('form.guess', { onsubmit: (e) => { e.preventDefault(); say(input); input.focus(); } }, h('div.grow', null, input), h('button.btn.main', { type: 'submit' }, 'Ответить'));
  const skip = h('button.link', { onclick: () => send({ t: 'skip' }) });
  const pause = h('button.btn', { onclick: () => send({ t: 'pause', on: !S.paused }) });
  const el = h('div.round', null, top, h('div.play', null, deck, clock), rev, form, note, isHost() && h('div.row', null, pause, skip));
  let run = true, t0 = 0, end = 0, phase = '', n = -1, held = false, angle = 0, prev = performance.now();
  const tick = (now) => {
    if (!run) return;
    const dt = now - prev; prev = now;
    view.players?.classList.toggle('dance', Sound.on());
    if (Sound.on() && !deck.hidden) Party.notes(deck, now);
    const clip = S.round?.clip * 1000;
    if (phase === 'playing' && !held) {
      const el2 = now - t0;
      if (el2 < clip) angle += dt * 0.2;
      c.wind(el2 / clip, angle);
      const left = Math.max(0, end - now);
      clock.textContent = Math.ceil(left / 1000);
      clock.classList.toggle('hot', left < 3500);
      if (el2 >= clip && !me()?.guessed && !S.round.mine && !S.round.watch && note.dataset.k !== 'late') { note.dataset.k = 'late'; note.textContent = 'Отрывок закончился, время дописать ответ.'; }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { el, leave() { run = false; Sound.clear(); view?.players?.classList.remove('dance'); $('#yt')?.replaceChildren(); $('#yt')?.removeAttribute('style'); },
    near() { form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake'); },
    update() {
      const r = S.round, a = S.answer, fresh = phase !== S.phase || n !== r.n, flip = held !== S.paused;
      held = S.paused;
      phase = S.phase; n = r.n;
      top.replaceChildren(h('span', null, `Песня ${r.n} из ${r.total}`), h('span', null, r.watch ? 'Ты зритель' : r.mine ? 'Твоя песня' : ''));
      const reveal = phase === 'reveal';
      rev.hidden = !reveal; deck.hidden = reveal; clock.hidden = reveal && !held;
      if (held) { clock.textContent = 'Пауза'; clock.classList.remove('hot'); }
      const yt = $('#yt');
      const can = !r.mine && !r.watch && !me().guessed && phase !== 'reveal';
      if (fresh && phase === 'playing') $('#me').close();
      form.hidden = !can; input.disabled = phase !== 'playing' || held;
      input.placeholder = held ? 'Ответы после паузы' : 'Название песни';
      pause.hidden = phase === 'loading'; pause.textContent = held ? 'Продолжить' : 'Пауза';
      skip.hidden = phase === 'loading'; skip.textContent = reveal ? 'Дальше' : 'Пропустить песню';
      if (phase === 'loading') { c.set('???'); c.wind(0); clock.textContent = ''; note.textContent = 'Заправляю ленту…'; note.dataset.k = ''; yt.removeAttribute('style'); if (fresh) Sound.stop(); }
      if (phase === 'playing') {
        if (fresh || flip) { t0 = performance.now() - r.played; end = performance.now() + S.left; }
        if (flip && !held && can && document.activeElement !== view.input) input.focus();
        if (fresh) { note.textContent = ''; note.dataset.k = ''; input.value = ''; if (can && document.activeElement !== view.input) input.focus(); }
        if (r.watch) note.textContent = 'Дуэль идёт. Твой чат сейчас видят только зрители и те, кто уже угадал.';
        else if (r.mine) note.textContent = 'Это загадка от тебя. Молчи и смотри, как друзья мучаются.';
        else if (me().guessed) note.replaceChildren(h('strong', null, 'Верно! +' + me().gained), 'Подожди, пока ответят остальные.');
        if (a) c.set(a.title);
      }
      if (reveal && fresh && a) {
        const isYt = Sound.isYt(r.n - 1);
        rev.replaceChildren(isYt ? h('div', { style: 'width:240px;height:150px;flex:none', id: 'ytslot' }) : a.cover ? h('img', { src: a.cover, alt: '' }) : h('span'),
          h('div', null, h('h2', null, a.title), h('p', { style: 'font-size:18px;margin-top:6px' }, a.artist + (a.year ? `, ${a.year}` : '')), a.owner && h('p.dim', { style: 'margin-top:8px' }, 'Загадка от: ' + a.owner)));
        const w = S.players.filter((p) => p.guessed).map((p) => p.name);
        note.dataset.k = ''; note.textContent = w.length ? 'Угадали: ' + w.join(', ') : 'Никто не угадал.';
        if (isYt) { const b = $('#ytslot').getBoundingClientRect(); Object.assign(yt.style, { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', transform: 'none', zIndex: 2 }); }
        if (!held) Sound.resume(r.n - 1, r.clip, 6.5);
      }
    } };
}

// ---------- Итоги ----------
function final() {
  setTimeout(() => Act.finale(), 250);
  const ps = S.players.filter((p) => !S.pair || S.pair.includes(p.id)).sort((a, b) => b.score - a.score), max = Math.max(1, ps[0]?.score || 0);
  const won = Stats.prize(ps, S.you);
  const draw = ps.length > 1 && ps[0].score === ps[1].score;
  return { el: h('div.final', null, h('h2', null, !ps[0]?.score ? 'Сегодня победила музыка' : ps.length === 1 ? `Твой счёт: ${ps[0].score}` : draw ? 'Ничья!' : `${ps[0].name}: победа!`),
    h('ol.rank', null, ps.map((p) => h('li', { c: p.color }, h('span.bar', { style: `width:${Math.max(8, p.score / max * 62)}%` }, playerAva(p, 32), p.name), h('b', null, p.score), Stats.prize(ps, p.id) > 0 && coinsText('+' + Stats.prize(ps, p.id)), h('span.dim.small', null, plural(p.hits, 'ответ', 'ответа', 'ответов') + (p.best ? `, лучший ${(p.best / 1000).toFixed(1).replace('.', ',')} с` : ''))))),
    won > 0 && h('div.row', null, h('span', null, `${plural(won, 'монета', 'монеты', 'монет')} за ${Stats.place(ps, S.you)} место. Теперь у тебя ${profile.coins}.`), h('button.btn', { onclick: () => openProfile('shop') }, 'В магазин')),
    isHost() ? h('div.row', null, h('button.btn.main.big', { onclick: () => send({ t: 'start' }) }, 'Ещё раз'), h('button.btn', { onclick: () => send({ t: 'lobby' }) }, 'Изменить настройки')) : h('p.dim', null, 'Хост может начать новую игру.'),
    h('div.hist', null, h('h3', { style: 'margin-bottom:8px' }, 'Что звучало'), (S.history || []).map((x) => h('div.item', null, cover(x), names(x), h('span.dim.small', null, x.got.length ? 'Угадали: ' + x.got.join(', ') : 'Никто')))) ) };
}

// ---------- Сообщения ----------
api.on(async (m) => {
  if (m.t === 'state') { S = m; if (Stats.track(profile, S, Date.now())) { saveProfile(); send({ t: 'stats', stats: Stats.pub(profile) }); view?.card?.(); } if (room) render(); }
  else if (m.t === 'face') { dropFace(faces.get(m.id)); if (isFace(m.img)) faces.set(m.id, openFace(m.img)); else faces.delete(m.id); if (room && S && view?.players) renderPlayers(); }
  else if (m.t === 'react') { if (room && S) Act.show(m); }
  else if (m.t === 'update') { const b = $('.update .btn'); if (b && updating) b.textContent = m.p ? `Скачиваю: ${m.p}%` : 'Скачиваю…'; }
  else if (m.t === 'profile') showPlayer(m);

  else if (m.t === 'chat') { if (room) onChat(m); }
  else if (m.t === 'load') {
    let ok = true;
    for (let i = 0; !$('#yt') && i < 40; i++) await new Promise((r) => setTimeout(r, 50));
    try { await Sound.load(m.round, m.audio, $('#yt')); } catch (e) { ok = false; onChat({ kind: 'err', text: 'У тебя не загрузился звук: ' + errText(e) }); }
    send({ t: 'loaded', round: m.round, ok });
  } else if (m.t === 'play') Sound.play(m.round, m.clip);
  else if (m.t === 'pause') Sound.pause(m.on);
  else if (m.t === 'stop') Sound.clear();
  else if (m.t === 'toast') toast(String(m.text || '').slice(0, 200), true);
  else if (m.t === 'closed') home(m.why);
  else if (m.t === 'invite') { if (S) await leave(); view.invite(m.code); }
});

(async () => { boot = await api.boot(); profile = Stats.load(boot.store.profile); Act.motion(boot.store.motion !== false, true); Sound.setVolume(boot.store.volume ?? 0.7); home(); news = await api.update(); view?.news?.(); })();
