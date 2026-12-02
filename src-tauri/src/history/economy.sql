CREATE TABLE IF NOT EXISTS economy_book (
  market TEXT NOT NULL, commodity INTEGER NOT NULL, stamp INTEGER NOT NULL,
  PRIMARY KEY(market,commodity)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS economy_lots (
  market TEXT NOT NULL, commodity INTEGER NOT NULL, auction TEXT NOT NULL,
  item INTEGER NOT NULL, price INTEGER NOT NULL, units INTEGER NOT NULL,
  PRIMARY KEY(market,commodity,auction)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS economy_intervals (
  market TEXT NOT NULL, commodity INTEGER NOT NULL, stamp INTEGER NOT NULL, seconds INTEGER NOT NULL,
  PRIMARY KEY(market,commodity,stamp)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS economy_arrivals (
  market TEXT NOT NULL, commodity INTEGER NOT NULL, stamp INTEGER NOT NULL,
  item INTEGER NOT NULL, price INTEGER NOT NULL, units INTEGER NOT NULL,
  PRIMARY KEY(market,commodity,stamp,item,price)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS economy_sales (
  market TEXT NOT NULL, item INTEGER NOT NULL, hour INTEGER NOT NULL, ask INTEGER NOT NULL, units INTEGER NOT NULL,
  PRIMARY KEY(market,item,hour)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS economy_variant_prices (
  market TEXT NOT NULL, item INTEGER NOT NULL, stamp INTEGER NOT NULL, ask INTEGER NOT NULL,
  PRIMARY KEY(market,item,stamp)
) WITHOUT ROWID;
