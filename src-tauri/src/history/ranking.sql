CREATE TABLE IF NOT EXISTS economy_ranking_cache (
  market TEXT PRIMARY KEY, revision INTEGER NOT NULL, bucket INTEGER, evidence TEXT
) WITHOUT ROWID;
