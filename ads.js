// Google AdSense: Auto ads on the side of the page (side rails, and anchor ads along the bottom; the formats are set in
// AdSense, not here), only for readers who said yes in the consent banner, exactly like the analytics. The publisher ID
// isn't a secret: it's in every page with ads and in ads.txt.
export const ADSENSE_CLIENT = 'ca-pub-0000000000000000';
export const ADSENSE_SCRIPT = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
// public/ads.txt (a test keeps it the same): which ad sellers may sell ads on larkpointnews.com. f08c47fec0942fa0 is
// Google's own ID in every AdSense ads.txt line.
export const ADS_TXT = `google.com, ${ADSENSE_CLIENT.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`;

// Ads only after a "yes", never with Global Privacy Control or "Never track my account", never for the owner's account
// (no clicks on its own ads) or an unlocked admin, never for a Ko-fi monthly supporter (supporters.js: no ads is their
// first perk), and only on a page with LarkPoint's own content (not a missing page).
export const adsAllowed = ({consent, gpc, noTrack, admin, owner, supporter = false, status}) =>
  consent === 'yes' && !gpc && !noTrack && !admin && !owner && !supporter && status === 200;

// A page with ads needs a new random nonce every time it's sent: 16 bytes, base64.
export const newNonce = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

// The policy Google supports for AdSense (support.google.com/adsense/answer/16283098, "strict CSP"): only scripts with
// this page's nonce run, and the scripts they load ('strict-dynamic'); 'unsafe-inline' https: http: only matter to old
// browsers that don't know nonces, and the ad code needs 'unsafe-eval'. Google says a stricter policy "may break without
// notice", so frames, pictures, styles and connections stay open on these pages. Kept: no plugins, no <base>, no other
// site framing LarkPoint, forms only to LarkPoint, and the notifications service worker.
export const adPageCsp = nonce => [
  `script-src 'nonce-${nonce}' 'unsafe-inline' 'unsafe-eval' 'strict-dynamic' https: http:`,
  "object-src 'none'", "base-uri 'none'", "worker-src 'self' blob:", "frame-ancestors 'none'", "form-action 'self'"].join('; ');

// The loader exactly as AdSense gives it, with the page's nonce.
export const adScriptTag = nonce => `<script async src="${ADSENSE_SCRIPT}" crossorigin="anonymous" nonce="${nonce}"></script>`;
