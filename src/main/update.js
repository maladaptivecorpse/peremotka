'use strict';
// Обновления. Новую версию игра ищет в релизах на GitHub и в постах открытого Telegram-канала, берёт самую новую.
// Файлы Telegram отдаёт только после входа, поэтому из поста годится лишь прямая ссылка. Нет ссылки: открываем пост.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { UserError } = require('./music');
const MAGIC = 'PRMTKSG1', TAIL = 72, MAX = 600e6;

const nums = (v) => String(v).split('.').map(Number);
const newer = (a, b) => { const x = nums(a), y = nums(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const plain = (s) => s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const isFile = (u) => { try { const x = new URL(u); return (x.protocol === 'https:' || x.hostname === '127.0.0.1') && (/\.exe$/i.test(x.pathname) || isDisk(x)); } catch { return false; } };
const isDisk = (x) => /^(disk\.yandex\.[a-z.]+|yadi\.sk|disk\.360\.yandex\.[a-z.]+)$/.test(x.hostname) && /^\/(d|i)\//.test(x.pathname);

// Самая новая версия среди постов на странице канала. Версию берём из имени файла Peremotka-1.2.0.exe или слов «Перемотка 1.2.0»
function parsePosts(html, channel) {
  let best = null;
  for (const part of html.split(/data-post="/).slice(1)) {
    const post = part.match(/^([\w]+)\/(\d+)"/);
    if (!post || post[1].toLowerCase() !== channel.toLowerCase()) continue;
    const raw = part.match(/<div class="tgme_widget_message_text js-message_text"[^>]*>([\s\S]*?)<\/div>/)?.[1] || '', text = plain(raw).trim();
    const docs = [...part.matchAll(/tgme_widget_message_document_title[^>]*>([^<]*)</g)].map((m) => plain(m[1])).join('\n');
    const v = (docs + '\n' + text).match(/(?:peremotka|перемотка)[\s_\-:]*(?:v|версия)?[\s.]*(\d+\.\d+(?:\.\d+)?)/i)?.[1];
    if (!v || (best && !newer(v, best.version) && best.version !== v)) continue;
    const url = [...raw.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => plain(m[1])).find(isFile) || '';
    // Файл и текст могли выложить двумя постами одной версии: ссылка важнее
    if (best?.version === v && (!url || best.url)) continue;
    best = { version: v, url, post: `https://t.me/${channel}/${post[2]}`, notes: text.split('\n').filter((l, i) => l.trim() && !/https?:\/\//.test(l) && !(i === 0 && l.includes(v))).join('\n').slice(0, 600) };
  }
  return best;
}

function parseRelease(j, repo) {
  const v = String(j?.tag_name || '').match(/^v?(\d+\.\d+(?:\.\d+)?)$/)?.[1], base = `https://github.com/${repo}/releases/`;
  const url = (j?.assets || []).map((a) => String(a?.browser_download_url)).find((u) => u.startsWith(base + 'download/') && /\.exe$/i.test(u));
  if (!v || !url || j.draft || j.prerelease) return null;
  return { version: v, url, post: base + 'tag/' + encodeURIComponent(j.tag_name), site: true, notes: String(j.body || '').replace(/^#+\s*/gm, '').replace(/^[-*]\s+/gm, '• ').replace(/\*\*/g, '').split('\n').filter((l) => l.trim() && !/https?:\/\//.test(l) && !/SmartScreen|синее окно/i.test(l)).join('\n').slice(0, 600) };
}

function verify(file, pem) {
  const size = fs.statSync(file).size, fd = fs.openSync(file, 'r');
  try {
    if (size <= TAIL) return false;
    const tail = Buffer.alloc(TAIL); fs.readSync(fd, tail, 0, TAIL, size - TAIL);
    if (tail.toString('latin1', 64) !== MAGIC) return false;
    const h = crypto.createHash('sha512'), buf = Buffer.alloc(1 << 20);
    for (let at = 0; at < size - TAIL;) { const n = fs.readSync(fd, buf, 0, Math.min(buf.length, size - TAIL - at), at); if (!n) return false; h.update(buf.subarray(0, n)); at += n; }
    return crypto.verify(null, h.digest(), pem, tail.subarray(0, 64));
  } finally { fs.closeSync(fd); }
}

function create({ version, channel, github, fetch, dir, pem, page }) {
  let found = null, busy = false;
  const from = page || (channel ? `https://t.me/s/${channel}` : '');
  async function check() {
    const ask = async (url, read) => { const r = await fetch(url, { signal: AbortSignal.timeout(15000) }); return r.ok ? read(r) : null; };
    // Один источник может быть недоступен, хватит и второго. При равных версиях GitHub первый: там всегда есть файл
    const all = await Promise.all([
      // latest.json лежит в самом релизе и отдаётся без лимита. У API всего 60 запросов в час с адреса, он запасной
      github && ask(`https://github.com/${github}/releases/latest/download/latest.json`, async (r) => parseRelease(await r.json(), github)).catch(() => null)
        .then((x) => x || ask(`https://api.github.com/repos/${github}/releases/latest`, async (r) => parseRelease(await r.json(), github))),
      from && ask(from, async (r) => parsePosts(await r.text(), channel)),
    ].map((p) => Promise.resolve(p).catch(() => null)));
    const x = all.filter(Boolean).reduce((a, b) => (!a || newer(b.version, a.version) ? b : a), null);
    found = x && newer(x.version, version) ? x : null;
    return found && { version: found.version, notes: found.notes, auto: !!found.url, site: !!found.site };
  }
  async function direct(url) {
    if (!isDisk(new URL(url))) return url;
    const r = await fetch('https://cloud-api.yandex.net/v1/disk/public/resources/download?public_key=' + encodeURIComponent(url), { signal: AbortSignal.timeout(15000) });
    const href = r.ok && (await r.json()).href;
    if (!href) throw new UserError('Файл обновления не нашёлся. Нажми «Открыть страницу» и скачай файл вручную.');
    return href;
  }
  // Возвращает путь к проверенному файлу
  async function download(progress) {
    if (!found?.url || busy) throw new UserError('Обновление уже скачивается.');
    busy = true;
    const file = path.join(dir, `Peremotka-${found.version}.exe`), part = file + '.part';
    let out;
    try {
      fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
      const r = await fetch(await direct(found.url));
      if (!r.ok || !r.body) throw new UserError('Обновление не скачалось. Попробуй позже или скачай файл вручную.');
      const total = +r.headers.get('content-length') || 0, rd = r.body.getReader();
      let got = 0, last = -1;
      out = fs.openSync(part, 'w');
      for (;;) {
        let t; const step = await Promise.race([rd.read(), new Promise((_, no) => { t = setTimeout(() => no(new UserError('Скачивание остановилось. Проверь интернет и попробуй ещё раз.')), 45000); })]).finally(() => clearTimeout(t));
        if (step.done) break;
        got += step.value.length;
        if (got > MAX) throw new UserError('Файл обновления слишком большой.');
        fs.writeSync(out, step.value);
        const p = total ? Math.floor(got / total * 100) : 0;
        if (p !== last) progress(last = p);
      }
      fs.closeSync(out); out = null;
      if (!verify(part, pem)) throw new UserError('Файл обновления повреждён или подменён, поэтому игра его не запустит. Нажми «Открыть страницу» и скачай файл вручную.');
      fs.renameSync(part, file);
      return file;
    } catch (e) {
      if (out) fs.closeSync(out);
      fs.rmSync(part, { force: true });
      throw e instanceof UserError ? e : new UserError('Обновление не скачалось. Проверь интернет и попробуй ещё раз.');
    } finally { busy = false; }
  }
  return { check, download, post: () => found?.post || '' };
}
module.exports = { create, parsePosts, parseRelease, newer, verify };
