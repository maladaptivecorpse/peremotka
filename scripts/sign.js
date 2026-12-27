'use strict';
// Подпись обновлений: игра запустит только файл, подписанный этим ключом
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..'), PRIV = path.join(root, 'keys', 'update-private.pem'), PUB = path.join(root, 'src', 'main', 'update-key.pem');
function key() {
  if (!fs.existsSync(PRIV)) {
    if (fs.existsSync(PUB)) throw new Error('Нет keys/update-private.pem. Без него уже установленные игры не примут обновление. Верни файл из копии.');
    const k = crypto.generateKeyPairSync('ed25519');
    fs.mkdirSync(path.dirname(PRIV), { recursive: true });
    fs.writeFileSync(PRIV, k.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    fs.writeFileSync(PUB, k.publicKey.export({ type: 'spki', format: 'pem' }));
  }
  return crypto.createPrivateKey(fs.readFileSync(PRIV));
}
function sign(file) {
  const h = crypto.createHash('sha512').update(fs.readFileSync(file)).digest();
  fs.appendFileSync(file, Buffer.concat([crypto.sign(null, h, key()), Buffer.from('PRMTKSG1')]));
}
const has = () => fs.existsSync(PRIV);
module.exports = { key, sign, has };
