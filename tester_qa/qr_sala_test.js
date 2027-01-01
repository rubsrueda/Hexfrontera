'use strict';
// QR de invitación a sala: matriz válida y cableado completo
// (index carga qr.js, sw lo cachea, online muestra QR, main entra por ?sala=).
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.resolve(__dirname, '..');

global.HF = {};
require(path.join(root, 'js/qr.js'));

const url = 'https://federati.org/?sala=ABCDE';
const m = HF.qrMatrix(url);
assert(m && m.length === 29, 'URL de sala = versión 3 (29x29)');
assert(m.every(r => r.length === 29 && r.every(c => c === 0 || c === 1)), 'matriz completa 0/1');
// Buscadores en las tres esquinas
assert(m[0][0] === 1 && m[0][6] === 1 && m[6][0] === 1 && m[3][3] === 1, 'buscador sup-izq');
assert(m[0][28] === 1 && m[28][0] === 1, 'buscadores sup-der e inf-izq');
assert(m[29 - 8][8] === 1, 'módulo oscuro');
// Bits de formato: BCH válido tras quitar la máscara XOR 0x5412
let fmt = 0;
for (let i = 0; i <= 5; i++) fmt |= m[i][8] << i;
fmt |= m[7][8] << 6; fmt |= m[8][8] << 7; fmt |= m[8][7] << 8;
for (let i = 9; i < 15; i++) fmt |= m[8][14 - i] << i;
let rem = (fmt ^ 0x5412) >> 10;
const data = rem;
for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >>> 9) & 1) ? 0x537 : 0);
assert.strictEqual(fmt ^ 0x5412, (data << 10) | rem, 'formato BCH consistente');
assert.strictEqual(data, 2, 'ECC M (00) + máscara 2 declarados');
// SVG con zona tranquila
const svg = HF.qrSvg(url, 176);
assert(svg.startsWith('<svg') && svg.includes('viewBox="0 0 37 37"'), 'SVG 29+8 de zona tranquila');
// Cableado
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
assert(read('index.html').includes('js/qr.js'), 'index carga qr.js');
assert(read('sw.js').includes("'js/qr.js'"), 'sw cachea qr.js');
const online = read('js/online.js');
assert(online.includes('joinLink') && online.includes('?sala=') && online.includes('qrSvg'), 'online: enlace + QR');
assert(read('js/main.js').includes('sala='), 'main: entrada por ?sala=');
console.log('qr_sala_test OK');
