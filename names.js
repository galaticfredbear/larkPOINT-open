// One spelling per name. Writers name the same office or person in different ways ("U.S. Department of Justice", "Justice
// Department"), which split it into separate names in "In the news this week" (facets.js), the who filter and the Map
// tab. Each line is the name LarkPoint shows, then its other spellings: whole names only, so the Ohio Supreme Court and
// the Philippine Senate stay themselves. A story's own key facts stay as they were written. Leave out letters that also
// stand for something else (SEC is a sports conference too).
const NAMES = [
  ['Donald Trump', 'President Donald Trump', 'President Trump', 'Donald J. Trump'],
  ['Gavin Newsom', 'Gov. Gavin Newsom', 'Governor Gavin Newsom'],
  ['Rob Bonta', 'Attorney General Rob Bonta'],
  ['Volodymyr Zelensky', 'Volodymyr Zelenskyy'],
  ['Supreme Court', 'U.S. Supreme Court', 'Supreme Court of the United States', 'SCOTUS'],
  ['Ninth Circuit', '9th Circuit', 'Ninth Circuit Court of Appeals', '9th Circuit Court of Appeals', '9th U.S. Circuit Court of Appeals', 'U.S. Court of Appeals for the Ninth Circuit'],
  ['Congress', 'U.S. Congress'],
  ['U.S. Senate', 'Senate', 'United States Senate'],
  ['U.S. House', 'House', 'House of Representatives', 'U.S. House of Representatives'],
  ['Justice Department', 'U.S. Justice Department', 'Department of Justice', 'U.S. Department of Justice', 'DOJ'],
  ['State Department', 'U.S. State Department', 'Department of State', 'U.S. Department of State'],
  ['Treasury Department', 'U.S. Treasury Department', 'U.S. Treasury', 'Department of the Treasury', 'U.S. Department of the Treasury'],
  ['Labor Department', 'U.S. Labor Department', 'Department of Labor', 'U.S. Department of Labor'],
  ['Education Department', 'U.S. Education Department', 'Department of Education', 'U.S. Department of Education'],
  ['Commerce Department', 'U.S. Commerce Department', 'Department of Commerce', 'U.S. Department of Commerce'],
  ['Interior Department', 'U.S. Interior Department', 'Department of the Interior', 'U.S. Department of the Interior'],
  ['Energy Department', 'U.S. Energy Department', 'Department of Energy', 'U.S. Department of Energy'],
  ['Transportation Department', 'U.S. Transportation Department', 'Department of Transportation', 'U.S. Department of Transportation'],
  ['Department of Homeland Security', 'U.S. Department of Homeland Security', 'Homeland Security Department', 'Homeland Security', 'DHS'],
  ['Department of Health and Human Services', 'U.S. Department of Health and Human Services', 'HHS'],
  ['Department of Veterans Affairs', 'U.S. Department of Veterans Affairs', 'Veterans Affairs Department'],
  ['Centers for Medicare & Medicaid Services', 'Centers for Medicare and Medicaid Services'],
  ['USDA', 'U.S. Department of Agriculture', 'Department of Agriculture', 'Agriculture Department', 'U.S. Agriculture Department'],
  ['CDC', 'Centers for Disease Control and Prevention', 'U.S. Centers for Disease Control and Prevention'],
  ['FDA', 'Food and Drug Administration', 'U.S. Food and Drug Administration'],
  ['FBI', 'Federal Bureau of Investigation'],
  ['ICE', 'Immigration and Customs Enforcement', 'U.S. Immigration and Customs Enforcement'],
  ['CPSC', 'Consumer Product Safety Commission', 'U.S. Consumer Product Safety Commission'],
  ['NHTSA', 'National Highway Traffic Safety Administration'],
  ['CISA', 'Cybersecurity and Infrastructure Security Agency'],
  ['FAA', 'Federal Aviation Administration'],
  ['NTSB', 'National Transportation Safety Board'],
  ['FCC', 'Federal Communications Commission'],
  ['FEMA', 'Federal Emergency Management Agency'],
  ['EPA', 'Environmental Protection Agency', 'U.S. Environmental Protection Agency'],
  ['IRS', 'Internal Revenue Service'],
  ['NOAA', 'National Oceanic and Atmospheric Administration'],
  ['National Weather Service', 'U.S. National Weather Service', 'NWS'],
  ['U.S. Geological Survey', 'USGS'],
  ['Federal Trade Commission', 'FTC'],
  ['Securities and Exchange Commission', 'U.S. Securities and Exchange Commission'],
  ['U.S. Central Command', 'Central Command', 'CENTCOM'],
  ['European Space Agency', 'ESA'],
  ['European Union', 'EU'],
  ['United Nations', 'UN', 'U.N.'],
  ['UN Security Council', 'U.N. Security Council', 'United Nations Security Council'],
  ['MLB', 'Major League Baseball']
];
// Letter case, dots, apostrophes and doubled spaces never make it another name.
const key = name => String(name ?? '').toLowerCase().replace(/[.'’]/g, '').replace(/\s+/g, ' ').trim();
const ENTRIES = new Map(NAMES.flatMap(entry => entry.map(name => [key(name), entry])));

// The name LarkPoint shows for this one, or the name itself when it only has one spelling. Give it a name without a role
// (draftrules.js whoName).
export const oneName = name => ENTRIES.get(key(name))?.[0] ?? name;
// Every spelling of a name that has several, the shown one first; an empty list for the rest.
export const spellings = name => ENTRIES.get(key(name)) ?? [];
// All of them, as [spelling, the name shown] (autofacts.js).
export const SITE_NAMES = NAMES.flatMap(entry => entry.map(name => [name, entry[0]]));
