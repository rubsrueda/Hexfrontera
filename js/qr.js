/* QR mínimo y autocontenido (sin CDN ni dependencias) para invitar a una
   sala: modo byte, corrección M, versiones 1-6 (sobra para una URL corta).
   La máscara es fija: cualquier máscara es válida si los bits de formato
   la declaran; se evita así el evaluador de penalizaciones. */
(function (G) {
  const HF = G.HF = G.HF || {};
  // [totalCodewords, eccPorBloque, bloques, centrosAlineacion, bitsResto]
  const VER = {
    1: [26, 10, 1, [], 0],
    2: [44, 16, 1, [6, 18], 7],
    3: [70, 26, 1, [6, 22], 7],
    4: [100, 18, 2, [6, 26], 7],
    5: [134, 24, 2, [6, 30], 7],
    6: [172, 16, 4, [6, 34], 7]
  };
  const MASK = 2; // columnas múltiplo de 3

  // GF(256) con polinomio primitivo 0x11d, generador 2.
  const EXP = new Array(512), LOG = new Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const gmul = (a, b) => (a && b) ? EXP[LOG[a] + LOG[b]] : 0;

  function rsDivisor(deg) {
    let poly = [1];
    for (let i = 0; i < deg; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gmul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly; // coeficientes de mayor a menor grado, sin el líder
  }
  function rsRemainder(data, divisor) {
    const res = new Array(divisor.length - 1).fill(0);
    for (const b of data) {
      const factor = b ^ res.shift();
      res.push(0);
      for (let i = 0; i < res.length; i++) res[i] ^= gmul(divisor[i + 1], factor);
    }
    return res;
  }

  function encodeCodewords(bytes, version) {
    const [total, eccLen, blocks] = VER[version];
    const dataLen = total - eccLen * blocks;
    const bits = [];
    const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    push(0x4, 4);            // modo byte
    push(bytes.length, 8);   // longitud (versiones 1-9)
    bytes.forEach(b => push(b, 8));
    const cap = dataLen * 8;
    push(0, Math.min(4, cap - bits.length));       // terminador
    while (bits.length % 8) bits.push(0);          // a byte entero
    const data = [];
    for (let i = 0; i < bits.length; i += 8)
      data.push(bits.slice(i, i + 8).reduce((a, bit) => (a << 1) | bit, 0));
    for (let pad = 0xec; data.length < dataLen; pad ^= 0xec ^ 0x11) data.push(pad);

    const per = dataLen / blocks;
    const divisor = rsDivisor(eccLen);
    const dataBlocks = [], eccBlocks = [];
    for (let i = 0; i < blocks; i++) {
      const blk = data.slice(i * per, (i + 1) * per);
      dataBlocks.push(blk);
      eccBlocks.push(rsRemainder(blk, divisor));
    }
    const out = [];
    for (let i = 0; i < per; i++) dataBlocks.forEach(b => out.push(b[i]));
    for (let i = 0; i < eccLen; i++) eccBlocks.forEach(b => out.push(b[i]));
    return out;
  }

  function matrix(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text)));
    let version = 0;
    for (let v = 1; v <= 6; v++) {
      const [total, eccLen, blocks] = VER[v];
      if (bytes.length <= total - eccLen * blocks - 2) { version = v; break; }
    }
    if (!version) return null;
    const size = version * 4 + 17;
    const mod = Array.from({ length: size }, () => new Array(size).fill(null));
    const set = (x, y, v) => { if (x >= 0 && x < size && y >= 0 && y < size) mod[y][x] = v; };

    // Buscadores + separadores
    const finder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4 ? 1 : 0);
      }
    };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    // Sincronización
    for (let i = 0; i < size; i++) {
      if (mod[6][i] === null) mod[6][i] = i % 2 === 0 ? 1 : 0;
      if (mod[i][6] === null) mod[i][6] = i % 2 === 0 ? 1 : 0;
    }
    // Alineación
    const centers = VER[version][3];
    for (const cy of centers) for (const cx of centers) {
      if (mod[cy][cx] !== null) continue; // solapa un buscador
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
        set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1 ? 1 : 0);
    }
    // Reserva de formato (se rellena al final) + módulo oscuro
    for (let i = 0; i < 9; i++) { if (mod[8][i] === null) mod[8][i] = 0; if (mod[i][8] === null) mod[i][8] = 0; }
    for (let i = 0; i < 8; i++) { mod[8][size - 1 - i] = 0; mod[size - 1 - i][8] = 0; }
    mod[size - 8][8] = 1;

    // Datos en zigzag desde abajo a la derecha, saltando la columna 6
    const codewords = encodeCodewords(bytes, version);
    const bits = [];
    codewords.forEach(b => { for (let i = 7; i >= 0; i--) bits.push((b >>> i) & 1); });
    for (let i = 0; i < VER[version][4]; i++) bits.push(0);
    let bi = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? size - 1 - vert : vert;
          if (mod[y][x] === null) {
            let bit = bi < bits.length ? bits[bi++] : 0;
            if (x % 3 === 0) bit ^= 1; // máscara 2
            mod[y][x] = bit;
          }
        }
      }
    }

    // Bits de formato: ECC M = 00, máscara declarada, BCH(15,5), XOR 0x5412
    const fmtData = MASK; // (00 << 3) | máscara
    let rem = fmtData;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >>> 9) & 1) ? 0x537 : 0);
    const fmt = ((fmtData << 10) | rem) ^ 0x5412;
    const bit = i => (fmt >>> i) & 1;
    for (let i = 0; i <= 5; i++) mod[i][8] = bit(i);
    mod[7][8] = bit(6); mod[8][8] = bit(7); mod[8][7] = bit(8);
    for (let i = 9; i < 15; i++) mod[8][14 - i] = bit(i);
    for (let i = 0; i < 8; i++) mod[8][size - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) mod[size - 15 + i][8] = bit(i);
    mod[size - 8][8] = 1;
    return mod;
  }

  // SVG con zona tranquila de 4 módulos; fondo blanco siempre (escanear manda).
  HF.qrSvg = function (text, px) {
    const mod = matrix(text);
    if (!mod) return '';
    const size = mod.length, total = size + 8;
    let d = '';
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
      if (mod[y][x]) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    const s = px || 176;
    return `<svg width="${s}" height="${s}" viewBox="0 0 ${total} ${total}" role="img" aria-label="QR" style="background:#fff;border-radius:8px;display:block"><path d="${d}" fill="#111"/></svg>`;
  };
  HF.qrMatrix = matrix; // para pruebas
})(typeof window !== 'undefined' ? window : globalThis);
