CREATE TABLE IF NOT EXISTS observations (
    market TEXT NOT NULL, item INTEGER NOT NULL, bucket INTEGER NOT NULL, kind TEXT NOT NULL,
    observed INTEGER NOT NULL, ask INTEGER, p5 INTEGER, p25 INTEGER, p50 INTEGER,
    p75 INTEGER, p95 INTEGER, listed INTEGER, at_ask INTEGER, demand INTEGER, hours INTEGER,
    PRIMARY KEY (market,item,bucket,kind)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS observations_age ON observations(kind,bucket);
CREATE TABLE IF NOT EXISTS publications (
    market TEXT NOT NULL, auctions INTEGER NOT NULL, commodities INTEGER NOT NULL,
    PRIMARY KEY(market,auctions,commodities)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS downloads (
    market TEXT NOT NULL, item INTEGER NOT NULL, attempted INTEGER NOT NULL, error TEXT,
    PRIMARY KEY(market,item)
) WITHOUT ROWID;
