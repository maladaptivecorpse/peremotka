'use strict';
// Частицы поверх экрана: конфетти, искры, брызги, ноты. Холст рисует, только пока есть что рисовать
const Party = (() => {
  const cv = document.createElement('canvas'), g = cv.getContext('2d');
  cv.id = 'fx'; cv.setAttribute('aria-hidden', 'true');
  const list = [];
  let run = false, prev = 0, lastNote = 0, on = true;
  const rnd = (a, b) => a + Math.random() * (b - a), pick = (a) => a[Math.floor(Math.random() * a.length)];

  function frame(now) {
    const dt = Math.min(0.05, (now - prev) / 1000), k = devicePixelRatio; prev = now;
    if (cv.width !== Math.round(innerWidth * k) || cv.height !== Math.round(innerHeight * k)) { cv.width = Math.round(innerWidth * k); cv.height = Math.round(innerHeight * k); }
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = list.length; i--;) {
      const p = list[i];
      p.age += dt;
      if (p.age >= p.life || p.y > innerHeight + 40) { list.splice(i, 1); continue; }
      if (p.age < 0) continue;
      p.vx *= 1 - p.drag * dt; p.vy = p.vy * (1 - p.drag * dt) + p.g * dt;
      p.x += p.vx * dt + (p.sway ? Math.sin(p.age * 4 + p.r) * p.sway * dt : 0); p.y += p.vy * dt; p.r += p.vr * dt;
      g.save(); g.translate(p.x, p.y); g.rotate(p.type === 'note' ? Math.sin(p.r) * 0.35 : p.r); g.globalAlpha = Math.min(1, (p.life - p.age) * 2.5, p.type === 'note' ? p.age * 4 : 1); g.fillStyle = p.color;
      if (p.type === 'note') { g.font = `700 ${p.s}px "Segoe UI Symbol","Segoe UI"`; g.fillText(p.ch, -p.s / 3, p.s / 3); }
      else if (p.type === 'dot') { g.beginPath(); g.arc(0, 0, p.s / 2, 0, 7); g.fill(); }
      else if (p.type === 'star') { g.beginPath(); for (let j = 0; j < 10; j++) { const r = j % 2 ? p.s * 0.22 : p.s * 0.55; g.lineTo(Math.cos(j * Math.PI / 5) * r, Math.sin(j * Math.PI / 5) * r); } g.fill(); }
      else { g.scale(1, Math.cos(p.age * p.flip)); g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      g.restore();
    }
    if (list.length) requestAnimationFrame(frame); else { run = false; cv.remove(); }
  }
  function add(p) {
    if (!on || list.length > 700) return;
    list.push({ vx: 0, vy: 0, g: 0, drag: 0, age: 0, life: 1, r: rnd(0, 6), vr: rnd(-6, 6), s: 10, flip: rnd(5, 12), type: 'paper', ...p });
    if (!run) { run = true; prev = performance.now(); document.body.append(cv); requestAnimationFrame(frame); }
  }
  const COL = ['#FFD23F', '#FF6B57', '#5FE0B0', '#7CC4FF', '#F59BE0', '#EAF4EE'];
  return {
    burst(x, y, n, { type = 'paper', colors = COL, speed = 420, gravity = 700, life = 1.6, size = [7, 13], up = 0, drag = 1.2 } = {}) {
      for (let i = 0; i < n; i++) { const a = rnd(0, Math.PI * 2), v = rnd(0.25, 1) * speed; add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, g: gravity, drag, life: life * rnd(0.7, 1.1), s: rnd(...size), color: pick(colors), type }); }
    },
    rain(n = 220) { for (let i = 0; i < n; i++) add({ x: rnd(0, innerWidth), y: -20, vy: rnd(120, 260), g: 60, sway: 90, life: 7, age: -rnd(0, 2.4), s: rnd(8, 15), color: pick(COL) }); },
    // Ноты вылетают из кассеты, пока слышна песня
    notes(el, now) {
      if (now - lastNote < 420) return;
      lastNote = now;
      const r = el.getBoundingClientRect(), side = pick([-1, 1]);
      add({ type: 'note', ch: pick(['♪', '♫', '♩', '♬']), x: r.left + r.width / 2 + side * r.width * rnd(0.3, 0.5), y: r.top + r.height * rnd(0.2, 0.6), vx: side * rnd(10, 45), vy: rnd(-75, -45), sway: 30, vr: 2.5, life: 2.4, s: rnd(20, 34), color: pick(COL) });
    },
    motion(v) { on = v; if (!v) list.length = 0; },
    count: () => list.length,
  };
})();
