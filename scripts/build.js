'use strict';
// npm run build → dist/Peremotka-<версия>.exe, один файл с игрой внутри
const path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto'), { execFileSync } = require('child_process');
const { has, sign } = require('./sign');
(async () => {
  const { packager } = await import('@electron/packager');
  const root = path.join(__dirname, '..'), out = path.join(root, 'dist', process.argv[2] || ''); // node scripts/build.js [подпапка], если игра из dist сейчас запущена
  const { version, author } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), COPY = `© 2026 ${author}, GPL-3.0`;
  const [dir] = await packager({
    dir: root, out, overwrite: true, platform: 'win32', arch: 'x64', name: 'Peremotka', icon: path.join(root, 'assets', 'icon.ico'),
    asar: { unpackDir: '**/steamworks.js/dist/win64' },
    ignore: [/^\/[^\/]+\.(txt|png|mp4|md)$/, /^\/(dist|test|scripts|assets|shots|keys|video|LICENSE|\.git[^\/]*)($|\/)/, /steamworks\.js\/dist\/(linux64|osx)/, /steam_api64\.lib$/],
    appCopyright: COPY, win32metadata: { CompanyName: author, FileDescription: 'Перемотка', ProductName: 'Перемотка' },
  });
  // Лишние языки Chromium
  const loc = path.join(dir, 'locales');
  for (const f of fs.readdirSync(loc)) if (!/^(ru|en-US|uk)\.pak$/.test(f)) fs.rmSync(path.join(loc, f));
  fs.copyFileSync(path.join(root, 'assets', 'КАК ИГРАТЬ.txt'), path.join(dir, 'КАК ИГРАТЬ.txt'));
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(dir, 'LICENSE-Peremotka.txt'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'peremotka-')), zip = path.join(tmp, 'game.zip'), idFile = path.join(tmp, 'id.txt'), info = path.join(tmp, 'info.cs'), exe = path.join(out, `Peremotka-${version}.exe`);
  // Встроенный tar спотыкается о русские имена файлов, .NET нет
  execFileSync('powershell.exe', ['-NoProfile', '-Command',
    'Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:SRC, $env:ZIP, 0, $false, [Text.Encoding]::UTF8)'],
  { env: { ...process.env, SRC: dir, ZIP: zip }, stdio: 'inherit' });
  fs.writeFileSync(idFile, version + ' ' + crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex').slice(0, 16));
  // Свойства файла: автор, версия, описание
  fs.writeFileSync(info, 'using System.Reflection;\n' + Object.entries({ Description: 'Установка игры Перемотка', Company: author, Copyright: COPY, Version: version + '.0', FileVersion: version + '.0', InformationalVersion: version }).map(([k, v]) => `[assembly: Assembly${k}(${JSON.stringify(v)})]`).join('\n'));
  const net = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  execFileSync(path.join(net, 'csc.exe'), ['/nologo', '/codepage:65001', '/target:winexe', '/platform:x64', '/optimize', '/out:' + exe, '/win32icon:' + path.join(root, 'assets', 'icon.ico'),
    '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', `/res:${zip},game`, '/win32manifest:' + path.join(__dirname, 'setup.manifest'), `/res:${idFile},id`, info, path.join(__dirname, 'setup.cs')], { stdio: 'inherit' });
  // Ключ есть только у автора. Без него получится такая же игра, но установленные копии не примут её как обновление
  if (has()) sign(exe); else console.log('Без подписи обновлений: нет keys/update-private.pem');
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(exe, Math.round(fs.statSync(exe).size / 1e6) + ' МБ');
})();
