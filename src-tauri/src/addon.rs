use serde::Serialize;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const MAX_BYTES: u64 = 32 * 1024 * 1024;

fn directories(parent: &Path) -> Vec<PathBuf> {
    fs::read_dir(parent)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.path())
        .collect()
}

fn characters(root: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for account in directories(&root.join("_forever_/WTF/Account")) {
        for realm in directories(&account) {
            for character in directories(&realm) {
                let file = character.join("SavedVariables/GoblinBI.lua");
                if file.is_file() {
                    files.push(file);
                }
            }
        }
    }
    files
}

pub(super) fn wow_roots() -> Vec<PathBuf> {
    let mut roots: Vec<_> = ["ProgramFiles(x86)", "ProgramFiles"]
        .iter()
        .filter_map(std::env::var_os)
        .map(|p| PathBuf::from(p).join("World of Warcraft"))
        .collect();
    for drive in ['C', 'D', 'E', 'F'] {
        for folder in ["World of Warcraft", "Games/World of Warcraft"] {
            roots.push(PathBuf::from(format!("{drive}:/{folder}")));
        }
    }
    roots
}

#[tauri::command]
pub async fn addon_files() -> Vec<PathBuf> {
    let mut files: Vec<_> = wow_roots().iter().flat_map(|p| characters(p)).collect();
    files.sort();
    files.dedup();
    files
}

#[derive(Serialize)]
pub struct SaveFile {
    revision: String,
    content: String,
}

pub(super) fn saved_file(path: &Path) -> bool {
    let named = |p: &Path, name: &str| {
        p.file_name()
            .and_then(|v| v.to_str())
            .is_some_and(|v| v.eq_ignore_ascii_case(name))
    };
    named(path, "GoblinBI.lua") && path.parent().is_some_and(|p| named(p, "SavedVariables"))
}

fn revision(meta: &fs::Metadata) -> Option<String> {
    Some(format!(
        "{}:{}",
        meta.modified()
            .ok()?
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_nanos(),
        meta.len()
    ))
}

fn read_save(path: &Path, previous: Option<&str>) -> Result<Option<SaveFile>, String> {
    if !path.is_absolute() || !saved_file(path) {
        return Err("Select a character’s SavedVariables/GoblinBI.lua file.".into());
    }
    let missing = || "Waiting for WoW to write the selected GoblinBI.lua file.".to_string();
    let resolved = path.canonicalize().map_err(|_| missing())?;
    if !saved_file(&resolved) {
        return Err("The selected path does not resolve to a Goblin BI save.".into());
    }
    let file = File::open(&resolved).map_err(|_| missing())?;
    let meta = file.metadata().map_err(|_| missing())?;
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return Err("Expected a Goblin BI save smaller than 32 MiB.".into());
    }
    let stamp = revision(&meta).ok_or_else(missing)?;
    if previous == Some(stamp.as_str()) {
        return Ok(None);
    }
    let mut content = String::new();
    file.take(MAX_BYTES + 1)
        .read_to_string(&mut content)
        .map_err(|_| "Could not read the character save. Retrying.")?;
    if content.len() as u64 != meta.len()
        || revision(&fs::metadata(&resolved).map_err(|_| missing())?).as_ref() != Some(&stamp)
    {
        return Err("WoW is writing the character save. Retrying.".into());
    }
    Ok(Some(SaveFile {
        revision: stamp,
        content,
    }))
}

#[tauri::command]
pub async fn addon_read(
    path: PathBuf,
    previous: Option<String>,
) -> Result<Option<SaveFile>, String> {
    read_save(&path, previous.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn discovers_character_and_follows_replacement() {
        let root =
            std::env::temp_dir().join(format!("goblin-bi-watch-test-{}", std::process::id()));
        let folder = root.join("_forever_/WTF/Account/Test/Realm/Character/SavedVariables");
        fs::create_dir_all(&folder).unwrap();
        let path = folder.join("GoblinBI.lua");
        assert!(read_save(&path, None).is_err());
        fs::write(&path, "GoblinBICharacter = {}").unwrap();
        assert_eq!(characters(&root), vec![path.clone()]);
        let first = read_save(&path, None).unwrap().unwrap();
        assert!(read_save(&path, Some(&first.revision)).unwrap().is_none());
        fs::rename(&path, folder.join("GoblinBI.lua.bak")).unwrap();
        fs::write(&path, "GoblinBICharacter = {capital=123}").unwrap();
        assert!(read_save(&path, Some(&first.revision))
            .unwrap()
            .unwrap()
            .content
            .contains("123"));
        assert!(read_save(&folder.join("GoblinBI.lua.bak"), None).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
