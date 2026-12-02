use super::{err, Result, DAY};
use rusqlite::{params, Connection};
use serde::Serialize;

// Exact economy item, publication time, units at the lowest ask, five quantiles, and up to eight price bands.
pub(super) type Capture = (i64, i64, i64, [i64; 5], Vec<[i64; 3]>);

pub(super) fn store(
    db: &Connection,
    market: &str,
    auctions: i64,
    commodities: i64,
    at: i64,
    captures: Vec<Capture>,
) -> Result<()> {
    let cutoff = at / DAY * DAY - 30 * DAY;
    let mut insert = db
        .prepare_cached(
            "INSERT INTO price_distributions
        (market,item,stamp,companion_stamp,ask,p5,p25,p50,p75,p95,listed,at_ask,bands)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(market,item,stamp) DO UPDATE SET
          (companion_stamp,ask,p5,p25,p50,p75,p95,listed,at_ask,bands)=
          (excluded.companion_stamp,excluded.ask,excluded.p5,excluded.p25,excluded.p50,
           excluded.p75,excluded.p95,excluded.listed,excluded.at_ask,excluded.bands)
        WHERE excluded.companion_stamp>price_distributions.companion_stamp",
        )
        .map_err(err)?;
    for (item, stamp, at_ask, quantiles, bands) in captures {
        if stamp < cutoff || stamp > at + 300 || (stamp != auctions && stamp != commodities) {
            continue;
        }
        if item == 0 || bands.is_empty() || bands.len() > 8 || !quantiles.is_sorted() {
            return Err("Invalid distribution snapshot.".into());
        }
        let ask = bands[0][0];
        let mut last = 0;
        let mut listed = 0i64;
        for &[low, high, units] in &bands {
            if low <= last || high < low || units < 0 {
                return Err("Invalid price band.".into());
            }
            last = high;
            listed = listed.checked_add(units).ok_or("Invalid unit count.")?;
        }
        if at_ask <= 0 || at_ask > bands[0][2] || quantiles[0] < ask || quantiles[4] > last {
            return Err("Invalid distribution summary.".into());
        }
        let [p5, p25, p50, p75, p95] = quantiles;
        // Two books can contribute listings to the same item. For the same timestamp keep
        // the most up-to-date pair that was available at that time, even after a retry.
        let companion = if stamp == auctions.max(commodities) {
            auctions.min(commodities)
        } else {
            0
        };
        insert
            .execute(params![
                market,
                item,
                stamp,
                companion,
                ask,
                p5,
                p25,
                p50,
                p75,
                p95,
                listed,
                at_ask,
                serde_json::to_string(&bands).map_err(err)?
            ])
            .map_err(err)?;
    }
    db.execute("DELETE FROM price_distributions WHERE stamp < ?", [cutoff])
        .map_err(err)?;
    Ok(())
}

#[derive(Serialize)]
pub(super) struct Reading {
    bucket: i64,
    observed: i64,
    kind: String,
    ask: i64,
    quantiles: [Option<i64>; 5],
    listed: Option<i64>,
    at_ask: Option<i64>,
    depth5: Option<i64>,
    bands: Option<Vec<[i64; 3]>>,
}

pub(super) fn readings(db: &Connection, market: &str, item: i64, at: i64) -> Result<Vec<Reading>> {
    let mut query = db
        .prepare(
            "SELECT stamp,stamp,'capture',ask,p5,p25,p50,p75,p95,listed,at_ask,bands,NULL
        FROM price_distributions WHERE market=?1 AND item=?2 AND stamp BETWEEN ?3 AND ?4
        UNION ALL SELECT bucket,observed,kind,ask,p5,p25,p50,p75,p95,listed,at_ask,NULL,depth5
        FROM observations WHERE market=?1 AND item=?2 AND bucket BETWEEN ?3 AND ?4 AND ask>0
            AND kind IN ('live','hour','bulk','liveDay','hourDay') ORDER BY 1",
        )
        .map_err(err)?;
    let mut rows = query
        .query(params![market, item, at / DAY * DAY - 30 * DAY, at])
        .map_err(err)?;
    let mut result = Vec::new();
    while let Some(r) = rows.next().map_err(err)? {
        let bands: Option<String> = r.get(11).map_err(err)?;
        result.push(Reading {
            bucket: r.get(0).map_err(err)?,
            observed: r.get(1).map_err(err)?,
            kind: r.get(2).map_err(err)?,
            ask: r.get(3).map_err(err)?,
            quantiles: [
                r.get(4).map_err(err)?,
                r.get(5).map_err(err)?,
                r.get(6).map_err(err)?,
                r.get(7).map_err(err)?,
                r.get(8).map_err(err)?,
            ],
            listed: r.get(9).map_err(err)?,
            at_ask: r.get(10).map_err(err)?,
            depth5: r.get(12).map_err(err)?,
            bands: bands
                .as_deref()
                .map(serde_json::from_str)
                .transpose()
                .map_err(err)?,
        });
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::{self, tests::capture};

    fn snapshot(item: i64, stamp: i64) -> Capture {
        (
            item,
            stamp,
            4,
            [10, 10, 12, 20, 20],
            vec![[10, 10, 4], [12, 12, 3], [20, 20, 6]],
        )
    }

    #[test]
    fn upgrading_v4_backfills_existing_hourly_counts_without_combining_snapshots() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("history.db");
        let db = Connection::open(&path).unwrap();
        db.execute_batch(include_str!("../history.sql")).unwrap();
        db.execute_batch(include_str!("economy.sql")).unwrap();
        db.execute_batch(include_str!("ranking.sql")).unwrap();
        db.execute_batch(include_str!("distribution.sql")).unwrap();
        db.pragma_update(None, "user_version", 4).unwrap();
        let t = 20000 * DAY;
        let house = "us-2-114";
        db.execute(
            "INSERT INTO observations (market,item,bucket,observed,kind,ask,listed,p50)
            VALUES (?,3355,?,?,'hour',50,2300,97)",
            params![house, t, t + 10],
        )
        .unwrap();
        db.execute(
            "INSERT INTO downloads VALUES (?,3355,?,NULL)",
            params![house, t],
        )
        .unwrap();
        drop(db);
        let mut db = history::open(path).unwrap();
        assert!(history::claim(&mut db, house, 3355, t + 300).unwrap());
        let mut doc = serde_json::json!({"house":{"key":house},"item":{"id":3355},"series":{
            "t":[(t+10)*1000],"ask":[50],"listed":[2300],"median":[97],"sold":[1],"depth5":[70]
        }});
        history::item_history(&db, house, house, 3355, &doc, t + 300).unwrap();
        let row = readings(&db, house, 3355, t + 300).unwrap().pop().unwrap();
        assert_eq!(
            (row.depth5, row.listed, row.observed),
            (Some(70), Some(2300), t + 10)
        );
        doc["series"]["t"][0] = ((t + 20) * 1000).into();
        doc["series"]["depth5"][0] = 9999.into();
        history::item_history(&db, house, house, 3355, &doc, t + 300).unwrap();
        let row = readings(&db, house, 3355, t + 300).unwrap().pop().unwrap();
        assert_eq!((row.depth5, row.observed), (None, t + 20));
    }

    #[test]
    fn existing_publication_can_gain_bands_once_and_reopen_with_older_partial_readings() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("history.sqlite3");
        let house = "us-2-114";
        let t = 20000 * DAY;
        let mut db = history::open(path.clone()).unwrap();
        history::record(&mut db, house, capture(t), t + 3).unwrap();
        for _ in 0..2 {
            let mut full = capture(t);
            full.distributions = Some(vec![snapshot(77, t), snapshot(-51, t + 1)]);
            history::record(&mut db, house, full, t + 3).unwrap();
        }
        history::store(
            &db,
            house,
            &history::Point {
                item: 77,
                kind: "hour".into(),
                bucket: t - 3600,
                observed: t - 3500,
                ask: Some(11),
                p50: Some(15),
                listed: Some(40),
                ..Default::default()
            },
        )
        .unwrap();
        drop(db);
        let db = history::open(path).unwrap();
        let result = readings(&db, house, 77, t + 4).unwrap();
        assert_eq!(result.len(), 3);
        let exact = result.iter().find(|r| r.kind == "capture").unwrap();
        assert_eq!(
            (exact.ask, exact.listed, exact.at_ask),
            (10, Some(13), Some(4))
        );
        assert_eq!(exact.bands.as_ref(), Some(&snapshot(77, t).4));
        let partial = &result[0];
        assert_eq!(partial.kind, "hour");
        assert_eq!(partial.quantiles, [None, None, Some(15), None, None]);
        assert!(partial.bands.is_none());
        assert!(result.iter().any(|r| r.kind == "live" && r.bands.is_none()));
        assert_eq!(readings(&db, house, -51, t + 4).unwrap().len(), 1);
        assert!(readings(&db, "eu-2-114", 77, t + 4).unwrap().is_empty());
    }

    #[test]
    fn same_timestamp_uses_the_freshest_companion_book_after_out_of_order_retries() {
        let folder = tempfile::tempdir().unwrap();
        let mut db = history::open(folder.path().join("history.sqlite3")).unwrap();
        let t = 20000 * DAY;
        for (other, extra) in [(t - 80, 0), (t - 40, 5), (t - 80, 0)] {
            let mut full = capture(t);
            full.commodities = other;
            let mut bands = snapshot(77, t);
            bands.4[2][2] += extra;
            full.distributions = Some(vec![bands]);
            history::record(&mut db, "us-2-114", full, t + 3).unwrap();
        }
        let result = readings(&db, "us-2-114", 77, t + 3).unwrap();
        assert_eq!(
            result.iter().find(|r| r.kind == "capture").unwrap().listed,
            Some(18)
        );
    }

    #[test]
    fn invalid_bands_roll_back_and_old_bands_expire_at_the_utc_cutoff() {
        let folder = tempfile::tempdir().unwrap();
        let mut db = history::open(folder.path().join("history.sqlite3")).unwrap();
        let t = 20000 * DAY;
        let mut broken = snapshot(88, t);
        broken.4[0][2] = 1;
        let mut full = capture(t);
        full.distributions = Some(vec![snapshot(77, t), broken]);
        assert!(history::record(&mut db, "us-2-114", full, t + 3).is_err());
        assert!(readings(&db, "us-2-114", 77, t + 3).unwrap().is_empty());
        for stamp in [t, t + 30 * DAY, t + 31 * DAY] {
            let mut full = capture(stamp);
            full.distributions = Some(vec![snapshot(77, stamp)]);
            history::record(&mut db, "us-2-114", full, stamp + 3).unwrap();
        }
        let oldest: i64 = db
            .query_row("SELECT MIN(stamp) FROM price_distributions", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(oldest, t + 30 * DAY);
    }
}
