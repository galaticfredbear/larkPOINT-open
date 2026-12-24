// History of Europe (history.js), oldest first, up to 2020. Each moment was checked against its sources; each picture's
// license was checked on its source page, and the picture is saved in public/history/img. The owner approves each moment,
// and each translation, in Review > History before readers see it.
import {EUROPE_TR} from './europe-tr.js';
import {EUROPE_PICTURES} from './europe-pictures.js';

export const EUROPE = [
];
// Each moment's translations (history/europe-tr.js), as tr: {es, pt, zh}, and its picture (history/europe-pictures.js), if any.
for (const m of EUROPE) {
  m.tr = EUROPE_TR[m.id];
  if (EUROPE_PICTURES[m.id]) m.picture = EUROPE_PICTURES[m.id];
}
