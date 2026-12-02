"""Stage the signed Windows installer, updater feed and installable WoW addon."""
import argparse
import json
import re
import shutil
import tomllib
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
native = root / "src-tauri"
addon = root / "addon/GoblinBI"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("tag", help="Stable release tag, e.g. v0.12.0")
parser.add_argument("destination", type=Path)
args = parser.parse_args()
config = json.loads((native / "tauri.conf.json").read_text())
version = config["version"]
if not re.fullmatch(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)", version) or args.tag != "v" + version:
    parser.error("The stable tag must match the Tauri app version")
if tomllib.loads((native / "Cargo.toml").read_text())["package"]["version"] != version:
    parser.error("Cargo and Tauri versions differ")
toc = (addon / "GoblinBI.toc").read_text(encoding="utf-8").splitlines()
if "## Version: " + version not in toc:
    parser.error("Addon and desktop versions differ")
if (root / "dist/assets/native").exists() or (root / "web/src/data/native-icons.local.json").exists():
    parser.error("Build public releases from a checkout without private icons")

installer = native / f"target/release/bundle/nsis/Goblin BI_{version}_x64-setup.exe"
signature = Path(str(installer) + ".sig").read_text(encoding="utf-8").strip()
if not signature:
    parser.error("The Windows installer has no updater signature")
destination = args.destination
destination.mkdir(parents=True, exist_ok=True)
name = f"Goblin-BI-{version}-windows-x64-setup.exe"
shutil.copyfile(installer, destination / name)
(destination / (name + ".sig")).write_text(signature + "\n", encoding="utf-8")

with zipfile.ZipFile(destination / f"GoblinBI-{version}.zip", "w", zipfile.ZIP_DEFLATED) as package:
    for file in ["GoblinBI.toc", *(line.strip() for line in toc if line.strip() and not line.startswith("#"))]:
        package.write(addon / file, "GoblinBI/" + file)
    package.write(root / "LICENSE", "GoblinBI/LICENSE.txt")

endpoint, = config["plugins"]["updater"]["endpoints"]
repo_url = endpoint.removesuffix("/releases/latest/download/latest.json")
if repo_url == endpoint:
    parser.error("Expected a GitHub Releases updater endpoint")
feed = {"version": version, "platforms": {"windows-x86_64": {
    "url": f"{repo_url}/releases/download/{args.tag}/{name}", "signature": signature,
}}}
(destination / "latest.json").write_text(json.dumps(feed, indent=2) + "\n", encoding="utf-8")
