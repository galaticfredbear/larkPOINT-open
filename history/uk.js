// History of the UK (history.js), oldest first, up to 2020. Each moment was checked against its sources; each picture's
// license was checked on its source page, and the picture is saved in public/history/img. The owner approves each moment,
// and each translation, in Review > History before readers see it.
import {UK_TR} from './uk-tr.js';
import {UK_PICTURES} from './uk-pictures.js';

export const UK = [
];
// Each moment's translations (history/uk-tr.js), as tr: {es, pt, zh}, and its picture (history/uk-pictures.js), if any.
for (const m of UK) {
  m.tr = UK_TR[m.id];
  if (UK_PICTURES[m.id]) m.picture = UK_PICTURES[m.id];
}
