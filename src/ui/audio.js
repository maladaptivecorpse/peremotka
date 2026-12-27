'use strict';
// Звук: 30-секундные превью через WebAudio, остальное через встроенные плееры YouTube и SoundCloud.
const Sound = (() => {
  const ctx = new AudioContext();
  const out = ctx.createGain();
  out.connect(ctx.destination);
  let volume = 0.7, cur = null, ytReady = null, ytCount = 0;
  const slots = new Map(); // раунд → { kind, buf | player, start }

  const setVolume = (v) => { volume = v; out.gain.value = v * v; for (const s of slots.values()) s.player?.setVolume?.(v * 100); Juke.volume(v); };

  function ytApi() {
    return ytReady ||= new Promise((ok, fail) => {
      window.onYouTubeIframeAPIReady = () => ok(window.YT);
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => { ytReady = null; s.remove(); fail(new Error('YouTube недоступен')); };
      document.head.append(s);
    });
  }

  // Создаёт плеер, доводит до реального воспроизведения без звука и ставит на паузу в нужном месте
  async function ytPlayer(box, id, start, wait = 11000) {
    const YT = await ytApi();
    const el = document.createElement('div');
    el.id = 'ytp' + ++ytCount; // без своего id API путает плееры между собой
    box.append(el);
    return new Promise((ok, fail) => {
      let primed = false;
      const bad = (m) => {
        clearTimeout(timer);
        fail(new Error(m));
        setTimeout(() => { try { p.destroy(); } catch { /* уже убран */ } }, 0); // нельзя уничтожать плеер внутри его же события
      };
      const timer = setTimeout(() => bad('YouTube не отвечает'), wait);
      const p = new YT.Player(el, {
        width: 320, height: 200, videoId: id,
        playerVars: { start: Math.floor(start), controls: 0, disablekb: 1, playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin },
        events: {
          onReady: () => { p.mute(); p.setVolume(volume * 100); p.seekTo(start, true); p.playVideo(); },
          onStateChange: (e) => { if (e.data === 1 && !primed) { primed = true; p.pauseVideo(); p.seekTo(start, true); clearTimeout(timer); ok(p); } },
          onError: () => bad('Видео нельзя проиграть вне YouTube'),
        },
      });
    });
  }

  let scReady = null;
  function scApi() {
    return scReady ||= new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'https://w.soundcloud.com/player/api.js';
      s.onload = () => ok(window.SC);
      s.onerror = () => { scReady = null; s.remove(); fail(new Error('SoundCloud недоступен')); };
      document.head.append(s);
    });
  }
  // Плеер SoundCloud с теми же методами, что у YouTube
  async function scPlayer(box, id, start, wait = 11000) {
    const SC = await scApi();
    const f = document.createElement('iframe');
    f.allow = 'autoplay';
    f.src = 'https://w.soundcloud.com/player/?' + new URLSearchParams({ url: 'https://api.soundcloud.com/tracks/' + Number(id), auto_play: 'false', visual: 'true', hide_related: 'true', show_comments: 'false', show_reposts: 'false', show_teaser: 'false', buying: 'false', sharing: 'false', download: 'false' });
    box.append(f);
    return new Promise((ok, fail) => {
      const w = SC.Widget(f), E = SC.Widget.Events;
      let primed = false, muted = true, vol = volume * 100, len = 0, pos = 0;
      const p = {
        sc: true, seekTo: (s) => w.seekTo(s * 1000), playVideo: () => w.play(), pauseVideo: () => w.pause(),
        mute: () => { muted = true; w.setVolume(0); }, unMute: () => { muted = false; w.setVolume(vol); }, setVolume: (v) => { vol = v; if (!muted) w.setVolume(v); },
        getDuration: () => len, getCurrentTime: () => pos, destroy: () => f.remove(),
      };
      const bad = (m) => { clearTimeout(timer); f.remove(); fail(new Error(m)); };
      const timer = setTimeout(() => bad('SoundCloud не отвечает'), wait);
      w.bind(E.READY, () => { w.setVolume(0); w.getDuration((ms) => { len = ms / 1000; }); w.play(); });
      w.bind(E.PLAY_PROGRESS, (e) => {
        pos = e.currentPosition / 1000;
        if (primed || !pos) return;
        primed = true; clearTimeout(timer);
        w.getDuration((ms) => { len = ms / 1000; w.pause(); w.seekTo(Math.min(start, Math.max(0, len - 5)) * 1000); ok(p); });
      });
      w.bind(E.ERROR, () => bad('Этот трек нельзя проиграть вне SoundCloud'));
    });
  }
  const framePlayer = (type, box, id, start, wait) => (type === 'sc' ? scPlayer : ytPlayer)(box, id, start, wait);

  // Пощёчины звучат отдельно от песни, чтобы пауза их не глушила, и заметно тише неё
  let fx = null;
  async function slap() {
    try {
      if (!fx) { const c = new AudioContext(); fx = { c, bufs: Promise.all([1, 2, 3, 4, 5].map(async (i) => c.decodeAudioData(await (await fetch(`slap${i}.mp3`)).arrayBuffer()))) }; }
      const bufs = await fx.bufs, src = fx.c.createBufferSource(), g = fx.c.createGain();
      src.buffer = bufs[Math.floor(Math.random() * bufs.length)];
      g.gain.value = volume * volume * 0.45;
      src.connect(g).connect(fx.c.destination); src.start();
      return src.buffer.duration;
    } catch { fx = null; return 0; }
  }

  const decode = async (url) => ctx.decodeAudioData((await api.fetchAudio(url)).slice(0));

  // Отдельная песня целиком для общей очереди в мафии, не связана с раундами
  async function open(a, box) {
    let spare = false;
    if (a.type === 'yt' || a.type === 'sc') {
      try {
        const p = await framePlayer(a.type, box, a.id, a.start || 0);
        return { play: (s) => { p.seekTo(s, true); p.unMute(); p.setVolume(volume * 100); p.playVideo(); }, stop: () => p.pauseVideo(), destroy: () => { try { p.destroy(); } catch { /* уже убран */ } }, time: () => p.getCurrentTime(), len: () => p.getDuration() || 0, setVolume: (v) => p.setVolume(v * 100) };
      } catch (e) { if (!a.alt) throw e; spare = true; }
    }
    const buf = await decode(spare ? a.alt : a.url);
    let src = null;
    const halt = () => { try { src?.stop(); } catch { /* уже кончился */ } src = null; };
    return { spare, stop: halt, destroy: halt, len: () => buf.duration, setVolume() {}, play(s) { halt(); if (s >= buf.duration) return; ctx.resume(); src = ctx.createBufferSource(); src.buffer = buf; src.connect(out); src.start(0, s); } };
  }

  function stop() {
    if (!cur) return;
    clearTimeout(cur.timer);
    try { cur.src?.stop(); } catch { /* уже остановлен */ }
    try { cur.player?.pauseVideo?.(); } catch { /* плеер уже уничтожен */ }
    cur = null;
  }

  function playBuffer(buf, start, len) {
    stop();
    ctx.resume();
    const g = ctx.createGain(), src = ctx.createBufferSource(), t = ctx.currentTime;
    src.buffer = buf; src.connect(g).connect(out);
    const at = Math.max(0, Math.min(start, buf.duration - Math.min(len, buf.duration)));
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.04);
    g.gain.setValueAtTime(1, t + len - 0.12); g.gain.linearRampToValueAtTime(0, t + len);
    src.start(t, at, len);
    cur = { src, end: t + len };
  }
  function playYt(p, start, len) {
    stop();
    p.seekTo(start, true); p.unMute(); p.setVolume(volume * 100); p.playVideo();
    cur = { player: p, left: len * 1000 };
    runPlayer(cur);
  }
  function runPlayer(c) {
    c.since = performance.now();
    c.timer = setTimeout(() => { c.left = 0; c.player.pauseVideo(); }, c.left);
  }
  // Пауза посреди отрывка: превью замирают вместе с контекстом, у плееров запоминается остаток
  function pause(on) {
    if (on) ctx.suspend(); else ctx.resume();
    if (!cur?.player || !cur.left || on === !!cur.held) return;
    cur.held = on;
    if (on) { clearTimeout(cur.timer); cur.left = Math.max(1, cur.left - (performance.now() - cur.since)); cur.player.pauseVideo(); }
    else { cur.player.playVideo(); runPlayer(cur); }
  }

  return {
    setVolume, open, stop, pause, slap, decode, ytPlayer, framePlayer, playBuffer, playYt,
    async load(round, a, box) {
      for (const [r, s] of slots) if (r < round - 1) { s.player?.destroy(); slots.delete(r); }
      if (a.type === 'yt' || a.type === 'sc') {
        try { slots.set(round, { player: await framePlayer(a.type, box, a.id, a.start, a.alt ? 7000 : 11000), start: a.start }); }
        catch (e) { if (!a.alt) throw e; slots.set(round, { buf: await decode(a.alt), start: 0 }); }
      }
      else slots.set(round, { buf: await decode(a.url), start: a.start });
    },
    play(round, clip) {
      const s = slots.get(round);
      if (!s) return;
      if (s.buf) playBuffer(s.buf, s.start, clip); else playYt(s.player, s.start, clip);
    },
    // На экране ответа песня продолжается с места, где оборвалась
    resume(round, clip, len) {
      const s = slots.get(round);
      if (!s) return;
      if (s.player) return playYt(s.player, s.start + clip, len);
      const left = s.buf.duration - s.start - clip;
      playBuffer(s.buf, left >= len ? s.start + clip : s.start, len);
    },
    time: (round) => slots.get(round)?.player?.getCurrentTime() ?? ctx.currentTime,
    // Слышно ли сейчас музыку: не на паузе и отрывок не кончился
    on: () => !!cur && (cur.player ? cur.left > 0 && !cur.held : ctx.state === 'running' && ctx.currentTime < cur.end),
    isYt: (round) => !!slots.get(round)?.player,
    clear() { stop(); for (const s of slots.values()) s.player?.destroy(); slots.clear(); },
  };
})();
