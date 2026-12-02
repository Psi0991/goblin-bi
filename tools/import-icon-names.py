"""Map the pinned catalogue's FileDataIDs to public Blizzard icon filenames."""
import argparse
import csv
import hashlib
import json
import re
from pathlib import Path
from urllib.request import urlopen

root = Path(__file__).resolve().parents[1]
data = root / "web/src/data"
cache = root / "tools/.catalog-cache"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--listfile", type=Path, default=cache / "interface.csv")
parser.add_argument("--fetch", action="store_true")
args = parser.parse_args()
def source(path, url, digest):
    if args.fetch:
        path.parent.mkdir(parents=True, exist_ok=True)
        with urlopen(url, timeout=60) as response:
            path.write_bytes(response.read())
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected source revision: {path}")

source(args.listfile, "https://raw.githubusercontent.com/wowdev/wow-listfile/202611291806/parts/interface.csv",
       "f773eccb69f284d2f2597775a55667c43cb1fb616e586ce9912131b170d7d994")
inputs = json.loads((root / "tools/catalog-inputs.json").read_text())
def rows(name, digest):
    path = cache / f"{name}.csv"
    source(path, f"https://wago.tools/db2/{name}/csv?build={inputs['build']}", digest)
    with path.open(encoding="utf-8-sig", newline="") as file:
        yield from csv.DictReader(file)

catalogue = json.loads((data / "game.json").read_text(encoding="utf-8"))
economy = json.loads((data / "economy-items.json").read_text(encoding="utf-8"))
items = {i["id"] for i in catalogue["items"]} | set(map(int, economy["goods"])) | set(map(int, economy["gear"]))
extra = items - {i["id"] for i in catalogue["items"] if i["iconFileDataId"]}
extra_textures = {int(r["ID"]): int(r["IconFileDataID"]) for r in rows("Item", inputs["sha256"]["Item.csv"]) if int(r["ID"]) in extra}
appearances = {int(r["ID"]): int(r["DefaultIconFileDataID"]) for r in
               rows("ItemAppearance", "b386ba092757266f028a9598606c5ab6b7f7d6510a566ed370454da84d3f69bb")}
for row in rows("ItemModifiedAppearance", "ff97a822149a3c8e3bf9eaaa78aad0c927dc5a3a8ef25e80267dd59f84ec3591"):
    item = int(row["ItemID"])
    if item in extra and not extra_textures.get(item) and int(row["ItemAppearanceModifierID"]) == 0:
        extra_textures[item] = appearances.get(int(row["ItemAppearanceID"]), 0)
needed = {i.get("iconFileDataId") for i in catalogue["items"] + catalogue["recipes"]}
needed.update(catalogue["interfaceIcons"].values())
needed.update(extra_textures.values())
names = {}
with args.listfile.open(encoding="utf-8-sig") as file:
    for line in file:
        number, path = line.strip().lower().split(";", 1)
        match = re.fullmatch(r"interface/icons/([a-z0-9_ -]+)\.blp", path)
        if match and int(number) in needed:
            names[int(number)] = match[1].replace(" ", "-")
index = {"names": dict(sorted(names.items())), "items": {i: t for i, t in sorted(extra_textures.items()) if t in names}}
(data / "game-icons.json").write_text(json.dumps(index, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"Mapped {len(names)} icon names and {len(index['items'])} additional item textures.")
