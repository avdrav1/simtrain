-- The daily run's board (functions/api/scores.ts): one row per finished run posted, anonymous.
CREATE TABLE scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at INTEGER NOT NULL,
  host TEXT NOT NULL,
  country TEXT NOT NULL,
  day TEXT NOT NULL,
  status TEXT NOT NULL,
  score INTEGER,
  year INTEGER NOT NULL,
  cards TEXT NOT NULL,
  build TEXT NOT NULL
);
CREATE INDEX scores_day ON scores (day, host, score);
