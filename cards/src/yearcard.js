// The share picture for Year in Feathers (/year/2026, yearinfeathers.js): "YEAR IN FEATHERS", a short title and three
// of the year's totals, in the same look as the story pictures (card.js). It's drawn from the kept copy of the year's
// numbers only, never anything about a reader. English only: the fonts have no Chinese characters.
import {cardFrame, escape, hash} from './card.js';
import {YEAR, YEAR_PATH} from '../../public/pages.js';

export const YEAR_CARD_PATH = `/og${YEAR_PATH}.png`;   // /og/year/2026.png
// Where yearinfeathers.js keeps the year's numbers (app_state).
export const YEAR_KEY = `year:${YEAR}`;
// Change this when the picture's design changes.
const YEAR_DESIGN = '1';
// A short code that changes whenever the picture would: the year page adds it to the image address (?v=), so link
// previews fetch the new numbers, and the image Worker names its cached copy with it.
export const yearCardVersion = year => hash(`${YEAR_DESIGN}\n${year.year}\n${year.stories}\n${year.sources}\n${year.languages}`);
// Whether a kept copy has what the picture needs.
export const yearCardReady = year => year?.year === YEAR && ['stories', 'sources', 'languages'].every(k => Number.isSafeInteger(year[k]) && year[k] >= 0);

const NUMBERS = [['stories', 'STORIES'], ['sources', 'SOURCES'], ['languages', 'LANGUAGES']];
// Three columns, clear of the planet's ring on the right.
export const COLUMN = 200, GAP = 40, LABEL = 22, LABEL_SPACING = LABEL * 0.16;

export function yearCardSvg(year, fonts) {
  const shown = NUMBERS.map(([key, label]) => [year[key].toLocaleString('en-US'), label]);
  // One size for all three numbers: the biggest (up to 84) at which the widest still fits its column.
  let size = 84;
  while (size > 40 && shown.some(([n]) => fonts.serif.width(n, size) > COLUMN)) size -= 2;
  const columns = shown.map(([n, label], i) => {
    const x = 84 + i * (COLUMN + GAP);
    return `<text x="${x}" y="420" font-family="Liberation Serif" font-size="${size}" fill="#f4f4fe">${escape(n)}</text>` +
      `<text x="${x}" y="462" font-family="Liberation Sans" font-weight="700" font-size="${LABEL}" letter-spacing="${LABEL_SPACING.toFixed(2)}" ` +
      `fill="#c9baff">${escape(label)}</text>`;
  }).join('');
  return cardFrame(
    `<text x="84" y="214" font-family="Liberation Sans" font-weight="700" font-size="24" letter-spacing="3.84" fill="#c9baff">YEAR IN FEATHERS</text>` +
    `<text x="84" y="290" font-family="Liberation Serif" font-size="64" letter-spacing="-0.96" fill="#f4f4fe">Our ${escape(String(year.year))} in numbers</text>` +
    columns, `larkpointnews.com${YEAR_PATH}`);
}
