-- Playtesting: the tester tag on play events, and problem reports sent from the game.

-- The tester tag the browser carried (from a ?tester= link), or NULL for everyone else.
ALTER TABLE events ADD COLUMN tester TEXT;
CREATE INDEX events_tester ON events (tester, received_at);

-- One row per problem report posted by the game to /api/reports (functions/api/reports.ts).
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- Server clock, Unix milliseconds.
  received_at INTEGER NOT NULL,
  host TEXT NOT NULL,
  country TEXT NOT NULL,
  build TEXT NOT NULL,
  -- The visit's id, as its play events carry it.
  session TEXT NOT NULL,
  tester TEXT,
  -- What the player wrote.
  note TEXT NOT NULL,
  -- The state of play and the device, a flat JSON object.
  context TEXT NOT NULL,
  -- The game's save file, gzipped; NULL when the player left it out.
  save BLOB
);
CREATE INDEX reports_time ON reports (received_at);
