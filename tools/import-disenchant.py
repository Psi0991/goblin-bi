"""Join Everloot's rated disenchant observations to the pinned Forever client item tables."""
import argparse
import csv
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("rollup", type=Path, help="JSON from https://everloot.app/api/rollups/disenchant")
args = parser.parse_args()
doc = json.loads(args.rollup.read_bytes())
manifest = json.loads((root / "tools/catalog-inputs.json").read_bytes())
if doc["unreachable"] or doc["build"] != manifest["build"] or not doc["dataAsOf"]:
    raise ValueError("Expected available observations for the catalog build")

def table(name):
    path = root / "tools/.catalog-cache" / (name + ".csv")
    if hashlib.sha256(path.read_bytes()).hexdigest() != manifest["sha256"][path.name]:
        raise ValueError(f"Client table differs from pinned build: {name}")
    with path.open(encoding="utf-8-sig", newline="") as file:
        return {int(row["ID"]): row for row in csv.DictReader(file)}

bands = []
for band in doc["bands"]:
    if band["state"] != "rated" or band["installs"] < 3:
        continue
    outcomes = []
    for m in band["materials"]:
        count = m["withMaterial"]
        total = round(m["perDisenchant"] * band["windows"])
        if not (0 < count <= band["windows"] and 1 <= m["min"] <= m["max"] and
                m["min"] * count <= total <= m["max"] * count):
            raise ValueError("Invalid recorded material quantities")
        outcomes.append(dict(item=m["itemId"], count=count, total=total, low=m["min"], high=m["max"]))
    if sum(m["count"] for m in outcomes) != band["windows"]:
        continue  # Single-outcome loss estimates require one material per disenchant.
    bands.append(dict(label=band["label"], kind=band["itemClass"], quality=band["quality"],
                      low=band["minLevel"], high=band["maxLevel"], samples=band["windows"],
                      installs=band["installs"], outcomes=outcomes))
gear = {}
base = table("Item")
for item, r in table("ItemSparse").items():
    if item not in base or not int(r["InventoryType"]) or int(r["SellPrice"]) <= 0:
        continue
    if int(r["Flags_0"]) & 0x8000 or int(r["Flags_1"]) & 0x40000000:
        continue  # Explicit no-disenchant and item-specific loot tables.
    if int(r["Bonding"]) not in (0, 2, 3):
        continue
    kind = {"2": "weapon", "4": "armor"}.get(base[item]["ClassID"])
    quality = {"2": "uncommon", "3": "rare", "4": "epic"}.get(r["OverallQualityID"])
    level = int(r["ItemLevel"])
    for index, b in enumerate(bands):
        if kind == b["kind"] and quality == b["quality"] and b["low"] <= level <= b["high"]:
            gear[item] = [index, r["Display_lang"] or f"Item #{item}"]
            break
if not bands or not gear:
    raise ValueError("No usable observations")
output = dict(build=doc["build"], asOf=doc["dataAsOf"], attribution=doc["attribution"],
              bands=bands, gear=gear)
(root / "web/src/data/disenchant.json").write_text(
    json.dumps(output, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"{len(bands)} observed brackets, {len(gear)} matching item templates")
