import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeListings } from '../../api/blizzard'
import { hourlySales } from '../src/providers/economySales'
import { defaults, indexListings, type Listing } from '../src/engine/economics'
import { economyId } from '../src/data/economyCatalog'
import {
  buyTrade,
  DAY,
  defaultRules,
  economyBook,
  ingredientMarketItem,
  listingPricePercentiles,
  resetAt,
  unknown,
  type Evidence,
} from '../src/engine/economy'
import { scanItem } from '../src/features/economyScan'
import { readPlan, reservedGold } from '../src/features/economyPlan'
import { priceDistribution } from '../src/features/priceDistribution'
import { DEFAULT_MARKET, validateSnapshot, type MarketSnapshot } from '../src/providers/snapshot'

const t = 20000 * DAY
test('whole-house hourly sales align asks and inferred units and keep missing comparisons unknown', () => {
  const now = (t + 25 * 3600 + 100) * 1000
  const key = 'us-2-114'
  const doc = {
    house: { key },
    t: now,
    items: [
      {
        id: 765,
        s: [...Array(20).fill(null), 40, 50, null, 60],
        v: [...Array(20).fill(null), 3, 0, 5, null],
      },
    ],
  }
  assert.deepEqual(hourlySales(doc, key, now)?.rows, [
    [765, t + 22 * 3600, 40, 3],
    [765, t + 23 * 3600, 50, 0],
  ])
  assert.equal(hourlySales(doc, 'us-2-111', now), null)
  assert.equal(hourlySales(doc, key, now + 7200001), null)
})
const lot = (price: number, quantity: number, id: string, commodity = true): Listing => ({
  itemId: 2449,
  auctionId: id,
  unitPrice: price,
  buyout: price * quantity,
  quantity,
  commodity,
})
const item = economyBook(indexListings([lot(50, 12, '1'), lot(110, 90, '2')]))[0]
test('each listing percentile counts all units through its price, including tied lots and whole stacks', () => {
  const book = indexListings([
    lot(300, 1, 'high'), lot(100, 2, 'a'), lot(100, 3, 'b', false), lot(200, 14, 'middle'),
  ])
  const market = ingredientMarketItem(book, 2449, 'Earthroot')!
  const ranks = listingPricePercentiles(market)
  assert.deepEqual(market.lots.map(row => ranks.get(row.unitPrice)), [0.25, 0.25, 0.95, 1])
  const single = economyBook(indexListings([lot(7, 12, 'only')]))[0]
  assert.equal(listingPricePercentiles(single).get(7), 1)
})
test('price distribution bars count tied commodity and whole-stack units, with unit-weighted percentiles', () => {
  const market = economyBook(indexListings([lot(70, 1, 'a'), lot(70, 5, 'b', false), lot(80, 2, 'c')]))[0]
  const { bands, quantiles } = priceDistribution(market)
  assert.deepEqual(bands, [{ low: 70, high: 70, units: 6 }, { low: 80, high: 80, units: 2 }])
  assert.deepEqual(quantiles.map(q => q.price), [70, 70, 70, 70, 80])
  const single = economyBook(indexListings([lot(100, 4, 'only')]))[0]
  assert.deepEqual(priceDistribution(single).bands, [{ low: 100, high: 100, units: 4 }])
})
test('price bands keep both distant tails and partition the whole book even when P5 and P95 coincide', () => {
  const lots = Array.from({ length: 15 }, (_, i) => lot(90 + i, i === 10 ? 1000 : 1, String(i)))
  lots.push(lot(1, 2, 'low'), lot(999999, 3, 'high'))
  const market = economyBook(indexListings(lots))[0]
  const { bands, quantiles } = priceDistribution(market)
  assert.deepEqual(quantiles.map(q => q.price), [100, 100, 100, 100, 100])
  assert.deepEqual(bands, [
    { low: 1, high: 99, units: 12 },
    { low: 100, high: 100, units: 1000 },
    { low: 101, high: 999999, units: 7 },
  ])
  const wide = economyBook(indexListings(Array.from({ length: 25 }, (_, i) => lot(10 + i * 5, 2, String(i)))))[0]
  const grouped = priceDistribution(wide).bands
  assert.ok(grouped.length <= 8)
  for (const band of grouped) {
    assert.equal(band.units, wide.lots.filter(l => l.unitPrice >= band.low && l.unitPrice <= band.high)
      .reduce((sum, l) => sum + l.quantity, 0))
  }
  assert.equal(grouped.reduce((sum, band) => sum + band.units, 0), wide.total)
})
test('exact reagent lookup includes uncatalogued listings and keeps unlisted items and suffixes separate', () => {
  const base = { ...lot(50, 2, 'plain', false), itemId: 4255 }
  const book = indexListings([base, { ...base, auctionId: 'modified', modifiedGear: true }, { ...base, auctionId: 'suffix', bonusId: 12718 }])
  assert.equal(economyBook(book).length, 0)
  const exact = ingredientMarketItem(book, 4255, 'Green Leather Armor')
  assert.equal(exact?.ask, 50)
  assert.equal(exact?.total, 2)
  assert.equal(ingredientMarketItem(book, 3371, 'Empty Vial'), undefined)
})
const e: Evidence = {
  ...unknown,
  days: Array.from({ length: 7 }, (_, i) => [t - (7 - i) * DAY, 100, false]),
  sales: [[100, 10, 20]],
  arrivals: [[1, 50, 4]],
}
const coverage: [number, number, number, number][] = [
  [0, 0, 0, 0],
  [4, 3600, 900, t],
]
const snapshot: MarketSnapshot = {
  version: 1,
  ...DEFAULT_MARKET,
  source: 'blizzard',
  asOf: new Date(t * 1000).toISOString(),
  listings: item.lots,
  demand: { 2449: 100 },
  demandHours: { 2449: 24 },
  demandSource: 'Test observation',
  demandAsOf: new Date(t * 1000).toISOString(),
}
test('identified uncommon suffixes retain distinct books through normalization and snapshot import', () => {
  const raw = [12718, 12719, 99999].map((bonus, i) => ({
    id: i + 1,
    item: { id: 15369, bonus_lists: [bonus] },
    buyout: 400 + i,
    quantity: 1,
  }))
  const rows = normalizeListings(
    {
      id: 114,
      auctions: [
        ...raw,
        { id: 4, item: { id: 15369 }, buyout: 1, quantity: 1 },
        {
          id: 5,
          item: { id: 15369, bonus_lists: [12718], modifiers: [{ type: 1, value: 1 }] },
          buyout: 2,
          quantity: 1,
        },
      ],
    },
    false,
    114,
  )
  const books = economyBook(indexListings(validateSnapshot({ ...snapshot, listings: rows }).listings))
  assert.equal(books.length, 2)
  assert.ok(books.every((i) => i.quality === 'Uncommon' && i.id < 0 && i.total === 1))
  assert.equal(new Set(books.map((b) => b.name)).size, 2)
  assert.equal(economyId({ ...rows[0], itemId: 873, bonusId: undefined }), 873)
  const row = scanItem(
    books[0],
    { items: { 15369: e }, coverage },
    { ...snapshot, demand: { 15369: 500 } },
    defaults,
    defaultRules,
    [],
    'Buy',
    t,
    0,
  )
  assert.equal(row.volume, null)
  assert.equal(row.ref.price, null)
})
test('trade sizing respects marginal resale, whole lots, available wallet, stock and shared commitments', () => {
  assert.equal(buyTrade(item, 100, 600, 30, 500, 10)?.profit, 540)
  const partial = buyTrade(item, 100, 500, 30, 500, 10)!
  assert.equal(partial.target, 50)
  assert.ok(partial.profit <= 0)
  const stacks = economyBook(indexListings([lot(50, 12, '1', false), lot(110, 90, '2', false)]))[0]
  assert.equal(buyTrade(stacks, 100, 599, 30, 500, 10), null)
  const plan = readPlan(
    JSON.stringify([
      { id: 765, side: 'Buy', asOf: snapshot.asOf, qty: 1, cost: 50, reserve: 100, target: 100 },
    ]),
  )
  assert.equal(reservedGold(plan), 150)
  const scan = scanItem(
    item,
    { items: { 2449: e }, coverage },
    snapshot,
    { ...defaults, capital: 750, inventory: { 2449: { bags: 7, bank: 0, alts: 0, auctions: 1 } } },
    defaultRules,
    plan,
    'Buy',
    t,
    2,
  )
  assert.equal(scan.cash, 600)
  assert.equal(scan.allowance, 20)
  assert.equal(scan.buy?.qty, 12)
  assert.ok(scan.reasons.includes('Your own auctions may be in the book'))
})
test('reset estimates finance future undercuts, model the exit and expose a stressed wallet deadline', () => {
  const r = resetAt(item, 100, e, coverage, 2000, 0, 500, t)
  assert.equal(r.normal.exit, 2)
  assert.equal(r.normal.reserve, 792)
  assert.equal(r.normal.peak, 1392)
  assert.equal(r.normal.profit, 900)
  assert.equal(r.normal.perHour, 450)
  assert.equal(r.stress.exit, null)
  assert.equal(r.stress.runway, 1400 / (8 * 99))
  assert.deepEqual(r.reasons, [])
  const noFlow = resetAt(item, 100, e, [], 2000, 0, 500, t)
  assert.equal(noFlow.normal.exit, null)
  assert.equal(noFlow.normal.reserve, null)
  assert.ok(noFlow.reasons.includes('Limited replenishment history'))
  assert.equal(resetAt(item, 160, e, coverage, 2000, 0, 500, t).sales.rate, null)
})
