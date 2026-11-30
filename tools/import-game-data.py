"""Build the small web catalog from build-pinned Forever tables. Python 3.10+."""
import argparse
import csv
import hashlib
import json
from collections import defaultdict
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
BUILD = "1.60.1.71139"
REVISION = "bbf0b653f8c14544e77d261fc2cb8b4606656b69"
RECIPE_SOURCE = f"https://raw.githubusercontent.com/ExcEssIv3/profit/{REVISION}/export/recipes.json"
TABLES = ("Item", "ItemSparse", "SkillLine", "SkillLineAbility", "SpellName", "SpellReagents",
          "SpellEffect", "SpellMisc", "SpellCastTimes", "SpellCooldowns", "SpellCategories",
          "ItemEffect", "ItemXItemEffect", "Spell", "SpellDuration")
QUALITIES = ("Poor", "Common", "Uncommon", "Rare", "Epic", "Legendary", "Artifact", "Heirloom")
PROFESSIONS = {"Alchemy": 171, "Blacksmithing": 164, "Cooking": 185, "Enchanting": 333,
               "Engineering": 202, "First Aid": 129, "Fishing": 356, "Herbalism": 182,
               "Leatherworking": 165, "Mining": 186, "Skinning": 393, "Tailoring": 197}
# The pinned reference omits these entire skill lines. Use their fixed-output client crafts directly.
CLIENT_ONLY = {"Fishing", "Herbalism", "Skinning"}
# Starter camp crafts unlock at 20. Later tiers are learned from profession-ranked blueprints.
STARTER_CAMP_CRAFTS = {1229517, 1229705, 1229745}  # Camp Chair, Incense Candle, Fish Bowl
# Currency and quality frame IDs resolved against the wow.export local CASC listfile.
INTERFACE = {"gold": 237618, "silver": 237620, "copper": 237617,
             "slot": 130841, "qualityFrame": 651080}


def fetch_inputs(cache, build):
    cache.mkdir(parents=True, exist_ok=True)
    urls = {f"{name}.csv": f"https://wago.tools/db2/{name}/csv?build={build}" for name in TABLES}
    urls["recipes.json"] = RECIPE_SOURCE
    for file, url in urls.items():
        request = Request(url, headers={"User-Agent": "GoblinBI-catalog/1"})
        with urlopen(request, timeout=90) as response:
            data = response.read()
        if not data or data.lstrip().startswith(b"<"):
            raise ValueError(f"Invalid response for {file}")
        (cache / file).write_bytes(data)
    cache_manifest(cache, build)


def fingerprints(cache):
    files = ["recipes.json", *(name + ".csv" for name in TABLES)]
    return {name: hashlib.sha256((cache / name).read_bytes()).hexdigest() for name in files}


def cache_manifest(cache, build):
    manifest = {"build": build, "reference": REVISION, "sha256": fingerprints(cache)}
    (cache / "inputs.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


def verify_inputs(cache, build):
    # The checked-in manifest also lets an existing checkout rebuild its shipped
    # snapshot from a collection of independently downloaded CSV files.
    source = cache / "inputs.json"
    if not source.exists():
        source = ROOT / "tools/catalog-inputs.json"
    manifest = json.loads(source.read_text(encoding="utf-8"))
    if manifest["build"] != build or manifest["reference"] != REVISION:
        raise ValueError("Source build or reference revision does not match. Fetch the requested build first.")
    if manifest["sha256"] != fingerprints(cache):
        raise ValueError("Cached input bytes changed. Fetch fresh inputs before rebuilding.")


def db_rows(directory, name):
    with (directory / f"{name}.csv").open(encoding="utf-8-sig", newline="") as file:
        yield from csv.DictReader(file)


def by_id(rows, key="ID"):
    return {int(row[key]): row for row in rows if int(row.get("DifficultyID", 0)) == 0}


def duration_label(milliseconds):
    sec = milliseconds // 1000
    if sec >= 3600 and sec % 3600 == 0:
        return f"{sec // 3600} hr"
    if sec >= 60 and sec % 60 == 0:
        return f"{sec // 60} min"
    return f"{sec} sec"


def effect_label(name, raw, effects, duration):
    # Summarize numeric facts only when the effect's shape supports it. Keep a
    # native spell name for other effects, including conditionals and triggers.
    base = {int(row["EffectIndex"]): float(row["EffectBasePointsF"]) for row in effects}
    first = base.get(0, 0)
    lower = raw.lower()
    label = name
    if first > 0 and "agility by $s1" in lower and "critical hit by $s2%" in lower and 1 in base:
        label = f"+{first:g} Agility, +{base[1]:g}% critical strike chance"
    elif first > 0 and ("spell damage by" in lower or "by magical spells and effects by" in lower):
        label = f"Up to +{first:g} spell damage"
    elif first > 0 and "maximum health by $s1" in lower:
        label = f"+{first:g} maximum health"
    elif first > 0 and "$s1 mana every 5 sec" in lower:
        label = f"{first:g} mana per 5 seconds"
    if duration > 0 and "$d" in raw:
        label += f" · {duration_label(duration)}"
    return label


def icon_family(name, class_id, subclass):
    lower = name.lower()
    if "vial" in lower:
        return "vial"
    if "bandage" in lower or "cloth" in lower:
        return "linen"
    if class_id == 7 and (subclass == 9 or any(w in lower for w in ("leaf", "root", "lotus", "weed", "bloom", "sage", "foil", "kelp", "grass"))):
        return "herb"
    if class_id == 7 or any(w in lower for w in (" bar", "stone", "essence", "crystal", "vitriol")):
        return "mineral"
    if any(w in lower for w in ("fire", "heal", "titans", "frenzy", "force", "strength")):
        return "ruby"
    if any(w in lower for w in ("mana", "frost", "water", "spirit")):
        return "azure"
    if any(w in lower for w in ("power", "arcane", "spell", "shadow", "mage")):
        return "violet"
    if any(w in lower for w in ("nature", "mongoose", "agility", "poison")):
        return "jade"
    return "amber"


def generate(cache, build, professions):
    ref = json.loads((cache / "recipes.json").read_text(encoding="utf-8-sig"))
    table = lambda name: db_rows(cache, name)
    skill_lines = by_id(table("SkillLine"))
    eligible = {(int(r["SkillLine"]), int(r["Spell"])) for r in table("SkillLineAbility")}
    names = by_id(table("SpellName"))
    sparse = by_id(table("ItemSparse"))
    item_base = by_id(table("Item"))
    ingredients = by_id(table("SpellReagents"), "SpellID")
    cast = by_id(table("SpellCastTimes"))
    misc = by_id(table("SpellMisc"), "SpellID")
    cds = by_id(table("SpellCooldowns"), "SpellID")
    cats = by_id(table("SpellCategories"), "SpellID")
    durations = by_id(table("SpellDuration"))
    spells = by_id(table("Spell"))
    effects = defaultdict(list)
    for row in table("SpellEffect"):
        if int(row["DifficultyID"]) == 0:
            effects[int(row["SpellID"])].append(row)
    item_effects = by_id(table("ItemEffect"))
    on_use = defaultdict(list)
    taught_by = defaultdict(list)
    for row in table("ItemXItemEffect"):
        effect = item_effects.get(int(row["ItemEffectID"]))
        if effect and effect["TriggerType"] == "0":
            on_use[int(row["ItemID"])].append(int(effect["SpellID"]))
        elif effect and effect["TriggerType"] == "6":
            taught_by[int(effect["SpellID"])].append(int(row["ItemID"]))

    recipes, items, skipped = [], {}, []

    def make_item(item_id):
        static = sparse[item_id]
        details = item_base[item_id]
        name = static["Display_lang"]
        record = {"id": item_id, "name": name,
                  "iconFileDataId": int(details["IconFileDataID"]),
                  "artFamily": icon_family(name, int(details["ClassID"]), int(details["SubclassID"])),
                  "quality": QUALITIES[int(static["OverallQualityID"])],
                  "stackSize": int(static["Stackable"]), "vendorSell": int(static["SellPrice"])}
        if record["stackSize"] <= 0:
            record.pop("stackSize")
        old = ref["items"].get(str(item_id), {})
        # A DB2 base buy price alone does not imply an NPC actually sells this item.
        if old.get("vendor") == "unlimited" and int(static["BuyPrice"]) > 0:
            count = max(1, int(static["VendorStackCount"]))
            price = int(static["BuyPrice"])
            record.update(vendorBuy=price // count if price % count == 0 else price / count, vendorPackSize=count)
        labels = []
        for spell in sorted(set(on_use[item_id])):
            name_row = names.get(spell, {})
            if not name_row.get("Name_lang"):
                continue
            description = spells.get(spell, {}).get("Description_lang", "")
            duration_id = int(misc.get(spell, {}).get("DurationIndex", 0))
            duration = int(durations.get(duration_id, {}).get("Duration", 0))
            labels.append(effect_label(name_row["Name_lang"], description, effects[spell], duration))
        if labels:
            record["description"] = " / ".join(labels)
        return record

    candidates = [(r["profession"], r["spell"], r) for r in ref["recipes"] if r["profession"] in professions]
    client_lines = {PROFESSIONS[p]: p for p in professions if p in CLIENT_ONLY}
    for line, spell in sorted(eligible):
        if line in client_lines and any(int(e["Effect"]) == 24 for e in effects[spell]):
            candidates.append((client_lines[line], spell, None))

    for profession, spell, seed in candidates:
        create = [row for row in effects[spell] if int(row["Effect"]) == 24]
        row = ingredients.get(spell)
        if (PROFESSIONS[profession], spell) not in eligible or len(create) != 1 or not row:
            skipped.append((spell, "unresolved craft effect"))
            continue
        output = int(create[0]["EffectItemType"])
        count = float(create[0]["EffectBasePointsF"])
        product = seed["makes"] if seed else None
        # A zero-base create-item effect can produce one item. Require independent yield confirmation.
        if count == 0 and product and product["count"] == 1:
            count = 1.0
        if (count <= 0 or not count.is_integer() or float(create[0]["Variance"]) != 0
            or (seed and (not product or output != product["item"] or count != product["count"]))):
            skipped.append((spell, "unverified or variable output"))
            continue
        reagents = [{"itemId": int(row[f"Reagent_{i}"]), "quantity": int(row[f"ReagentCount_{i}"])}
                    for i in range(8) if int(row[f"ReagentCount_{i}"]) > 0]
        ids = [output, *(r["itemId"] for r in reagents)]
        if any(r["itemId"] == output for r in reagents):
            skipped.append((spell, "recharges an existing item"))
            continue
        if not reagents or any(i not in item_base or not sparse.get(i, {}).get("Display_lang") for i in ids):
            skipped.append((spell, "incomplete item records"))
            continue
        if int(sparse[output]["Bonding"]) in (1, 4):
            skipped.append((spell, "binds on pickup or quest item"))
            continue
        # Curated corrections from the pinned reference may precede DB2 hotfixes.
        if seed and sorted((r["itemId"], r["quantity"]) for r in reagents) != sorted((r["item"], r["count"]) for r in seed["reagents"]):
            skipped.append((spell, "conflicting reagents"))
            continue
        for item_id in ids:
            if item_id not in items:
                items[item_id] = make_item(item_id)
        recipe = {"id": spell, "name": names[spell]["Name_lang"], "profession": profession,
                  "outputId": output, "outputQty": int(count), "reagents": reagents}
        metadata = misc.get(spell, {})
        icon = int(metadata.get("SpellIconFileDataID", 0))
        if icon:
            recipe["iconFileDataId"] = icon
        time = cast.get(int(metadata.get("CastingTimeIndex", 0)))
        if time:
            recipe["craftSeconds"] = int(time["Base"]) / 1000
        cooldown = cds.get(spell, {})
        shared = int(cooldown.get("CategoryRecoveryTime", 0))
        recipe["cooldownSeconds"] = max(shared, int(cooldown.get("RecoveryTime", 0))) // 1000
        cat = int(cats.get(spell, {}).get("Category", 0))
        if shared and cat:
            recipe["cooldownGroup"] = f"category-{cat}"
        recipes.append(recipe)
        if seed is None:
            blueprints = sorted(i for i in taught_by[spell] if i in sparse
                                and int(sparse[i]["RequiredSkill"]) == PROFESSIONS[profession])
            if blueprints:
                recipe["recipeItemIds"] = blueprints
                recipe["acquisition"] = " · ".join(sparse[i]["Display_lang"] for i in blueprints)
                recipe["skill"] = min(int(sparse[i]["RequiredSkillRank"]) for i in blueprints)
            elif spell in STARTER_CAMP_CRAFTS:
                recipe["skill"] = 20
            continue
        if seed["skill"]["learn"] is not None:
            recipe["skill"] = seed["skill"]["learn"]
        sources = []
        recipe_items = [r["item"] for r in seed["recipe_items"]]
        if recipe_items:
            recipe["recipeItemIds"] = recipe_items
            sources.extend(sparse.get(i, {}).get("Display_lang") or f"Recipe item #{i}" for i in recipe_items)
            ways = (seed.get("zockify") or {}).get("sources", [])
            sources.extend(method.capitalize() for method in ways if method in ("drop", "quest", "vendor"))
        if "trainer" in seed["sources"]:
            sources.append("Profession trainer")
        if "trainer_inferred" in seed["sources"]:
            sources.append("Trainer (inferred)")
        if seed["tools"]:
            recipe["tools"] = seed["tools"]
        if seed["station"]:
            recipe["station"] = seed["station"]
        if sources:
            recipe["acquisition"] = " · ".join(sources)
    if len({r["id"] for r in recipes}) != len(recipes):
        raise ValueError("Duplicate spell IDs")
    if not recipes or any(not any(r["profession"] == p for r in recipes) for p in professions):
        raise ValueError("No qualifying recipes found for a requested profession")
    harvests = {}
    groups = json.loads((ROOT / "tools/harvest-sources.json").read_text(encoding="utf-8"))
    for profession in professions:
        if profession not in groups:
            continue
        by_item = {}
        for group in sorted(groups[profession], key=lambda g: (g.get("skill", 1000), g["name"])):
            source = {key: group[key] for key in ("name", "skill") if key in group}
            for category, item_ids in group["items"].items():
                for item_id in item_ids:
                    static = sparse.get(item_id, {})
                    if (item_id not in item_base or not static.get("Display_lang")
                            or int(static["Bonding"]) not in (0, 2, 3)):
                        raise ValueError(f"Invalid tradeable harvest item {item_id} in {profession}")
                    if item_id not in items:
                        items[item_id] = make_item(item_id)
                    row = by_item.setdefault(item_id, {"itemId": item_id, "category": category, "sources": []})
                    if row["category"] != category or source in row["sources"]:
                        raise ValueError(f"Conflicting harvest entry {item_id} in {profession}")
                    row["sources"].append(source)
        harvests[profession] = sorted(by_item.values(), key=lambda row: items[row["itemId"]]["name"])
    interface = {**INTERFACE, **{p: int(skill_lines[PROFESSIONS[p]]["SpellIconFileID"]) for p in professions}}
    return {"build": build, "product": "wowf", "locale": "enUS", "referenceBuild": ref["build"],
            "sourceRevision": REVISION, "interfaceIcons": interface,
            "items": sorted(items.values(), key=lambda x: x["id"]), "recipes": recipes, "harvests": harvests}, skipped


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", default=BUILD)
    parser.add_argument("--profession", choices=PROFESSIONS, action="append")
    parser.add_argument("--cache", type=Path, default=ROOT / "tools/.catalog-cache")
    parser.add_argument("--fetch", action="store_true", help="Download exact-build source files before rebuilding")
    parser.add_argument("--output", type=Path, default=ROOT / "web/src/data/game.json")
    args = parser.parse_args()
    if not args.build.startswith("1.60."):
        parser.error("Set a verified Forever 1.60.x build")
    if args.fetch:
        fetch_inputs(args.cache, args.build)
    verify_inputs(args.cache, args.build)
    result, omitted = generate(args.cache, args.build, args.profession or list(PROFESSIONS))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n"
    args.output.write_bytes(body.encode("utf-8"))
    print(f"{len(result['recipes'])} recipes, {len(result['items'])} items, {len(omitted)} omissions")
    print(f"SHA256 {hashlib.sha256(body.encode()).hexdigest()}")
    if omitted:
        print("Omitted spell IDs:", ", ".join(f"{spell} ({reason})" for spell, reason in omitted))
