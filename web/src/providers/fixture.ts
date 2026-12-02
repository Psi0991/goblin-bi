import { recipes } from '../data/catalog'
import { DEFAULT_MARKET } from './snapshot'
import type { MarketListing, MarketSelection, MarketSnapshot } from './snapshot'

// Explicit development-only inputs. Prices are copper, drawn from no real market.
// Each ladder supplies five price levels with unequal available quantities.
const productMinimum: Record<number, number> = {
  13512: 455600,
  13510: 387500,
  13511: 345000,
  13513: 337000,
  12360: 238000,
  13452: 96500,
  13454: 82500,
  13457: 79700,
  13444: 71200,
  3387: 56500,
  13446: 36000,
  5634: 32200,
  13462: 21300,
  13423: 17300,
  250932: 12400,
  6371: 3800,
  3825: 11400,
  2459: 4800,
  2455: 850,
  118: 150,
  929: 1100,
  14529: 3800,
  14530: 7900,
  6217: 8700,       // Copper Rod
  10421: 14200,     // Rough Copper Vest
  249865: 3100,     // Peace Tea
  263509: 3800,     // Skywall Souffle
  247786: 1300,     // Mote of Magic
  20744: 13500,     // Minor Wizard Oil
  4357: 690,        // Rough Blasting Powder
  279950: 22000,    // Reagent Bot
  279967: 8400,     // Fish Bowl
  279965: 26000,    // Fishing Rack
  279962: 6300,     // Incense Candle
  279964: 35200,    // Greenhouse
  2318: 580,        // Light Leather
  279978: 11400,    // Camp Tent
  2840: 1800,       // Copper Bar
  3576: 2300,       // Tin Bar
  279979: 9800,     // Camp Chair
  279969: 26400,    // Field Guide
  2996: 1900,       // Bolt of Linen Cloth
  279972: 13700,    // Faction Banner
}
const materialMedian: Record<number, number> = {
  13468: 62000,
  13465: 4800,
  13463: 3600,
  13467: 5100,
  8846: 4400,
  13464: 4200,
  13466: 3700,
  13422: 8400,
  12363: 156000,
  12359: 25000,
  3371: 30,
  3372: 110,
  8925: 630,
  18256: 6200,
  14047: 2500,
  2770: 680, 2771: 850, 2835: 170, 2589: 490,
  2447: 540, 765: 630, 10940: 1020, 6291: 460, 2934: 90,
}
const weights = [12, 26, 44, 29, 15]
const medianLadder = [0.69, 0.84, 1, 1.23, 1.74]
const saleLadder = [1, 1.05, 1.11, 1.23, 1.38]

export function createFixtureSnapshot(selection: MarketSelection = DEFAULT_MARKET): MarketSnapshot {
  const sampleRecipes = recipes.filter((recipe) => productMinimum[recipe.outputId] !== undefined)
  const ids = new Set<number>([774, 2770, 2447, 2318, 6291, 251524])
  for (const recipe of sampleRecipes) {
    ids.add(recipe.outputId)
    for (const { itemId } of recipe.reagents) ids.add(itemId)
  }
  const listings: MarketListing[] = []
  for (const itemId of [...ids].sort((a, b) => a - b)) {
    const sale = productMinimum[itemId]
    const base = sale ?? materialMedian[itemId] ?? 400 + ((itemId * 31) % 7600)
    const levels = sale ? saleLadder : medianLadder
    levels.forEach((multiplier, i) => {
      const unitPrice = Math.max(1, Math.round(base * multiplier))
      const quantity = weights[i] * (sale ? 1 : 2)
      listings.push({
        itemId,
        auctionId: 'fixture-' + itemId + '-' + i,
        quantity,
        unitPrice,
        buyout: unitPrice * quantity,
        commodity: true,
      })
    })
  }
  // One ordinary recipe and two pieces of gear exercise the acquisition and disenchant scanners.
  for (const [itemId, unitPrice, suffix] of [[13521, 75000, 1], [2300, 300, 1], [2300, 420, 2]]) {
    listings.push({ itemId, auctionId: 'ordinary-' + itemId + '-' + suffix, quantity: 1,
      unitPrice, buyout: unitPrice, commodity: false })
  }
  if (!ids.has(10938)) listings.push({ itemId: 10938, auctionId: 'fixture-essence', quantity: 20,
    unitPrice: 850, buyout: 17000, commodity: true })
  // The fixture has no demand feed.
  return { version: 1, source: 'fixture', ...selection, listings, asOf: '2026-11-29T17:00:00.000Z' }
}
