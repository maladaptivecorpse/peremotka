'use strict';
// Inno Setup, которым собирается установщик: официальный выпуск с проверкой контрольной суммы, распаковывается в tools/inno и в систему не ставится
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const V = '7.1.1', SUM = '8a5a6711c3766a6e5fb74f280ba0e3551e719ce94538d901fdbd1f8f9920b3f0';
const dir = path.join(__dirname, '..', 'tools', 'inno'), iscc = path.join(dir, 'ISCC.exe');
module.exports = async () => {
  if (fs.existsSync(iscc)) return iscc;
  const url = `https://github.com/jrsoftware/issrc/releases/download/is-${V.replace(/\./g, '_')}/innosetup-${V}-x64.exe`, file = path.join(dir, '..', 'innosetup.exe');
  const r = await fetch(url); if (!r.ok) throw new Error('Inno Setup не скачался: ' + r.status);
  const b = Buffer.from(await r.arrayBuffer());
  if (crypto.createHash('sha256').update(b).digest('hex') !== SUM) throw new Error('Контрольная сумма Inno Setup не совпала');
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, b);
  execFileSync(file, ['/PORTABLE=1', '/VERYSILENT', '/SUPPRESSMSGBOXES', '/CURRENTUSER', '/NORESTART', '/NOICONS', '/DIR=' + dir]);
  fs.rmSync(file);
  return iscc;
};
if (require.main === module) module.exports().then(console.log);
