// Names the public place lists miss, for the Map tab's place matching (maps.js). Rows in the place-file format [name,
// qual, kind, lat, lon, geo, rank] (tools/mapdata.mjs). Rank -1 marks LarkPoint's own names: a story's place that is
// exactly one of them gets that row before any public list is asked. A state- or country-kind row without a point takes
// its state's or country's label point. Points: the place's own coordinates, to 4 decimals.
export const EXTRA_NAMES = [
  // Exact places: a pin.
  ['White House', 'DC', 'site', 38.8977, -77.0365, '', -1],
  ['U.S. Capitol', 'DC', 'site', 38.8899, -77.0091, '', -1],
  ['Capitol Hill', 'DC', 'site', 38.8899, -77.0091, '', -1],
  ['Pentagon', 'VA', 'site', 38.8719, -77.0563, '', -1],
  ['The Pentagon', 'VA', 'site', 38.8719, -77.0563, '', -1],
  ['Mar-a-Lago', 'FL', 'site', 26.677, -80.037, '', -1],
  ['Wall Street', 'NY', 'site', 40.706, -74.0088, '', -1],
  ['JFK airport', 'NY', 'site', 40.6413, -73.7781, '', -1],
  ['John F. Kennedy International Airport', 'NY', 'site', 40.6413, -73.7781, '', -1],
  ['Dulles airport', 'VA', 'site', 38.9531, -77.4565, '', -1],
  ['Washington Dulles International Airport', 'VA', 'site', 38.9531, -77.4565, '', -1],
  ['Strait of Hormuz', '', 'site', 26.5667, 56.25, '', -1],
  ['Starbase', 'TX', 'site', 25.9971, -97.1566, '', -1],
  // City-sized: a ring.
  ['New York', 'NY', 'city', 40.7128, -74.006, '', -1],
  ['New York City', 'NY', 'city', 40.7128, -74.006, '', -1],
  ['NYC', 'NY', 'city', 40.7128, -74.006, '', -1],
  ['Brooklyn', 'NY', 'city', 40.6782, -73.9442, '', -1],
  ['Manhattan', 'NY', 'city', 40.7831, -73.9712, '', -1],
  ['Queens', 'NY', 'city', 40.7282, -73.7949, '', -1],
  ['Bronx', 'NY', 'city', 40.8448, -73.8648, '', -1],
  ['The Bronx', 'NY', 'city', 40.8448, -73.8648, '', -1],
  ['Staten Island', 'NY', 'city', 40.5795, -74.1502, '', -1],
  ['Washington', 'DC', 'city', 38.9072, -77.0369, '', -1],
  ['Washington D.C.', 'DC', 'city', 38.9072, -77.0369, '', -1],
  ['LA', 'CA', 'city', 34.0522, -118.2437, '', -1],
  ['Bay Area', 'CA', 'city', 37.7, -122.2, '', -1],
  ['San Francisco Bay Area', 'CA', 'city', 37.7, -122.2, '', -1],
  ['Silicon Valley', 'CA', 'city', 37.3875, -122.0575, '', -1],
  ['Gaza', 'PSX', 'city', 31.5017, 34.4668, '', -1],
  ['Gaza City', 'PSX', 'city', 31.5017, 34.4668, '', -1],
  ['Gaza Strip', 'PSX', 'city', 31.4167, 34.3333, '', -1],
  // Wider than a city, inside one state or country: its shading, labeled as such.
  ['Washington State', 'USA', 'state', null, null, 'US-WA', -1],
  ['New York State', 'USA', 'state', null, null, 'US-NY', -1],
  ['Northern California', 'USA', 'state', null, null, 'US-CA', -1],
  ['Southern California', 'USA', 'state', null, null, 'US-CA', -1],
  ['Central Valley', 'USA', 'state', null, null, 'US-CA', -1],
  ['Inland Empire', 'USA', 'state', null, null, 'US-CA', -1],
  ['West Bank', '', 'country', null, null, 'PSX', -1],
  // Off Earth: listed, never drawn.
  ...['Moon', 'The Moon', 'Mars', 'Titan', 'International Space Station', 'Space', 'Outer space', 'Low Earth orbit', 'Orbit']
    .map(name => [name, '', 'space', null, null, '', -1]),
];

// Other names for countries, as [name, Natural Earth ADM0_A3]; the tool skips any its sources already have.
export const COUNTRY_ALIASES = [
  ['UK', 'GBR'], ['U.K.', 'GBR'], ['Britain', 'GBR'], ['Great Britain', 'GBR'], ['England', 'GBR'], ['Scotland', 'GBR'],
  ['Wales', 'GBR'], ['Northern Ireland', 'GBR'], ['UAE', 'ARE'], ['U.A.E.', 'ARE'], ['Burma', 'MMR'], ['Congo', 'COD'],
  ['DR Congo', 'COD'], ['DRC', 'COD'], ['Democratic Republic of Congo', 'COD'], ['Republic of the Congo', 'COG'],
  ['Czech Republic', 'CZE'], ['Ivory Coast', 'CIV'], ['Vatican', 'VAT'], ['Vatican City', 'VAT'], ['Turkiye', 'TUR'],
  ['Holland', 'NLD'], ['The Netherlands', 'NLD'], ['Macedonia', 'MKD'], ['Swaziland', 'SWZ'], ['East Timor', 'TLS'],
  ['Cape Verde', 'CPV'], ['Palestinian territories', 'PSX'], ['Bosnia', 'BIH'], ['South Sudan', 'SDS'],
];
