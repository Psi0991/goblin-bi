# Goblin BI

Goblin BI ranks World of Warcraft Forever crafts by projected gold earned per craft. Select a recipe to compare five reagent-price scenarios, inspect executable buying costs, and export a shopping list that accounts for bags, bank stock and alts. The native addon brings recipe discovery, inventory and user-confirmed purchases into the game.

## Run on Windows

Run the Windows installer, then open **Goblin BI** from Start. The Tauri app includes the dashboard and connects directly to Blizzard and the demand feed. It runs without a terminal, local server or browser tab. Open **Market connection → Live Blizzard API** to configure a client. The desktop app stores it in Windows Credential Manager.

The desktop app has its own settings and column layouts. To bring over your capital, inventory and planning assumptions, choose **Settings → Export settings** in the web app, then **Settings → Import settings** in the desktop app.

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

1. Choose the region, ruleset and house in the market selector. It also imports and exports snapshot JSON. Open **Settings** to set capital, reserve, fees, pricing and production constraints.
2. **Within budget** ranks profitable batches by total profit and shows craft count, actual purchases and estimated units sold per day. Each row can use the full spendable budget independently. **Per craft** ranks individual crafts at the selected material percentile. Each view saves its own columns. Under **Filters**, set the maximum profession skill to include recipes with a known requirement at or below that level in both views and the shared planner. Each profession remembers its own cap.
3. Select a recipe. **Analysis** compares material-price scenarios. **Materials** shows each reagent’s market distribution. **Production** prices an exact quantity from the order book and identifies vendor bundles, whole auctions and bank withdrawals.
4. Enter holdings in **Inventory** or import the addon’s JSON. Mark learned recipes in the inspector or import the addon export through **Settings** to include its known recipe list and gold.
5. **Planner → Generate plan** allocates shared resources across recipes in the selected profession. The known-recipe filter applies here too.

Snapshots and quotes stay in memory. The browser saves configuration, inventory and table preferences in localStorage. The app fetches a book when it opens in live mode, refreshes, or loads another market. Adjusting the budget or scenario works locally.

## Data, credentials and artwork

The English catalogue contains 1,578 recipes across all 12 Forever professions, checked against build **1.60.1.71139**. Select a profession next to the auction house to switch its workbench banner, recipe table and production planner. Fishing, Herbalism and Skinning include their craftable camp items. Enchanting covers auctionable products such as wands and oils. The catalogue ships with original item symbols and can use authentic textures from a local wow.export extraction. [Recipe coverage and artwork](docs/catalog.md)

Select **Harvests** under Fishing, Herbalism, Mining or Skinning to look up tradeable yields. Select **Disenchanting** under Enchanting for dusts, essences, shards and crystals. Search by material or source, filter by material type and compare each unit’s lowest ask, proceeds after the auction fee, listed supply and demand. **Crafts** opens the profession’s recipe table. Each profession remembers the last activity you selected.

For live prices, open **Market connection → Live Blizzard API** on localhost. Select the auction house, enter your Battle.net developer client ID and secret, then choose **Save and load auctions**. The dashboard reports the number of ordinary auctions and commodity listings after a successful refresh. Both `pnpm dev` and `pnpm preview` support local setup. A static-only deployment supports imports and fixtures. [Credential setup, server environment options and market identifiers](docs/market.md) · [Game data and icon reproduction, provenance and rights](docs/catalog.md)

## Economics

The engine in `web/src/engine` accepts a recipe, item records, a sorted listing book and configuration. Its functions operate independently of the UI and network.

**Sale price** shows the lowest ask and the P25, P50, P75 and P95 asking prices for the output in the selected auction house. Each listed unit counts toward the percentiles. **Batch sale value** multiplies each of those prices by the planned number of finished items. A custom or percentile-based planning assumption appears as **Plan price**.

- **Scenarios** use quantity-weighted nearest-rank unit prices for each reagent, capped at the available vendor unit price. A combined P25 bill means buying each ingredient at its own P25 price. Its rank does not measure the probability of earning that profit.
- **Revenue** uses the guaranteed output quantity. Each craft’s output is valued as one successful sale lot, with the fee rounded down in copper. Profit equals net revenue less consumed material value. ROI divides by economic cost and margin divides by gross revenue. Break-even is the smallest integer unit sale price covering that cost after rounding. Relisting, failed deposits, reputation discounts and random extra yield are excluded.
- **Order-book purchases** minimize the immediate copper needed to cover the shortage. Commodity quantities are divisible. Ordinary auctions use their exact lot buyouts. A bounded quantity search compares whole-lot combinations with commodity orders and full vendor packs. Surplus units remain inventory. A batch charges consumed units their proportional share of the purchase, rounded to copper.
- **Owned materials** are taken from bags, then enabled bank and alt pools. They require zero additional cash. Replacement valuation uses the selected reagent percentile or cheaper vendor unit price. Liquidation valuation uses the better of the net lowest listing and the known vendor sale value. A missing valuation leaves economic profit unknown even when the cash requirement is known.
- **Capacity** is inspected up to the configured craft limit (initially 100, up to 500). A profitable run ends when its next marginal craft fails the minimum profit or ROI requirement. Recommendations also respect spendable gold, cooldown uses, output slots, time and demand. A recorded cooldown initially allows one use. The inspector accepts an available-use override for the recipe or shared group. Explicit time or space limits require known cast time or stack size.
- **Liquidity** shows listed supply, estimated units sold over 24 hours, days of supply, the source and observation time in the inspector. New settings enable the daily demand limit. When both it and a manual unit cap apply, the smaller limit wins. Existing finished stock and outstanding auctions consume part of the limit. Missing or stale estimates leave the manual cap and other constraints in force. The estimate covers the whole house, and personal sell-through can be lower.
- **Portfolio allocation** is a deterministic greedy pass in descending scenario profit per craft. It tracks spent cash, consumed listings, owned stock, purchase surplus, output packing, shared cooldowns, demand and remaining craft time. Finished goods committed to sale cannot fund or supply later crafts. The result is feasible under the selected assumptions and may earn less than a globally optimal combination.

## Addon

Copy `addon/GoblinBI` into `World of Warcraft/_forever_/Interface/AddOns/`. Open your profession to discover learned recipes, then open the auction house or use `/goblinbi`. Use `/goblinbi export` for a character planning snapshot. The addon uses SavedVariables, native item textures, supported search events and separate confirmation clicks for purchases. [Installation, integration evidence and in-game verification](docs/addon.md)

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

The authenticated Blizzard refresh and public demand feed were verified on US Normal Alliance. The installed Forever client and addon sources supplied build and API evidence. The Lua suite replays purchase events, while actual window placement, server charges, mail delivery and addon interoperability require a logged-in character. The addon reports reference-price affordability and observed cooldowns. The web planner supplies the full depth-constrained batch analysis.

Further expansion includes recipes with variable outputs or selectable reagents, confirmed personal sales history, and benchmarking very large imported books of indivisible stacks. Forecast profit assumes the finished goods sell at the chosen price. Imported or stale market and inventory records remain estimates.
