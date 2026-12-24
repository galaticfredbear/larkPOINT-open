// Character widths read straight from a TrueType font file, so a headline can be wrapped into lines before the image
// is drawn (an SVG has no automatic line wrapping). Kerning is left out, which makes a measured line a little wider
// than the drawn one, never narrower in practice.

export function fontMetrics(buffer) {
  const view = new DataView(buffer instanceof ArrayBuffer ? buffer : buffer.buffer, buffer.byteOffset || 0, buffer.byteLength);
  const tables = new Map();
  const count = view.getUint16(4);
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
    tables.set(tag, view.getUint32(at + 8));
  }
  for (const tag of ['head', 'hhea', 'hmtx', 'cmap']) if (!tables.has(tag)) throw new Error(`Font has no ${tag} table`);

  const unitsPerEm = view.getUint16(tables.get('head') + 18);
  const hmetrics = view.getUint16(tables.get('hhea') + 34);
  const hmtx = tables.get('hmtx');
  const advance = glyph => view.getUint16(hmtx + 4 * Math.min(glyph, hmetrics - 1));

  // The Windows Unicode (BMP) character map, format 4.
  const cmap = tables.get('cmap');
  let sub = -1;
  for (let i = 0, n = view.getUint16(cmap + 2); i < n; i++) {
    const at = cmap + 4 + i * 8;
    const platform = view.getUint16(at), encoding = view.getUint16(at + 2), offset = cmap + view.getUint32(at + 4);
    if (view.getUint16(offset) === 4 && (platform === 3 && encoding === 1 || platform === 0)) { sub = offset; if (platform === 3) break; }
  }
  if (sub < 0) throw new Error('Font has no Unicode character map');
  const segments = view.getUint16(sub + 6) / 2;
  const ends = sub + 14, starts = ends + segments * 2 + 2, deltas = starts + segments * 2, ranges = deltas + segments * 2;

  function glyphOf(code) {
    if (code > 0xffff) return 0;
    for (let i = 0; i < segments; i++) {
      if (view.getUint16(ends + i * 2) < code) continue;
      const start = view.getUint16(starts + i * 2);
      if (start > code) return 0;
      const delta = view.getUint16(deltas + i * 2), range = view.getUint16(ranges + i * 2);
      if (!range) return (code + delta) & 0xffff;
      const glyph = view.getUint16(ranges + i * 2 + range + (code - start) * 2);
      return glyph ? (glyph + delta) & 0xffff : 0;
    }
    return 0;
  }

  const widths = new Map();
  const fallback = advance(glyphOf(0x6e)) / unitsPerEm; // "n", for characters the font does not have
  // The width of one character as a share of the font size.
  function charWidth(code) {
    let w = widths.get(code);
    if (w === undefined) {
      const glyph = glyphOf(code);
      w = glyph ? advance(glyph) / unitsPerEm : fallback;
      widths.set(code, w);
    }
    return w;
  }

  return {
    unitsPerEm,
    has: char => glyphOf(char.codePointAt(0)) !== 0,
    // Width in pixels of text drawn at this size with this letter spacing (in pixels per character).
    width(text, size, spacing = 0) {
      let total = 0, n = 0;
      for (const char of text) { total += charWidth(char.codePointAt(0)); n++; }
      return total * size + spacing * n;
    },
  };
}
