# Goblin BI

Goblin BI ranks World of Warcraft Forever crafts by projected gold earned per craft. Select a recipe to compare five reagent-price scenarios, inspect executable buying costs, and export a shopping list that accounts for bags, bank stock and alts. The native addon brings recipe discovery, inventory and user-confirmed purchases into the game.

## Run on Windows

Download the Windows x64 installer from the [latest GitHub release](https://github.com/Psi0991/goblin-bi/releases/latest), run it, then open **Goblin BI** from Start. The Tauri app includes the dashboard and connects directly to Blizzard and the demand feed. It runs without a terminal, local server or browser tab. Open **Market connection → Live Blizzard API** to configure a client. The desktop app stores it in Windows Credential Manager.

Starting with 0.12.0, Goblin BI checks for updates at launch and every six hours while open. Choose **Review update → Install and restart** when you are ready, or open **Settings → Check for updates**. The app verifies the installer's signature before running it. For versions through 0.11.0, run the installer once to enable future in-app updates.

The desktop app has its own settings and column layouts. To bring over your capital, inventory and planning assumptions, choose **Settings → Export settings** in the web app, then **Settings → Import settings** in the desktop app.

**Addon sync** watches the selected WoW Forever character’s GoblinBI.lua file. Open your professions and bank in game, then use `/goblinbi sync` or log out to publish gold, holdings, recipes, cooldowns and market observations. The desktop planner picks up the save automatically. [Character sync setup and data coverage](docs/addon.md#desktop-character-sync)

In **Live Blizzard API** mode, the desktop app refreshes the selected house on launch and every 15 minutes while open. **Addon sync** shows when those prices are ready for WoW. Log in or use `/reload` to load them. The addon uses the newest applicable price for each item. [Desktop auction prices](docs/addon.md#desktop-auction-prices)

Select a craft and open **History** to compare current profit with completed days, inspect reagent costs, and see historical demand and supply. The desktop app keeps market history in SQLite and backfills available US and EU history. [Coverage, sources and calculations](docs/market.md#desktop-market-history)

**History → Profit change since yesterday** shows how much the sale price and each reagent added to or subtracted from profit per craft after auction fees. Yesterday’s baseline is the last fully priced hour of the previous UTC day.

**Price vs. 7-day median** measures today’s price in median absolute deviations (MAD) from the median of observed hourly asks in the previous 168 completed hours. The median sits at the center of the bar. Each half extends to its own observed extreme. A price beyond either end keeps its full signed reading. When MAD is zero, the chart shows the difference in coins. Hover or expand the bar to see the prices, MAD, and hours observed. The comparison uses your selected asking-price percentile or the lowest ask. A custom sale price is compared with observed lowest asks.

**Production → Sale-price stress test** plots the selected batch’s profit as you change the unit sale price. Compare the plan price, lowest ask and break-even, or load recent trade prices on a live US or EU house.

**Inventory → Stock coverage** ranks finished goods by estimated days of stock using the demand share from Economy. Open **View batch stock coverage** from Production to see the days a specific quantity would add. **View stock coverage** in Planner includes all generated batches together.

Open **Economy** in the desktop app to scan the selected auction house for underpriced buys, overpriced inventory and possible market resets. Each trade shows its capital requirements and price evidence. A shared shopping plan reserves the character’s gold. Search for an exact gear suffix or choose **Uncommon gear** to compare like-for-like listings. [Economy calculations and coverage](docs/market.md#player-economy)

Open **Economy → Craft to vendor** to rank batches by net gold per minute of crafting. Select a recipe to see its NPC payout, material purchases and owned stock used. When a larger batch earns more total gold, **Compare batches** shows its shopping quantities and return. Works with live, imported and fixture prices. [Vendor batch calculations](docs/market.md#craft-to-vendor)

**Economy → Craft chains** compares buying materials, making a component and selling the component itself. **Recipe payback** ranks unlearned recipes by the crafts needed to earn back their teaching item. **Disenchant** compares gear buyouts with observed material yields and shows expected batch profit and one-item loss risk. On a live US or EU house, open **Load trades at this price** beside a proposed sale to inspect the units traded near that price. [Calculations and coverage](docs/market.md#craft-chains-and-recipe-payback)

To build the Windows installer from source, install Node.js 22.12 or newer, pnpm, Rust with the MSVC toolchain, the Visual Studio C++ build tools and WebView2. Then run the following from the repository root. [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/)

```powershell
pnpm install
pnpm desktop:build
```

The installer is under `src-tauri/target/release/bundle/nsis/`. You can also launch `src-tauri/target/release/goblin-bi.exe` directly. Use `pnpm desktop:dev` to run a development build.

## Run the web app

Use Node.js 22.12 or newer and pnpm. From the repository root run:

```sh
pnpm install
pnpm dev
```

Open the local address printed by Vite. A first run uses Blizzard if the server has credentials. Otherwise the **Development fixture** opens with example prices, 500 gold of editable capital, P50 reagent pricing and the lowest listed output price. The fixture includes example crafts for every profession. **Per craft** includes unpriced recipes unless you hide them under **Filters**.

1. Choose the region, ruleset and house in the market selector. It also imports and exports snapshot JSON. With character sync active, **Available capital** shows the selected character’s saved wallet down to the copper. **Within budget** and **Planner** can spend only the amount above your **Gold reserve**. Open **Settings** to adjust the reserve, fees, pricing and production constraints.
2. **Within budget** ranks profitable batches by total profit and shows craft count, actual purchases and estimated units sold per day. Each row can use the full spendable budget independently. **Per craft** ranks individual crafts at the selected material percentile. Each view saves its own columns. Under **Filters**, set the maximum profession skill to include recipes with a known requirement at or below that level in both views and the shared planner. Each profession remembers its own cap.
3. Hover or keyboard-focus an item icon to read its effects, equipment details or flavor text. On a crafted output, **Recipe on AH** shows the lowest listed unit price for an item that teaches that craft. Recipes outside your learned list have a plum background. Select a recipe to compare price scenarios in **Analysis**, inspect reagent prices in **Materials**, or plan purchases in **Production**.
4. **Inventory** shows items held in bags, bank, alts or auctions. It initially sorts by **Bags + Bank**, highest first. Click any column header to sort by it, then click again to reverse the order. Goblin BI remembers your choice. The desktop app reads quantities through **Addon sync**. The web app can import the addon's inventory JSON. Mark learned recipes in the inspector or import the addon export through **Settings** to include its known recipe list and gold.
5. Use **Known recipes only** and **Favorites** beside the recipe search to narrow the crafting table. Select both to see learned recipes you’ve starred. Star or unstar a recipe in the table or recipe book. **Planner → Generate plan** uses these filters when allocating resources across recipes in the selected profession.

Snapshots and quotes stay in memory. The browser saves configuration, inventory and table preferences in localStorage. The app fetches a book when it opens in live mode, refreshes, or loads another market. Adjusting the budget or scenario works locally.

## Data, credentials and artwork

The English recipe book includes 2,495 profession entries across all 12 Forever professions for build **1.60.1.71139**. Goblin BI can model auction profit for 1,579 crafts. Each of the other 916 entries explains its pricing limitation, including direct enchants and bound outputs. Open **Recipe book** beside **Crafts** to search the entire profession regardless of filters or budget. With filters cleared, both crafting views list every entry. **Within budget** puts fundable batches first and labels crafts with zero recommended quantity **No planned batch**. [Recipe coverage and artwork](docs/catalog.md)

Select **Harvests** under Fishing, Herbalism, Mining or Skinning to look up tradeable yields. Select **Disenchanting** under Enchanting for dusts, essences, shards and crystals. Search by material or source, filter by material type and compare each unit’s lowest ask, proceeds after the auction fee, listed supply and demand. **Crafts** opens the profession’s recipe table. Each profession remembers the last activity you selected.

For live prices, open **Market connection → Live Blizzard API** on localhost. Select the auction house, enter your Battle.net developer client ID and secret, then choose **Save and load auctions**. The dashboard reports the number of ordinary auctions and commodity listings after a successful refresh. Both `pnpm dev` and `pnpm preview` support local setup. A static-only deployment supports imports and fixtures. [Credential setup, server environment options and market identifiers](docs/market.md) · [Game data and icon reproduction, provenance and rights](docs/catalog.md)

## Economics

The engine in `web/src/engine` accepts a recipe, item records, a sorted listing book and configuration. Its functions operate independently of the UI and network.

**Sale price** shows the lowest ask and the P25, P50, P75 and P95 asking prices for the output in the selected auction house. The faint line plots asking price at each percentile from the lowest ask on the left to P95 on the right. Each listed unit counts once. A long flat stretch means many units have the same asking price. Small relative differences produce shallow rises. **Batch sale value** multiplies each price by the planned number of finished items. A custom or percentile-based planning assumption appears as **Plan price**.

- **Scenarios** use quantity-weighted nearest-rank unit prices for each reagent, capped at the available vendor unit price. A combined P25 bill means buying each ingredient at its own P25 price. Its rank does not measure the probability of earning that profit.
- **Revenue** uses the guaranteed output quantity. Each craft’s output is valued as one successful sale lot, with the fee rounded down in copper. Profit equals net revenue less consumed material value. ROI divides by economic cost and margin divides by gross revenue. Break-even is the smallest integer unit sale price covering that cost after rounding. Relisting, failed deposits, reputation discounts and random extra yield are excluded.
- **Order-book purchases** minimize the immediate copper needed to cover the shortage. Commodity quantities are divisible. Ordinary auctions use their exact lot buyouts. A bounded quantity search compares whole-lot combinations with commodity orders and full vendor packs. Surplus units remain inventory. A batch charges consumed units their proportional share of the purchase, rounded to copper.
- **Owned materials** are taken from bags, then enabled bank and alt pools. They require zero additional cash. Replacement valuation uses the selected reagent percentile or cheaper vendor unit price. Liquidation valuation uses the better of the net lowest listing and the known vendor sale value. A missing valuation leaves economic profit unknown even when the cash requirement is known.
- **Capacity** is inspected up to the configured craft limit (initially 100, up to 500). A profitable run ends when its next marginal craft fails the minimum profit or ROI requirement. Recommendations also respect spendable gold, cooldown uses, output slots, time and demand. A recorded cooldown initially allows one use. The inspector accepts an available-use override for the recipe or shared group. Explicit time or space limits require known cast time or stack size.
- **Liquidity** shows listed supply, estimated units sold over 24 hours, days of supply, the source and observation time in the inspector. New settings enable the daily demand limit. When both it and a manual unit cap apply, the smaller limit wins. Existing finished stock and outstanding auctions consume part of the limit. Missing or stale estimates leave the manual cap and other constraints in force. The estimate covers the whole house, and personal sell-through can be lower.
- **Portfolio allocation** is a deterministic greedy pass in descending scenario profit per craft. It tracks spent cash, consumed listings, owned stock, purchase surplus, output packing, shared cooldowns, demand and remaining craft time. Finished goods committed to sale cannot fund or supply later crafts. The result is feasible under the selected assumptions and may earn less than a globally optimal combination.

## Addon

Download the **GoblinBI** addon ZIP from the [latest GitHub release](https://github.com/Psi0991/goblin-bi/releases/latest). Extract its `GoblinBI` folder into `World of Warcraft/_forever_/Interface/AddOns/`, replacing that folder when updating. From source, use `addon/GoblinBI`. Open your profession to discover learned recipes, then open the auction house or use `/goblinbi`. Use `/goblinbi export` for a character planning snapshot. The addon uses SavedVariables, native item textures, supported search events and separate confirmation clicks for purchases. [Installation and in-game verification](docs/addon.md)

## Publishing a release

Set the same stable version in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `addon/GoblinBI/GoblinBI.toc`. Run `cargo check --manifest-path src-tauri/Cargo.toml` to update the package version in Cargo.lock. Commit the changes, tag that commit `vX.Y.Z`, and push the commit and tag. The [release workflow](.github/workflows/release.yml) runs the web, Rust, and Lua checks and publishes the Windows installer, detached signature, updater manifest, and addon ZIP together. A failed draft can be retried from Actions.

The workflow signs with the repository Actions secret `TAURI_SIGNING_PRIVATE_KEY`. The corresponding public key is pinned in the desktop configuration. Keep a secure backup of the original private key. If it has a password, set `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` as well. [Tauri updater signing](https://v2.tauri.app/plugin/updater/#signing-updates)

## Verify

```sh
pnpm test
pnpm typecheck
pnpm build
pnpm preview
python addon/tests/run.py
```

The last command requires Lua 5.1 or LuaJIT. The runner also accepts `--lua` or `--library`. TypeScript and Lua consume the same economic cases from `fixtures/economics.json`. The web suite also compares mixed order-book results with exhaustive enumeration, checks inventory and shared production limits, and exercises proxy failures and rate limits.

## Verification limits and remaining work

The authenticated Blizzard refresh and public demand feed were verified on US Normal Alliance. The installed Forever client and addon sources supplied build and API evidence. The Lua suite replays addon refreshes, batch sizing and purchase events. Actual window placement, server charges, mail delivery and addon interoperability require a logged-in character. In game, **Refresh** updates the selected craft’s auction prices at the house. **Auto batch** sizes purchases against the wallet and the character’s **Max crafts** setting.

Further expansion includes recipes with variable outputs or selectable reagents, confirmed personal sales history, and benchmarking very large imported books of indivisible stacks. Forecast profit assumes the finished goods sell at the chosen price. Imported or stale market and inventory records remain estimates.
