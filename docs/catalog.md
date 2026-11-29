# Forever game data and artwork

The bundled English catalogue covers **179 Alchemy and 32 First Aid recipes**, with **307 distinct products and reagents**. The item records, quantities, cast times and cooldowns use the Forever retail-release product `wowf`, build **1.60.1.71139**. This is also the active version recorded in the local installation’s `.build.info`. Rebuild the catalogue when moving to another client build.

## Sources and selection

- The importer joins the build-pinned Wago DB2 exports of the Blizzard game tables. Every included craft belongs to the corresponding `SkillLineAbility` and has one unambiguous create-item effect. The product ID and quantity come from `SpellEffect`, and the reagent bill comes from `SpellReagents`. [Forever SpellEffect table](https://wago.tools/db2/SpellEffect?build=1.60.1.71139)
- The MIT-licensed Profit project supplies a candidate recipe index, requirements and corroboration for vendor availability. Its pinned export is from **1.60.1.70888**. The importer checks every candidate’s profession, ingredients, product and yield against build 71139. It skips conflicting records. Trainer and recipe-item acquisition, station requirements, tools and skill requirements come from that reference. The importer identifies inferred trainer acquisition. [Pinned Profit source](https://github.com/ExcEssIv3/profit/tree/bbf0b653f8c14544e77d261fc2cb8b4606656b69) · [Source license](https://github.com/ExcEssIv3/profit/blob/bbf0b653f8c14544e77d261fc2cb8b4606656b69/LICENSE)
- `Item` supplies texture FileDataIDs. `ItemSparse` supplies localized names, stack limits, quality, base vendor values and binding. The importer exposes vendor buy prices only for items identified as unlimited vendor stock in the reference. A vendor unit price uses base buy price divided by vendor pack size. The pack size is also recorded. Reputation discounts, vendor access and current stock can differ in play. [Forever ItemSparse table](https://wago.tools/db2/ItemSparse?build=1.60.1.71139)
- `SpellMisc` and `SpellCastTimes` supply base casting time. `SpellCooldowns` supplies personal and category recovery time, and `SpellCategories` identifies shared cooldown groups. The larger duration constrains a single recipe. A category ID links the recipes that compete for a shared cooldown. `ItemXItemEffect`, `ItemEffect`, `Spell`, `SpellName`, `SpellEffect` and `SpellDuration` supply effect names and supported numeric tooltip summaries. [Forever SpellCooldowns table](https://wago.tools/db2/SpellCooldowns?build=1.60.1.71139)

The importer reports its omissions. For the shipped build, fifteen candidate spells lack complete item records and two produce bound items. Unknown learnability and live server hotfixes can affect remaining recipes. A known-recipe list from the player improves planning. The catalogue contains **no market prices**.

## Rebuild

From the repository root, use Python 3.10 or newer. Python’s standard library supplies the importer’s dependencies.

```sh
python tools/import-game-data.py --fetch
python tools/import-game-data.py
```

The first command downloads the exact source tables and the pinned reference to the ignored directory `tools/.catalog-cache/`. The second rebuilds offline from those inputs. Both write the same `web/src/data/game.json`. Each fetch records the build and SHA-256 of every input in `inputs.json`, and every build verifies these hashes before reading the tables. The shipped fingerprints also appear in `tools/catalog-inputs.json`. The script prints the output digest and omitted spell IDs. The shipped catalogue’s digest is `c8af98448f6638fa2b5763c943842750b685d85790477bfd411c2107643f0f72`. The `--cache`, `--output` and repeatable `--profession` switches support isolated builds and additional professions. Check each profession’s crafting mechanics before enabling it.

## Authentic icons for local use

wow.export **0.2.20** introduced Forever support and **0.2.21** fixed local-build CDN fallback for `wowf`. A local test with 0.2.21 extracted and decoded **275 unique textures**, including items, crafting spells, both professions, the three coin denominations, the quality frame and the empty slot. [wow.export release history](https://github.com/Kruithne/wow.export/blob/main/CHANGELOG.md)

With wow.export 0.2.21 and a matching installed Forever client, run the offline extractor. Replace both example paths with the installation roots. The WoW path contains `.build.info` and `Data`.

```sh
node tools/extract-forever-icons.cjs "C:/path/to/wow.export" "E:/World of Warcraft"
```

This utility runs the CASC, BLP and PNG readers supplied by the installed wow.export application. It selects the active `wowf` build and checks it against the catalogue. It reads the game archives locally. Content hashes deduplicate identical PNGs and an item’s FileDataID resolves to a local URL. It reports any unavailable archive entries.

For another exporter version, open the matching `wowf` product in wow.export and use the Textures tab. Choose PNG, disable **Name Exported File**, and export the required FileDataIDs from the catalogue. Then import the directory with the version of the client used for export.

```sh
node tools/process-icons.mjs "/path/to/exported/PNGs" 1.60.1.71139
```

Private exports live in the ignored `web/public/assets/native/` directory. The ignored `web/src/data/native-icons.local.json` manifest selects them when Vite loads the catalogue. The web app serves them locally. A clean checkout displays the project’s original color-coded item symbols. The addon can use native textures directly through FileDataIDs or the game’s item APIs.

Blizzard retains its artwork and trademarks. wow.export’s MIT license governs the exporter software. Build shareable releases from a clean checkout with the original symbols, or supply artwork you have permission to distribute. Vite copies a checkout’s public assets into its production output. No Blizzard images are included in the tracked source. [Blizzard legal notices](https://www.blizzard.com/legal) · [wow.export project](https://github.com/Kruithne/wow.export)

## Third-party notice

The following notice covers the contribution from the pinned Profit dataset.

```text
MIT License

Copyright (c) 2026 seth

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
