'use strict';
// node scripts/fetch.js → забирает установщик, собранный на GitHub из метки v<версия>, и подписывает его ключом обновлений
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), { sign } = require('./sign');
const root = path.join(__dirname, '..'), v = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, repo = require('../src/main/channel.json').github;
const gh = (...a) => execFileSync('gh', [...a, '-R', repo], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const dir = path.join(root, 'dist', 'github'), name = `Peremotka-${v}.exe`, exe = path.join(root, 'dist', name);
const run = gh('run', 'list', '-w', 'build.yml', '-b', 'v' + v, '-s', 'success', '-L', '1', '--json', 'databaseId', '-q', '.[0].databaseId');
if (!run) throw new Error(`На GitHub нет готовой сборки v${v}`);
fs.rmSync(dir, { recursive: true, force: true });
gh('run', 'download', run, '-n', 'installer', '-D', dir);
gh('attestation', 'verify', path.join(dir, name));
fs.copyFileSync(path.join(dir, name), exe); sign(exe);
execFileSync(process.execPath, [path.join(__dirname, 'proof.js'), path.join(dir, name), exe], { stdio: 'inherit' });
