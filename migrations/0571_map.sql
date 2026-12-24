-- The Map tab (Dec 2026, maps.js). Every place a story's key facts name ("where"), matched once against LarkPoint's own
-- place lists (public/mapdata/places/): how exactly we can place it (an exact place, a city, a county, a state, a
-- country; the whole U.S.; off Earth; not a place; or not found), its point, the outline it shades, the state or
-- country it lies in, and the matcher's version (an older one's answers are matched again).
CREATE TABLE map_places (
  key TEXT PRIMARY KEY,
  level TEXT NOT NULL CHECK(level IN ('site','city','county','state','country','nation','space','none','unknown')),
  lat REAL,
  lon REAL,
  geo TEXT NOT NULL DEFAULT '',
  inside TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  v INTEGER NOT NULL,
  matched_at INTEGER NOT NULL
);
-- The map's layers: USGS earthquakes and National Weather Service alerts, one copy each, refreshed by the 20-minute
-- job, so readers' browsers never contact USGS or NWS.
CREATE TABLE map_layers (
  name TEXT PRIMARY KEY CHECK(name IN ('quakes','alerts')),
  updated_at INTEGER NOT NULL,
  data TEXT NOT NULL CHECK(json_valid(data))
);
