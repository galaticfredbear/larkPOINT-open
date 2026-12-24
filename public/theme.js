// Runs before the page draws, so a reader's chosen theme doesn't flash. Without a choice, the page follows the device.
try {
  const theme = localStorage.getItem('lark-theme');
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.dataset.theme = theme;
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.content = theme === 'light' ? '#ffffff' : '#111325';
  }
} catch { /* storage blocked: follow the device */ }
// The text size picked with A− and A+ at the bottom of the page, applied before the page draws too.
try {
  const size = localStorage.getItem('lark-text-size');
  if (size === 'small' || size === 'large' || size === 'larger') document.documentElement.dataset.size = size;
} catch { /* storage blocked: normal size */ }
// A supporter's space skin (a Ko-fi perk, picked in Account and kept in this browser), on before the page draws too. "sky"
// follows the clock: deep space at night, dawn, a clear day in LarkPoint's own colors, then dusk.
window.larkSkin = pick => {
  const hour = new Date().getHours();
  const skin = pick === 'sky' ? (hour < 5 || hour >= 21 ? 'deep' : hour < 10 ? 'aurora' : hour < 17 ? '' : 'nebula')
    : pick === 'nebula' || pick === 'aurora' || pick === 'deep' ? pick : '';
  if (skin) document.documentElement.dataset.skin = skin;
  else delete document.documentElement.dataset.skin;
};
try { window.larkSkin(localStorage.getItem('lark-skin')); } catch { /* storage blocked: LarkPoint's own colors */ }
