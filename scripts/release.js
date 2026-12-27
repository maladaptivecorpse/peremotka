'use strict';
// node scripts/release.js <файл с описанием> → релиз на GitHub: установщик и latest.json, по которому игра узнаёт о новой версии
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'), v = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, repo = require('../src/main/channel.json').github;
const exe = path.join(root, 'dist', `Peremotka-${v}.exe`), json = path.join(root, 'dist', 'latest.json'), notes = path.resolve(process.argv[2]);
if (!fs.existsSync(exe)) throw new Error('Сначала собери игру: npm run build');
fs.writeFileSync(json, JSON.stringify({ tag_name: 'v' + v, body: fs.readFileSync(notes, 'utf8'), assets: [{ browser_download_url: `https://github.com/${repo}/releases/download/v${v}/Peremotka-${v}.exe` }] }));
execFileSync('gh', ['release', 'create', 'v' + v, exe, json, '-R', repo, '--title', 'Перемотка ' + v, '--notes-file', notes], { stdio: 'inherit' });
