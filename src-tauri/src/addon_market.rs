use crate::addon::{saved_file, wow_roots};
use serde::Deserialize;
use std::fs;
use std::io::{BufRead, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tempfile::NamedTempFile;

const EXPORT: &str = "DesktopMarket.lua";
const SAFE_INTEGER: u64 = (1 << 53) - 1;
static WRITER: Mutex<()> = Mutex::new(());

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketExport {
    region: String,
    ruleset: u32,
    house: u32,
    auctions_at: u64,
    commodities_at: u64,
    // Item, unit copper, quantity, whole-lot buyout (zero for divisible commodities).
    rows: Vec<[u64; 4]>,
}

fn game_from_character(path: &Path) -> Option<PathBuf> {
    let path = path.canonicalize().ok()?;
    if !saved_file(&path) || !path.is_file() {
        return None;
    }
    let ancestor = |n| path.ancestors().nth(n);
    for (n, expected) in [(5, "Account"), (6, "WTF"), (7, "_forever_")] {
        if !ancestor(n)?
            .file_name()?
            .to_str()?
            .eq_ignore_ascii_case(expected)
        {
            return None;
        }
    }
    Some(ancestor(7)?.to_path_buf())
}

fn addon_folder(game: &Path) -> Option<PathBuf> {
    let game = game.canonicalize().ok()?;
    let folder = game.join("Interface/AddOns/GoblinBI").canonicalize().ok()?;
    if !folder.starts_with(&game) {
        return None;
    }
    let manifest = fs::read_to_string(folder.join("GoblinBI.toc")).ok()?;
    manifest
        .lines()
        .any(|l| l.trim() == EXPORT)
        .then_some(folder)
}

fn destination(character: Option<&Path>) -> Result<PathBuf, String> {
    if let Some(path) = character {
        return game_from_character(path).and_then(|g| addon_folder(&g))
            .ok_or_else(|| "Install the updated Goblin BI addon in the selected character’s WoW Forever installation.".into());
    }
    let mut folders: Vec<_> = wow_roots()
        .into_iter()
        .filter_map(|r| addon_folder(&r.join("_forever_")))
        .collect();
    folders.sort();
    folders.dedup();
    match folders.len() {
        1 => Ok(folders.remove(0)),
        0 => Err("Install the updated Goblin BI addon. For a custom installation, select its character save.".into()),
        _ => Err("Select a character save to choose which WoW installation receives prices.".into()),
    }
}

fn publish(folder: &Path, mut data: MarketExport, now: u64) -> Result<PathBuf, String> {
    if !matches!(data.region.as_str(), "us" | "eu" | "kr" | "tw")
        || !matches!(
            (data.ruleset, data.house),
            (1, 110 | 113 | 116) | (2, 111 | 114 | 117) | (3, 119..=121) | (15, 123..=125)
        )
    {
        return Err("Unsupported addon market.".into());
    }
    for stamp in [data.auctions_at, data.commodities_at] {
        if stamp == 0 || stamp > now + 300 || now.saturating_sub(stamp) > 7200 {
            return Err("Waiting for fresh Blizzard publication times.".into());
        }
    }
    let key = format!(
        "-- Goblin BI v1 {} {} {} ",
        data.region, data.ruleset, data.house
    );
    let path = folder.join(EXPORT);
    let _lock = WRITER
        .lock()
        .map_err(|_| "Could not lock the addon market file.")?;
    if let Ok(file) = fs::File::open(&path) {
        let mut line = String::new();
        BufReader::new(file.take(160))
            .read_line(&mut line)
            .map_err(|_| "Could not read the addon market file.")?;
        if let Some(times) = line.strip_prefix(&key) {
            let mut times = times.split_whitespace().map(str::parse::<u64>);
            if let (Some(Ok(a)), Some(Ok(c))) = (times.next(), times.next()) {
                if a > data.auctions_at || c > data.commodities_at {
                    return Err("Keeping the newer Blizzard publication already on disk.".into());
                }
                if (a, c) == (data.auctions_at, data.commodities_at) {
                    return Ok(path);
                }
            }
        }
    }
    if data.rows.len() > 2_000_000 {
        return Err("Too many listings to export.".into());
    }
    for &[id, unit, qty, total] in &data.rows {
        if id == 0
            || id > u32::MAX as u64
            || unit == 0
            || qty == 0
            || qty > u32::MAX as u64
            || unit > SAFE_INTEGER
            || total > SAFE_INTEGER
            || (total > 0 && total.div_ceil(qty) != unit)
        {
            return Err("Invalid listing in addon export.".into());
        }
    }
    data.rows.sort_unstable();
    let mut temp = NamedTempFile::new_in(folder).map_err(|_| {
        "Could not create the addon market file. Check write access to the AddOns folder."
    })?;
    let write = || -> std::io::Result<()> {
        let mut out = BufWriter::new(temp.as_file());
        writeln!(out, "{key}{} {}", data.auctions_at, data.commodities_at)?;
        writeln!(out, "local _, G = ...")?;
        writeln!(
            out,
            "G.desktopMarket = {{region=\"{}\",ruleset={},house={},at={},items={{",
            data.region,
            data.ruleset,
            data.house,
            data.auctions_at.min(data.commodities_at)
        )?;
        for item in data.rows.chunk_by(|a, b| a[0] == b[0]) {
            let ordinary = item.iter().any(|r| r[3] > 0);
            let commodities = item.iter().any(|r| r[3] == 0);
            let stamp = match (ordinary, commodities) {
                (true, false) => data.auctions_at,
                (false, true) => data.commodities_at,
                _ => data.auctions_at.min(data.commodities_at),
            };
            write!(out, "[{}]={{{stamp},\"", item[0][0])?;
            for tier in item.chunk_by(|a, b| a[1] == b[1]) {
                let mut divisible = 0;
                for &[_, unit, qty, total] in tier {
                    if total == 0 || qty == 1 {
                        divisible += qty;
                    } else {
                        write!(out, "{unit}:{qty}:{total},")?;
                    }
                }
                if divisible > 0 {
                    write!(out, "{}:{divisible}:0,", tier[0][1])?;
                }
            }
            writeln!(out, "\"}},")?;
        }
        writeln!(out, "}}}}")?;
        out.flush()
    };
    write()
        .and_then(|_| temp.as_file_mut().sync_all())
        .map_err(|_| "Could not finish writing the addon market file.")?;
    temp.persist(&path).map_err(|_| {
        "Could not replace DesktopMarket.lua. Check write access to the AddOns folder."
    })?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(at: u64) -> MarketExport {
        MarketExport {
            region: "us".into(),
            ruleset: 2,
            house: 114,
            auctions_at: at - 1,
            commodities_at: at,
            rows: vec![
                [7, 10, 2, 0],
                [5, 12, 5, 57],
                [7, 10, 3, 0],
                [7, 12, 1, 0],
                [5, 10, 1, 10],
            ],
        }
    }
    #[test]
    fn resolves_installed_addon_beside_selected_save() {
        let temp = tempfile::tempdir().unwrap();
        let game = temp.path().join("_forever_");
        let save = game.join("WTF/Account/test/realm/char/SavedVariables/GoblinBI.lua");
        fs::create_dir_all(save.parent().unwrap()).unwrap();
        fs::write(&save, "").unwrap();
        assert_eq!(
            game_from_character(&save),
            Some(game.canonicalize().unwrap())
        );
        let install = game.join("Interface/AddOns/GoblinBI");
        fs::create_dir_all(&install).unwrap();
        fs::write(install.join("GoblinBI.toc"), "Market.lua").unwrap();
        assert!(destination(Some(&save)).is_err());
        fs::write(
            install.join("GoblinBI.toc"),
            "DesktopMarket.lua\r\nMarket.lua",
        )
        .unwrap();
        assert_eq!(
            destination(Some(&save)).unwrap(),
            install.canonicalize().unwrap()
        );
        assert!(game_from_character(&install.join(EXPORT)).is_none());
    }
    #[test]
    fn preserves_depth_publication_times_and_last_good_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = publish(dir.path(), sample(10000), 10000).unwrap();
        let contents = fs::read_to_string(&path).unwrap();
        assert!(contents.contains("[7]={10000,\"10:5:0,12:1:0,\"}"));
        assert!(contents.contains("[5]={9999,\"10:1:0,12:5:57,\"}"));
        assert!(publish(dir.path(), sample(9999), 10000).is_err());
        assert!(publish(dir.path(), sample(10001), 18000).is_err());
        let mut bad = sample(10001);
        bad.rows.push([8, 4, 5, 9]);
        assert!(publish(dir.path(), bad, 10001).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), contents);
        let mut empty = sample(10001);
        empty.rows.clear();
        publish(dir.path(), empty, 10001).unwrap();
        assert!(!fs::read_to_string(&path).unwrap().contains("[7]"));
    }
}

#[tauri::command]
pub async fn publish_addon_market(
    character: Option<PathBuf>,
    data: MarketExport,
) -> Result<PathBuf, String> {
    let folder = destination(character.as_deref())?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "Check the system clock.")?
        .as_secs();
    publish(&folder, data, now)
}
