// Names that would pass for LarkPoint's own people: a comment by "admin" or "larkpoint_news" reads as LarkPoint speaking.
// New accounts (auth.js) and stars on the Flight Crew wall (crew.js) can't take one. Whole words only, so badminton_fan and
// flagstaff are fine. Digits count as gaps, and as the letters they stand in for (adm1n, l4rkp0int).
const ANYWHERE = new Set(['moderator', 'moderators', 'staff', 'official', 'editor', 'editors', 'webmaster']);
const ALONE = new Set(['mod', 'mods', 'modteam', 'support', 'supportteam', 'help', 'helpdesk', 'owner', 'root', 'system', 'security', 'team', 'news', 'newsdesk', 'press']);
const digits = letters => name => name.replace(/\d+(?![a-z\d])/g, ' ').replace(/\d/g, d => letters[d]);   // a number at a word's end is only a number
const READINGS = [name => name.replace(/\d/g, ' '), digits('oizeasgtbg'), digits('olzeasgtbg')];   // a 1 is an i or an l
export function looksLikeStaff(name) {
  const plain = String(name ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  return READINGS.some(read => {
    const words = read(plain).split(/[^a-z]+/).filter(Boolean), whole = words.join('');
    return whole.includes('larkpoint') || ALONE.has(whole) || [...words, whole].some(w => ANYWHERE.has(w) || /^admin|admin$/.test(w));
  });
}
