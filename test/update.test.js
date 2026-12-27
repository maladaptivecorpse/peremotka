'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const U = require('../src/main/update');
const post = (n, text, doc = '') => `<div class="tgme_widget_message" data-post="MyChan/${n}">${doc && `<div class="tgme_widget_message_document_title accent_color" dir="auto">${doc}</div>`}<div class="tgme_widget_message_text js-message_text" dir="auto">${text}</div></div>`;
const link = (u) => `<a href="${u}" target="_blank">скачать</a>`;

test('версии сравниваются числами', () => {
  assert.deepEqual([U.newer('1.10.0', '1.9.9'), U.newer('1.2', '1.2.0'), U.newer('1.1.0', '1.2.0'), U.newer('2.0', '1.9')], [true, false, false, true]);
});
test('пост канала: версия, заметки, ссылка', () => {
  const gh = 'https://github.com/a/b/releases/download/v1.3.0/Peremotka-1.3.0.exe';
  const p = U.parsePosts(post(5, 'Перемотка 1.2.0<br/>старое ' + link('https://x.y/old.exe')) + post(7, `<b>Перемотка 1.3.0</b><br/>Мафия &amp; эффекты<br/>${link(gh)}`) + post(8, 'Всем привет 9.9.9'), 'mychan');
  assert.deepEqual([p.version, p.url, p.post], ['1.3.0', gh, 'https://t.me/mychan/7']);
  assert.match(p.notes, /Мафия & эффекты/); assert.ok(!p.notes.includes('1.3.0'));
  assert.equal(U.parsePosts(post(1, 'что нового', 'Peremotka-1.4.0.exe'), 'MyChan').version, '1.4.0', 'версия из имени файла');
  assert.equal(U.parsePosts(post(1, 'что нового', 'Peremotka-1.4.0.exe') + post(2, 'Перемотка 1.4.0 ' + link('https://disk.yandex.ru/d/abc')), 'MyChan').url, 'https://disk.yandex.ru/d/abc');
  assert.equal(U.parsePosts(post(1, 'Перемотка v1.5 ' + link('http://evil.com/a.exe') + link('https://t.me/x')), 'MyChan').url, '', 'только прямые https-ссылки');
  assert.equal(U.parsePosts(post(1, 'Перемотка 1.5'), 'other'), null, 'чужой канал');
});
test('релиз на GitHub: работает без поста и без Telegram', async () => {
  const base = 'https://github.com/me/game/releases/', rel = (v, x = {}) => ({ tag_name: 'v' + v, draft: false, prerelease: false, body: '## Новое\n- **Дуэль**\nhttps://x.y', assets: [{ browser_download_url: `${base}download/v${v}/Peremotka-${v}.exe` }], ...x });
  const p = U.parseRelease(rel('1.2.0'), 'me/game');
  assert.deepEqual([p.version, p.notes, p.post], ['1.2.0', 'Новое\n• Дуэль', base + 'tag/v1.2.0']);
  assert.equal(U.parseRelease(rel('1.2.0', { assets: [{ browser_download_url: 'https://github.com/evil/game/releases/download/v1/a.exe' }] }), 'me/game'), null);
  assert.equal(U.parseRelease(rel('1.2.0', { draft: true }), 'me/game'), null); assert.equal(U.parseRelease({ message: 'Not Found' }, 'me/game'), null);
  const run = (gh, tg) => U.create({ version: '1.1.0', channel: 'MyChan', github: 'me/game', fetch: async (u) => { const v = u.includes('github') ? gh : tg; if (!v) throw new Error('нет сети'); return u.includes('github') ? Response.json(rel(v)) : new Response(post(1, 'Перемотка ' + v)); } }).check();
  assert.deepEqual([(await run('1.2.0', null))?.auto, (await run(null, '1.2.0'))?.auto, (await run('1.2.0', '1.2.0'))?.auto, (await run('1.2.0', '1.3.0'))?.version, await run('1.1.0', '1.1.0'), await run(null, null)], [true, false, true, '1.3.0', null, null]);
});
test('latest.json из релиза: API не нужен, а без файла выручает', async () => {
  const rel = { tag_name: 'v1.5.0', body: '- Новое', assets: [{ browser_download_url: 'https://github.com/me/game/releases/download/v1.5.0/Peremotka-1.5.0.exe' }] };
  const run = async (file, api) => {
    const seen = [], x = await U.create({ version: '1.4.0', github: 'me/game', fetch: async (u) => { const k = u.includes('api.') ? 'api' : 'file'; seen.push(k); return (k === 'api' ? api : file)(); } }).check();
    return [x?.version, seen.join()];
  };
  const ok = () => Response.json(rel), no = () => new Response('', { status: 404 }), limit = () => new Response('{}', { status: 403 }), down = () => { throw new Error('нет сети'); };
  assert.deepEqual([await run(ok, limit), await run(no, ok), await run(down, ok), await run(() => new Response('<html>'), ok), await run(no, limit)], [['1.5.0', 'file'], ['1.5.0', 'file,api'], ['1.5.0', 'file,api'], ['1.5.0', 'file,api'], [undefined, 'file,api']]);
});
test('скачивание: подпись, подмена, Яндекс Диск', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-')), k = crypto.generateKeyPairSync('ed25519'), evil = crypto.generateKeyPairSync('ed25519');
  const pack = (body, key) => Buffer.concat([body, crypto.sign(null, crypto.createHash('sha512').update(body).digest(), key), Buffer.from('PRMTKSG1')]);
  const body = crypto.randomBytes(3e6), good = pack(body, k.privateKey), asked = [];
  let file = good;
  const fetch = async (u) => { asked.push(u); if (u.includes('/s/')) return new Response(post(1, 'Перемотка 2.0.0 ' + link('https://disk.yandex.ru/d/abc'))); if (u.includes('cloud-api')) return Response.json({ href: 'https://dl/x' }); return new Response(file, { headers: { 'content-length': String(file.length) } }); };
  const u = U.create({ version: '1.1.0', channel: 'MyChan', fetch, dir: path.join(dir, 'd'), pem: k.publicKey.export({ type: 'spki', format: 'pem' }) });
  assert.deepEqual(await u.check(), { version: '2.0.0', notes: '', auto: true, site: false });
  const seen = [], out = await u.download((p) => seen.push(p));
  assert.deepEqual(fs.readFileSync(out), good); assert.equal(seen.at(-1), 100); assert.ok(asked.includes('https://dl/x'));
  const broken = Buffer.from(good); broken[1000] ^= 1;
  for (file of [broken, pack(body, evil.privateKey), body, Buffer.from('<html>'), good.subarray(0, 2e6)]) { await assert.rejects(u.download(() => {}), /повреждён/); assert.deepEqual(fs.readdirSync(path.join(dir, 'd')), []); }
  assert.equal(await U.create({ version: '2.0.0', channel: 'MyChan', fetch }).check(), null, 'та же версия не предлагается');
  assert.equal(await U.create({ version: '1.0.0', channel: '', fetch }).check(), null, 'канал не указан');
  fs.rmSync(dir, { recursive: true });
});
