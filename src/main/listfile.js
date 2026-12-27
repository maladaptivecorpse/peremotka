'use strict';
// Список песен из файла: таблица CSV (Exportify, TuneMyMusic, Soundiiz) или текст «Артист - Название» по строке на песню
const { cleanTitle, featOf, joinArtists } = require('./match');

function parseCsv(text, sep) {
  const rows = [[]];
  let cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
    else if (c === '"' && !cell) q = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.map((r) => r.map((x) => x.trim()));
}

const TITLE = /^(track ?name|track ?title|track|title|song|song ?name|name|название( трека| песни)?|трек|песня)$/i;
const ARTIST = /^(artist|artists|artist ?names?|artist ?name\(s\)|track artists?|исполнител[ьи]|артисты?)$/i;
const TIME = /^(track )?duration ?\(ms\)$/i;

function decode(buf) {
  const b = Buffer.from(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le').slice(1);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1251').decode(b); }
}

function parseList(buf) {
  const text = decode(buf).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const head = text.split('\n', 1)[0], sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const cols = parseCsv(head, sep)[0], ti = cols.findIndex((c) => TITLE.test(c)), ai = cols.findIndex((c) => ARTIST.test(c)), di = cols.findIndex((c) => TIME.test(c));
  let rows;
  if (ti >= 0 && ai >= 0) rows = parseCsv(text, sep).slice(1).map((r) => [r[ai], r[ti], Math.round(+r[di] / 1000) || 0]);
  else rows = text.split('\n').map((l) => l.trim().replace(/^\d+[.)]\s+/, '').match(/^(.+?)\s+[-–—]\s+(.+)$/)).filter(Boolean).map((m) => [m[1], m[2], 0]);
  return rows.filter(([a, t]) => a && t).slice(0, 5000).map(([a, t, duration]) => ({
    // Exportify разделяет артистов точкой с запятой
    source: 'file', title: cleanTitle(t).slice(0, 120), artist: joinArtists(a.replace(/\s*;\s*/g, ', '), [featOf(t)]).slice(0, 200), cover: '', duration,
  })).filter((t) => t.title);
}
module.exports = { parseList };
