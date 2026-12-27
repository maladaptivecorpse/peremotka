'use strict';
// Музыка за столом мафии: общая очередь, поиск и сам плеер. Что и с какой секунды играть, говорит хост
const Juke = (() => {
  let player = null, n = -1, base = 0, held = false, wait = null, alignedAt = 0;
  let open = false, sig = '', ui = null, results = null, qn = 0, list = null, busy = false;

  // ---------- Звук ----------
  const at = () => (performance.now() - base) / 1000;
  const dance = () => { if (S && view?.players && !Mafia.table()) view.players.classList.toggle('dance', on()); };
  const on = () => !!player && !held && at() > 0;
  function clear() { clearTimeout(wait); player?.destroy(); player = null; n = -1; dance(); }
  function start() {
    clearTimeout(wait);
    if (!player) return;
    if (held) player.stop();
    else if (at() < 0) wait = setTimeout(start, -at() * 1000);
    else { alignedAt = performance.now(); player.play(at()); }
    dance();
  }
  async function load(c) {
    const mine = n;
    let p = null;
    try { p = await Sound.open(c.audio, $('#juke')); } catch { /* сообщим хосту, он включит другой источник */ }
    if (mine !== n) return p?.destroy();
    player = p;
    send({ t: 'music', kind: 'state', n: mine, ok: !!p && !p.spare, len: p?.len() || 0 });
    start();
  }
  function sync(m) {
    if (!m?.cur?.audio) { if (n !== -1) clear(); return; }
    const was = held;
    base = performance.now() - m.pos; held = m.held;
    if (m.cur.n !== n) { clear(); n = m.cur.n; load(m.cur); }
    else if (was !== held) start();
    // Отстал или убежал из-за подгрузки: догоняем остальных
    else if (player?.time && !held && at() > 0 && performance.now() - alignedAt > 8000 && Math.abs(player.time() - at()) > 2.5) start();
  }

  // ---------- Полоска над чатом и панель ----------
  const tune = (x, ...btns) => h('div.tune', null, cover(x), h('span.t', null, h('b', { title: x.title }, x.title), h('span', { title: x.artist }, x.artist), h('span.from', { c: x.color }, 'от ' + x.name)), ...btns);
  const act = (kind, o) => send({ t: 'music', kind, ...o });
  async function add(t, b) {
    if (b.disabled) return;
    b.disabled = true;
    try { await act('add', { track: await api.prepare(t) }); } catch (e) { toast(errText(e), true); }
    b.disabled = false;
  }
  const item = (t) => { const b = h('button.item', { onclick: () => add(t, b) }, cover(t), names(t), h('span.go', null, 'В очередь')); return b; };

  function build() {
    const q = h('input', { type: 'text', placeholder: 'Название, артист или ссылка', 'aria-label': 'Найти песню', maxLength: 500 });
    const find = debounce(async () => {
      const mine = ++qn, v = q.value.trim(), link = /^(https?:\/\/|spotify:)|^[\w.-]+\.(com|ru|by|kz|link|be)\//i.test(v);
      list = null;
      if (!v) { results = null; busy = false; return paintFound(); }
      busy = true; paintFound();
      try { const r = link ? (await api.importLink(v)).tracks : await api.search(v); if (mine === qn) results = r; }
      catch (e) { if (mine === qn) { results = []; toast(errText(e), true); } }
      if (mine === qn) { busy = false; paintFound(); }
    }, 350);
    q.oninput = find;
    const found = h('div.list'), now = h('div'), queue = h('div.queue'), form = h('form', { onsubmit: (e) => e.preventDefault() }, q), no = h('p.dim.small', null, 'Выбывшие и зрители ставят музыку после партии.');
    ui = { q, found, now, queue, form, no, bar: h('div.juke'), panel: h('section.tunes', { hidden: true, 'aria-label': 'Музыка' }, h('div.row.ends', null, h('h3', null, 'Музыка'), h('button.btn', { onclick: () => toggle(false) }, 'Закрыть')), now, queue, form, no, found) };
    sig = ''; open = false; results = list = null; busy = false;
    return [ui.bar, ui.panel];
  }
  function paintFound() {
    if (!ui) return;
    const back = list && h('button.btn', { onclick: () => { list = null; paintFound(); } }, 'К плейлистам');
    ui.found.replaceChildren(...(busy ? [h('p.empty', null, 'Ищу…')]
      : results ? (results.length ? results.slice(0, 300).map(item) : [h('p.empty', null, 'Ничего не нашлось.')])
        : list ? [back, ...list.tracks.slice(0, 500).map(item)]
          : library().length ? library().map((l) => h('button.item', { onclick: () => { list = l; paintFound(); } }, h('span.t', null, h('b', null, l.name), h('span', null, plural(l.tracks.length, 'песня', 'песни', 'песен')))))
            : [h('p.empty', null, 'Найди песню или вставь ссылку Spotify, YouTube, Яндекс Музыки или SoundCloud.')]));
  }
  function toggle(v) { open = v; ui.panel.hidden = !v; if (v) { paintFound(); if (!ui.form.hidden) ui.q.focus(); } }

  function paint(m) {
    if (!ui) return;
    ui.bar.hidden = !m;
    if (!m) { ui.panel.hidden = true; open = false; return; }
    const s = JSON.stringify([m.queue, m.cur?.id, !!m.cur?.audio, m.held, m.can, isHost()]);
    if (s === sig) return;
    sig = s;
    const c = m.cur, mine = (x) => isHost() || (x.by === S.you && m.can);
    ui.bar.replaceChildren(c ? h('span.t', null, h('b', { title: c.title }, c.title), h('span', null, !c.audio ? 'включаю…' : m.held ? 'на паузе' : c.artist)) : h('span.dim', null, 'Музыка не играет'),
      h('button.btn', { onclick: () => toggle(!open) }, m.queue.length ? `Очередь: ${m.queue.length}` : 'Музыка'));
    ui.now.replaceChildren(...(c ? [tune(c), h('div.row', null, isHost() && c.audio && h('button.btn', { onclick: () => act('pause', { on: !m.held }) }, m.held ? 'Включить' : 'Пауза'), mine(c) && h('button.btn', { onclick: () => act('skip', { id: c.id }) }, 'Следующая'))] : []));
    ui.queue.replaceChildren(...m.queue.map((x) => tune(x, mine(x) && h('button.x', { 'aria-label': 'Убрать ' + x.title, onclick: () => act('remove', { id: x.id }) }, '×'))));
    ui.form.hidden = ui.found.hidden = !m.can; ui.no.hidden = m.can;
  }
  return { build, clear, on, volume: (v) => player?.setVolume(v), state: () => ({ n, at: at(), time: player?.time?.(), held, spare: player?.spare }), update(m) { sync(m); paint(m); } };
})();
