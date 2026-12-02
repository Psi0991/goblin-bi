"""Build the Economy item index from the pinned client tables and WoWSims Forever equipment."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
REV = "d7a4d6760dc44264abc7cc1b43b9f0466c25f14d"
SHA = "c81f118601e4147b4415eba2bee6cd8c5c4baba96bfeecd16faf02c714af9a7c"
args = argparse.ArgumentParser()
args.add_argument("--sim", type=Path, default=ROOT / "tools/.catalog-cache/forever-equipment.json")
args.add_argument("--fetch", action="store_true")
opts = args.parse_args()
if opts.fetch:
    with urlopen(f"https://raw.githubusercontent.com/wowsims/forever/{REV}/assets/database/db.json", timeout=90) as response:
        opts.sim.write_bytes(response.read())
if hashlib.sha256(opts.sim.read_bytes()).hexdigest() != SHA:
    raise ValueError("Unexpected WoWSims Forever equipment revision")
database = json.loads(opts.sim.read_bytes())
sim = {i["id"]: i for i in database["items"]}
suffixes = {s["id"]: s["name"] for s in database["randomSuffixes"] if s.get("name")}
manifest = json.loads((ROOT / "tools/catalog-inputs.json").read_text())

def table(name):
    path = ROOT / "tools/.catalog-cache" / (name + ".csv")
    if hashlib.sha256(path.read_bytes()).hexdigest() != manifest["sha256"][path.name]:
        raise ValueError(f"Unexpected client table {name}")
    with path.open(encoding="utf-8-sig", newline="") as file:
        return {int(r["ID"]): r for r in csv.DictReader(file)}

sparse = table("ItemSparse")
goods, gear = {}, {}
for item, base in sorted(table("Item").items()):
    detail = sparse.get(item, {})
    name = detail.get("Display_lang", "").strip()
    if int(base["ClassID"]) not in (2, 4):
        goods[item] = name
        continue
    equipment = sim.get(item)
    if not equipment or equipment.get("quality", 0) < 2:
        continue
    quality = int(detail.get("OverallQualityID", equipment["quality"]))
    if quality >= 2 and int(base["InventoryType"]) and (not name or name == equipment["name"]):
        gear[item] = [name or equipment["name"], quality, *equipment.get("randomSuffixOptions", [])]
output = ROOT / "web/src/data/economy-items.json"
output.write_text(json.dumps(dict(goods=goods, gear=gear, suffixes=suffixes), ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"{len(goods)} non-equipment IDs, {len(gear)} eligible equipment IDs")
