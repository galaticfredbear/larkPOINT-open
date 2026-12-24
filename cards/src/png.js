// A small PNG encoder for the share pictures. resvg's own PNG keeps an alpha channel the cards never use and is
// lightly compressed. This one writes the same pixels without the alpha channel, picks a filter for each row and
// compresses at zlib level 9, which makes a card about 45% smaller. The picture is pixel for pixel the same.
import {deflateSync} from 'node:zlib';

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
const paeth = (a, b, c) => {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

// True when every pixel of RGBA data is fully opaque (so the alpha channel can be left out).
export function opaque(rgba) {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return false;
  return true;
}

// Encodes fully opaque RGBA pixels as an 8-bit RGB PNG.
export function encodePng(rgba, width, height) {
  if (rgba.length !== width * height * 4 || !opaque(rgba)) throw new Error('Expected opaque RGBA pixels.');
  const stride = width * 3, rows = new Uint8Array(height * stride);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rows[j] = rgba[i]; rows[j + 1] = rgba[i + 1]; rows[j + 2] = rgba[i + 2]; }
  // Each row gets the filter (none, sub, up, average or Paeth) whose output is smallest, the usual PNG heuristic.
  const filtered = new Uint8Array(height * (stride + 1)), tries = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride));
  const empty = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const row = rows.subarray(y * stride, (y + 1) * stride), up = y ? rows.subarray((y - 1) * stride, y * stride) : empty;
    let best = 0, bestScore = Infinity;
    for (let f = 0; f < 5; f++) {
      const out = tries[f];
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const a = x >= 3 ? row[x - 3] : 0, b = up[x], c = x >= 3 ? up[x - 3] : 0;
        const v = (row[x] - (f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c))) & 0xff;
        out[x] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) { bestScore = score; best = f; }
    }
    filtered[y * (stride + 1)] = best;
    filtered.set(tries[best], y * (stride + 1) + 1);
  }
  const header = new Uint8Array(13), view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);   // 8 bits per channel, RGB, deflate, adaptive filters, not interlaced
  const parts = [Uint8Array.from(SIGNATURE), chunk('IHDR', header), chunk('IDAT', new Uint8Array(deflateSync(filtered, {level: 9}))), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { png.set(p, at); at += p.length; }
  return png;
}
