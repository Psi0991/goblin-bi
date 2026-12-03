CREATE TABLE IF NOT EXISTS economy_daily_asks (
    market TEXT NOT NULL, item INTEGER NOT NULL, day INTEGER NOT NULL, ask REAL NOT NULL,
    PRIMARY KEY (market,item,day)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS economy_variant_prices_age ON economy_variant_prices(stamp);

-- Item history and its long-term archive use the same sources and hourly precedence.
CREATE VIEW IF NOT EXISTS economy_ask_samples AS
    SELECT market,item,bucket AS stamp,ask,kind='live' AS priority FROM observations
        WHERE kind IN ('live','hour') AND ask>0
    UNION ALL SELECT market,item,stamp,ask,1 FROM economy_variant_prices
    UNION ALL SELECT market,item,stamp,ask,2 FROM price_distributions;
