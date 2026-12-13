"""Build the small web catalog from build-pinned Forever tables. Python 3.10+."""
import argparse
import csv
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
BUILD = "1.60.1.71139"
REVISION = "bbf0b653f8c14544e77d261fc2cb8b4606656b69"
RECIPE_SOURCE = f"https://raw.githubusercontent.com/ExcEssIv3/profit/{REVISION}/export/recipes.json"
TABLES = ("Item", "ItemSparse", "SkillLine", "SkillLineAbility", "SpellName", "SpellReagents",
          "SpellEffect", "SpellMisc", "SpellCastTimes", "SpellCooldowns", "SpellCategories",
          "ItemEffect", "ItemXItemEffect", "Spell", "SpellDuration", "SpellLevels")
QUALITIES = ("Poor", "Common", "Uncommon", "Rare", "Epic", "Legendary", "Artifact", "Heirloom")
PROFESSIONS = {"Alchemy": 171, "Blacksmithing": 164, "Cooking": 185, "Enchanting": 333,
               "Engineering": 202, "First Aid": 129, "Fishing": 356, "Herbalism": 182,
               "Leatherworking": 165, "Mining": 186, "Skinning": 393, "Tailoring": 197}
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


def spell_description(spell, spells, effects, misc, durations, seen=()):
    """Resolve fixed client tooltip values; leave unsupported expressions to the caller."""
    if spell in seen or len(seen) >= 5:
        return ""
    raw = spells.get(spell, {}).get("Description_lang", "")
    def duration(sid):
        index = int(misc.get(sid, {}).get("DurationIndex", 0))
        return int(durations.get(index, {}).get("Duration", 0))
    def replace(match):
        sid = int(match["spell"] or spell)
        kind = match["kind"]
        if kind == "d" and duration(sid) > 0:
            return duration_label(duration(sid))
        index = int(match["index"] or 1) - 1
        row = next((r for r in effects.get(sid, []) if int(r["EffectIndex"]) == index), None)
        if not row or float(row["EffectRealPointsPerLevel"]) or float(row["Coefficient"]):
            return match[0]
        base = abs(float(row["EffectBasePointsF"]))
        variance = abs(float(row["Variance"]))
        period = int(row["EffectAuraPeriod"])
        if kind == "s" and base:
            if variance:
                return f"{round(base * (1 - variance / 2))} to {round(base * (1 + variance / 2))}"
            return f"{base:g}"
        if kind == "o" and base and not variance and period > 0 and duration(sid) > 0:
            return f"{base * (duration(sid) // period):g}"
        if kind == "t" and period > 0:
            return f"{period / 1000:g}"
        return match[0]
    raw = re.sub(r"\$@spelldesc(\d+)", lambda m: spell_description(int(m[1]), spells, effects, misc, durations, (*seen, spell)) or m[0], raw)
    # The drinking tooltip totals a fixed five-second mana rate over its duration.
    if "${($s1/5)*$d}" in raw and duration(spell) > 0:
        rate = next((r for r in effects.get(spell, []) if r["EffectIndex"] == "0"), None)
        if rate and not any(float(rate[k]) for k in ("Variance", "EffectRealPointsPerLevel", "Coefficient")):
            total = float(rate["EffectBasePointsF"]) * duration(spell) / 5000
            raw = raw.replace("${($s1/5)*$d}", f"{total:g}")
    raw = re.sub(r"\$(?P<spell>\d+)?(?P<kind>[sdot])(?P<index>\d*)\b", replace, raw)
    return " ".join(raw.split()) if "$" not in raw and "|" not in raw else ""


ITEM_CLASSES = {0: "Consumable", 1: "Bag", 2: "Weapon", 4: "Armor", 6: "Projectile",
                7: "Trade goods", 9: "Recipe", 11: "Quiver", 12: "Quest item", 15: "Miscellaneous"}
ITEM_SUBCLASSES = {
    0: {1: "Potion", 2: "Elixir", 3: "Flask", 5: "Food & drink", 6: "Item enhancement", 7: "Bandage"},
    2: {0: "Axe", 1: "Two-handed axe", 3: "Gun", 4: "Mace", 5: "Two-handed mace", 6: "Polearm",
        7: "Sword", 8: "Two-handed sword", 13: "Fist weapon", 14: "Weapon", 15: "Dagger", 19: "Wand"},
    4: {1: "Cloth", 2: "Leather", 3: "Mail", 4: "Plate", 6: "Shield"},
    7: {1: "Parts", 5: "Cloth", 6: "Leather", 7: "Metal & stone", 8: "Cooking ingredient",
        9: "Herb", 10: "Elemental reagent", 12: "Enchanting material"},
}
EQUIP_SLOTS = {1: "Head", 2: "Neck", 3: "Shoulder", 4: "Shirt", 5: "Chest", 6: "Waist",
               7: "Legs", 8: "Feet", 9: "Wrist", 10: "Hands", 11: "Finger", 12: "Trinket",
               13: "One-hand", 15: "Ranged", 16: "Back", 19: "Tabard", 20: "Chest", 21: "Main hand",
               22: "Off hand", 23: "Held in off-hand", 25: "Thrown", 26: "Ranged"}
STAT_NAMES = {3: "Agility", 4: "Strength", 5: "Intellect", 6: "Spirit", 7: "Stamina",
              12: "Defense", 13: "Dodge", 14: "Parry", 15: "Block", 31: "Hit", 32: "Critical strike",
              38: "Attack power", 39: "Ranged attack power", 41: "Spell healing", 42: "Spell damage",
              43: "Mana regeneration", 45: "Spell power", 50: "Bonus armor", 51: "Fire resistance",
              52: "Frost resistance", 53: "Holy resistance", 54: "Shadow resistance",
              55: "Nature resistance", 56: "Arcane resistance"}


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


def hotfixed_reagents(spell, reagents, seed, hotfix):
    actual = sorted((r["itemId"], r["quantity"]) for r in reagents)
    reference = sorted((r["item"], r["count"]) for r in seed["reagents"]) if seed else None
    if hotfix:
        before = sorted(map(tuple, hotfix["before"]))
        after = sorted(map(tuple, hotfix["after"]))
        if actual == before:
            reagents = [{"itemId": item, "quantity": count} for item, count in hotfix["after"]]
        elif actual != after:
            raise ValueError(f"Unexpected reagents for hotfixed Alchemy spell {spell}; reconcile the live override")
        # A pinned reference that agrees with the known older bill is not a conflict.
        if reference == before:
            reference = after
    return reagents, reference


def generate(cache, build, professions):
    ref = json.loads((cache / "recipes.json").read_text(encoding="utf-8-sig"))
    hotfixes = json.loads((ROOT / "tools/alchemy-reagent-hotfix.json").read_text(encoding="utf-8"))["recipes"]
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
    spell_levels = by_id(table("SpellLevels"), "SpellID")
    effects = defaultdict(list)
    for row in table("SpellEffect"):
        if int(row["DifficultyID"]) == 0:
            effects[int(row["SpellID"])].append(row)
    item_effects = by_id(table("ItemEffect"))
    item_spells = defaultdict(list)
    taught_by = defaultdict(list)
    for row in table("ItemXItemEffect"):
        effect = item_effects.get(int(row["ItemEffectID"]))
        if effect and effect["TriggerType"] in ("0", "1", "2"):
            item_spells[int(row["ItemID"])].append((effect["TriggerType"], int(effect["SpellID"])))
        elif effect and effect["TriggerType"] == "6":
            taught_by[int(effect["SpellID"])].append(int(row["ItemID"]))

    recipes, items, catalog_only = [], {}, []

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
        cls, sub = int(details["ClassID"]), int(details["SubclassID"])
        kind = ITEM_SUBCLASSES.get(cls, {}).get(sub) or ITEM_CLASSES.get(cls, "Item")
        slot = EQUIP_SLOTS.get(int(static["InventoryType"]))
        record["itemType"] = f"{kind} · {slot}" if slot else kind
        level = int(static["RequiredLevel"])
        if level > 1:
            record["requiredLevel"] = level
        labels = []
        if cls in (2, 4):
            labels.append(f'Item level {static["ItemLevel"]}')
            if int(static["Bonding"]) == 2:
                labels.append("Binds when equipped")
            stats = [STAT_NAMES[key] for i in range(10)
                     if (key := int(static[f"StatModifier_bonusStat_{i}"])) in STAT_NAMES
                     and int(static[f"StatPercentEditor_{i}"]) > 0]
            if stats:
                labels.append("Bonuses: " + ", ".join(stats))
            if cls == 2 and int(static["ItemDelay"]) > 0:
                labels.append(f'Weapon speed {int(static["ItemDelay"]) / 1000:.2f}')
        if int(static["ContainerSlots"]) > 0:
            labels.append(f'{static["ContainerSlots"]} slots')
        for trigger, spell in sorted(set(item_spells[item_id])):
            description = spell_description(spell, spells, effects, misc, durations) or names.get(spell, {}).get("Name_lang")
            if description:
                prefix = {"0": "Use", "1": "Equip", "2": "Chance on hit"}[trigger]
                labels.append(f"{prefix}: {description}")
        flavor = static["Description_lang"].strip()
        if flavor and "$" not in flavor and "|" not in flavor:
            labels.append(flavor)
        if labels:
            record["description"] = "\n".join(labels)
        return record

    candidates = {(r["profession"], r["spell"]): r for r in ref["recipes"] if r["profession"] in professions}
    client_lines = {PROFESSIONS[p]: p for p in professions}
    for line, spell in sorted(eligible):
        if line not in client_lines:
            continue
        # Include item creation, direct enchants and profession actions with an item bill.
        row = ingredients.get(spell, {})
        if (any(int(e["Effect"]) in (24, 53, 54, 156, 157, 166) for e in effects[spell])
                or any(int(row.get(f"ReagentCount_{i}", 0)) > 0 for i in range(8))):
            candidates.setdefault((client_lines[line], spell), None)

    for (profession, spell), seed in candidates.items():
        create = [row for row in effects[spell] if int(row["Effect"]) == 24]
        row = ingredients.get(spell, {})
        reagents = [{"itemId": int(row[f"Reagent_{i}"]), "quantity": int(row[f"ReagentCount_{i}"])}
                    for i in range(8) if int(row.get(f"ReagentCount_{i}", 0)) > 0]
        reagents, reference_reagents = hotfixed_reagents(
            spell, reagents, seed, hotfixes.get(str(spell)) if profession == "Alchemy" else None)
        output = int(create[0]["EffectItemType"]) if len(create) == 1 else None
        count = float(create[0]["EffectBasePointsF"]) if len(create) == 1 else 0.0
        product = seed["makes"] if seed else None
        # A zero-base create-item effect can produce one item. Require independent yield confirmation.
        if count == 0 and product and product["count"] == 1:
            count = 1.0
        ids = [output, *(r["itemId"] for r in reagents)]
        name = names.get(spell, {}).get("Name_lang") or (seed and seed["name"]) or f"Spell #{spell}"
        reason = None
        if (PROFESSIONS[profession], spell) not in eligible:
            reason = "Profession unconfirmed in this build"
        elif not create and any(int(e["Effect"]) in (53, 54) for e in effects[spell]):
            reason = "Enchants an existing item"
        elif len(create) != 1:
            reason = "No single auctionable output"
        elif (count <= 0 or not count.is_integer() or float(create[0]["Variance"]) != 0
              or (seed and (not product or output != product["item"] or count != product["count"]))):
            reason = "Variable or unconfirmed yield"
        elif any(r["itemId"] == output for r in reagents):
            reason = "Recharges an existing item"
        elif not reagents or any(i not in item_base or not sparse.get(i, {}).get("Display_lang") for i in ids):
            reason = "Incomplete client data"
        elif int(sparse[output]["Bonding"]) in (1, 4):
            reason = "Bound or quest output"
        elif seed and sorted((r["itemId"], r["quantity"]) for r in reagents) != reference_reagents:
            reason = "Conflicting reagent records"
        recipe = {"id": spell, "name": name, "profession": profession, "reagents": reagents}
        learn_level = int(spell_levels.get(spell, {}).get("SpellLevel", 0))
        if learn_level > 0:
            recipe["learnLevel"] = learn_level
        if seed and seed["skill"]["learn"] is not None:
            recipe["skill"] = seed["skill"]["learn"]
        if reason:
            recipe["reason"] = reason
            if output and reason in ("Bound or quest output", "Conflicting reagent records", "Incomplete client data"):
                recipe.update(outputId=output, outputQty=int(count))
                if output in sparse:
                    recipe["outputRequiredLevel"] = max(1, int(sparse[output]["RequiredLevel"]))
            catalog_only.append(recipe)
        else:
            for item_id in ids:
                if item_id not in items:
                    items[item_id] = make_item(item_id)
            recipe.update(outputId=output, outputQty=int(count))
            recipes.append(recipe)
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
    records = recipes + catalog_only
    if (len(records) != len(candidates)
            or {(r["profession"], r["id"]) for r in records} != candidates.keys()):
        raise ValueError("Every candidate recipe must appear exactly once in the catalog")
    if set(professions) != {r["profession"] for r in records}:
        raise ValueError("Missing profession in the catalog")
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
    # Reference-only materials need a readable label, without adding unverified items to inventory.
    material_names = {}
    for recipe in catalog_only:
        for i in [recipe.get("outputId"), *(r["itemId"] for r in recipe["reagents"])]:
            if i and i not in items:
                name = sparse.get(i, {}).get("Display_lang") or ref["items"].get(str(i), {}).get("name")
                if name:
                    material_names[i] = name
    interface = {**INTERFACE, **{p: int(skill_lines[PROFESSIONS[p]]["SpellIconFileID"]) for p in professions}}
    return {"build": build, "product": "wowf", "locale": "enUS", "referenceBuild": ref["build"],
            "sourceRevision": REVISION, "interfaceIcons": interface,
            "items": sorted(items.values(), key=lambda x: x["id"]), "recipes": recipes,
            "catalogOnly": catalog_only, "materialNames": material_names, "harvests": harvests}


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
    result = generate(args.cache, args.build, args.profession or list(PROFESSIONS))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n"
    args.output.write_bytes(body.encode("utf-8"))
    print(f"{len(result['recipes'])} modeled recipes, {len(result['catalogOnly'])} reference entries, {len(result['items'])} items")
    print(f"SHA256 {hashlib.sha256(body.encode()).hexdigest()}")
