use super::{db_path, err, now, open, House, Result, DAY, HOUR};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::collections::BTreeMap;
use tauri::AppHandle;

pub type Lot = (bool, String, i64, i64, i64);

// Called inside the capture transaction. Each book has its own publication clock.
pub(super) fn record_book(
    db: &Connection,
    market: &str,
    commodity: bool,
    stamp: i64,
    lots: &[Lot],
) -> Result<()> {
    let previous: Option<i64> = db
        .query_row(
            "SELECT stamp FROM economy_book WHERE market=? AND commodity=?",
            params![market, commodity],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    if previous.is_some_and(|last| last >= stamp) {
        return Ok(());
    }
    db.execute_batch("CREATE TEMP TABLE IF NOT EXISTS incoming(auction TEXT PRIMARY KEY,item INTEGER,price INTEGER,units INTEGER) WITHOUT ROWID; DELETE FROM incoming;").map_err(err)?;
    let mut insert = db
        .prepare_cached("INSERT INTO incoming VALUES (?,?,?,?)")
        .map_err(err)?;
    for (book, auction, item, price, units) in lots {
        if *book != commodity {
            continue;
        }
        if auction.is_empty() || *item == 0 || *price <= 0 || *units <= 0 {
            return Err("Invalid economy listing.".into());
        }
        insert
            .execute(params![auction, item, price, units])
            .map_err(err)?;
    }
    if let Some(seconds) = previous.map(|t| stamp - t).filter(|d| *d <= 2 * HOUR) {
        db.execute(
            "INSERT INTO economy_intervals VALUES (?,?,?,?)",
            params![market, commodity, stamp, seconds],
        )
        .map_err(err)?;
        db.execute("INSERT INTO economy_arrivals
          SELECT ?1,?2,?3,i.item,i.price,SUM(i.units-COALESCE(p.units,0))
          FROM incoming i LEFT JOIN economy_lots p ON p.market=?1 AND p.commodity=?2 AND p.auction=i.auction AND p.item=i.item AND p.price=i.price
          WHERE i.units>COALESCE(p.units,0) GROUP BY i.item,i.price",params![market,commodity,stamp]).map_err(err)?;
    }
    db.execute("INSERT OR REPLACE INTO economy_variant_prices SELECT ?1,item,?2,MIN(price) FROM incoming WHERE item<0 GROUP BY item",
        params![market,stamp]).map_err(err)?;
    db.execute(
        "DELETE FROM economy_lots WHERE market=? AND commodity=?",
        params![market, commodity],
    )
    .map_err(err)?;
    db.execute(
        "INSERT INTO economy_lots SELECT ?1,?2,auction,item,price,units FROM incoming",
        params![market, commodity],
    )
    .map_err(err)?;
    db.execute(
        "INSERT OR REPLACE INTO economy_book VALUES (?,?,?)",
        params![market, commodity, stamp],
    )
    .map_err(err)?;
    Ok(())
}

pub(super) fn prune(db: &Connection, at: i64) -> Result<()> {
    for table in ["economy_intervals", "economy_arrivals"] {
        db.execute(
            &format!("DELETE FROM {table} WHERE stamp<?"),
            [at - 32 * DAY],
        )
        .map_err(err)?;
    }
    db.execute("DELETE FROM economy_sales WHERE hour<?", [at - 32 * DAY])
        .map_err(err)?;
    Ok(())
}

// Called in the retention transaction before any of the three hourly sources are removed.
pub(super) fn archive_daily_asks(db: &Connection, cutoff: i64) -> Result<()> {
    db.execute(
        "WITH expired AS MATERIALIZED (
            SELECT market,item,stamp,ask,priority FROM economy_ask_samples WHERE stamp<?1
         ), hourly AS (
            SELECT market,item,stamp,ask,ROW_NUMBER() OVER (
                PARTITION BY market,item,stamp/3600 ORDER BY priority DESC,stamp DESC
            ) AS choice FROM expired
         ), ranked AS (
            SELECT market,item,stamp/86400*86400 AS day,ask,
                ROW_NUMBER() OVER (by_day ORDER BY ask) AS rank,COUNT(*) OVER by_day AS n
            FROM hourly WHERE choice=1 WINDOW by_day AS (PARTITION BY market,item,stamp/86400)
         ) INSERT INTO economy_daily_asks (market,item,day,ask)
         SELECT market,item,day,AVG(ask) FROM ranked WHERE rank IN ((n+1)/2,(n+2)/2)
         GROUP BY market,item,day ON CONFLICT(market,item,day) DO NOTHING",
        [cutoff],
    )
    .map_err(err)?;
    db.execute("DELETE FROM price_distributions WHERE stamp<?", [cutoff])
        .map_err(err)?;
    db.execute("DELETE FROM economy_variant_prices WHERE stamp<?", [cutoff])
        .map_err(err)?;
    Ok(())
}

#[derive(Default, Serialize)]
struct Evidence {
    // UTC day, representative ask, daily-low fallback
    days: Vec<(i64, f64, bool)>,
    recent: Option<f64>,
    // Ask, mean inferred units per hour, hours sampled
    sales: Vec<(i64, f64, i64)>,
    proxy: Vec<(i64, f64, i64)>,
    // Book, observed unit price, newly observed units
    arrivals: Vec<(i64, i64, i64)>,
}
#[derive(Default, Serialize)]
pub struct MarketEvidence {
    items: BTreeMap<i64, Evidence>,
    // Per book: distinct intervals, observed seconds, longest interval, latest end.
    coverage: [[i64; 4]; 2],
}
fn median(values: &mut [i64]) -> f64 {
    values.sort_unstable();
    (values[(values.len() - 1) / 2] as f64 + values[values.len() / 2] as f64) / 2.
}

fn price_evidence(
    db: &Connection,
    market: &str,
    at: i64,
    item: Option<i64>,
    result: &mut MarketEvidence,
) -> Result<Vec<(i64, i64)>> {
    let today = at / DAY * DAY;
    let recent_start = today - 30 * DAY;
    // An item can have years of daily prices. The market-wide ranking only needs 30 days.
    let start = if item.is_some() { 0 } else { recent_start };
    let scope = if item.is_some() {
        "item=?4"
    } else {
        "?4 IS NULL"
    };
    let mut hours = Vec::new();
    let sources = if item.is_some() { "" } else { "AND priority<2" };
    // Prefer the local live ask for each hour. One median per completed day gives every day equal weight.
    let mut prices = db.prepare(&format!("WITH hourly AS (
      SELECT item,stamp,ask,row_number() OVER(PARTITION BY item,stamp/3600 ORDER BY priority DESC,stamp DESC) n
      FROM economy_ask_samples WHERE market=?1 AND {scope} AND stamp BETWEEN ?2 AND ?3 {sources})
      SELECT item,stamp,ask FROM hourly WHERE n=1 ORDER BY item,stamp")).map_err(err)?;
    let mut per_day = BTreeMap::<(i64, i64), Vec<i64>>::new();
    let mut recent = BTreeMap::<i64, Vec<i64>>::new();
    let mut rows = prices
        .query(params![market, start, at, item])
        .map_err(err)?;
    while let Some(row) = rows.next().map_err(err)? {
        let (id, t, ask): (i64, i64, i64) = (
            row.get(0).map_err(err)?,
            row.get(1).map_err(err)?,
            row.get(2).map_err(err)?,
        );
        if item.is_some() && t >= recent_start {
            hours.push((t, ask));
        }
        if t >= at - DAY {
            recent.entry(id).or_default().push(ask);
        }
        if t < today {
            per_day.entry((id, t / DAY * DAY)).or_default().push(ask);
        }
    }
    let mut daily = BTreeMap::new();
    let mut fallback = db.prepare(&format!("SELECT item,bucket,ask FROM observations WHERE market=?1 AND {scope} AND bucket>=?2 AND bucket<?3 AND kind IN ('bulk','liveDay','hourDay') AND ask>0 ORDER BY CASE kind WHEN 'liveDay' THEN 2 WHEN 'bulk' THEN 1 ELSE 0 END")).map_err(err)?;
    let mut rows = fallback
        .query(params![market, start, today, item])
        .map_err(err)?;
    while let Some(row) = rows.next().map_err(err)? {
        daily.insert(
            (
                row.get::<_, i64>(0).map_err(err)?,
                row.get::<_, i64>(1).map_err(err)?,
            ),
            (row.get::<_, f64>(2).map_err(err)?, true),
        );
    }
    if let Some(id) = item {
        let mut archived = db
            .prepare("SELECT day,ask FROM economy_daily_asks WHERE market=? AND item=? AND day<?")
            .map_err(err)?;
        let mut rows = archived.query(params![market, id, today]).map_err(err)?;
        while let Some(row) = rows.next().map_err(err)? {
            daily.insert(
                (id, row.get(0).map_err(err)?),
                (row.get(1).map_err(err)?, false),
            );
        }
    }
    for (key, mut asks) in per_day {
        daily.insert(key, (median(&mut asks), false));
    }
    for ((id, t), (ask, bulk)) in daily {
        result
            .items
            .entry(id)
            .or_default()
            .days
            .push((t, ask, bulk));
    }
    for (id, mut asks) in recent {
        result.items.entry(id).or_default().recent = Some(median(&mut asks));
    }
    Ok(hours)
}

#[derive(Serialize)]
pub struct ItemPrices {
    hours: Vec<(i64, i64)>,
    days: Vec<(i64, f64, bool)>,
    readings: Vec<super::distribution::Reading>,
}

#[tauri::command]
pub async fn economy_item_prices(app: AppHandle, house: House, item: i64) -> Result<ItemPrices> {
    let path = db_path(&app)?;
    let market = house.key()?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut db = open(path)?;
        let tx = db.transaction().map_err(err)?;
        let mut evidence = MarketEvidence::default();
        let at = now();
        let hours = price_evidence(&tx, &market, at, Some(item), &mut evidence)?;
        Ok(ItemPrices {
            hours,
            days: evidence.items.remove(&item).unwrap_or_default().days,
            readings: super::distribution::readings(&tx, &market, item, at)?,
        })
    })
    .await
    .map_err(err)?
}

fn read(db: &Connection, market: &str, at: i64) -> Result<MarketEvidence> {
    let mut result = MarketEvidence::default();
    price_evidence(db, market, at, None, &mut result)?;

    for (is_proxy,sql) in [(false,"SELECT item,ask,AVG(units),COUNT(*) FROM economy_sales WHERE market=?1 AND hour BETWEEN ?2 AND ?3 GROUP BY item,ask"),
       // Within each kind the primary key makes MAX(bucket) unique. SQLite takes
       // ask and demand from that row. Pair the two samples by grouping once more.
       (true,"WITH latest AS (
           SELECT item,bucket/3600 h,kind,ask,demand,MAX(bucket) FROM observations
           WHERE market=?1 AND bucket BETWEEN ?2 AND ?3 AND (kind='live' OR (kind='rate' AND hours>=12))
           GROUP BY item,bucket/3600,kind
         ), pairs AS (
           SELECT item,MAX(CASE WHEN kind='live' THEN ask END) ask,
                  MAX(CASE WHEN kind='rate' THEN demand END) demand
           FROM latest GROUP BY item,h HAVING COUNT(*)=2
         ) SELECT item,ask,AVG(demand)/24.0,COUNT(*) FROM pairs GROUP BY item,ask")] {
        let mut stmt=db.prepare(sql).map_err(err)?;
        let mut rows=stmt.query(params![market,at-30*DAY,at]).map_err(err)?;
        while let Some(r)=rows.next().map_err(err)? {
            let item=result.items.entry(r.get(0).map_err(err)?).or_default();
            let sample=(r.get(1).map_err(err)?,r.get(2).map_err(err)?,r.get(3).map_err(err)?);
            if is_proxy {item.proxy.push(sample)} else {item.sales.push(sample)}
        }
    }
    let mut stmt=db.prepare("SELECT commodity,COUNT(*),SUM(seconds),MAX(seconds),MAX(stamp) FROM economy_intervals WHERE market=? AND stamp BETWEEN ? AND ? GROUP BY commodity").map_err(err)?;
    let mut rows = stmt.query(params![market, at - 7 * DAY, at]).map_err(err)?;
    while let Some(r) = rows.next().map_err(err)? {
        result.coverage[usize::from(r.get::<_, bool>(0).map_err(err)?)] = [
            r.get(1).map_err(err)?,
            r.get(2).map_err(err)?,
            r.get(3).map_err(err)?,
            r.get(4).map_err(err)?,
        ];
    }
    let mut stmt=db.prepare("SELECT item,commodity,price,SUM(units) FROM economy_arrivals WHERE market=? AND stamp BETWEEN ? AND ? GROUP BY item,commodity,price").map_err(err)?;
    let mut rows = stmt.query(params![market, at - 7 * DAY, at]).map_err(err)?;
    while let Some(r) = rows.next().map_err(err)? {
        result
            .items
            .entry(r.get(0).map_err(err)?)
            .or_default()
            .arrivals
            .push((
                r.get(1).map_err(err)?,
                r.get(2).map_err(err)?,
                r.get(3).map_err(err)?,
            ));
    }
    Ok(result)
}

pub(super) fn invalidate(db: &Connection, market: &str) -> Result<()> {
    db.execute(
        "INSERT INTO economy_ranking_cache(market,revision) VALUES (?,1)
        ON CONFLICT(market) DO UPDATE SET revision=revision+1,bucket=NULL,evidence=NULL",
        [market],
    )
    .map_err(err)?;
    Ok(())
}

fn cached_read(db: &mut Connection, market: &str, at: i64) -> Result<String> {
    // Rolling evidence windows expire even without new observations, including at UTC midnight.
    let bucket = at / 300;
    let tx = db.transaction().map_err(err)?;
    let (revision, cached) = tx.query_row(
        "SELECT revision,CASE WHEN bucket=?2 THEN evidence END FROM economy_ranking_cache WHERE market=?1",
        params![market, bucket], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<String>>(1)?))
    ).optional().map_err(err)?.unwrap_or_default();
    if let Some(body) = cached {
        return Ok(body);
    }
    let body = serde_json::to_string(&read(&tx, market, at)?).map_err(err)?;
    tx.commit().map_err(err)?;
    // A capture or backfill may have committed while this read held its snapshot.
    db.execute(
        "INSERT INTO economy_ranking_cache VALUES (?1,?2,?3,?4)
        ON CONFLICT(market) DO UPDATE SET bucket=excluded.bucket,evidence=excluded.evidence
        WHERE revision=excluded.revision AND (bucket IS NULL OR bucket<=excluded.bucket)",
        params![market, revision, bucket, body],
    )
    .map_err(err)?;
    Ok(body)
}

#[tauri::command]
pub async fn economy_read(app: AppHandle, house: House) -> Result<tauri::ipc::Response> {
    let path = db_path(&app)?;
    let market = house.key()?;
    tauri::async_runtime::spawn_blocking(move || {
        cached_read(&mut open(path)?, &market, now()).map(tauri::ipc::Response::new)
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(id: &str, item: i64, units: i64) -> Lot {
        (false, id.to_string(), item, 100, units)
    }
    #[test]
    fn cached_rankings_survive_reopen_and_expire_on_capture_or_window_change() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("rankings.db");
        let mut db = open(path.clone()).unwrap();
        let at = 20000 * DAY;
        let empty = cached_read(&mut db, "a", at).unwrap();
        let mut db = open(path).unwrap();
        assert_eq!(cached_read(&mut db, "a", at + 1).unwrap(), empty);
        assert_eq!(db.total_changes(), 0);
        super::super::record(&mut db, "a", super::super::tests::capture(at + 2), at + 3).unwrap();
        let current = cached_read(&mut db, "a", at + 3).unwrap();
        assert_ne!(current, empty);
        assert_eq!(cached_read(&mut db, "b", at + 3).unwrap(), empty);
        let writes = db.total_changes();
        super::super::record(&mut db, "a", super::super::tests::capture(at + 2), at + 4).unwrap();
        assert_eq!(cached_read(&mut db, "a", at + 4).unwrap(), current);
        assert_eq!(db.total_changes(), writes);
        assert_ne!(cached_read(&mut db, "a", at + DAY + 3).unwrap(), current);
    }
    #[test]
    fn hourly_proxy_pairs_the_latest_eligible_price_and_rate_once_per_hour() {
        let mut db = open(":memory:".into()).unwrap();
        let at = 20000 * DAY;
        for (stamp, ask, rate, hours) in [
            (1, 7, 240, 24),
            (30, 8, 96, 12),
            (90, 9, 999, 1),
            (HOUR, 9, 0, 20),
            (2 * HOUR, 11, 999, 1),
        ] {
            let mut capture = super::super::tests::capture(at + stamp);
            capture.rows[0][2..8].fill(ask);
            capture.rates = vec![[77, rate, hours]];
            super::super::record(&mut db, "a", capture, at + stamp + 1).unwrap();
        }
        let evidence = read(&db, "a", at + 3 * HOUR).unwrap();
        assert_eq!(evidence.items[&77].proxy, [(9, 2., 2)]);
    }
    #[test]
    fn arrivals_use_distinct_publications_and_keep_suffixes_and_houses_separate() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("../history.sql")).unwrap();
        db.execute_batch(include_str!("economy.sql")).unwrap();
        db.execute_batch(include_str!("distribution.sql")).unwrap();
        db.execute_batch(include_str!("daily_asks.sql")).unwrap();
        let t = 20000 * DAY + 100;
        record_book(
            &db,
            "a",
            false,
            t,
            &[sample("1", -51, 3), sample("2", -52, 5)],
        )
        .unwrap();
        record_book(&db, "b", false, t, &[sample("9", -51, 20)]).unwrap();
        record_book(
            &db,
            "a",
            false,
            t + 600,
            &[sample("1", -51, 2), sample("3", -52, 5)],
        )
        .unwrap();
        record_book(&db, "a", false, t + 600, &[sample("4", -51, 30)]).unwrap();
        record_book(&db, "a", false, t + 200, &[]).unwrap();
        let data = read(&db, "a", t + 610).unwrap();
        assert_eq!(data.coverage[0], [1, 600, 600, t + 600]);
        assert!(data.items[&-51].arrivals.is_empty());
        assert_eq!(data.items[&-52].arrivals, vec![(0, 100, 5)]);
        assert_eq!(data.items[&-52].recent, Some(100.));
        let mut item = MarketEvidence::default();
        let hours = price_evidence(&db, "a", t + 610, Some(-52), &mut item).unwrap();
        assert_eq!(hours, [(t + 600, 100)]);
        assert_eq!(item.items.len(), 1);
        assert_eq!(item.items[&-52].days, data.items[&-52].days);
        assert!(read(&db, "b", t + 610).unwrap().items[&-51]
            .arrivals
            .is_empty());
        record_book(&db, "a", false, t + 4 * HOUR, &[sample("5", -51, 90)]).unwrap();
        let data = read(&db, "a", t + 4 * HOUR).unwrap();
        assert_eq!(data.coverage[0][0], 1);
        assert!(data.items[&-51].arrivals.is_empty());
    }
    #[test]
    fn seasonality_keeps_daily_prices_after_hourly_detail_expires() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("history.db");
        let mut db = open(path.clone()).unwrap();
        let t = 20000 * DAY;
        for (delta, ask, variant_ask) in [(10, 20, 33), (20, 40, 35), (HOUR + 15, 41, 38)] {
            let stamp = t + delta;
            let mut capture = super::super::tests::capture(stamp);
            capture.distributions = Some(vec![(77, stamp, 1, [ask; 5], vec![[ask, ask, 1]])]);
            capture.lots = Some(vec![(false, "lot".into(), -51, variant_ask, 1)]);
            super::super::record(&mut db, "a", capture, stamp + 2).unwrap();
        }
        for (market, stamp, ask) in [("a", t, 2), ("a", t - 400 * DAY, 7), ("b", t, 400)] {
            db.execute(
                "INSERT INTO observations (market,item,bucket,observed,kind,ask)
                VALUES (?1,77,?2,?2,'bulk',?3)",
                params![market, stamp, ask],
            )
            .unwrap();
        }
        let at = t + 365 * DAY;
        let item_days = |db: &Connection, market, id| {
            let mut evidence = MarketEvidence::default();
            let hours = price_evidence(db, market, at, Some(id), &mut evidence).unwrap();
            assert!(hours.is_empty());
            evidence.items.remove(&id).unwrap().days
        };
        let expected = [(t - 400 * DAY, 7., true), (t, 40.5, false)];
        assert_eq!(item_days(&db, "a", 77), expected);
        assert_eq!(item_days(&db, "a", -51), [(t, 36.5, false)]);
        super::super::retain(&db, at).unwrap();
        drop(db);
        let db = open(path).unwrap();
        super::super::retain(&db, at + DAY).unwrap();
        assert_eq!(item_days(&db, "a", 77), expected);
        assert_eq!(item_days(&db, "a", -51), [(t, 36.5, false)]);
        assert_eq!(item_days(&db, "b", 77), [(t, 400., true)]);
        assert!(read(&db, "a", at).unwrap().items.is_empty());
    }
    #[test]
    fn reopening_v1_preserves_history_and_computes_one_typical_ask_per_completed_day() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("history.db");
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../history.sql")).unwrap();
        db.pragma_update(None, "user_version", 1).unwrap();
        let t = 20000 * DAY;
        for (stamp, price, kind) in [
            (t, 2, "bulk"),
            (t + 10, 100, "live"),
            (t + HOUR, 200, "live"),
            (t + 2 * HOUR, 400, "hour"),
            (t + DAY, 3, "bulk"),
        ] {
            db.execute(
                "INSERT INTO observations (market,item,bucket,observed,ask,kind)
                VALUES ('a',1,?1,?1,?2,?3)",
                params![stamp, price, kind],
            )
            .unwrap();
        }
        drop(db);
        let db = open(path).unwrap();
        let evidence = read(&db, "a", t + 2 * DAY).unwrap();
        assert_eq!(
            evidence.items[&1].days,
            [(t, 200., false), (t + DAY, 3., true)]
        );
    }
}
