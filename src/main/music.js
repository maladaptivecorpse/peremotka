'use strict';
// Поиск, импорт из Spotify, YouTube, Яндекс Музыки, SoundCloud и получение аудио.
const { norm, featOf, joinArtists, cleanTitle, parseVideoTitle, sameSong, isAlt } = require('./match');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class UserError extends Error {}

async function get(url, opts = {}) {
  let res;
  try {
    res = await fetch(url, { ...opts, headers: { 'user-agent': UA, 'accept-language': 'en', ...opts.headers }, signal: AbortSignal.timeout(opts.timeout || 12000) });
  } catch { throw new UserError('Нет ответа от ' + new URL(url).hostname + '. Проверь интернет.'); }
  return res;
}

// --- Deezer: лимит 50 запросов за 5 секунд ---
let stamps = [];
async function slot() {
  for (;;) {
    const now = Date.now();
    stamps = stamps.filter((t) => now - t < 5000);
    if (stamps.length < 42) { stamps.push(now); return; }
    await sleep(5050 - (now - stamps[0]));
  }
}
async function deezer(path) {
  for (let i = 0; i < 5; i++) {
    await slot();
    const j = await (await get('https://api.deezer.com/' + path)).json().catch(() => ({}));
    if (j.error?.code === 4) { await sleep(1200 + i * 800); continue; }
    if (j.error) return { data: [] };
    return j;
  }
  throw new UserError('Deezer перегружен запросами. Подожди несколько секунд и попробуй снова.');
}

const fromDeezer = (t) => ({
  key: 'dz' + t.id, source: 'deezer', deezerId: t.id, title: cleanTitle(t.title_short || t.title), fullTitle: t.title,
  artist: t.artist?.name || '', artistId: t.artist?.id, cover: t.album?.cover_medium || '', duration: t.duration || 0, rank: t.rank || 0, hasPreview: !!t.preview,
  feat: joinArtists('', [featOf(t.title), ...(t.contributors || []).filter((c) => c.id !== t.artist?.id).map((c) => c.name)]),
});

const upscale = (u) => (u || '').replace(/\/\d+x\d+bb/, '/300x300bb');
const fromItunes = (t) => ({
  key: 'it' + t.trackId, source: 'itunes', preview: t.previewUrl, title: cleanTitle(t.trackName), fullTitle: t.trackName,
  artist: t.artistName, feat: featOf(t.trackName), cover: upscale(t.artworkUrl100), duration: Math.round((t.trackTimeMillis || 0) / 1000), hasPreview: !!t.previewUrl,
  year: Number((t.releaseDate || '').slice(0, 4)) || 0,
});

async function itunes(params) {
  const r = await get('https://itunes.apple.com/search?' + new URLSearchParams({ media: 'music', entity: 'song', ...params }));
  if (!r.ok) return null; // 403/429: лимит
  return ((await r.json().catch(() => ({}))).results || []).filter((t) => t.kind === 'song');
}

async function search(q) {
  q = String(q).trim().slice(0, 120);
  if (!q) return [];
  const dz = (await deezer('search?limit=25&q=' + encodeURIComponent(q)).catch(() => ({ data: [] }))).data || [];
  let list = dz.map(fromDeezer).filter((t) => t.hasPreview);
  if (list.length < 5) list = list.concat(((await itunes({ term: q, limit: 15 }).catch(() => [])) || []).map(fromItunes).filter((t) => t.hasPreview));
  const seen = new Set();
  return list.filter((t) => { const k = norm(t.title + ' ' + t.artist); return !seen.has(k) && seen.add(k); });
}

// Находит тот же трек в каталоге с превью
async function findPreview(track) {
  const q = `${track.artist} ${track.title}`.trim();
  const choose = (list) => {
    const ok = list.filter((t) => t.hasPreview && sameSong(track, t));
    const plain = isAlt(track.title) ? ok : ok.filter((t) => !isAlt(t.fullTitle));
    return plain[0] || ok[0];
  };
  const dz = await deezer('search?limit=15&q=' + encodeURIComponent(q)).catch(() => ({ data: [] }));
  const hit = choose((dz.data || []).map(fromDeezer));
  if (hit) return hit;
  return choose(((await itunes({ term: q, limit: 15 }).catch(() => [])) || []).map(fromItunes)) || null;
}

// --- Импорт по ссылке ---
function parseLink(s) {
  s = String(s || '').trim();
  let m = s.match(/spotify(?:\.com)?[/:](?:intl-[a-z]+\/)?(?:embed\/)?(track|playlist|album|artist)[/:]([A-Za-z0-9]{10,40})/);
  if (m) return { service: 'spotify', kind: m[1], id: m[2] };
  let u;
  try { u = new URL(/^https?:/.test(s) ? s : 'https://' + s); } catch { return null; }
  const h = u.hostname.replace(/^(www|m|music)\./, '');
  if (h === 'on.soundcloud.com') return { service: 'short', url: 'https://on.soundcloud.com' + u.pathname };
  if (h === 'soundcloud.com') {
    const p = u.pathname.split('/').filter(Boolean);
    if (!p.length || p.some((x) => !/^[\w-]+$/.test(x)) || /^(discover|you|search|stream|upload|charts|pages|settings)$/.test(p[0])) return null;
    const own = !p[1] || /^(tracks|popular-tracks|likes)$/.test(p[1]);
    if (p[1] === 'sets' && !p[2]) return null;
    return own ? { service: 'soundcloud', kind: p[1] === 'likes' ? 'likes' : 'user', id: p[0] }
      : { service: 'soundcloud', kind: p[1] === 'sets' ? 'playlist' : 'track', id: p.slice(0, p[1] === 'sets' ? 3 : 2).join('/') };
  }
  if (/^(next\.)?(music\.)?yandex\.(ru|com|by|kz|uz|ua|com\.tr|com\.ge)$/.test(h)) {
    const p = u.pathname;
    if ((m = p.match(/\/track\/(\d+)/))) return { service: 'yandex', kind: 'track', id: m[1] };
    if ((m = p.match(/^\/album\/(\d+)/))) return { service: 'yandex', kind: 'album', id: m[1] };
    if ((m = p.match(/^\/artist\/(\d+)/))) return { service: 'yandex', kind: 'artist', id: m[1] };
    if ((m = p.match(/^\/users\/([^/]+)\/playlists\/(\d+)/))) { try { return { service: 'yandex', kind: 'playlist', id: `users/${encodeURIComponent(decodeURIComponent(m[1]))}/playlists/${m[2]}` }; } catch { return null; } }
    if ((m = p.match(/^\/playlists?\/([\w.-]{8,60})/))) return { service: 'yandex', kind: 'playlist', id: 'playlist/' + m[1] };
    return null;
  }
  if (h === 'spotify.link') return { service: 'short', url: 'https://spotify.link' + u.pathname };
  if (h !== 'youtube.com' && h !== 'youtu.be') return null;
  const id = h === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/) || [])[1];
  const list = u.searchParams.get('list');
  if (list && /^[\w-]{10,60}$/.test(list) && !(id && /^RD/.test(list))) return { service: 'youtube', kind: 'playlist', id: list };
  if (id && /^[\w-]{11}$/.test(id)) return { service: 'youtube', kind: 'track', id };
  return null;
}

async function spotify(kind, id) {
  let e;
  // Spotify через раз отдаёт страницу без списка песен, поэтому спрашиваем ещё
  for (let i = 0; i < 6 && !(e && (kind === 'track' || e.trackList?.length)); i++) {
    if (i) await sleep(250 * i);
    const m = (await (await get(`https://open.spotify.com/embed/${kind}/${id}`)).text()).match(/__NEXT_DATA__"[^>]*>(.*?)<\/script>/s);
    try { e = JSON.parse(m[1]).props.pageProps.state.data.entity || e; } catch { /* ниже */ }
  }
  if (!e) throw new UserError('Spotify не отдал этот плейлист. Он должен быть публичным.');
  const img = (x) => x?.coverArt?.sources?.at(-1)?.url || x?.visualIdentity?.image?.[0]?.url || '';
  const mk = (t, artist, uri, cover) => ({
    key: 'sp' + uri.split(':').pop(), source: 'spotify', title: cleanTitle(t.title || t.name), artist: joinArtists(artist, [featOf(t.title || t.name)]), cover,
    duration: Math.round((t.duration || 0) / 1000), preview: t.audioPreview?.url || '',
  });
  if (kind === 'track') return { name: e.title, tracks: [mk(e, (e.artists || []).map((a) => a.name).join(', '), e.uri, img(e))] };
  const tracks = (e.trackList || []).filter((t) => t.entityType !== 'episode' && t.uri)
    .map((t) => mk(t, String(t.subtitle || '').replace(/\u00a0/g, ' '), t.uri, kind === 'album' ? img(e) : ''));
  return { name: e.title || e.name || 'Spotify', tracks };
}

const ytTrack = (id, rawTitle, channel, duration = 0) => ({
  key: 'yt' + id, source: 'youtube', ytId: id, ...parseVideoTitle(rawTitle, channel), cover: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, duration,
});

function walk(o, key, out = []) {
  if (o && typeof o === 'object') for (const k in o) { if (k === key) out.push(o[k]); walk(o[k], key, out); }
  return out;
}
const secs = (s) => (/^\d+(:\d+)+$/.test(s || '') ? s.split(':').reduce((a, x) => a * 60 + +x, 0) : 0);

function ytItems(json) {
  const a = walk(json, 'lockupViewModel').filter((l) => /VIDEO/.test(l.contentType)).map((l) => {
    const md = l.metadata?.lockupMetadataViewModel;
    const ch = md?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content;
    const len = walk(l.contentImage, 'thumbnailBadgeViewModel').map((b) => secs(b.text)).find(Boolean);
    return ytTrack(l.contentId, md?.title?.content, ch, len || 0);
  });
  const b = walk(json, 'playlistVideoRenderer').filter((v) => v.isPlayable !== false).map((v) =>
    ytTrack(v.videoId, v.title?.runs?.[0]?.text, v.shortBylineText?.runs?.[0]?.text, +v.lengthSeconds || 0));
  return a.concat(b).filter((t) => t.title && !/^\[?(private|deleted) video\]?$/i.test(t.title));
}

async function youtubePlaylist(id) {
  const html = await (await get('https://www.youtube.com/playlist?list=' + id, { headers: { cookie: 'SOCS=CAI' } })).text();
  const m = html.match(/ytInitialData\s*=\s*(\{.*?\});<\/script>/s);
  let data;
  try { data = JSON.parse(m[1]); } catch { throw new UserError('YouTube не отдал плейлист.'); }
  const name = data.metadata?.playlistMetadataRenderer?.title || 'YouTube';
  const all = new Map(ytItems(data).map((t) => [t.key, t]));
  const version = (html.match(/INNERTUBE_CONTEXT_CLIENT_VERSION":"([^"]+)/) || [])[1];
  const tokens = (j) => walk(j, 'continuationCommand').flatMap((c) => walk(c, 'token').concat(c.token || []));
  let queue = [...new Set(tokens(data))];
  for (let i = 0; i < 6 && queue.length && version && all.size < 500; i++) {
    const r = await get('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: version, hl: 'en' } }, continuation: queue.shift() }),
    }).catch(() => null);
    const j = r?.ok && await r.json().catch(() => null);
    // Второй токен на странице ведёт к рекомендациям, а не к продолжению.
    if (!j || !walk(j, 'appendContinuationItemsAction').length) break;
    ytItems(j).forEach((t) => all.set(t.key, t));
    queue = [...new Set(tokens(j))];
  }
  if (!all.size) throw new UserError('Плейлист пустой или закрытый. Нужен доступ «по ссылке» или «для всех».');
  return { name, tracks: [...all.values()] };
}

async function youtubeVideo(id) {
  const r = await get('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id));
  if (!r.ok) throw new UserError('Это видео недоступно: удалено, закрыто или запрещено к встраиванию.');
  const j = await r.json();
  return { name: j.title, tracks: [ytTrack(id, j.title, j.author_name)] };
}

// Полные версии песни на YouTube, лучшие первыми. Каталоги отдают только 30 секунд, а момент хочется выбирать из всей песни
function rankFull(track, list) {
  const alt = isAlt(track.title) || REWORK.test(track.title), bad = /karaoke|караоке|cover|кавер|instrumental|минус|reaction|sped ?up|slowed|nightcore|8d|1 ?hour|tutorial|lesson|live|концерт/i;
  return list.filter((v) => v.duration > 40 && v.duration < 1200 && sameSong(track, v) && (alt || !(isAlt(v.raw) || REWORK.test(v.raw) || bad.test(v.raw.replace(track.title, '')))))
    .map((v, i) => ({ v, off: track.duration ? Math.abs(v.duration - track.duration) : 0, i }))
    .filter((x) => x.off <= 90)
    .sort((a, b) => (a.off > 4) - (b.off > 4) || (a.off > 4 ? a.off - b.off : a.i - b.i)).slice(0, 6).map((x) => ({ ytId: x.v.ytId, duration: x.v.duration }));
}
async function findFull(t) {
  const q = `${String(t.artist || '').slice(0, 100)} ${String(t.title || '').slice(0, 100)}`.trim();
  let list = [];
  // Иногда YouTube отдаёт страницу без результатов, тогда спрашиваем ещё раз
  for (let i = 0; i < 3 && !list.length; i++) {
    if (i) await sleep(300);
    const html = await (await get('https://www.youtube.com/results?' + new URLSearchParams({ search_query: q }), { headers: { cookie: 'SOCS=CAI' } })).text();
    let data = null;
    try { data = JSON.parse(html.match(/ytInitialData\s*=\s*(\{.*?\});<\/script>/s)[1]); } catch { continue; }
    list = walk(data, 'videoRenderer').filter((v) => v.videoId && v.lengthText).map((v) => { const raw = (v.title?.runs || []).map((r) => r.text).join(''); return { ...ytTrack(v.videoId, raw, v.ownerText?.runs?.[0]?.text, secs(v.lengthText.simpleText)), raw }; });
  }
  return rankFull(t, [...new Map(list.map((v) => [v.ytId, v])).values()]);
}

// --- Яндекс Музыка: открытые плейлисты, альбомы и артисты читаются без входа ---
async function yandexApi(path, opts) {
  const ask = () => get('https://api.music.yandex.net/' + path, { ...opts, headers: { 'accept-language': 'ru', ...opts?.headers } });
  let r = await ask();
  // Яндекс иногда просит подождать даже после одного запроса, через секунду уже отвечает
  for (let i = 1; i < 4 && r.status === 429; i++) { await sleep(700 * i); r = await ask(); }
  const j = await r.json().catch(() => null);
  if (r.status === 451) throw new UserError('Яндекс Музыка недоступна в твоей стране.');
  if (r.status === 429) throw new UserError('Яндекс Музыка просит подождать. Попробуй через минуту.');
  if (!r.ok || !j?.result) throw new UserError('Яндекс Музыка не отдала эту ссылку. Плейлист должен быть открыт для всех.');
  return j.result;
}
const yaCover = (u) => (u ? 'https://' + u.replace('%%', '300x300') : '');
const yaTrack = (t) => ({
  key: 'ya' + t.id, source: 'yandex', title: cleanTitle(t.title), cover: yaCover(t.coverUri || t.albums?.[0]?.coverUri), duration: Math.round((t.durationMs || 0) / 1000),
  artist: joinArtists((t.artists || []).filter((a) => !a.composer).map((a) => a.name).join(', ') || (t.artists || []).map((a) => a.name).join(', '), [featOf(t.title)]),
});
async function yandex(kind, id) {
  let name = 'Яндекс Музыка', list = [];
  if (kind === 'track') list = await yandexApi('tracks/' + id);
  else if (kind === 'album') { const a = await yandexApi(`albums/${id}/with-tracks`); name = a.title; list = (a.volumes || []).flat(); }
  else if (kind === 'artist') {
    const [a, b] = await Promise.all([yandexApi(`artists/${id}/tracks?page-size=100`), yandexApi(`artists/${id}/brief-info`).catch(() => null)]);
    name = b?.artist?.name || name; list = a.tracks || [];
  } else {
    const p = await yandexApi(id);
    name = p.title || name;
    const rows = (p.tracks || []).slice(0, 3000);
    // В больших плейлистах вместо песен приходят только номера
    const lost = rows.filter((r) => !r.track).map((r) => r.id), full = new Map();
    for (let i = 0; i < lost.length; i += 200) {
      const got = await yandexApi('tracks', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ 'track-ids': lost.slice(i, i + 200).join() }).toString() });
      for (const t of got) full.set(String(t.id), t);
    }
    list = rows.map((r) => r.track || full.get(String(r.id)));
  }
  const tracks = list.filter((t) => t?.title && t.artists?.length && !/podcast|audiobook|fairy/i.test(t.type || '')).map(yaTrack);
  return { name: kind === 'track' && tracks[0] ? tracks[0].title : name, tracks };
}

// --- SoundCloud: страница сайта сама содержит данные и временный ключ для чтения открытых треков ---
const REWORK = /remix|mash-?up|bootleg|\bflip\b|\bedit\b|\bvip\b|ремикс|мэшап/i;
const scTrack = (t) => {
  const p = parseVideoTitle(t.title, t.publisher_metadata?.artist || t.user?.username);
  return { key: 'sc' + t.id, source: 'soundcloud', scId: t.id, ...p, cover: (t.artwork_url || t.user?.avatar_url || '').replace(/-large\.(\w+)$/, '-t300x300.$1'), duration: Math.round((t.duration || 0) / 1000), own: isAlt(t.title) || REWORK.test(t.title) };
};
async function soundcloud(kind, id) {
  const r = await get('https://soundcloud.com/' + id);
  if (r.status === 404) throw new UserError('На SoundCloud нет такой страницы, или она закрыта.');
  const m = (await r.text()).match(/__sc_hydration = (\[.*?\]);<\/script>/s);
  let data;
  try { data = JSON.parse(m[1]); } catch { throw new UserError('SoundCloud не отдал эту страницу. Попробуй ещё раз.'); }
  const part = (k) => data.find((x) => x.hydratable === k)?.data;
  const key = part('apiClient')?.id;
  const call = async (path) => {
    const a = await get(`https://api-v2.soundcloud.com/${path}${path.includes('?') ? '&' : '?'}client_id=${key}`);
    if (!a.ok) throw new UserError('SoundCloud не отдал треки. Попробуй ещё раз.');
    return a.json();
  };
  let name, list;
  if (kind === 'track') { const s = part('sound'); name = s?.title; list = [s]; }
  else if (kind === 'playlist') {
    const p = part('playlist'); name = p?.title;
    const rows = (p?.tracks || []).slice(0, 500), full = new Map(rows.filter((t) => t.title).map((t) => [t.id, t]));
    const lost = rows.filter((t) => !t.title).map((t) => t.id);
    for (let i = 0; i < lost.length; i += 50) for (const t of await call('tracks?ids=' + lost.slice(i, i + 50).join())) full.set(t.id, t);
    list = rows.map((t) => full.get(t.id));
  } else {
    const u = part('user');
    if (!u?.id) throw new UserError('На SoundCloud нет такого пользователя.');
    name = u.username + (kind === 'likes' ? ': лайки' : '');
    const j = await call(`users/${u.id}/${kind === 'likes' ? 'likes' : 'tracks'}?limit=200`);
    list = (j.collection || []).map((x) => (kind === 'likes' ? x.track : x));
  }
  const tracks = (list || []).filter((t) => t?.id && t.title && t.policy !== 'BLOCK' && t.embeddable_by !== 'none' && t.sharing !== 'private').map(scTrack);
  if (!tracks.length) throw new UserError('Здесь нет треков, которые SoundCloud разрешает включать в других программах.');
  return { name: name || 'SoundCloud', tracks };
}

async function importLink(link) {
  let p = parseLink(link);
  if (p?.service === 'short') {
    const r = await get(p.url);
    p = parseLink(r.url) || parseLink(((await r.text()).match(/https:\/\/open\.spotify\.com\/[^"'\\ ]+/) || [])[0]);
  }
  if (!p || p.service === 'short') throw new UserError('Не похоже на ссылку Spotify, YouTube, Яндекс Музыки или SoundCloud.');
  const r = p.service === 'spotify' ? await spotify(p.kind, p.id)
    : p.service === 'yandex' ? await yandex(p.kind, p.id) : p.service === 'soundcloud' ? await soundcloud(p.kind, p.id)
    : p.kind === 'playlist' ? await youtubePlaylist(p.id) : await youtubeVideo(p.id);
  if (!r.tracks.length) throw new UserError('В этой ссылке нет треков.');
  return { ...r, service: p.service, single: p.kind === 'track' };
}

// Определяет, чем трек можно проиграть. Вызывается, когда игрок открывает трек перед загадыванием.
async function prepare(track) {
  const t = { ...track };
  if (t.source === 'deezer' || t.source === 'itunes') return { ...t, artist: joinArtists(t.artist, [t.feat]), feat: '', audio: 'preview' };
  // Ремиксы с SoundCloud играем оттуда же: в каталоге нашёлся бы оригинал
  if (t.scId && t.own) return { ...t, audio: 'sc' };
  const hit = await findPreview(t);
  if (hit) {
    if (hit.deezerId) t.deezerId = hit.deezerId; else t.preview = t.preview || hit.preview;
    const video = t.source === 'youtube' || t.source === 'soundcloud';
    if (!t.cover || video) t.cover = hit.cover || t.cover;
    if (video) { t.title = hit.title; t.artist = joinArtists(hit.artist, [hit.feat, t.artist]); }
  }
  if (t.deezerId || t.preview) t.audio = 'preview';
  else if (t.ytId) t.audio = 'yt';
  else if (t.scId) t.audio = 'sc';
  else throw new UserError('Для этого трека не нашлось аудио. Попробуй добавить его ссылкой с YouTube.');
  return t;
}

// Конкретный источник звука на момент раунда (ссылки Deezer живут ~15 минут)
async function resolveAudio(t) {
  if ((t.audio === 'yt' && t.ytId) || (t.audio === 'sc' && t.scId)) {
    // alt услышит тот, у кого плеер не открылся: пусть другой момент, но не тишина
    const d = t.deezerId ? await deezer('track/' + t.deezerId).catch(() => null) : null, alt = d?.preview || t.preview;
    return { type: t.audio, id: t.audio === 'yt' ? t.ytId : t.scId, start: t.start || 0, ...(alt && { alt }), ...(d?.contributors && { artists: d.contributors.map((c) => c.name) }) };
  }
  if (t.deezerId) {
    const d = await deezer('track/' + t.deezerId).catch(() => null);
    if (d?.preview) return { type: 'url', url: d.preview, start: t.start || 0, artists: (d.contributors || []).map((c) => c.name) };
  }
  if (t.preview) return { type: 'url', url: t.preview, start: t.start || 0 };
  const hit = await findPreview(t).catch(() => null);
  if (hit) return resolveAudio({ deezerId: hit.deezerId, preview: hit.preview, start: t.start });
  if (t.ytId) return { type: 'yt', id: t.ytId, start: 30 };
  if (t.scId) return { type: 'sc', id: t.scId, start: 0 };
  return null;
}

// Источники для общей очереди музыки, лучшие первыми: целая песня с YouTube или SoundCloud, в запасе 30 секунд из каталога
async function forQueue(t) {
  const own = t.ytId ? { type: 'yt', id: t.ytId, len: t.duration || 0 } : t.scId ? { type: 'sc', id: t.scId, len: t.duration || 0 } : null;
  const [full, short] = await Promise.all([own ? [] : findFull(t).catch(() => []), t.deezerId || t.preview ? resolveAudio({ deezerId: t.deezerId, preview: t.preview }).catch(() => null) : null]);
  const alt = short?.type === 'url' ? short.url : '';
  const list = [own, ...full.slice(0, 4).map((v) => ({ type: 'yt', id: v.ytId, len: v.duration }))].filter(Boolean).map((x) => ({ ...x, start: 0, ...(alt && { alt }) }));
  return alt ? [...list, { type: 'url', url: alt, start: 0, len: 30 }] : list;
}

// Ссылки на аудио приходят от других игроков, поэтому качаем только с известных хостов.
const AUDIO_HOSTS = /(^|\.)(dzcdn\.net|scdn\.co|itunes\.apple\.com|mzstatic\.com)$/;
const safeAudio = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && AUDIO_HOSTS.test(u.hostname); } catch { return false; } };
async function download(url) {
  if (!safeAudio(url)) throw new UserError('Неизвестный источник аудио.');
  const r = await get(url, { redirect: 'error' });
  if (!r.ok) throw new UserError('Аудио недоступно (' + r.status + ').');
  const buf = await r.arrayBuffer();
  if (buf.byteLength > 8e6) throw new UserError('Слишком большой файл.');
  return buf;
}

module.exports = { UserError, search, importLink, parseLink, prepare, findFull, rankFull, resolveAudio, forQueue, download, safeAudio, deezer, itunes, fromDeezer, findPreview };
