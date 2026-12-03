# Market data

Goblin BI loads one selected house at a time. Opening live mode, switching markets and refreshing request a new snapshot. The desktop app also refreshes live prices every 15 minutes while open and writes fresh price ladders to the installed addon. The web app refreshes on demand. Filters, pricing scenarios and inventory edits run locally. The fixture is a deterministic set of invented development prices for selected catalog items. Its timestamp is fixed, demand is unknown and reloading it cannot make it current.

## Enable Blizzard

1. Sign in to Battle.net developer clients and open an existing client or create one named **Goblin BI**. Its intended use is reading public WoW Forever auction listings for local crafting analysis. Goblin BI uses the client credentials grant, which has no browser sign-in callback. [Battle.net developer clients](https://community.developer.battle.net/access/clients)
2. Open **Goblin BI** from Windows Start, or run the web version with `pnpm dev`. Open **Market connection → Live Blizzard API** and choose a region, ruleset and auction house. In the web version, the URL query `?setup=blizzard` opens this form directly.
3. Copy the client ID and client secret into the local form and choose **Save and load auctions**. Goblin BI verifies them with Battle.net, saves the pair, and loads the selected house immediately. A rejected pair leaves any earlier saved credentials in place.
4. Check the dashboard for **Blizzard refresh complete**, the ordinary and commodity listing counts, and the received time. The market bar shows Blizzard’s snapshot time, which can precede the received time. The source badge and successful credential check alone do not verify a market refresh.

The desktop app saves the pair in Windows Credential Manager and handles authentication and market requests in its Rust process. Use **Change Blizzard credentials** to replace the saved client. If you previously set up the web version, you can copy its client into an empty desktop credential entry by running the following from the repository root. The import validates the client with Battle.net before saving.

```powershell
& "$env:LOCALAPPDATA\Goblin BI\goblin-bi.exe" --import-blizzard .\.env.goblin-bi.json
```

The web version's local form writes a plaintext, Git-ignored `.env.goblin-bi.json` in the project root, outside the web public directory. The dev server denies HTTP access to `.env.*` files. Keep the file private. On restart this pair takes precedence over the server environment. To return to environment configuration, remove that file and restart with **BLIZZARD_CLIENT_ID** and **BLIZZARD_CLIENT_SECRET** in the process environment or root `.env.local`.

In the web version, credential writes require a direct same-origin HTTP POST on loopback. A static-only host supports fixture and import. For hosted live reads, route `/api/market/*` to the read-only handler in `api/handler.ts` with credentials supplied server-side.

The proxy exchanges the credentials using HTTP Basic authentication and `grant_type=client_credentials` at `https://oauth.battle.net/token`. The bearer token stays in server memory and is renewed before expiry. Neither credential belongs in a Vite public environment variable, browser bundle, addon or snapshot.

## Forever routes

The API host is `{region}.api.blizzard.com`. Each request supplies `namespace=dynamic-forever-{region}` and a region-appropriate locale. US includes Oceania. EU, KR and TW also use the international developer credentials. China requires separate developer access and is outside this integration. [Forever client library region and namespace observations](https://blizzard.pinta.land/forever/basics/)

| Document | HTTP GET path |
| --- | --- |
| Region's rulesets | `/data/wow/ruleset/index` |
| Ruleset's houses | `/data/wow/ruleset/{rulesetId}/auctions/` |
| Ordinary auctions | `/data/wow/ruleset/{rulesetId}/auctions/{houseId}` |
| Commodity auctions | `/data/wow/ruleset/{rulesetId}/auctions/{houseId}/commodities` |

The house index tries the trailing-slash route first, then the recorded `/auctions/index` variant on a 404. Both books must succeed before a refresh replaces the previous snapshot. An officially empty ordinary house can omit its listing array. A missing or malformed commodity document fails the refresh. Bid-only auctions offer no executable buyout and are excluded. [Live-response notes from the blizzard_api maintainer](https://blizzard.pinta.land/forever/auctions/) · [Independent endpoint probes](https://mhuijskens.com/WoWForever/Api/)

Blizzard can repeat an auction ID within a book as its bid changes. Goblin BI counts it once when the item, quantity and buyout agree. Conflicting copies fail the refresh and the error identifies the auction ID.

The open-source WoW Forever AH Tracker independently implements the same per-house routes. It reports single-quantity regular listings in its early live sample. The Goblin BI adapter also accepts a whole stack with an integer total buyout. [WoW Forever AH Tracker](https://github.com/cnanas/Wow-Forever-Auction)

The API has returned the same house IDs under different ruleset URLs. Choose one matching house and preserve that ID throughout. The RP mappings follow the community's observed assignment. Numeric house IDs identify the book even if Blizzard changes the index. [Erorus's ruleset and house mapping](https://us.forums.blizzard.com/en/blizzard/t/wow-forever-auction-api-what-do-the-5-sets-of-auction-house/60822) · [Published scan cross-checks](https://auctionhouse.tk.gg/data/)

| Ruleset | Region | Alliance | Horde | Blackwater |
| --- | --- | ---: | ---: | ---: |
| PvP (1) | US, EU, KR, TW | 110 | 113 | 116 |
| Normal (2) | US, EU, KR, TW | 111 | 114 | 117 |
| Roleplay (3) | US, EU | 119 | 120 | 121 |
| Roleplay PvP (15) | US, EU | 123 | 124 | 125 |

The additional 112, 115 and 118 group was empty in the inspected records and is excluded from the active selector. Faction houses retain 5% of a successful sale, Blackwater 15%, rounded down to whole copper. These defaults match recorded Forever client table fields and successful player transactions. Expired or cancelled listings can lose their posting deposit. The estimates assume a successful sale. [Client database findings](https://daybreakforever.com/discoveries/systems) · [WoWFAH's measured fees](https://wowfah.com/guides/wow-forever-auction-house-cut-and-deposit)

## Depth, timestamps and refresh failures

An ordinary auction preserves its full stack quantity and total buyout. Its displayed integer unit price rounds up. A commodity preserves unit price and permits buying individual units. Every normalized row retains the upstream auction ID. Published time for the combined price book is the older of the two Last-Modified headers. The original publication time for each component is also retained. A missing header produces an unknown combined time. The browser's successful refresh time records when it received the data.

A snapshot older than two hours is stale. A missing published time or clock discrepancy greater than five minutes into the future also fails the freshness check. The provider does not substitute fixture data on a live failure. Concurrent requests for the same book share one upstream operation. The proxy holds up to two successful snapshots for one minute and observes Blizzard's HTTP 429 Retry-After. The token, cache and demand results disappear on process exit.

## Desktop market history

The Windows app stores each selected house separately in `%LOCALAPPDATA%\app.goblinbi.desktop\market-history.sqlite3`. Live refreshes save per-item minimum asks, units at that ask, P5/P25/P50/P75/P95 prices weighted by quantity, and listed units. Sales estimates include their own publication time and measured hours. Refreshing the same Blizzard publication reuses its observations. SQLite transactions keep completed writes available across restarts.

**Recipe inspector → History** opens on seven days of sale value, material cost and profit per craft on a shared price axis. Sale value includes the recipe yield. Solid green shows profit at or above break-even. Dashed red shows a loss. Alternating backgrounds mark calendar days. With **Resolution** set to **Automatic**, **24h** and **7d** show hourly observations in local time, while **30d** and **90d** show daily summaries in UTC. Choose **Hourly** or **Daily** to keep that resolution as you change the range. Hover or move the slider to see the weekday, date, values and sources. In **Demand & supply**, hourly demand is a daily rate and supply is listed inventory. A daily candle can supply inferred sales volume when hourly coverage is unavailable.

The desktop app collects while open. US and EU houses also receive a bulk backfill of up to 90 available days for items listed in the provider's latest scan. Opening a recipe’s History retrieves up to 720 hours for its product and reagents, one item at a time. Restarting the app reuses cached downloads. The bulk feed supplies daily lowest asks, average medians and supply. Hourly backfill supplies asks, medians and inferred sales. Local captures supply the other price percentiles. Missing fields and dates appear as gaps. [Data by Umbral Market](https://umbralmarket.com/forever) · [Auction House field definitions](https://auctionhouse.tk.gg/data/)

Each historical profit uses the selected sale scenario, quantity of output, material percentile, current vendor assumptions and auction fee. All required market prices must exist in the same UTC hour. The benchmark first takes the median of matched hourly profits within each completed UTC day, then the median of those daily values. A positive daily median counts as a profitable day. Today's live profit is shown separately. Daily price summaries alone cannot establish which product and ingredient prices coincided. The database retains recent hourly observations for 30 days plus the current UTC day and keeps daily summaries thereafter. The inspector displays historical values. Batch sizing continues to use the current market.

**Profitability persistence** measures how often a profitable recipe day stayed profitable on the next completed UTC day. The denominator counts profitable days with a priced next day inside the selected range. Break-even and loss days end a run. Missing days and today’s partial results are excluded.

## Player economy

**Economy** uses the selected live house and the character wallet after the cash reserve in Settings. Buy and Sell open on **All** with asks above, below or at the reference price, including items without a reference. Choose **Ranked** to see qualifying trades. Buy sorts by estimated after-fee gold profit. Sell puts owned items first. Market resets rank funded scenarios by net gold per hour. Select a column header to change the sort. Speculative candidates show their missing evidence. Purchases and listings take place in the native auction house.

In the Terminal recipe inspector or recipe book, choose **View product market** to open the crafted item under **Economy → Buy** for the selected auction house. Ingredient names also open their markets.

The **Price distribution** graph shows how many units are listed at each asking price. Books with more than eight prices use labeled ranges, with unusually low or high asks grouped at the ends. The P5, P25, P50, P75 and P95 values below the bars use all listed units. The same graph appears in a selected trade’s details.

Choose **Browse auction listings** to see the individual lots from lowest unit price upward, including stack size, full lot price and whether you can buy individual units. Each listing’s **Percentile** shows the share of all listed units for that item priced at or below its unit price. Lots at the same unit price share a percentile across pages. The item page also shows vendor pricing and holdings. On a live desktop market, **Price history** lets you select hourly or daily prices over 24 hours, 7 days or 30 days. Gaps mark periods without observations for the selected item or suffix.

Hover over **Price history** to see the price distribution for the selected time. Click or tap to pin it, or use the slider with the arrow keys. **Return to current** or Escape restores current listings. While open, the desktop app saves up to eight price bands per snapshot for 30 days plus the current UTC day. Opening a US or EU item also retrieves up to 30 days of archived hourly counts. The two bars show how many units were within 5% of the lowest ask and how many were above that threshold. Earlier local snapshots can split units at the lowest ask from those above it. A daily point shows the last full local snapshot that day, or the last snapshot with a measured split, with its UTC timestamp. If a period has only summary prices, the chart labels the available price statistics. [Auction House hourly field definitions](https://auctionhouse.tk.gg/data/)

The **Chart** menu in item **Price history** includes the following measures. Hourly views use completed UTC hours and daily views use completed UTC days. Rolling calculations can use observations before the displayed range. Missing periods stay empty.

| Measure | Reading |
| --- | --- |
| Rolling median and median absolute deviation (MAD) | The line shows the median ask over the trailing 24 hours or 7 days, including the plotted period. The band extends one unscaled MAD on either side. Both need at least three observed prices. |
| Price momentum | Percentage change from the ask exactly 24 hours or 7 days earlier, according to the selected resolution. |
| Mean reversion frequency | Share of off-mean periods where the next period’s ask reached or crossed the original trailing arithmetic mean. The mean uses the same window and minimum coverage as the rolling median. |
| Price autocorrelation | Pearson correlation between asks one hour or one day apart. Both observations must fall within the selected range. |
| Weekly seasonality | Median daily ask for each UTC weekday, with each observed day weighted equally. Choose 30, 90, 180 or 365 days, or **All history**. The chart opens on 90 days and shows the actual number of observed days overall and per weekday. A weekday needs observations in at least two weeks. |
| Price and supply correlation | Pearson correlation of asking price with listed units. Hourly pairs come from the same record. Each day contributes the median ask and median quantity of its matched hours. A day represented by an archived daily low can use average units from that same summary. |

Both correlations show the paired observations in a scatter plot. A coefficient needs at least three pairs and variation on both axes.

The seasonality range is independent of other price charts. As hourly detail expires, the desktop archive keeps one median of hourly asks per item, suffix and UTC day. For older dates where only a daily low survives, the chart uses that recorded low. **All history** includes every completed day with a price for the selected item and house.

The 7- and 30-day references take a median across completed UTC days. An observed day uses the median of hourly lowest asks, preferring local prices for each hour. A bulk daily low can fill a missing day and is counted in the inspector. The 24-hour figure uses available hourly asks. The main ranking requires prices on at least 60% of reference days. The trade settings default to a three-day hold, 10% of inferred demand and 10% net return. The buy calculation walks executable lots, respects entire ordinary stacks, deducts eligible inventory, auctions and incoming mail from the demand allowance, and caps resale at the next available ask or the historical reference. Net estimates include the selected auction cut. Expiry, relisting deposits and actual selling prices can change the result.

For a reset, the simulator clears the units below each tested target. It estimates sales near that target from hourly inferred sales within 10% of the price. The existing US/EU house overview supplies up to 24 paired hourly asks and inferred unit counts across the house. Missing hours stay unknown and observed zeros count. Load an individual item's longer hourly history from its detail panel. A trailing daily-rate observation paired with an ask in the same hour is a lower-confidence proxy. [Auction House overview fields](https://auctionhouse.tk.gg/data/)

Each distinct Blizzard book publication checkpoints its visible auction IDs and records newly observed quantities by price. An unchanged publication produces no arrivals. The first publication or a gap over two hours establishes a new baseline. An auction posted and removed between publications is invisible. A listing reappearing under a new ID can be a relist. Seven days of measured intervals supply the estimated hourly replenishment below each target.

Estimated exit hours equal the units purchased, owned stock and competing units at the target divided by hourly sell-through less hourly replenishment. When new supply keeps pace, the inspector leaves exit time open. Estimated net profit uses observed refill prices and only counts proceeds on acquired units. Peak cash reserves the initial purchase plus future undercuts priced at one copper below target, before any sales proceeds reach the wallet. Stress estimates halve sales and double replenishment. Unmeasured replenishment, short observation windows and unsupported price levels remain speculative.

The shopping plan stores quotes per house and character on this device. A reset reserves both the initial spend and the holdback. Earlier quotes are dated by their snapshot and remain reserved until released. Planner and Within budget deduct these commitments alongside the gold reserve in Settings. Releasing a quote makes that gold available for crafting immediately. Character gold updates through addon sync.

The build-pinned client item tables establish the goods index. Equipment uses the pinned WoWSims Forever item records and suffix options. The scanner accepts Uncommon and higher equipment with a known fixed template, or a single recognized bonus ID listed for that specific template. Extra unresolved modifiers, missing suffixes on random templates and unknown equipment are excluded. Each identified suffix starts its own local price and arrival history. Base-item sales and character inventory cannot identify a suffix. Use **Exact suffix** or **Uncommon gear** to inspect those books while history accumulates. Rebuild the compact index with `python tools/import-economy-items.py --fetch` after fetching the client tables. [Equipment catalog and suffix records](https://github.com/wowsims/forever/tree/d7a4d6760dc44264abc7cc1b43b9f0466c25f14d)

## Demand

For live US and EU houses, Goblin BI requests the Auction House overview at most once per house per hour. It reads each item's inferred sales (`vol24`) and measured hours (`flowHours`) from an overview published within the past two hours. A complete day uses the reported total. For partial coverage, Goblin BI multiplies sales by 24, divides by the measured hours and rounds to the nearest unit. The tables mark projected rates with ≈ and show coverage on hover. The inspector shows how many hours contributed. Days of supply and the optional daily batch cap use the same rate. Missing sales or zero measured hours yield unknown demand. Measured zero sales remain zero. [Auction House methodology and field definitions](https://auctionhouse.tk.gg/data/)

On 2026-11-29 the live US Normal Alliance refresh returned both authenticated Blizzard books. The public demand feed reported 24 hours of coverage for 7,222 items in its 21:26 UTC observation. The dashboard displays the estimate for the selected output alongside listed supply. Estimates more than two hours old remain visible with their timestamp and are excluded from the automatic demand cap.

### Other providers reviewed

- BootyBayBroker publishes market analysis and documents how it infers sales. Its hourly figures and desktop delivery have their own terms. No raw-book agreement was assumed. [Methodology](https://bootybaybroker.com/methodology) · [Terms](https://bootybaybroker.com/terms)
- Umbral Market publishes a free attributed API. Its bulk items feed includes depth summaries and TSM region-wide sales. A regional estimate cannot measure the selected house's absorption, and summary figures cannot reconstruct whole-stack purchases. [API terms and schema](https://umbralmarket.com/forever/developers)
- ForeverDB publishes static game data and directs developers to Blizzard for its auction data. [Developer access](https://foreverdb.net/developers)
- AuctionHouse.fyi accepts player-observed, grouped order books. Completeness and access vary by feature and market. Unit summaries alone cannot recover individual auction IDs. [Book model](https://auctionhouse.fyi/docs/api/data-model) · [Endpoint access](https://auctionhouse.fyi/docs/api/reference)
- AHledger offers attributed scan-derived prices and static game data. Median, minimum and quantity lack the full executable price distribution. [Open data](https://ahledger.com/data)
- Forever AH exposes individual-item auctions and estimates volume using disappearances that can include cancellations. Its owner asks clients to throttle reads, so the application avoids crawling an entire catalog item by item. [API and methodology](https://forever-ah.com/api/)

## Craft to vendor

**Economy → Craft to vendor** checks modeled recipes with a positive vendor sell price and a known positive cast time. It quotes each batch size against the current reagent listings and vendor packs. Each row can use the available wallet independently, after the gold reserve and existing Economy shopping commitments. The development fixture uses its own example prices and ignores shopping commitments. Profession skill caps, output space, craft time, cooldown uses and maximum batch size apply. **Known recipes only** uses the current learned list.

Batch profit equals the NPC payout for all guaranteed output units, less the entire purchase bill and the configured value of owned materials consumed. Extra units from indivisible purchases stay in inventory with no credit toward this batch. The minimum profit per craft and minimum return settings apply to the batch average. Vendor sales incur no auction cut and require no auction demand estimate or output listing.

Each recipe ranks by its highest net profit per minute of active cast time. Equal rates favor higher batch profit. When another feasible batch earns more total gold, the detail panel can show either batch. Travel, shopping, cooldown waiting and recipe acquisition time or cost are outside the estimate.

## Craft chains and recipe payback

**Economy → Craft chains** and **Materials → Compare craft chains** price a selected number of finished crafts. Choose a route to inspect its steps, cast time, purchases and owned material value. Each make route crafts the shortage of one direct component. Shared raw inputs are combined before the order book is quoted. The component sale route manufactures enough whole crafts to supply the requested component quantity and sells their full yield. Routes charge the entire purchase bill and give surplus no resale credit. Sale proceeds use the configured sale price and fee. An unfunded route or one exceeding a production constraint is labeled. **Known recipes only** requires learned recipes for both steps. Sale timing and demand remain estimates.

**Economy → Recipe payback** starts with recipes outside the learned list, applies profession skill caps, and uses observed professions and ranks when character sync is active. It quotes a whole teaching-item purchase, or zero new spend for a copy in enabled inventory. Starting capital includes the first craft’s purchases. Payback divides the unlock cost by one craft’s after-fee economic margin and rounds up to whole crafts. Expected days assume that margin repeats, use the Economy demand share with at least six hours of fresh house-wide observations, and account for known recipe cooldowns. Alternative uses of a shared cooldown and individual sales performance can change the outcome.

The **Margin per craft** column shows the quoted margin used for payback. Its graph holds the sale price fixed and shows one craft’s profit at P5, P25, P50, P75 and P95 reagent prices. Hover over the graph to see the five values.

**Trades near target** loads individual price records on request from a live US or EU house. It counts reported units within 10% of the selected unit price, displays the provider-confirmed subset and lets you inspect each price. The sample shows its observation dates and any 200-record cap. Records for ordinary gear are inferred. Suffix-specific variants have no equivalent feed. The reset model’s hourly demand and the trade-price sample use distinct evidence. [Auction House data definitions](https://auctionhouse.tk.gg/data/)

## Disenchant scanner

**Economy → Disenchant** quotes the requested gear quantity against affordable ordinary buyouts, preserving whole lots. It matches eligible item templates to observed Forever brackets by class, quality and item level. The scanner requires a price for every observed material. It multiplies the mean quantity per disenchant by each material’s lowest ask after the per-unit auction cut. Each row reports the total expected profit and the estimated chance that a single item, chosen from that purchase, yields less than its acquisition cost.

The observed material count, quantity sum and extreme quantities constrain the number of losing rolls. When several distributions fit those observations the scanner shows the minimum and maximum compatible loss percentages. These percentages describe the observed sample. Small samples can miss rare outcomes. Character skill, actual fills and relisting costs affect realized results.

The bundled yield data adapts Everloot’s player observations under CC BY-SA 4.0. The data file records the source, observation timestamp and client build. To rebuild, download the rollup and run `python tools/import-disenchant.py path/to/rollup.json` after fetching the pinned catalog tables. Only rated, matching-build brackets are included. [Everloot observations](https://everloot.app/tools/disenchanting) · [Rollup API](https://everloot.app/docs/api/rollups-disenchant) · [Data license](https://creativecommons.org/licenses/by-sa/4.0/)

## Normalized JSON import

This small synthetic example is a complete, importable snapshot. All prices are integer copper. Each file represents one market and a single observation. Imported files claiming a live source are labeled imported. A fixture retains its fixture label. The importer rejects duplicate auction IDs within either book, missing prices, invalid quantities and inconsistent buyouts.

```json
{
  "version": 1,
  "source": "fixture",
  "region": "us",
  "rulesetId": 2,
  "auctionHouseId": 111,
  "asOf": "2026-11-29T17:00:00Z",
  "listings": [
    {"itemId": 13463, "auctionId": "sample-1", "quantity": 10, "unitPrice": 3600, "buyout": 36000, "commodity": true},
    {"itemId": 13521, "auctionId": "sample-2", "quantity": 1, "unitPrice": 75000, "buyout": 75000, "commodity": false}
  ]
}
```

Use `asOf: null` for an unknown publication time. Optional `listingTimes` contains `auctions` and `commodities` as ISO timestamps or null. Optional `demand` maps item IDs to estimated units/day and requires a descriptive `demandSource` and ISO `demandAsOf`. Optional `demandHours` records the measured hours (1–24) for items with an estimate. Omit unknown items. A booking period, weighting method and source belong in the demand provenance. Files record current supply and estimated revenue. They do not record realized profits.
