-- One row per play event posted by the game to /api/events.
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  -- Server clock, Unix milliseconds.
  received_at INTEGER NOT NULL,
  -- Random id made when the page loads; ties a visit's events together. Not kept between visits.
  session TEXT NOT NULL,
  -- Commit the game was built from.
  build TEXT NOT NULL,
  -- Host the game was served from: production, a preview, or localhost.
  host TEXT NOT NULL,
  -- Two-letter country from Cloudflare, or empty.
  country TEXT NOT NULL,
  name TEXT NOT NULL,
  -- Milliseconds since the page loaded.
  t INTEGER NOT NULL,
  -- The event's details, a flat JSON object.
  props TEXT NOT NULL
);

CREATE INDEX events_name_time ON events (name, received_at);
CREATE INDEX events_session ON events (session);
