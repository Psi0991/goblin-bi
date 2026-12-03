use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};
mod distribution;
pub mod economy;

const DAY: i64 = 86400;
const HOUR: i64 = 3600;
type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
fn db_path(app: &AppHandle) -> Result<PathBuf> {
    let folder = app.path().app_local_data_dir().map_err(err)?;
    std::fs::create_dir_all(&folder).map_err(err)?;
    Ok(folder.join("market-history.sqlite3"))
}
fn open(path: PathBuf) -> Result<Connection> {
    // A live capture, a cached chart read and first-run backfill can all arrive at startup.
    // Only one connection may switch a newly created SQLite database into WAL mode.
    static INITIALIZE: Mutex<()> = Mutex::new(());
    let _init = INITIALIZE
        .lock()
        .map_err(|_| "Could not initialize market history.")?;
    let mut db = Connection::open(path).map_err(err)?;
    db.busy_timeout(Duration::from_secs(15)).map_err(err)?;
    let version: i64 = db
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .map_err(err)?;
    if version == 0 {
        let mode: String = db
            .pragma_query_value(None, "journal_mode", |r| r.get(0))
            .map_err(err)?;
        if !mode.eq_ignore_ascii_case("wal") {
            db.pragma_update(None, "journal_mode", "WAL").map_err(err)?;
        }
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(err)?;
        tx.execute_batch(include_str!("history.sql")).map_err(err)?;
        tx.execute("UPDATE observations SET bucket=observed WHERE kind IN ('live','rate') AND bucket<>observed", []).map_err(err)?;
        tx.pragma_update(None, "user_version", 1).map_err(err)?;
        tx.commit().map_err(err)?;
    } else if version > 6 {
        return Err("This history database requires a newer Goblin BI version.".into());
    }
    if version < 2 {
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(err)?;
        tx.execute_batch(include_str!("history/economy.sql"))
            .map_err(err)?;
        tx.pragma_update(None, "user_version", 2).map_err(err)?;
        tx.commit().map_err(err)?;
    }
    if version < 3 {
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(err)?;
        tx.execute_batch(include_str!("history/ranking.sql"))
            .map_err(err)?;
        tx.pragma_update(None, "user_version", 3).map_err(err)?;
        tx.commit().map_err(err)?;
    }
    if version < 4 {
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(err)?;
        tx.execute_batch(include_str!("history/distribution.sql"))
            .map_err(err)?;
        tx.pragma_update(None, "user_version", 4).map_err(err)?;
        tx.commit().map_err(err)?;
    }
    if version < 5 {
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(err)?;
        // Another desktop instance can finish the upgrade while this connection waits for its write lock.
        let has_depth: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('observations') WHERE name='depth5')",
            [], |r| r.get(0),
        ).map_err(err)?;
        if !has_depth {
            tx.execute_batch(
                "ALTER TABLE observations ADD COLUMN depth5 INTEGER;
                DELETE FROM downloads WHERE item>0 AND error IS NULL;",
            )
            .map_err(err)?;
        }
        tx.pragma_update(None, "user_version", 5).map_err(err)?;
        tx.commit().map_err(err)?;
    }
    if version < 6 {
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(err)?;
        tx.execute_batch(include_str!("history/daily_asks.sql"))
            .map_err(err)?;
        tx.pragma_update(None, "user_version", 6).map_err(err)?;
        tx.commit().map_err(err)?;
    }
    db.pragma_update(None, "synchronous", "NORMAL")
        .map_err(err)?;
    Ok(db)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct House {
    region: String,
    ruleset_id: u32,
    auction_house_id: u32,
}
impl House {
    fn key(&self) -> Result<String> {
        if !matches!(self.region.as_str(), "us" | "eu" | "kr" | "tw")
            || !matches!(
                (self.ruleset_id, self.auction_house_id),
                (1, 110 | 113 | 116) | (2, 111 | 114 | 117) | (3, 119..=121) | (15, 123..=125)
            )
        {
            return Err("Unknown history market.".into());
        }
        Ok(format!(
            "{}-{}-{}",
            self.region, self.ruleset_id, self.auction_house_id
        ))
    }
}
#[derive(Default, Serialize)]
pub struct Point {
    item: u32,
    bucket: i64,
    kind: String,
    observed: i64,
    ask: Option<i64>,
    p5: Option<i64>,
    p25: Option<i64>,
    p50: Option<i64>,
    p75: Option<i64>,
    p95: Option<i64>,
    listed: Option<i64>,
    at_ask: Option<i64>,
    demand: Option<i64>,
    hours: Option<i64>,
    #[serde(skip)]
    depth5: Option<i64>,
}
fn store(db: &Connection, key: &str, p: &Point) -> Result<()> {
    let mut st=db.prepare_cached("INSERT INTO observations
        (market,item,bucket,kind,observed,ask,p5,p25,p50,p75,p95,listed,at_ask,demand,hours,depth5)
        VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
        ON CONFLICT(market,item,bucket,kind) DO UPDATE SET observed=excluded.observed,ask=excluded.ask,
        p5=excluded.p5,p25=excluded.p25,p50=excluded.p50,p75=excluded.p75,p95=excluded.p95,listed=excluded.listed,
        at_ask=excluded.at_ask,demand=excluded.demand,hours=excluded.hours,depth5=excluded.depth5
        WHERE excluded.observed>observations.observed OR (excluded.observed=observations.observed
            AND observations.depth5 IS NULL AND excluded.depth5 IS NOT NULL)").map_err(err)?;
    st.execute(params![
        key, p.item, p.bucket, p.kind, p.observed, p.ask, p.p5, p.p25, p.p50, p.p75, p.p95,
        p.listed, p.at_ask, p.demand, p.hours, p.depth5
    ])
    .map_err(err)?;
    Ok(())
}
// Roll complete UTC days before removing hourly rows. Daily minima and means are display summaries.
fn retain(db: &Connection, at: i64) -> Result<()> {
    let cutoff = at / DAY * DAY - 30 * DAY;
    economy::archive_daily_asks(db, cutoff)?;
    db.execute("INSERT OR REPLACE INTO observations (market,item,bucket,kind,observed,ask,p5,p25,p50,p75,p95,listed,at_ask,demand,hours)
        SELECT market,item,bucket/86400*86400,kind||'Day',MAX(observed),MIN(ask),ROUND(AVG(p5)),ROUND(AVG(p25)),
        ROUND(AVG(p50)),ROUND(AVG(p75)),ROUND(AVG(p95)),ROUND(AVG(listed)),NULL,ROUND(AVG(demand)),MIN(hours)
        FROM observations WHERE kind IN ('live','hour','rate') AND bucket<?1 GROUP BY market,item,bucket/86400,kind",
        [cutoff]).map_err(err)?;
    db.execute(
        "DELETE FROM observations WHERE kind IN ('live','hour','rate') AND bucket<?1",
        [cutoff],
    )
    .map_err(err)?;
    db.execute(
        "DELETE FROM publications WHERE MAX(auctions,commodities)<?1",
        [cutoff],
    )
    .map_err(err)?;
    Ok(())
}
#[derive(Deserialize)]
pub struct Capture {
    auctions: i64,
    commodities: i64,
    // item, publication time, lowest, P5/P25/P50/P75/P95, total units, units at the lowest ask.
    rows: Vec<[i64; 10]>,
    distributions: Option<Vec<distribution::Capture>>,
    rates: Vec<[i64; 3]>,
    rate_at: Option<i64>,
    lots: Option<Vec<economy::Lot>>,
    sales: Option<Vec<[i64; 4]>>,
}
fn record(db: &mut Connection, key: &str, capture: Capture, at: i64) -> Result<()> {
    let before = db.total_changes();
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(err)?;
    let valid_time = |t: i64| t >= at / DAY * DAY - 30 * DAY && t <= at + 300;
    if let Some(distributions) = capture.distributions {
        distribution::store(
            &tx,
            key,
            capture.auctions,
            capture.commodities,
            at,
            distributions,
        )?;
    }
    if let Some(lots) = &capture.lots {
        for (commodity, stamp) in [(false, capture.auctions), (true, capture.commodities)] {
            if valid_time(stamp) {
                economy::record_book(&tx, key, commodity, stamp, lots)?;
            }
        }
        economy::prune(&tx, at)?;
    }
    if valid_time(capture.auctions) || valid_time(capture.commodities) {
        let new = tx
            .execute(
                "INSERT OR IGNORE INTO publications VALUES (?1,?2,?3)",
                params![key, capture.auctions, capture.commodities],
            )
            .map_err(err)?;
        if new != 0 {
            for [id, t, ask, p5, p25, p50, p75, p95, listed, at_ask] in capture.rows {
                if !valid_time(t) || (t != capture.auctions && t != capture.commodities) {
                    continue;
                }
                let item = u32::try_from(id).map_err(err)?;
                if item == 0
                    || ask <= 0
                    || listed < at_ask
                    || at_ask <= 0
                    || ![ask, p5, p25, p50, p75, p95].is_sorted()
                {
                    return Err("Invalid live price summary.".into());
                }
                store(
                    &tx,
                    key,
                    &Point {
                        item,
                        bucket: t,
                        kind: "live".into(),
                        observed: t,
                        ask: Some(ask),
                        p5: Some(p5),
                        p25: Some(p25),
                        p50: Some(p50),
                        p75: Some(p75),
                        p95: Some(p95),
                        listed: Some(listed),
                        at_ask: Some(at_ask),
                        ..Default::default()
                    },
                )?;
            }
        }
    }
    if let Some(t) = capture.rate_at.filter(|t| valid_time(*t)) {
        if let Some(sales) = capture.sales {
            let end = t / HOUR * HOUR;
            let mut statement = tx
                .prepare_cached(
                    "INSERT INTO economy_sales VALUES (?,?,?,?,?)
                ON CONFLICT(market,item,hour) DO UPDATE SET ask=excluded.ask,units=excluded.units
                WHERE ask<>excluded.ask OR units<>excluded.units",
                )
                .map_err(err)?;
            for [id, h, ask, units] in sales {
                if id > 0
                    && h % HOUR == 0
                    && (end - 23 * HOUR..=end).contains(&h)
                    && ask > 0
                    && units >= 0
                {
                    statement
                        .execute(params![key, id, h, ask, units])
                        .map_err(err)?;
                }
            }
        }
        for [id, demand, hours] in capture.rates {
            if demand < 0 || !(1..=24).contains(&hours) {
                continue;
            }
            store(
                &tx,
                key,
                &Point {
                    item: u32::try_from(id).map_err(err)?,
                    bucket: t,
                    kind: "rate".into(),
                    observed: t,
                    demand: Some(demand),
                    hours: Some(hours),
                    ..Default::default()
                },
            )?;
        }
    }
    retain(&tx, at)?;
    if tx.total_changes() != before {
        economy::invalidate(&tx, key)?;
    }
    tx.commit().map_err(err)
}
#[tauri::command]
pub async fn history_record(app: AppHandle, house: House, capture: Capture) -> Result<()> {
    let path = db_path(&app)?;
    let key = house.key()?;
    tauri::async_runtime::spawn_blocking(move || record(&mut open(path)?, &key, capture, now()))
        .await
        .map_err(err)?
}
#[tauri::command]
pub async fn history_read(app: AppHandle, house: House, ids: Vec<u32>) -> Result<Vec<Point>> {
    if ids.len() > 128 {
        return Err("Too many items in a recipe.".into());
    }
    let path = db_path(&app)?;
    let key = house.key()?;
    tauri::async_runtime::spawn_blocking(move || {
        let db = open(path)?;
        let mut st = db
            .prepare(
                "SELECT item,bucket,kind,observed,ask,p5,p25,p50,p75,p95,listed,at_ask,demand,hours
            FROM observations WHERE market=? AND item=? AND bucket>=? ORDER BY bucket",
            )
            .map_err(err)?;
        let mut result = vec![];
        for id in ids {
            let rows = st
                .query_map(params![key, id, now() / DAY * DAY - 90 * DAY], |r| {
                    Ok(Point {
                        item: r.get(0)?,
                        bucket: r.get(1)?,
                        kind: r.get(2)?,
                        observed: r.get(3)?,
                        ask: r.get(4)?,
                        p5: r.get(5)?,
                        p25: r.get(6)?,
                        p50: r.get(7)?,
                        p75: r.get(8)?,
                        p95: r.get(9)?,
                        listed: r.get(10)?,
                        at_ask: r.get(11)?,
                        demand: r.get(12)?,
                        hours: r.get(13)?,
                        ..Default::default()
                    })
                })
                .map_err(err)?;
            for row in rows {
                result.push(row.map_err(err)?)
            }
        }
        Ok(result)
    })
    .await
    .map_err(err)?
}

fn number(value: &Value) -> Option<i64> {
    value.as_i64().filter(|v| *v >= 0)
}
fn field(fields: &[Value], row: &Value, name: &str) -> Option<i64> {
    fields
        .iter()
        .position(|v| v.as_str() == Some(name))
        .and_then(|i| number(&row[i]))
}
fn bulk(db: &Connection, key: &str, house: &House, doc: &Value, at: i64) -> Result<()> {
    if doc["region"] != house.region || doc["house"] != house.auction_house_id || doc["res"] != "1d"
    {
        return Err("Daily history belongs to a different market.".into());
    }
    let fields = doc["fields"].as_array().ok_or("Missing daily fields.")?;
    let days = doc["days"].as_array().ok_or("Missing UTC days.")?;
    let items = doc["items"]
        .as_object()
        .ok_or("Missing daily item history.")?;
    if !["minp", "med", "qty"]
        .iter()
        .all(|name| fields.iter().any(|v| v == name))
    {
        return Err("Unknown daily price fields.".into());
    }
    let published = number(&doc["ts"]).ok_or("Missing daily publication time.")?;
    for (id, values) in items {
        let item = id.parse::<u32>().map_err(err)?;
        let rows = values.as_array().ok_or("Invalid daily observations.")?;
        if rows.len() != days.len() {
            return Err("Daily history dates do not match the prices.".into());
        }
        for (d, row) in days.iter().zip(rows) {
            let day = d.as_i64().ok_or("Invalid UTC day.")?;
            if day % DAY != 0 || day > at || row.is_null() {
                continue;
            }
            store(
                db,
                key,
                &Point {
                    item,
                    bucket: day,
                    kind: "bulk".into(),
                    observed: published,
                    ask: field(fields, row, "minp"),
                    p50: field(fields, row, "med"),
                    listed: field(fields, row, "qty"),
                    ..Default::default()
                },
            )?;
        }
    }
    Ok(())
}
fn item_history(
    db: &Connection,
    key: &str,
    provider_key: &str,
    id: u32,
    doc: &Value,
    at: i64,
) -> Result<()> {
    if doc["house"]["key"] != provider_key || doc["item"]["id"] != id {
        return Err("Item history belongs to a different market or item.".into());
    }
    let series = &doc["series"];
    let times = series["t"]
        .as_array()
        .ok_or("Missing hourly observations.")?;
    for name in ["ask", "median", "listed", "sold"] {
        if series[name].as_array().map(Vec::len) != Some(times.len()) {
            return Err(format!("Missing hourly {name} observations."));
        }
    }
    let mut buckets = BTreeMap::new();
    for (i, t) in times.iter().enumerate() {
        let stamp = t.as_i64().ok_or("Invalid hourly timestamp.")? / 1000;
        if stamp <= 0 || stamp > at + 300 {
            continue;
        }
        let hour = stamp / HOUR * HOUR;
        if buckets
            .get(&hour)
            .is_none_or(|&(previous, _)| stamp >= previous)
        {
            buckets.insert(hour, (stamp, i));
        }
    }
    for (&hour, &(stamp, i)) in &buckets {
        if hour < at / DAY * DAY - 30 * DAY {
            continue;
        }
        if let (Some(ask), Some(sold)) = (number(&series["ask"][i]), number(&series["sold"][i])) {
            if ask > 0 {
                db.execute(
                    "INSERT OR REPLACE INTO economy_sales VALUES (?,?,?,?,?)",
                    params![key, id, hour, ask, sold],
                )
                .map_err(err)?;
            }
        }
        let volumes = buckets
            .range(hour - 23 * HOUR..=hour)
            .filter_map(|(_, (_, j))| number(&series["sold"][*j]));
        let (total, hours) =
            volumes.fold((0i64, 0i64), |(sum, n), v| (sum.saturating_add(v), n + 1));
        let listed = number(&series["listed"][i]);
        let depth5 = series["depth5"]
            .as_array()
            .filter(|v| v.len() == times.len())
            .and_then(|v| number(&v[i]))
            .filter(|&n| n > 0 && listed.is_some_and(|total| n <= total));
        store(
            db,
            key,
            &Point {
                item: id,
                bucket: hour,
                kind: "hour".into(),
                observed: stamp,
                ask: number(&series["ask"][i]),
                p50: number(&series["median"][i]),
                listed,
                depth5,
                demand: (hours > 0)
                    .then(|| total.saturating_mul(24).saturating_add(hours / 2) / hours),
                hours: (hours > 0).then_some(hours),
                ..Default::default()
            },
        )?;
    }
    if let (Some(fields), Some(rows)) = (
        doc["daily"]["f"].as_array(),
        doc["daily"]["rows"].as_array(),
    ) {
        for row in rows {
            let day = field(fields, row, "d").ok_or("Missing daily candle time.")? / 1000;
            if day % DAY != 0 || day > at {
                continue;
            }
            store(
                db,
                key,
                &Point {
                    item: id,
                    bucket: day,
                    kind: "candle".into(),
                    observed: at,
                    listed: field(fields, row, "listed"),
                    demand: field(fields, row, "vol"),
                    ..Default::default()
                },
            )?;
        }
    }
    Ok(())
}

#[derive(Default)]
pub struct Downloads(tokio::sync::Mutex<()>);

// One persisted claim per feed prevents duplicate downloads across refreshes and app restarts.
fn claim(db: &mut Connection, key: &str, id: u32, at: i64) -> Result<bool> {
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(err)?;
    let last: Option<(i64, Option<String>)> = tx
        .query_row(
            "SELECT attempted,error FROM downloads WHERE market=? AND item=?",
            params![key, id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(err)?;
    if let Some((previous, message)) = last {
        let interval = if id == 0 && message.is_none() {
            DAY
        } else {
            HOUR
        };
        if previous <= at && at - previous < interval {
            return match message {
                Some(s) => Err(s),
                None => Ok(false),
            };
        }
    }
    tx.execute(
        "INSERT OR REPLACE INTO downloads VALUES (?,?,?,?)",
        params![
            key,
            id,
            at,
            "History download was interrupted. It can retry after one hour."
        ],
    )
    .map_err(err)?;
    tx.commit().map_err(err)?;
    Ok(true)
}

#[tauri::command]
pub async fn history_backfill(
    app: AppHandle,
    downloads: State<'_, Downloads>,
    house: House,
    item: Option<u32>,
) -> Result<()> {
    let key = house.key()?;
    if !matches!(house.region.as_str(), "us" | "eu") {
        return Ok(());
    }
    if item == Some(0) {
        return Err("Invalid item ID.".into());
    }
    let id = item.unwrap_or(0);
    let path = db_path(&app)?;
    let _guard = downloads.0.lock().await;
    let mut db = open(path)?;
    if !claim(&mut db, &key, id, now())? {
        return Ok(());
    }
    let provider_key = format!("{}-2-{}", house.region, house.auction_house_id);
    let url = match item {
        Some(id) => format!("https://auctionhouse.tk.gg/api/m/{provider_key}/item/{id}?hours=720"),
        None => format!(
            "https://umbralmarket.com/api/forever/v1/history?region={}&house={}",
            house.region, house.auction_house_id
        ),
    };
    let result: Result<()> = async {
        let http = reqwest::Client::builder()
            .user_agent(concat!(
                "GoblinBI/",
                env!("CARGO_PKG_VERSION"),
                " (desktop auction history)"
            ))
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(45))
            .build()
            .map_err(err)?;
        let resp = http
            .get(url)
            .send()
            .await
            .map_err(|_| "History provider could not be reached.")?;
        if id != 0 && resp.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(());
        }
        if !resp.status().is_success() {
            return Err(format!(
                "History provider returned HTTP {}.",
                resp.status().as_u16()
            ));
        }
        let doc: Value = resp
            .json()
            .await
            .map_err(|_| "History provider returned unreadable data.")?;
        let tx = db.transaction().map_err(err)?;
        let before = tx.total_changes();
        if id == 0 {
            bulk(&tx, &key, &house, &doc, now())?
        } else {
            item_history(&tx, &key, &provider_key, id, &doc, now())?
        }
        retain(&tx, now())?;
        if tx.total_changes() != before {
            economy::invalidate(&tx, &key)?;
        }
        tx.commit().map_err(err)
    }
    .await;
    db.execute(
        "UPDATE downloads SET error=? WHERE market=? AND item=?",
        params![result.as_ref().err(), key, id],
    )
    .map_err(err)?;
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn distinct_publications_in_one_hour_remain_separate() {
        let mut db = open(":memory:".into()).unwrap();
        let t = 20000 * DAY;
        for stamp in [t + 1, t + 600, t + 600] {
            record(&mut db, "us-2-114", capture(stamp), t + 700).unwrap();
        }
        let count: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM observations WHERE kind='live'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(count, 2);
    }
    #[test]
    fn concurrent_first_open_can_capture_and_read_the_same_database() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("history.sqlite3");
        let start = std::sync::Barrier::new(6);
        std::thread::scope(|scope| {
            for n in 0..6 {
                let path = path.clone();
                let start = &start;
                scope.spawn(move || {
                    start.wait();
                    let mut db = open(path).unwrap();
                    if n % 2 == 0 {
                        record(&mut db, "us-2-114", capture(20000 * DAY), 20000 * DAY + 2).unwrap();
                    }
                    let version: i64 = db
                        .pragma_query_value(None, "user_version", |r| r.get(0))
                        .unwrap();
                    assert_eq!(version, 6);
                });
            }
        });
        let db = open(path).unwrap();
        let n: i64 = db
            .query_row("SELECT COUNT(*) FROM publications", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1);
    }
    pub(super) fn capture(t: i64) -> Capture {
        Capture {
            auctions: t,
            commodities: t + 1,
            rows: vec![[77, t, 10, 10, 10, 12, 20, 20, 13, 4]],
            distributions: None,
            rates: vec![[77, 0, 21]],
            rate_at: Some(t),
            lots: None,
            sales: None,
        }
    }
    #[test]
    fn persists_isolates_and_rolls_up_once() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("history.sqlite3");
        let t = 20000 * DAY;
        let mut db = open(path.clone()).unwrap();
        record(&mut db, "us-2-114", capture(t), t + 2).unwrap();
        record(&mut db, "us-2-114", capture(t), t + 3).unwrap();
        record(&mut db, "eu-2-114", capture(t), t + 3).unwrap();
        drop(db);
        let mut db = open(path).unwrap();
        let count =
            |db: &Connection, sql: &str| db.query_row(sql, [], |r| r.get::<_, i64>(0)).unwrap();
        assert_eq!(count(&db, "SELECT count(*) FROM publications"), 2);
        assert_eq!(count(&db, "SELECT count(*) FROM observations"), 4);
        let mut broken = capture(t + HOUR);
        broken.rows.push([78, t + HOUR, 0, 0, 0, 0, 0, 0, 1, 1]);
        assert!(record(&mut db, "us-2-114", broken, t + HOUR + 5).is_err());
        assert_eq!(count(&db, "SELECT count(*) FROM publications"), 2);
        record(&mut db, "us-2-114", capture(t + 31 * DAY), t + 31 * DAY + 2).unwrap();
        assert_eq!(
            count(
                &db,
                "SELECT count(*) FROM observations WHERE kind='liveDay'"
            ),
            2
        );
        assert_eq!(
            count(
                &db,
                "SELECT demand FROM observations WHERE kind='rateDay' LIMIT 1"
            ),
            0
        );
        assert_eq!(
            count(&db, "SELECT count(*) FROM observations WHERE kind='live'"),
            1
        );
    }
    #[test]
    fn validates_market_and_uses_measured_hours_for_backfill() {
        let mut db = open(":memory:".into()).unwrap();
        let at = 20000 * DAY;
        let doc = json!({"house":{"key":"us-2-114"},"item":{"id":1},
            "series":{"t":[(at-2*HOUR)*1000,at*1000],"ask":[11,15],"listed":[100,99],"median":[12,16],"sold":[null,3]},
            "daily":{"f":["d","listed","vol"],"rows":[[at*1000,99,0]]}});
        assert!(item_history(&db, "us-2-114", "eu-2-114", 1, &doc, at).is_err());
        item_history(&db, "us-2-114", "us-2-114", 1, &doc, at).unwrap();
        let obs: (i64, i64) = db
            .query_row(
                "SELECT demand,hours FROM observations WHERE kind='hour' AND bucket=?",
                [at],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(obs, (72, 1));
        let doc = json!({"region":"us","house":114,"res":"1d","ts":at,"days":[at-DAY,at],
            "fields":["qty","med","minp"],"items":{"1":[null,[127,42,40]]}});
        let house = House {
            region: "us".into(),
            ruleset_id: 2,
            auction_house_id: 114,
        };
        bulk(&db, "us-2-114", &house, &doc, at).unwrap();
        let p: (i64, i64, i64) = db
            .query_row(
                "SELECT ask,p50,listed FROM observations WHERE kind='bulk'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(p, (40, 42, 127));
        assert!(claim(&mut db, "us-2-114", 1, at).unwrap());
        db.execute("UPDATE downloads SET error=NULL", []).unwrap();
        assert!(!claim(&mut db, "us-2-114", 1, at + 100).unwrap());
        assert!(claim(&mut db, "us-2-114", 1, at + HOUR).unwrap());
    }
}
