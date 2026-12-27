'use strict';
// node scripts/proof.js <файл сборки> <файл релиза>: релиз = сборка + 72 байта верной подписи, и больше ничего
const fs = require('fs'), path = require('path'), { verify } = require('../src/main/update');
const [built, released] = process.argv.slice(2).map((f) => fs.readFileSync(f)), TAIL = 72;
if (released.length !== built.length + TAIL || !released.subarray(0, -TAIL).equals(built)) throw new Error('Файл релиза отличается от сборки');
if (!verify(process.argv[3], fs.readFileSync(path.join(__dirname, '../src/main/update-key.pem')))) throw new Error('Подпись обновления неверна');
console.log('Файл релиза совпадает со сборкой, подпись верна');
