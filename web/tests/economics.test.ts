import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import shared from '../../fixtures/economics.json'
import {
  batch,
  breakEven,
  defaults,
  emptyHolding,
  indexListings,
  listedSaleValue,
  marketSupply,
  netRevenue,
  percentiles,
  salePricePercentiles,
  production,
  profitSensitivity,
  quote,
  scenario,
  weightedPrice,
  type Item,
  type Listing,
  type Recipe,
  type Settings,
} from '../src/engine/economics'
import { allocate } from '../src/engine/portfolio'
import { craftingBudget, economyPlanKey, readPlan, reservedGold } from '../src/features/economyPlan'
import { vendorBatches } from '../src/engine/vendor'
import { parseConfig } from '../src/config'
import { items as catalogItems, recipes as catalogRecipes, professions, professionBanner, recipeBook } from '../src/data/catalog'
import { createFixtureSnapshot } from '../src/providers/fixture'

const recipe: Recipe = {
  id: 10,
  name: 'Test craft',
  profession: 'Test',
  outputId: 2,
  outputQty: 2,
  reagents: [{ itemId: 1, quantity: 2 }],
  craftSeconds: 20,
}
const items: Record<number, Item> = {
  1: { id: 1, name: 'Reagent', icon: '', stackSize: 10 },
  2: { id: 2, name: 'Output', icon: '', stackSize: 5 },
}
const cfg = (changes: Partial<Settings> = {}): Settings => ({
  ...structuredClone(defaults),
  capital: 1000,
  maxBatch: 10,
  ...changes,
})
const commodity = (
  itemId: number,
  quantity: number,
  unitPrice: number,
  id = String(itemId) + '-' + unitPrice,
): Listing => ({ itemId, quantity, unitPrice, auctionId: id, buyout: quantity * unitPrice, commodity: true })
const stack = (quantity: number, buyout: number, id = 'stack'): Listing => ({
  itemId: 1,
  auctionId: id,
  quantity,
  buyout,
  unitPrice: Math.ceil(buyout / quantity),
  commodity: false,
})
const outputs = commodity(2, 10, 100)
test('days of supply uses listed units across stacks and distinguishes zero sales from missing demand', () => {
  const listings = [stack(10, 100), commodity(1, 15, 8)]
  assert.deepEqual(marketSupply(listings, 10), { listed: 25, demand: 10, days: 2.5 })
  assert.deepEqual(marketSupply(listings, 0), { listed: 25, demand: 0, days: null })
  assert.deepEqual(marketSupply(listings), { listed: 25, demand: undefined, days: null })
  assert.equal(marketSupply(undefined, 5).days, 0)
})
const book = indexListings([outputs, commodity(1, 4, 20), commodity(1, 4, 50), commodity(1, 2, 120)])
test('Planner and Within budget share the wallet left after Economy purchases and reset holdbacks', () => {
  const wallet = cfg({ capital: 120, reserve: 10 })
  const market = { region: 'us', rulesetId: 2, auctionHouseId: 111 }
  const key = 'goblin-bi/economy-plan/v1/us/2/111/'
  const storage = new Map([[key, JSON.stringify([
    { id: 5, side: 'Buy', cost: 30, reserve: 0, qty: 1, target: 50, asOf: '2026-12-01T12:00:00Z' },
    { id: 6, side: 'Market resets', cost: 45, reserve: 35, qty: 1, target: 80, asOf: '2026-12-01T12:00:00Z' },
  ])]])
  const budget = (planKey: string | null) => craftingBudget(wallet, reservedGold(readPlan(storage.get(planKey ?? '') ?? null)))
  assert.equal(economyPlanKey(market, '', 'blizzard'), key)
  const blocked = budget(key)
  assert.deepEqual(allocate([recipe], items, book, blocked), [])
  assert.equal(production(recipe, items, book, blocked).recommended, 0)
  const stocked = { ...blocked, inventory: { 1: { ...emptyHolding, bags: 2 } } }
  assert.deepEqual(allocate([recipe], items, book, stocked).map(row => [row.count, row.cash]), [[1, 0]])
  assert.equal(wallet.reserve, 10)
  assert.equal(wallet.capital, 120)

  assert.equal(economyPlanKey(market, '', 'import'), key)
  for (const scope of [economyPlanKey(market, '', 'fixture'), economyPlanKey(market, 'another character', 'blizzard'),
    economyPlanKey({ ...market, auctionHouseId: 114 }, '', 'blizzard')]) {
    assert.deepEqual(allocate([recipe], items, book, budget(scope)).map(row => row.cash), [80])
  }
  storage.set(key, JSON.stringify(readPlan(storage.get(key)!).filter(entry => entry.id === 5)))
  const released = budget(key)
  assert.equal(production(recipe, items, book, released).recommended, 2)
  assert.deepEqual(allocate([recipe], items, book, released).map(row => row.cash), [80])
})
const vendorItems = { ...items, 2: { ...items[2], vendorSell: 100 } }
test('vendor ranks the fastest profitable batch, preserves the best total, and ignores auction exit settings', () => {
  const slow = { ...recipe, id: 11, craftSeconds: 60, outputQty: 3 }
  const inputs = indexListings(book.get(1)!)
  const [fast, second] = vendorBatches([slow, recipe], vendorItems, inputs,
    cfg({ demandCap: 0, feeBps: 9900, saleMode: 'custom', customSales: { 2: 1 } }), 0)
  assert.equal(fast.recipe.id, 10)
  assert.deepEqual(fast.fastest, { crafts: 2, units: 4, seconds: 40, payout: 400,
    cash: 80, ownedValue: 0, profit: 320, perMinute: 480 })
  assert.equal(fast.mostGold.crafts, 4)
  assert.equal(fast.mostGold.profit, 520)
  assert.ok(second.mostGold.profit > fast.mostGold.profit)
  assert.ok(second.fastest.perMinute < fast.fastest.perMinute)
})
test('vendor charges complete lots and vendor packs, including when the first craft loses money', () => {
  for (const [catalog, offers] of [
    [vendorItems, indexListings([stack(10, 300)])],
    [{ ...vendorItems, 1: { ...items[1], vendorBuy: 30, vendorPackSize: 10 } }, new Map()],
  ] as const) {
    assert.deepEqual(vendorBatches([recipe], catalog, offers, cfg({ maxBatch: 1 }), 0), [])
    const [row] = vendorBatches([recipe], catalog, offers, cfg({ maxBatch: 3, capital: 500, reserve: 100 }), 100)
    assert.equal(row.fastest.crafts, 3)
    assert.equal(row.fastest.profit, 300)
    assert.deepEqual(vendorBatches([recipe], catalog, offers, cfg({ capital: 500, reserve: 100 }), 101), [])
  }
})
test('vendor respects space, time, cooldowns, return thresholds, and owned stock valuation', () => {
  const limited = { ...recipe, cooldownGroup: 'metal' }
  const settings = cfg({ minutes: 1, slots: 1, cooldowns: { metal: 4 }, useBank: true, liquidation: true,
    inventory: { 1: { bags: 0, bank: 4, alts: 0, auctions: 0 } } })
  const [row] = vendorBatches([limited], vendorItems, book, settings, 0)
  assert.equal(row.fastest.crafts, 2) // One slot holds five output units.
  assert.equal(row.fastest.cash, 0)
  assert.equal(row.fastest.ownedValue, 76)
  assert.equal(row.fastest.profit, 324)
  for (const changes of [{ minProfit: 163 }, { minRoi: 430 }, { minutes: 0 }, { cooldowns: { metal: 0 } }]) {
    assert.deepEqual(vendorBatches([limited], vendorItems, book, { ...settings, ...changes }, 0), [])
  }
  assert.equal(vendorBatches([limited], vendorItems, book, cfg(), 0)[0].fastest.crafts, 1)
  assert.deepEqual(vendorBatches([{ ...recipe, craftSeconds: undefined }], vendorItems, book, settings, 0), [])
  assert.deepEqual(vendorBatches([recipe], items, book, settings, 0), [])
  assert.deepEqual(vendorBatches([recipe], vendorItems, new Map(), settings, 0), [])
})
for (const v of shared.cases)
  test('TypeScript/Lua parity · ' + v.name, () => {
    assert.equal(netRevenue(v.outputQty * v.salePrice, v.feeBps), v.netRevenue)
    assert.equal(v.netRevenue - v.materialCost, v.profit)
    assert.equal(breakEven(v.materialCost, v.outputQty, v.feeBps), v.breakEven)
  })
test('break-even is minimal under copper rounding, across fees and output quantities', () => {
  for (const bps of [0, 1, 499, 500, 1500, 9999])
    for (const qty of [1, 2, 5])
      for (let cost = 1; cost < 75; cost++) {
        const price = breakEven(cost, qty, bps)!
        assert.ok(netRevenue(price * qty, bps) >= cost)
        assert.ok(netRevenue((price - 1) * qty, bps) < cost)
      }
  assert.throws(() => netRevenue(10.5, 500))
  assert.throws(() => netRevenue(10, 10000))
})
test('percentile rank weights units and uses the lower rank on an exact boundary', () => {
  const levels = indexListings([commodity(1, 1, 100), commodity(1, 94, 2), commodity(1, 5, 1)]).get(1)!
  assert.deepEqual(
    percentiles.map((p) => weightedPrice(levels, p)),
    [1, 2, 2, 2, 2],
  )
  assert.equal(weightedPrice([], 50), null)
})
test('sale comparisons use output asks weighted by units, scaled to the full planned output', () => {
  const output = indexListings([
    commodity(7, 5, 67), commodity(7, 25, 23), commodity(7, 1, 7),
    commodity(7, 25, 37), commodity(7, 24, 11), commodity(7, 20, 51),
  ]).get(7)
  const ranks = [undefined, 25, 50, 75, 95] as const
  assert.deepEqual(ranks.map(p => listedSaleValue(output, 1, p)), [7, 11, 23, 37, 51])
  const units = 4 * 3 // Four crafts yielding three items each
  assert.deepEqual(ranks.map(p => listedSaleValue(output, units, p)), [84, 132, 276, 444, 612])
  for (const p of ranks) {
    assert.equal(listedSaleValue(undefined, units, p), null)
    assert.equal(listedSaleValue([], units, p), null)
    assert.equal(listedSaleValue(output, Number.MAX_SAFE_INTEGER, p), null)
  }
})
test('the asking-price curve uses the same quantity-weighted nearest ranks as the price labels', () => {
  const levels = indexListings([commodity(1, 10, 100000), stack(89, 89 * 110000), commodity(1, 1, 9000000)]).get(1)!
  const prices = salePricePercentiles(levels)
  assert.equal(prices.length, 96)
  assert.deepEqual(prices.slice(0, 11), Array(11).fill(100000))
  assert.deepEqual(prices.slice(11), Array(85).fill(110000))
  for (let p = 0; p <= 95; p++) assert.equal(prices[p], weightedPrice(levels, p))
  assert.deepEqual(salePricePercentiles([commodity(1, 1, 7), commodity(1, 88, 7)]), Array(96).fill(7))
  assert.deepEqual(salePricePercentiles(undefined), [])
  assert.deepEqual(salePricePercentiles([]), [])
})
test('pinned recipe book covers every profession, including shared spells, enchants and client-only crafts', () => {
  const coverage = Object.fromEntries(professions.map(p => [p, recipeBook.filter(r => r.profession === p).length]))
  assert.deepEqual(coverage, { Alchemy: 196, Blacksmithing: 506, Cooking: 133, Enchanting: 262,
    Engineering: 275, 'First Aid': 32, Fishing: 3, Herbalism: 3, Leatherworking: 593,
    Mining: 18, Skinning: 3, Tailoring: 471 })
  assert.equal(new Set(recipeBook.map(r => r.profession + '/' + r.id)).size, recipeBook.length)
  for (const name of ['Elixir of Strength', 'Elixir of Fortitude']) {
    assert.ok(catalogRecipes.some(r => r.profession === 'Alchemy' && r.name === name && r.skill === 150))
  }
  assert.ok(recipeBook.some(r => r.id === 7418 && r.reason === 'Enchants an existing item'))
  assert.ok(catalogRecipes.some(r => r.id === 1294289 && r.outputId === 274490))
})
test('multiple outputs, thresholds, exact fees and independent sale assumptions', () => {
  const sc = scenario(recipe, items, book, cfg({ minProfit: 25, minRoi: 100 }), 50)
  assert.equal(sc.sale, 100)
  assert.equal(sc.gross, 200)
  assert.equal(sc.net, 190)
  assert.equal(sc.cost, 100)
  assert.equal(sc.profit, 90)
  assert.equal(sc.roi, 0.9)
  assert.equal(sc.margin, 0.45)
  assert.equal(sc.perOutput, 45)
  assert.equal(sc.perMinute, 270)
  assert.equal(sc.perSlot, 225)
  assert.equal(sc.maxCost, 95)
  assert.equal(sc.affordable, 10)
  assert.equal(scenario(recipe, items, book, cfg({ saleMode: 'custom' }), 5).profit, null)
  assert.equal(
    scenario(recipe, items, book, cfg({ saleMode: 'custom', customSales: { 2: 0 } }), 5).profit,
    -40,
  )
  const varied = indexListings([outputs, commodity(2, 50, 150), commodity(1, 100, 5)])
  assert.equal(
    scenario(recipe, items, varied, cfg({ saleMode: 'percentile', salePercentile: 75 }), 5).sale,
    150,
  )
})
test('missing supply, valuation or output prices stay unknown independently', () => {
  const empty = indexListings([]),
    owned = cfg({ inventory: { 1: { ...emptyHolding, bags: 8 } } })
  assert.equal(scenario(recipe, items, empty, owned, 50).cost, null)
  assert.equal(batch(recipe, items, empty, owned, 1).cash, 0)
  assert.equal(batch(recipe, items, empty, owned, 1).cost, null)
  const b = batch(recipe, items, indexListings([commodity(1, 1, 20)]), cfg(), 1)
  assert.equal(b.cash, null)
  assert.equal(b.profit, null)
})

test('out-of-range projections stay unknown without rounding large copper values', () => {
  const huge = indexListings([commodity(2, 1, Number.MAX_SAFE_INTEGER), commodity(1, 5, 2)])
  assert.equal(scenario(recipe, items, huge, cfg(), 50).net, null)
  assert.equal(batch(recipe, items, huge, cfg(), 0).net, null)
  assert.equal(production(recipe, items, huge, cfg()).recommended, 0)
  assert.throws(() => parseConfig({ version: 1, listings: [] }))
})
test('vendor unit scenarios and fixed purchase packs use distinct cash and consumption', () => {
  const stock = { ...items, 1: { ...items[1], vendorBuy: 10, vendorPackSize: 5 } }
  assert.equal(scenario(recipe, stock, book, cfg(), 50).cost, 20)
  const v = batch(recipe, stock, indexListings([outputs]), cfg(), 1)
  assert.equal(v.cash, 50)
  assert.equal(v.cost, 20)
  assert.equal(v.shopping[0].purchase?.quantity, 5)
  const auction = quote([commodity(1, 2, 18)], 2, 10, 5)!
  assert.equal(auction.cost, 36)
  assert.equal(auction.quantity, 2)
})
test('executable depth traverses ascending prices and returns no partial batch', () => {
  assert.equal(quote(book.get(1)!, 5)?.cost, 130)
  assert.equal(quote(book.get(1)!, 11), null)
  const p = production(recipe, items, book, cfg({ capital: 170, reserve: 50 }), undefined)
  assert.equal(p.available, 5)
  assert.equal(p.affordable, 2)
  assert.equal(p.profitable, 4)
  assert.equal(p.recommended, 2)
  assert.equal(p.recommendedGross, 400) // Two crafts, two outputs per craft at 100 copper each.
  assert.deepEqual(
    p.points.map((x) => x.marginalCost),
    [40, 40, 100, 100, 240],
  )
  assert.deepEqual(
    p.points.map((x) => x.profit),
    [150, 300, 390, 480, 430],
  )
  assert.equal(production(recipe, items, book, cfg({ minProfit: 100 })).profitable, 2)
  assert.equal(production(recipe, items, book, cfg({ minRoi: 100 })).recommended, 2)
})
test('fractional vendor unit values retain whole-pack cash costs', () => {
  const arrow = catalogItems[3030]
  assert.equal(arrow.vendorBuy, 1.5)
  assert.equal(quote([], 1, arrow.vendorBuy, arrow.vendorPackSize)?.cost, 300)
  const single = { ...recipe, reagents: [{ itemId: 3030, quantity: 1 }] }
  assert.equal(scenario(single, catalogItems, new Map(), cfg(), 50).cost, 2)
  const plan = batch(single, catalogItems, new Map(), cfg({ inventory: { 3030: { ...emptyHolding, bags: 1 } } }), 1)
  assert.equal(plan.cash, 0)
  assert.equal(plan.cost, 2)
})
test('every Forever profession offers a banner and a fundable fixture craft', () => {
  assert.deepEqual(professions, ['Alchemy', 'Blacksmithing', 'Cooking', 'Enchanting', 'Engineering', 'First Aid',
    'Fishing', 'Herbalism', 'Leatherworking', 'Mining', 'Skinning', 'Tailoring'])
  const books = indexListings(createFixtureSnapshot().listings)
  for (const name of professions) {
    assert.ok(existsSync(new URL('../public' + professionBanner(name), import.meta.url)), name + ' banner')
    assert.ok(catalogRecipes.some(r => r.profession === name &&
      production(r, catalogItems, books, defaults, undefined).recommended > 0), name + ' fixture')
  }
  for (const name of ['Fishing', 'Herbalism', 'Skinning']) {
    assert.deepEqual(catalogRecipes.filter(r => r.profession === name).map(r => r.skill).sort((a,b) => a! - b!),
      [20, 140, 300])
  }
})
test('sensitivity holds the recommended craft count fixed across percentile prices', () => {
  const settings = cfg({ capital: 170, reserve: 50 })
  const curve = percentiles.map((p) => scenario(recipe, items, book, settings, p))
  const count = production(recipe, items, book, settings).recommended
  assert.equal(count, 2)
  assert.deepEqual(profitSensitivity(curve, count).map((v) => v.profit), [300, 300, 180, 180, -100])
  assert.deepEqual(profitSensitivity(curve, 1).map((v) => v.profit), curve.map((v) => v.profit))
  assert.equal(profitSensitivity(curve, count)[2].cost, 200)
  assert.equal(profitSensitivity(curve, 0)[0].profit, null)
  assert.equal(profitSensitivity([{ ...curve[0], profit: null }], count)[0].profit, null)
  assert.equal(profitSensitivity([{ ...curve[0], profit: Number.MAX_SAFE_INTEGER }], count)[0].profit, null)
})
test('whole stacks compare total spend and combine indivisible lots with loose units', () => {
  const rows = indexListings([stack(100, 100, 'big'), stack(3, 12, 'small'), commodity(1, 2, 8)]).get(1)!
  assert.deepEqual([quote(rows, 2)?.cost, quote(rows, 4)?.cost, quote(rows, 10)?.cost], [12, 20, 100])
  assert.equal(quote([stack(3, 10)], 1)?.cost, 10)
  assert.equal(batch(recipe, items, indexListings([stack(3, 10), outputs]), cfg(), 1).cost, 7)
})
test('mixed-book solver matches exhaustive choices including vendor bundles', () => {
  const list = [stack(4, 9, 'a'), stack(2, 6, 'b'), commodity(1, 3, 4), commodity(1, 2, 8)]
  const sorted = indexListings(list).get(1)!
  for (const pack of [1, 3, 5])
    for (const price of [2, 5, 9])
      for (let need = 1; need <= 13; need++) {
        let least = Infinity
        for (let a = 0; a <= 1; a++)
          for (let b = 0; b <= 1; b++)
            for (let c = 0; c <= 3; c++)
              for (let d = 0; d <= 2; d++) {
                const missing = Math.max(0, need - 4 * a - 2 * b - c - d)
                least = Math.min(
                  least,
                  9 * a + 6 * b + 4 * c + 8 * d + price * pack * Math.ceil(missing / pack),
                )
              }
        assert.equal(quote(sorted, need, price, pack)?.cost, least)
      }
})
test('bag, bank and alt opportunity values differ from cash and from liquidation', () => {
  const inv = { 1: { bags: 1, bank: 2, alts: 1, auctions: 200 } }
  const s = cfg({ inventory: inv, useBank: true, useAlts: true })
  const b = batch(recipe, items, book, s, 2)
  assert.equal(b.cash, 0)
  assert.equal(b.opportunity, 200)
  assert.equal(b.balanceGain, 380)
  assert.equal(b.profit, 180)
  assert.deepEqual([b.shopping[0].fromBags, b.shopping[0].fromBank, b.shopping[0].fromAlts], [1, 2, 1])
  assert.equal(batch(recipe, items, book, { ...s, useBank: false, useAlts: false }, 2).cash, 60)
  assert.equal(batch(recipe, items, book, { ...s, liquidation: true }, 2).opportunity, 76)
})
test('demand subtracts current stock and auctions; unknown demand leaves other constraints active', () => {
  const s = cfg({ useDemand: true, inventory: { 2: { bags: 1, bank: 0, alts: 0, auctions: 2 } } })
  assert.equal(production(recipe, items, book, s, 7).recommended, 2)
  assert.equal(production(recipe, items, book, s, 0).recommended, 0)
  assert.equal(production(recipe, items, book, s).recommended, 4)
  assert.equal(production(recipe, items, book, { ...s, slots: 0 }).recommended, 2)
  assert.equal(production(recipe, items, book, { ...s, minutes: 1 }).recommended, 3)
  assert.equal(
    production({ ...recipe, craftSeconds: undefined }, items, book, { ...s, minutes: 1 }).recommended,
    0,
  )
  assert.equal(
    production({ ...recipe, cooldownGroup: 'daily' }, items, book, cfg({ cooldowns: { daily: 0 } }))
      .recommended,
    0,
  )
})
test('portfolio allocates every auction, owned reagent, gold, cooldown and time at most once', () => {
  const second = { ...recipe, id: 11 },
    inv = { 1: { ...emptyHolding, bags: 2 } }
  const original = structuredClone(book)
  assert.deepEqual(
    allocate([recipe, second], items, book, cfg({ inventory: inv, minutes: 1 })).map((x) => x.count),
    [3],
  )
  const daily = [recipe, second].map((x) => ({ ...x, cooldownGroup: 'shared' }))
  assert.deepEqual(
    allocate(daily, items, book, cfg({ cooldowns: { shared: 1 } })).map((x) => x.count),
    [1],
  )
  const plans = allocate([recipe, second], items, book, cfg({ capital: 80 }))
  assert.equal(
    plans.reduce((v, p) => v + p.cash, 0),
    80,
  )
  assert.equal(
    plans.reduce((v, p) => v + p.count, 0),
    2,
  )
  assert.deepEqual(book, original)
})
test('fundable quantities use executable cash, reserve and the tighter of both output limits', () => {
  const smallBook = indexListings([outputs, stack(4, 100), commodity(1, 80, 200)])
  const settings = cfg({ capital: 150, reserve: 50, useDemand: true, demandCap: 20 })
  assert.ok(scenario(recipe, items, smallBook, settings, 50).profit! < 0)
  const run = (capital: number, estimate?: number) =>
    production(recipe, items, smallBook, { ...settings, capital }, estimate)
  assert.equal(run(149, 20).recommended, 0)
  assert.equal(run(149, 20).recommendedGross, null)
  assert.equal(run(150, 20).recommended, 2)
  assert.equal(run(150, 2).recommended, 1)
  assert.equal(run(150, 2).recommendedGross, 200)
  assert.equal(run(150, 0).recommended, 0)
  assert.equal(run(150).recommended, 2)
  const owned = { ...settings, capital: 0, liquidation: true, inventory: { 1: { ...emptyHolding, bags: 2 } } }
  const p = production(recipe, items, smallBook, owned, 2)
  assert.equal(p.recommended, 1)
  assert.equal(p.points[p.recommended - 1].cash, 0)
  assert.equal(production(recipe, items, smallBook, { ...settings, demandCap: 2 }, 20).recommended, 1)
})
test('shared budget holds the reserve and never spends projected sales or reuses estimated demand', () => {
  const cheapBook = indexListings([outputs, commodity(1, 200, 10), commodity(3, 10, 100)])
  const sameOutput = { ...recipe, id: 11 }
  const otherOutput = { ...recipe, id: 12, outputId: 3 }
  const s = cfg({ capital: 150, reserve: 50, demandCap: 20, useDemand: true })
  const result = allocate([recipe, sameOutput, otherOutput], items, cheapBook, s, { 2: 4 })
  assert.deepEqual(result.map((p) => [p.recipe.id, p.count, p.cash]), [[10, 2, 40], [12, 3, 60]])
})
test('allocated output cannot earn a sale and also feed a second craft', () => {
  const first = { ...recipe, outputQty: 1, reagents: [{ itemId: 1, quantity: 1 }] }
  const second = { ...first, id: 11, outputId: 3, reagents: [{ itemId: 2, quantity: 1 }] }
  const one = indexListings([commodity(1, 1, 1)])
  const result = allocate(
    [first, second],
    items,
    one,
    cfg({ saleMode: 'custom', customSales: { 2: 10, 3: 100 } }),
  )
  assert.deepEqual(
    result.map((x) => x.recipe.id),
    [10],
  )
})
test('catalog integrity, independent fixtures, known zero and portable configuration import', () => {
  const fixture = createFixtureSnapshot()
  const books = indexListings(fixture.listings)
  assert.equal(catalogRecipes.length, new Set(catalogRecipes.map((r) => r.id)).size)
  for (const r of catalogRecipes) {
    assert.ok(catalogItems[r.outputId])
    assert.ok(r.outputQty > 0)
    for (const m of r.reagents) assert.ok(catalogItems[m.itemId] && m.quantity > 0)
  }
  const measured = catalogRecipes.map((r) => scenario(r, catalogItems, books, cfg(), 50).profit)
  assert.ok(measured.some((x) => x !== null && x < 0))
  assert.ok(measured.some((x) => x !== null && x > 0))
  assert.ok(measured.includes(null))
  assert.equal(parseConfig({ inventory: { 1: { bags: 0 } }, capital: 0 }).capital, 0)
  assert.deepEqual(parseConfig({ inventory: { 1: { bags: 2 } } }).inventory[1], { ...emptyHolding, bags: 2 })
  for (const v of [
    { feeBps: 10000 },
    { capital: -1 },
    { maxBatch: 0 },
    { inventory: { 1: { bank: 1.5 } } },
    { saleMode: 'median' },
  ])
    assert.throws(() => parseConfig(v))
})

test('item tooltips preserve effects, equipment details and distinct teaching items', () => {
  assert.match(catalogItems[250349].description ?? '', /Strength by 10.*30 min/)
  assert.match(catalogItems[118].description ?? '', /70 to 90 health/)
  assert.match(catalogItems[2847].itemType ?? '', /Sword/)
  assert.match(catalogItems[2847].description ?? '', /Strength/)
  assert.equal(catalogItems[2847].requiredLevel, 4)
  assert.match(catalogItems[19694].description ?? '', /Bonus armor/)
  assert.ok(Object.values(catalogItems).every(item => !item.description?.includes('$')))
  assert.deepEqual(catalogRecipes.find(r => r.outputId === 250349)?.recipeItemIds, [250385])
})
