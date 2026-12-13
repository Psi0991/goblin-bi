# Forever game data and artwork

The bundled English recipe book contains **2,495 profession entries** for the Forever product `wowf`, build **1.60.1.71139**. The auction model covers **1,579 crafts** and the market item catalog contains **2,001 distinct items** across crafting, gathering and disenchanting. The other 916 recipe entries include their known materials and the reason auction profit is unavailable.

| Profession | Recipe book | Auction model | Profession | Recipe book | Auction model |
| --- | ---: | ---: | --- | ---: | ---: |
| Alchemy | 196 | 179 | Fishing | 3 | 3 |
| Blacksmithing | 506 | 318 | Herbalism | 3 | 3 |
| Cooking | 133 | 129 | Leatherworking | 593 | 357 |
| Enchanting | 262 | 32 | Mining | 18 | 17 |
| Engineering | 275 | 213 | Skinning | 3 | 3 |
| First Aid | 32 | 32 | Tailoring | 471 | 293 |

## Sources and selection

- The importer joins the build-pinned Wago DB2 exports of the Blizzard game tables. It checks all 12 profession skill lines for item creation, enchant effects and actions with reagents, then combines these candidates with the pinned recipe reference. Each profession/spell pair appears once. This adds ten client crafts absent from the reference, including Leatherworking's Centaur Hoofwarmers. Auction modeling requires a verified output and ingredient bill. [Forever SpellEffect table](https://wago.tools/db2/SpellEffect?build=1.60.1.71139)
- The MIT-licensed Profit project supplies a candidate recipe index, requirements and corroboration for vendor availability. Its pinned export is from **1.60.1.70888**. The importer checks every candidate’s profession, ingredients, product and yield against build 71139. The recipe book flags conflicting records. Trainer and recipe-item acquisition, station requirements, tools and skill requirements come from that reference. The importer identifies inferred trainer acquisition. [Pinned Profit source](https://github.com/ExcEssIv3/profit/tree/bbf0b653f8c14544e77d261fc2cb8b4606656b69) · [Source license](https://github.com/ExcEssIv3/profit/blob/bbf0b653f8c14544e77d261fc2cb8b4606656b69/LICENSE)
- `Item` supplies texture FileDataIDs. `ItemSparse` supplies localized names, stack limits, quality, base vendor values and binding. The importer exposes vendor buy prices only for items identified as unlimited vendor stock in the reference. A vendor unit price uses base buy price divided by vendor pack size. The pack size is also recorded. Reputation discounts, vendor access and current stock can differ in play. [Forever ItemSparse table](https://wago.tools/db2/ItemSparse?build=1.60.1.71139)
- `SpellMisc` and `SpellCastTimes` supply base casting time. `SpellCooldowns` supplies personal and category recovery time, and `SpellCategories` identifies shared cooldown groups. The larger duration constrains a single recipe. A category ID links the recipes that compete for a shared cooldown. `ItemXItemEffect`, `ItemEffect`, `Spell`, `SpellName`, `SpellEffect` and `SpellDuration` supply effect names and supported numeric tooltip summaries. [Forever SpellCooldowns table](https://wago.tools/db2/SpellCooldowns?build=1.60.1.71139)

Item tooltips combine client flavor text, gear properties and on-use, equip or hit effects. Fixed values, restoration ranges and timed effects come from the pinned spell records. Effects with unsupported client expressions use their spell name. Equipment bonus labels follow the item modifier identifiers. [Item modifier enumeration](https://github.com/TrinityCore/TrinityCore/blob/master/src/server/game/Entities/Item/ItemTemplate.h)

Fishing, Herbalism and Skinning each have three camp crafts in the client tables. Their starter recipes unlock at skill 20. The importer resolves the higher-tier blueprints through their learn-spell item effects and reads the skill requirements from the blueprints. [Fishing profession and recipe records](https://www.wowhead.com/forever/item=279966/fishing-hut)

**Live Alchemy reagents:** The [December 11 server hotfix](https://us.forums.blizzard.com/en/wow/t/adjustments-to-consumables-are-now-live-december-11/2447585) changed ingredient bills for 26 auction-modeled recipes. The pinned build still has the older bills, as does the 1.60.1.71346 Wago SpellReagents export. The importer applies `tools/alchemy-reagent-hotfix.json` only to the listed Alchemy spells, checks the full bill before replacing it, and leaves already-correct client data alone. A different client bill stops the rebuild so the override can be reconciled. The pinned build and reference still supply the rest of the catalog; this overlay does not update effect durations. Addon schematics still take precedence for synced recipes. Reopen the profession in game and sync again to refresh any pre-hotfix observations.

Direct enchant services, item recharges, bound outputs, conflicting reagent bills and unconfirmed yields remain searchable. Some client records are incomplete, so the book alone cannot confirm whether a character can learn a spell on a live realm. For a zero-base create-item effect with zero variance, a matching single-item yield in the reference confirms the quantity. Mining includes smelting.

## Gathering and disenchanting

The market table covers 45 Skinning materials, 41 Herbalism materials, 43 Mining materials, 87 Fishing catches and 24 disenchanting materials. Each item appears once per applicable profession. A source identifies a possible yield. Fishing includes unopened chests and trunks. The selected auction house supplies unit asks, listed quantities and available daily sales estimates. Net value applies the configured auction fee to one unit. The production planner uses recipes with verified reagent costs and output quantities.

The checked-in source groups in `tools/harvest-sources.json` record the inputs for an offline rebuild. The importer validates every listed item’s identity and tradeability against the Forever client. The historical baseline uses gathering object, fishing and skinning loot relationships from the pinned Classic database. Node ranks use the Forever client’s gathering locks. This is a curated catalogue of tradeable materials. Classic-derived source lists can differ on Forever servers. [Classic database snapshot](https://github.com/cmangos/classic-db/blob/04bc47631b680b99cdfeee88488dafb5e871c207/Full_DB/ClassicDB_1_12_1_z2815.sql.gz) · [Forever Lock table](https://wago.tools/db2/Lock?build=1.60.1.71139)

Forever additions include Heavy Thorium Ore, Pyrite, Marefoil, seed tiers, Pristine Leather and Whimsyfin. Node ranks appear when documented. Skinning requirements vary by creature, fishing requirements vary by water, and some bonus sources have no published rank. The skill filter can include these sources explicitly. [Mining additions](https://www.wow-professions.com/forever/mining-changes) · [Herbalism additions](https://www.wow-professions.com/forever/herbalism-changes) · [Skinning additions](https://warcraft.wiki.gg/wiki/Forever_skinning_techniques) · [Whimsyfin catch records](https://www.wowhead.com/forever/item=251524/whimsyfin)

Disenchanting sources describe gear quality and **item level**. Enchanting skill 1 unlocks disenchanting. Material type and quantity vary with the item and loot roll. Rare gear can yield a Nexus Crystal at higher item levels. Each row values a unit of the material recovered. Valuing a piece of gear for disenchanting would also require its acquisition cost and outcome probabilities. [Forever disenchant brackets](https://wago.tools/db2/ItemDisenchantLoot?build=1.60.1.71139) · [Disenchanting outcomes](https://www.wow-professions.com/forever/disenchanting-guide)

Recipe details show the profession skill to learn a recipe, the character learning level listed for its spell, and the level needed to use its output. An opened profession can supply a more specific spell level for the selected character. An unlisted spell level leaves the character requirement unknown. Profession-rank training and quest prerequisites can impose additional limits. [Forever spell levels](https://wago.tools/db2/SpellLevels?build=1.60.1.71139) · [Forever spell API](https://github.com/Gethe/wow-ui-source/blob/forever/Interface/AddOns/Blizzard_APIDocumentationGenerated/SpellDocumentation.lua)

## Rebuild

From the repository root, use Python 3.10 or newer. Python’s standard library supplies the importer’s dependencies.

```sh
python tools/import-game-data.py --fetch
python tools/import-game-data.py
```

The first command downloads the exact source tables and pinned reference to `tools/.catalog-cache/`. The second rebuilds all 12 professions offline from those inputs. Both write `web/src/data/game.json`. Each build verifies the input hashes recorded in `inputs.json`. The shipped fingerprints also appear in `tools/catalog-inputs.json`. The script prints modeled and reference-only counts and the output digest. The shipped catalogue's digest is `31ce33f5a1862ceb7b76232cb65322dd54a7ab9b08b7014b625c58b8933e23ae`. Use `--output` and repeatable `--profession` arguments to build a separate subset.

## Workbench banners

The terminal loads a 1,480 × 493 WebP from `web/public/art/<profession>-workbench.webp` when the profession changes. First Aid uses the filename `first-aid-workbench.webp`. The eleven new illustrations were generated with the built-in image generator using the original Alchemy banner as the reference.

<details><summary>Image generation prompts</summary>

Shared art direction

> Use case: style-transfer. Create one standalone panoramic 3:1 horizontal profession banner for the Goblin BI crafting terminal. Use the attached Alchemy workbench only as visual reference. Same mature, finely rendered painterly fantasy still life, very dark olive-black backdrop, aged wood, warm raking amber highlights, rich object colors and tactile worn materials. Match scale, perspective close to bench level, and right-weighted staging; leftmost third calm, nearly black and uncluttered for UI text. Main silhouette lies mid-height on right, recognizable even in a shallow center crop. Replace all alchemical props with this profession’s own distinctive tools and finished work. No writing or lettering, no UI, faces, figures, logos, border, collage or divider.

- **Blacksmithing** — A heavy well-used steel anvil, cross-peen hammer resting on its face, cherry-red iron blank held in tongs, scaled steel fragments, dim ember coals behind, burnished metal edges.
- **Cooking** — A rustic tavern cook's hearth, blackened bronze stewpot with ladle, crusty torn bread, onion, wild mushrooms and sprig of rosemary around a bowl of richly colored stew; wisps of steam.
- **Enchanting** — An intricately engraved golden enchanting rod set diagonally across a carved stand, faceted violet crystal shard and sparkling arcane dust in a small shallow bronze dish, restrained amethyst luminescence with a hint of curling arcane light.
- **Engineering** — An inventive goblin engineer's workbench with a half-assembled compact clockwork mechanism, a cluster of interlocking brass gears and cogs, copper coils, stubby wrench and dark leather work goggles with green lenses. Mechanical realism.
- **Herbalism** — An herbalist's gathering basket full of sage-green serrated leaves, silverleaf and small pale yellow peacebloom flowers, clipped violet wildflowers, a curved iron herb sickle, sprigs laid on an aged wooden herb press tied with twine; forest-green herbarium atmosphere, no potion bottles.
- **Leatherworking** — A weathered saddle maker's hardwood bench with chunky curved stitched chestnut leather shoulder guard, folded russet and oxblood hide, a hand-awl and wooden burnisher, punched brass rivets and thick waxed cord.
- **Mining** — A prospector's stone-topped smelting bench: rugged steel-headed pick across copper-bearing rock, a few chunky hot-cast copper and dark iron ingots next to a small glowing furnace aperture; mineral glints and strong angular silhouetted ore.
- **Tailoring** — A master tailor's worktable: rolled midnight-blue brocade and folded wine-red cloth, large warm bronze tailor's shears, a walnut spool wound with golden silk thread, bone needles, an elegant half-embroidered hem.

The revised First Aid, Fishing and Skinning banners used the Alchemy original and their previous illustrations as references.

> Repaint a single profession illustration for the Goblin BI crafting terminal. Reference 1 (Alchemy) is the art director's master: match its painted old-master fantasy still life, subdued olive-black backdrop, warm golden side light, jewel-tone accents and selective soft edges. Reference 2 is the profession banner being replaced. Make a new arrangement. Design for a 3:1 landscape and an even shallower central crop: quiet nearly black left third, the subject grouped compactly in the right half, especially at 60–85% width and at mid-height. Low shelf seen almost at eye level. Keep the wood surface dark and subordinate. No text, lettering, borders, emblems, UI or people.

- **First Aid** — A traveling healer's open oxblood leather field pouch holding two distinct corked red health potions: a squat faceted bottle of translucent ruby-red liquid with a brass neck, and one slimmer crimson vial. Cluster them against a partly unfurled cream linen bandage whose spiral end is clear at mid-height. A stitched linen compress tied in faded red thread and small aged brass bandage scissors complete the still life. The ruby glass and softly lit woven linen are coequal focal points. A little dark green behind the red, warm gold edge light, generous breathing room. No rows of duplicate rolls, large satchel lid, green or amber potion bottles, herb display, cross symbol or modern medical equipment.
- **Fishing** — A fly-tier's indoor workbench. A handsome silvery teal trout with a rose-gold lateral stripe rests against the lip of a low open dark-oak tackle coffer, its curved flank catching a single line of gold light. An aged brass reel with a short visible length of bamboo rod, one prominent kingfisher-blue and rust-red feather fly and two cork floats form the compact supporting cluster. Limit the scene to these few readable shapes, in deep forest-green shadow. No lake, shoreline, trees, basket, glowing lantern or view into a room. Make the scales read like broken brushstrokes, not wildlife photography.
- **Skinning** — A fantasy skinner's carefully arranged harvest: the hero object is a tightly rolled deep petrol-blue drake hide with overlapping small iridescent teal scales and an ochre suede underside curling toward us. A smaller russet fur pelt below gives it height. An age-darkened crescent hide scraper with two wooden grips rests against the hides, bright on the worn steel edge; a loose leather tie and a few scales on the shelf. Tangible weight, compact triangular silhouette, saturated blue-green against gold and umber. Everything behind the objects dissolves into near-black olive shadow. No architecture, drying rack, wall of pelts, armor, hanging hides, animal bodies, blood or large knife display.

</details>

## Game icons

The desktop and web apps load item and profession icons from Blizzard’s image service. If Blizzard lacks a texture, the app tries Wowhead’s icon CDN. When both are unavailable, the app displays a bundled item-family symbol. Icon requests carry the texture name and omit the referrer. No API credentials are needed.

The release includes a filename index built from the Forever item and appearance tables and the WoW community listfile. Rebuild it with `python tools/import-icon-names.py --fetch`. Crafted equipment with a zero item texture ID uses its default appearance. [Pinned interface filenames](https://github.com/wowdev/wow-listfile/blob/202611291806/parts/interface.csv)

### Optional local icon export

wow.export **0.2.20** introduced Forever support and **0.2.21** fixed local-build CDN fallback for `wowf`. The expanded catalogue's local extraction resolved **1,117 textures**, including items, crafting spells, all profession icons, coins and frames. [wow.export release history](https://github.com/Kruithne/wow.export/blob/main/CHANGELOG.md)

With wow.export 0.2.21 and a matching installed Forever client, run the offline extractor. Replace both example paths with the installation roots. The WoW path contains `.build.info` and `Data`.

```sh
node tools/extract-forever-icons.cjs "C:/path/to/wow.export" "E:/World of Warcraft"
```

This utility runs the CASC, BLP and PNG readers supplied by the installed wow.export application. It selects the active `wowf` build and checks it against the catalogue. It reads the game archives locally. Content hashes deduplicate identical PNGs and an item’s FileDataID resolves to a local URL. It reports any unavailable archive entries.

For another exporter version, open the matching `wowf` product in wow.export and use the Textures tab. Choose PNG, disable **Name Exported File**, and export the required FileDataIDs from the catalogue. Then import the directory with the version of the client used for export.

```sh
node tools/process-icons.mjs "/path/to/exported/PNGs" 1.60.1.71139
```

Private exports live in the ignored `web/public/assets/native/` directory. The ignored `web/src/data/native-icons.local.json` manifest gives these textures priority in local builds. The addon uses native textures directly through FileDataIDs or the game’s item APIs.

Blizzard retains its artwork and trademarks. wow.export’s MIT license governs the exporter software. Public releases bundle the filename index and the project’s original fallback symbols. Vite copies private exports into the production output when building from a checkout that contains them. [Blizzard legal notices](https://www.blizzard.com/legal) · [wow.export project](https://github.com/Kruithne/wow.export)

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
