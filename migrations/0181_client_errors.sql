-- Page error reports (clienterrors.js, public/errors.js): when one of the site's own scripts breaks in a reader's
-- browser, what the error said (cleaned, at most 300 characters), the script's path, line and column, counted per
-- Pacific day ("2026-12-05"). No account, username, IP address, cookie or page address. Kept 14 days.
CREATE TABLE client_errors (
  day TEXT NOT NULL CHECK(day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 300),
  path TEXT NOT NULL CHECK(length(path) BETWEEN 4 AND 100 AND path GLOB '/*.js'),
  line INTEGER NOT NULL CHECK(line >= 0),
  col INTEGER NOT NULL DEFAULT 0 CHECK(col >= 0),
  count INTEGER NOT NULL DEFAULT 1 CHECK(count >= 1),
  PRIMARY KEY(day, message, path, line)
) WITHOUT ROWID;
