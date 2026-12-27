'use strict';
// npm run build → dist/Peremotka-<версия>.exe, один файл с игрой внутри
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { execFileSync } = require('child_process');
const { has, sign } = require('./sign'), inno = require('./inno');
(async () => {
  const { packager } = await import('@electron/packager');
  const root = path.join(__dirname, '..'), out = path.join(root, 'dist', process.argv[2] || ''); // node scripts/build.js [подпапка], если игра из dist сейчас запущена
  const { version, author } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), COPY = `© 2026 ${author}, GPL-3.0`;
  const [dir] = await packager({
    dir: root, out, overwrite: true, platform: 'win32', arch: 'x64', name: 'Peremotka', icon: path.join(root, 'assets', 'icon.ico'),
    asar: { unpackDir: '**/steamworks.js/dist/win64' },
    ignore: [/^\/[^\/]+\.(txt|png|mp4|md)$/, /^\/(dist|test|scripts|assets|shots|keys|video|tools|LICENSE|\.git[^\/]*)($|\/)/, /steamworks\.js\/dist\/(linux64|osx)/, /steam_api64\.lib$/],
    appCopyright: COPY, win32metadata: { CompanyName: author, FileDescription: 'Перемотка', ProductName: 'Перемотка' },
  });
  // Лишние языки Chromium
  const loc = path.join(dir, 'locales');
  for (const f of fs.readdirSync(loc)) if (!/^(ru|en-US|uk)\.pak$/.test(f)) fs.rmSync(path.join(loc, f));
  fs.copyFileSync(path.join(root, 'assets', 'КАК ИГРАТЬ.txt'), path.join(dir, 'КАК ИГРАТЬ.txt'));
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(dir, 'LICENSE-Peremotka.txt'));
  // Отпечаток содержимого: пересборка той же версии тоже установится
  const sum = crypto.createHash('sha256'), exe = path.join(out, `Peremotka-${version}.exe`);
  for (const f of fs.readdirSync(dir, { recursive: true }).sort()) if (fs.statSync(path.join(dir, f)).isFile()) sum.update(f).update(fs.readFileSync(path.join(dir, f)));
  const def = { Version: version, Author: author, Copy: COPY, Src: dir, Out: path.resolve(out), Stamp: version + ' ' + sum.digest('hex').slice(0, 16) };
  execFileSync(await inno(), ['/Qp', ...Object.entries(def).map(([k, v]) => `/D${k}=${v}`), path.join(__dirname, 'setup.iss')], { stdio: 'inherit' });
  // Ключ есть только у автора. Без него получится такая же игра, но установленные копии не примут её как обновление
  if (has()) sign(exe); else console.log('Без подписи обновлений: нет keys/update-private.pem');
  console.log(exe, Math.round(fs.statSync(exe).size / 1e6) + ' МБ');
})();
