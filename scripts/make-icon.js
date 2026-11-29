// Genera build/icon.png e build/icon.ico a partir del logo (cuadrados redondeados), sin dependencias.
const fs = require('fs'), path = require('path'), zlib = require('zlib');

const SHAPES = [ // [x, y, w, h, radio, color, opacidad] en una grilla de 64x64
  [0, 0, 64, 64, 14, '#2a2926', 1],
  [9, 9, 21, 21, 5, '#d9d5cd', 1], [34, 9, 21, 21, 5, '#d9d5cd', 1], [9, 34, 21, 21, 5, '#d9d5cd', 1],
  [34, 34, 21, 21, 5, '#ff6a13', 1], [38, 37, 9, 3, 1.5, '#ffffff', 0.5]
];
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const inside = (px, py, [x, y, w, h, r]) => {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  const cx = Math.max(x + r, Math.min(px, x + w - r)), cy = Math.max(y + r, Math.min(py, y + h - r));
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
};
function render(size) {
  const SS = 4, px = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const u = (i + (sx + .5) / SS) / size * 64, v = (j + (sy + .5) / SS) / size * 64;
      let cr = 0, cg = 0, cb = 0, ca = 0;
      for (const s of SHAPES) if (inside(u, v, s)) {
        const [sr, sg, sb] = hex(s[5]), o = s[6];
        cr = cr * (1 - o) + sr * o; cg = cg * (1 - o) + sg * o; cb = cb * (1 - o) + sb * o; ca = ca * (1 - o) + o;
      }
      r += cr * ca; g += cg * ca; b += cb * ca; a += ca;   // premultiplicado
    }
    const n = SS * SS, k = (j * size + i) * 4;
    px[k + 3] = Math.round(a / n * 255);
    if (a > 0) { px[k] = Math.round(r / a); px[k + 1] = Math.round(g / a); px[k + 2] = Math.round(b / a); }
  }
  return px;
}
const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(size) {
  const px = render(size), raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const out = path.join(__dirname, '..', 'build');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon.png'), png(512));
const sizes = [16, 24, 32, 48, 64, 128, 256], imgs = sizes.map(png);
const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let off = 6 + 16 * sizes.length;
const dir = sizes.map((s, i) => { const e = Buffer.alloc(16); e[0] = s % 256; e[1] = s % 256; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
  e.writeUInt32LE(imgs[i].length, 8); e.writeUInt32LE(off, 12); off += imgs[i].length; return e; });
fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([head, ...dir, ...imgs]));
console.log('icon.png + icon.ico listos en', out);
