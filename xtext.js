// How long a post is on X: every link counts as 23 characters, and Chinese, Japanese and emoji count double.
export const X_LIMIT = 280;
export const LINK_WEIGHT = 23;
const LIGHT = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]];

export function xLength(text) {
  let n = 0;
  const rest = String(text).replace(/https?:\/\/\S+/gi, () => { n += LINK_WEIGHT; return ''; });
  for (const ch of rest) {
    const c = ch.codePointAt(0);
    n += LIGHT.some(([a, b]) => c >= a && c <= b) ? 1 : 2;
  }
  return n;
}
