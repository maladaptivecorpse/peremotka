'use strict';
// Поцелуи и пощёчины: меню по одному клику на игрока и полёт от аватарки к аватарке
const HAND = '<svg viewBox="0 0 100 120"><g fill="#FFC79A" stroke="#7A3B1E" stroke-width="4" stroke-linejoin="round"><rect x="20" y="22" width="16" height="56" rx="8"/><rect x="37" y="8" width="16" height="66" rx="8"/><rect x="54" y="12" width="16" height="64" rx="8"/><rect x="71" y="28" width="15" height="50" rx="7.5"/><path d="M20 62V84C20 104 34 116 53 116S86 104 86 84V62Z"/><path d="M24 92C12 84 6 72 3 62C1 54 11 50 16 57L30 74"/></g><path d="M22 64H84V84C84 103 70 114 53 114S22 103 22 84Z" fill="#FFC79A"/><path d="M34 84C44 76 60 76 74 82M38 98C48 90 60 90 70 94" fill="none" stroke="#D98B5C" stroke-width="3.5" stroke-linecap="round"/></svg>';
const HEART = '<svg viewBox="0 0 100 92"><path d="M50 88C16 62 4 46 4 28C4 12 16 4 28 4C38 4 46 10 50 18C54 10 62 4 72 4C84 4 96 12 96 28C96 46 84 62 50 88Z" fill="#FF4F6E" stroke="#8F1230" stroke-width="5" stroke-linejoin="round"/><path d="M20 28C20 21 25 17 30 17" fill="none" stroke="#FFD0D8" stroke-width="7" stroke-linecap="round"/></svg>';
const TOMATO = '<svg viewBox="0 0 100 96"><path d="M50 22C74 10 96 26 96 52C96 78 76 92 50 92S4 78 4 52C4 26 26 10 50 22Z" fill="#E8392B" stroke="#7E1410" stroke-width="5"/><path d="M50 24C42 12 30 14 24 20C34 22 38 28 40 34C44 28 48 28 50 30C54 28 58 30 62 35C62 28 68 22 78 21C70 12 58 14 52 22L56 6L47 5Z" fill="#3E9B3A" stroke="#1D5A1C" stroke-width="3.5" stroke-linejoin="round"/><path d="M18 50C18 40 24 35 30 34" fill="none" stroke="#FFB0A3" stroke-width="7" stroke-linecap="round"/></svg>';
const SPLAT = '<svg viewBox="0 0 120 130"><path d="M60 12C68 12 68 26 76 26C84 26 92 12 99 19C106 26 92 34 95 42C98 50 114 48 114 58S98 64 97 72C96 82 106 92 98 97C91 101 86 90 79 92C77 104 80 122 72 123C64 124 66 106 61 96C54 94 50 112 43 110C35 108 42 95 36 89C28 86 14 96 9 87C5 78 20 76 21 67C22 58 5 56 7 46C9 37 23 46 29 39C34 32 20 20 29 14C37 9 42 25 49 25C55 25 52 12 60 12Z" fill="#E8392B"/><path d="M44 44C52 38 66 38 72 44" fill="none" stroke="#FF8A78" stroke-width="6" stroke-linecap="round"/><g fill="#FFD98A"><ellipse cx="50" cy="62" rx="4" ry="6"/><ellipse cx="70" cy="58" rx="4" ry="6"/><ellipse cx="62" cy="78" rx="4" ry="6"/></g></svg>';
const HUG = '<svg viewBox="0 0 100 80"><circle cx="34" cy="26" r="19" fill="#FFD23F" stroke="#7A5A00" stroke-width="4"/><circle cx="66" cy="26" r="19" fill="#7CC4FF" stroke="#1F5A8A" stroke-width="4"/><path d="M8 76C8 54 22 48 36 48C56 48 60 62 78 62" fill="none" stroke="#FFD23F" stroke-width="13" stroke-linecap="round"/><path d="M92 76C92 54 78 48 64 48" fill="none" stroke="#7CC4FF" stroke-width="13" stroke-linecap="round"/></svg>';
const ACTS = { kiss: ['Поцелуй', HEART], hug: ['Обнять', HUG], five: ['Дай пять', HAND], tomato: ['Помидор', TOMATO], slap: ['Пощёчина', HAND.replaceAll('#FFC79A', '#FF9C86')] };
const EMOTES = ['😂', '🔥', '😭', '🤯', '👏', '💀'];

const Act = (() => {
  let menu = null, target = '';
  let moving = true, known = null;
  const away = new Map(), offers = new Map(); // чья аватарка улетела обниматься → до какого времени; протянутые ладони
  const red = new Map(); // кто сейчас краснеет → когда начал
  const cell = (id) => [...(view?.players?.children || [])].find((li) => li.dataset.id === id)?.querySelector('.ava');
  // Свой переключатель вместо системного: иначе у тех, кто выключил эффекты Windows, пропадали танцы и живые аватарки
  const motion = (v, first) => {
    if (v === undefined) return moving;
    moving = v; Party.motion(v); document.documentElement.classList.toggle('calm', !v);
    if (!first) save('motion', v);
  };
  const close = () => { menu?.remove(); menu = null; };
  addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) close(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  addEventListener('resize', close);

  // Румянец живёт секунду и переживает перерисовку списка
  const tint = (id, el) => {
    const w = (away.get(id) || 0) - performance.now();
    if (el && w > 0) { el.style.visibility = 'hidden'; setTimeout(() => { el.style.visibility = ''; }, w); }
    const t = performance.now() - (red.get(id) ?? -1e9);
    if (!el || t > 1000) return;
    el.style.setProperty('--red', -t + 'ms'); el.classList.add('blush');
    setTimeout(() => el.classList.remove('blush'), 1000 - t);
  };
  const blush = (id) => { red.set(id, performance.now()); const el = cell(id); el?.classList.remove('blush'); void el?.offsetWidth; tint(id, el); };
  // Пощёчина доступна, только если этот игрок тебя поцеловал
  const refresh = () => {
    const b = menu?.querySelector('[data-kind=slap]');
    if (!b) return;
    b.disabled = !S.players.find((x) => x.id === target)?.kissed;
    b.title = b.disabled ? 'Можно только в ответ на поцелуй' : '';
  };

  function open(id, byKey) {
    close();
    const p = S.players.find((x) => x.id === id), at = cell(id)?.closest('li').getBoundingClientRect();
    if (!p?.on || id === S.you || !at) return;
    // Нажатие не забирает курсор из поля ответа
    menu = h('div.react', { role: 'menu', 'aria-label': p.name, onmousedown: (e) => e.preventDefault() }, Object.entries(ACTS).map(([kind, [name, art]]) => {
      const b = h('button', { role: 'menuitem', 'data-kind': kind, onclick: () => { send({ t: 'react', kind, to: id }); close(); } });
      b.innerHTML = art; b.append(name);
      return b;
    }));
    target = id; document.body.append(menu); refresh();
    const w = menu.offsetWidth;
    menu.style.left = Math.max(8, Math.min(innerWidth - w - 8, at.left + at.width / 2 - w / 2)) + 'px';
    const up = at.top - menu.offsetHeight - 6;
    menu.style.top = (up < 8 ? at.bottom + 6 : up) + 'px'; // за круглым столом есть места у верхнего края
    if (byKey) menu.firstChild.focus();
  }

  function sprite(art, size) {
    const e = h('div.fly', { 'aria-hidden': 'true' });
    e.innerHTML = art; e.style.width = size + 'px';
    document.body.append(e);
    return e;
  }
  const go = (e, frames, opt) => { const a = e.animate(frames, { fill: 'both', ...opt }); a.onfinish = a.oncancel = () => e.remove(); return a; };
  const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  const JUMP = [{ transform: 'none' }, { transform: 'translateY(6%) scale(1.12,.86)', offset: 0.15 }, { transform: 'translateY(-42%) scale(.94,1.08)', offset: 0.45 }, { transform: 'translateY(5%) scale(1.1,.9)', offset: 0.8 }, { transform: 'none' }];
  const jump = (id, ms = 620) => cell(id)?.animate(JUMP, { duration: ms, easing: 'ease-in-out' });

  // Реакция вылетает из аватарки: одна большая и несколько мелких
  function emote(id, e) {
    const a = cell(id);
    if (!a || !EMOTES[e]) return;
    const [x, y] = center(a), size = a.offsetWidth;
    jump(id, 500);
    for (let i = 0; i < 4; i++) {
      const s = h('div.fly.emo', { 'aria-hidden': 'true' }, EMOTES[e]), big = !i, dx = big ? 0 : (i - 2) * size * 0.55 + Math.random() * 20, up = size * (big ? 1.7 : 1 + Math.random());
      s.style.fontSize = size * (big ? 0.72 : 0.3) + 'px'; document.body.append(s);
      const at = (k, sc, r) => `translate(${x + dx * k}px,${y - size * 0.35 - up * k}px) translate(-50%,-50%) scale(${sc}) rotate(${r}deg)`;
      go(s, [{ transform: at(0, 0.2, 0), opacity: 0 }, { transform: at(0.35, 1.25, -12), opacity: 1, offset: 0.2 }, { transform: at(0.6, 1, 10), opacity: 1, offset: 0.55 }, { transform: at(1, 0.9, -8), opacity: 0 }], { duration: big ? 1900 : 1500, delay: i * 90, easing: 'ease-out' });
    }
  }

  // Ладонь висит над тем, кому протянули; он может по ней хлопнуть
  function offer(m, x0, y0, x1, y1, size) {
    const key = m.from + '>' + m.to, mine = m.to === S.you, e = sprite(HAND, size * 0.7), hy = y1 - size * 0.95;
    offers.get(key)?.end(); 
    const pos = (dy, r, s = 1) => `translate(${x1}px,${hy + dy}px) translate(-50%,-50%) rotate(${r}deg) scale(${s})`;
    e.classList.add('offer');
    if (mine) {
      e.classList.add('mine'); e.removeAttribute('aria-hidden');
      const b = h('button', { onmousedown: (ev) => ev.preventDefault(), onclick: () => { b.disabled = true; send({ t: 'react', kind: 'clap', to: m.from }); } }, 'Отбей!');
      e.append(b); e.firstChild.addEventListener('click', () => b.click());
    }
    const fly = e.animate([{ transform: `translate(${x0}px,${y0}px) translate(-50%,-50%) scale(.3)` }, { transform: pos(-40, -10), offset: 0.7 }, { transform: pos(0, 0) }], { duration: 600, easing: 'ease-out', fill: 'both' });
    fly.onfinish = () => e.animate([{ transform: pos(0, -9) }, { transform: pos(-9, 9) }, { transform: pos(0, -9) }], { duration: 900, iterations: Infinity });
    const end = (sad) => {
      clearTimeout(timer); offers.delete(key);
      e.getAnimations().forEach((x) => x.cancel());
      if (sad) go(e, [{ transform: pos(0, 0), opacity: 1 }, { transform: pos(-14, 25), opacity: 1, offset: 0.3 }, { transform: pos(size, 130, 0.6), opacity: 0 }], { duration: 800, easing: 'ease-in' }); else e.remove();
    };
    const timer = setTimeout(() => end(true), 5000);
    offers.set(key, { end, x: x1, y: hy });
  }

  function hug(m, a, b, x0, x1, y0, y1, size) {
    const side = x1 >= x0 ? 1 : -1, tx = x1 - side * size * 0.62, T = 2300, e = sprite('', size), c = a.cloneNode(true);
    c.style.setProperty('--s', size + 'px'); c.style.visibility = ''; c.classList.remove('d0', 'd1', 'd2', 'blush'); e.append(c);
    away.set(m.from, performance.now() + T); tint(m.from, a);
    const p = (x, y, r = 0, s = '1') => ({ transform: `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${r}deg) scale(${s})` });
    go(e, [p(x0, y0), { ...p((x0 + tx) / 2, Math.min(y0, y1) - size * 0.7, side * 14), offset: 0.14 }, { ...p(tx, y1), offset: 0.28 }, { ...p(tx + side * size * 0.12, y1, side * 12, '.92,1.05'), offset: 0.38 }, { ...p(tx + side * size * 0.06, y1, side * 6), offset: 0.48 }, { ...p(tx + side * size * 0.12, y1, side * 12, '.92,1.05'), offset: 0.58 }, { ...p(tx, y1), offset: 0.7 }, { ...p((x0 + tx) / 2, Math.min(y0, y1) - size * 0.5, -side * 10), offset: 0.85 }, p(x0, y0)], { duration: T, easing: 'ease-in-out' });
    const lean = (r, s) => ({ transform: `translateX(${-side * size * 0.06}px) rotate(${-side * r}deg) scale(${s})` });
    b.animate([{ transform: 'none' }, { transform: 'none', offset: 0.26 }, { ...lean(12, '.92,1.05'), offset: 0.38 }, { ...lean(6, 1), offset: 0.48 }, { ...lean(12, '.92,1.05'), offset: 0.58 }, { transform: 'none', offset: 0.72 }, { transform: 'none' }], { duration: T });
    for (let i = 0; i < 5; i++) { const s = sprite(HEART, size * (0.16 + i % 3 * 0.05)), x = (tx + x1) / 2 + (i - 2) * size * 0.2; go(s, [{ transform: `translate(${x}px,${y1 - size * 0.4}px) translate(-50%,-50%) scale(.2)`, opacity: 0 }, { transform: `translate(${x + (i - 2) * 6}px,${y1 - size * 0.8}px) translate(-50%,-50%)`, opacity: 1, offset: 0.35 }, { transform: `translate(${x + (i - 2) * 12}px,${y1 - size * 1.5}px) translate(-50%,-50%)`, opacity: 0 }], { duration: 1100, delay: 750 + i * 110 }); }
  }

  // Следит за состоянием партии: верный ответ вызывает прыжок и конфетти
  function watch() {
    const next = new Map(S.players.map((p) => [p.id, S.phase === 'playing' && p.guessed])), old = known;
    known = next;
    if (!old || !moving || S.phase !== 'playing') return;
    for (const p of S.players) if (p.guessed && old.get(p.id) === false) { const a = cell(p.id); if (!a) continue; const [x, y] = center(a); jump(p.id, 800); Party.burst(x, y - 20, 46, { colors: [p.color, '#EAF4EE', '#FFD23F'], up: 330 }); }
  }
  function finale() {
    if (!moving || S?.phase !== 'final') return;
    const mafia = S.type === 'mafia', top = Math.max(...S.players.map((p) => p.score)), won = (p) => (mafia ? p.plays && Mafia.bad(p.role) === (S.winner === 'mafia') : p.score === top);
    if (!mafia && top <= 0) return;
    Party.rain();
    for (const p of S.players) if (won(p)) { let n = 0; const t = setInterval(() => { if (S?.phase !== 'final' || ++n > 5) return clearInterval(t); jump(p.id, 700); }, 750); }
  }

  function show(m) {
    if (!moving || document.querySelectorAll('.fly').length > 90) return;
    if (m.kind === 'emote') return emote(m.from, m.e);
    if (m.kind === 'wave') return S.players.forEach((p, i) => { for (const k of [0, 1]) setTimeout(() => jump(p.id, 560), i * 130 + k * (S.players.length * 130 + 260)); });
    if (m.to === 'all') return S.players.filter((p) => p.on && p.id !== m.from).forEach((p, i) => setTimeout(() => show({ ...m, to: p.id, few: true }), i * 90));
    const a = cell(m.from), b = cell(m.to);
    if (!a || !b) return;
    const [x0, y0] = center(a), [x1, y1] = center(b), size = b.offsetWidth, side = x1 >= x0 ? 1 : -1, top = Math.min(230, 90 + Math.abs(x1 - x0) * 0.25);
    // Дуга от одной аватарки к другой; f добавляет поворот и размер в точке k
    const arc = (n, dx, dy, f) => Array.from({ length: n + 1 }, (_, i) => { const k = i / n; return { transform: `translate(${x0 + (x1 - x0) * k + dx * Math.sin(k * Math.PI)}px,${y0 + (y1 - y0) * k - (top + dy) * 4 * k * (1 - k)}px) translate(-50%,-50%) ${f(k)}`, opacity: k === 0 ? 0 : 1 }; });
    const hit = (frames, ms) => cell(m.to)?.animate(frames, { duration: ms, easing: 'ease-out' });
    if (m.kind === 'kiss') {
      for (let i = 0; i < (m.few ? 4 : 7); i++) {
        const s = size * (0.3 + (i * 37 % 10) / 40), sway = (i * 53 % 80) - 40, e = sprite(HEART, s);
        go(e, [...arc(14, sway, (i * 29 % 70) - 30, (k) => `rotate(${Math.sin(k * 7 + i) * 18}deg) scale(${0.4 + k * 0.6})`), { transform: `translate(${x1 + sway * 0.7}px,${y1 - size * 0.8}px) translate(-50%,-50%) scale(1.5)`, opacity: 0 }], { duration: 1300, delay: i * 110, easing: 'ease-in-out' });
      }
      setTimeout(() => blush(m.to), 1200);
      setTimeout(() => hit([{ transform: 'scale(1)' }, { transform: 'scale(1.16)' }, { transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], 900), 1150);
    } else if (m.kind === 'hug') hug(m, a, b, x0, x1, y0, y1, size);
    else if (m.kind === 'five') offer(m, x0, y0, x1, y1, size);
    else if (m.kind === 'clap') {
      // Хлопает тот, кому протянули: from и to здесь наоборот
      const o = offers.get(m.to + '>' + m.from), x = o?.x ?? x0, y = o?.y ?? y0 - size * 0.95;
      o?.end();
      for (const s of [-1, 1]) { const e = sprite(HAND, size * 0.7); const p = (d, r, k = 1) => `translate(${x + s * d}px,${y}px) translate(-50%,-50%) scaleX(${s}) rotate(${r}deg) scale(${k})`; go(e, [{ transform: p(size * 0.8, 30), opacity: 1 }, { transform: p(size * 0.14, -8, 1.15), opacity: 1, offset: 0.35 }, { transform: p(size * 0.3, 4), opacity: 1, offset: 0.55 }, { transform: p(size * 0.5, 14), opacity: 0 }], { duration: 900, easing: 'ease-in' }); }
      setTimeout(() => { Party.burst(x, y, 34, { type: 'star', colors: ['#FFD23F', '#FFF3C4', '#FFA64D'], speed: 520, gravity: 260, life: 0.9, size: [12, 26] }); jump(m.from); jump(m.to); }, 310);
    } else if (m.kind === 'tomato') {
      const e = sprite(TOMATO, size * 0.5);
      go(e, arc(16, 0, 10, (k) => `rotate(${side * k * 700}deg) scale(${0.6 + k * 0.5})`), { duration: 720, easing: 'cubic-bezier(.4,0,.9,.7)' });
      setTimeout(() => {
        Party.burst(x1, y1, 30, { type: 'dot', colors: ['#E8392B', '#C4271C', '#FF6B57'], speed: 380, gravity: 1100, life: 0.9, size: [4, 13], drag: 0.6 });
        hit([{ transform: 'none' }, { transform: `translateX(${side * size * 0.14}px) scale(.88,1.06)` }, { transform: `translateX(${-side * size * 0.07}px)` }, { transform: 'none' }], 450);
        const at = (dy, s) => `translate(${x1}px,${y1 + dy}px) translate(-50%,-50%) rotate(${side * 12}deg) scale(${s})`;
        go(sprite(SPLAT, size * 0.95), [{ transform: at(0, '.3'), opacity: 1 }, { transform: at(0, '1.1'), opacity: 1, offset: 0.06 }, { transform: at(0, '1'), opacity: 1, offset: 0.35 }, { transform: at(size * 0.34, '.86,1.2'), opacity: 0 }], { duration: 2600 });
      }, 700);
    } else if (m.kind === 'slap') {
      const e = sprite(HAND, size * 0.85);
      go(e, arc(16, 0, 0, (k) => `scaleX(${side}) rotate(${k < 0.7 ? -40 * k : -28 + (k - 0.7) * 260}deg) scale(${0.5 + k * 0.6})`), { duration: 750, easing: 'cubic-bezier(.5,0,.9,.6)' });
      setTimeout(() => {
        Sound.slap();
        hit([{ transform: 'none' }, { transform: `translateX(${side * size * 0.28}px) rotate(${side * 28}deg)` }, { transform: `translateX(${-side * size * 0.12}px) rotate(${-side * 14}deg)` }, { transform: `translateX(${side * size * 0.05}px) rotate(${side * 6}deg)` }, { transform: 'none' }], 700);
        const mark = sprite(HAND.replaceAll('#FFC79A', '#F2453A').replaceAll('#D98B5C', '#A81E18').replaceAll('#7A3B1E', '#A81E18'), size * 0.55);
        go(mark, [{ transform: `translate(${x1}px,${y1}px) translate(-50%,-50%) rotate(${side * 15}deg) scale(1.5)`, opacity: 1 }, { transform: `translate(${x1}px,${y1}px) translate(-50%,-50%) rotate(${side * 15}deg)`, opacity: 0.85, offset: 0.12 }, { transform: `translate(${x1}px,${y1}px) translate(-50%,-50%) rotate(${side * 15}deg)`, opacity: 0 }], { duration: 1500 });
      }, 740);
    }
  }
  return { open, close, show, refresh, tint, motion, watch, finale };
})();
