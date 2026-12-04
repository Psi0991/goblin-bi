import test from 'node:test'
import assert from 'node:assert/strict'
import { historyDays, historyLine, itemPricePath } from '../src/features/historyChart'
import { captureMarket, day, hour, profitBridge, recipeHistory, saleRangePosition, weeklySaleRange, type Observation } from '../src/features/historyData'
import { defaults, indexListings, scenario, type Item, type Recipe } from '../src/engine/economics'
import { DEFAULT_MARKET, type MarketSnapshot } from '../src/providers/snapshot'
import { distributionIndex, historicalSplit, priceUnderCursor, type DistributionReading } from '../src/features/distributionHistory'

const r: Recipe = {
  id: 123,
  name: 'Potion',
  profession: 'Alchemy',
  outputId: 1,
  outputQty: 2,
  reagents: [{ itemId: 2, quantity: 3 }],
}
const items: Record<number, Item> = Object.fromEntries(
  [1, 2].map((id) => [id, { id, name: String(id), icon: '' }]),
)
const today = 20000 * day
test('full captures retain quantities at each price, the book time and the exact item or suffix', () => {
  const lot = (itemId: number, price: number, quantity: number, commodity: boolean, bonusId?: number) => ({
    itemId, unitPrice: price, quantity, commodity, buyout: price * quantity, auctionId: String(price), bonusId,
  })
  const iso = (t: number) => new Date(t * 1000).toISOString()
  const snap: MarketSnapshot = {
    version: 1, source: 'blizzard', ...DEFAULT_MARKET, asOf: iso(today + 90),
    listingTimes: { auctions: iso(today + 5), commodities: iso(today + 90) },
    listings: [
      lot(3355, 10, 4, false), lot(3355, 10, 2, true), lot(3355, 20, 3, true),
      lot(15369, 1200, 1, false, 12718), lot(15369, 1500, 1, false, 12719),
      lot(4255, 40, 1, false), { ...lot(4255, 2, 99, false), modifiedGear: true },
    ],
  }
  const captures = captureMarket(snap, true).distributions!
  const get = (id: number) => captures.find(row => row[0] === id)
  assert.equal(captures.length, 4)
  assert.deepEqual(get(3355), [3355, today + 90, 6, [10, 10, 10, 20, 20], [[10, 10, 6], [20, 20, 3]]])
  assert.deepEqual(get(-(15369 * 1_000_000 + 12718))?.slice(1), [today + 5, 1, Array(5).fill(1200), [[1200, 1200, 1]]])
  assert.deepEqual(get(4255)?.at(-1), [[40, 40, 1]])
  assert.equal(captureMarket(snap).distributions, undefined)
  assert.ok(!captureMarket({ ...snap, listingTimes: { auctions: iso(today + 5), commodities: null } }, true)
    .distributions!.some(row => row[0] === 3355))
})

test('hourly inspection matches the plotted observation and daily inspection uses the latest full snapshot', () => {
  const row = (kind: DistributionReading['kind'], bucket: number): DistributionReading => ({
    kind, bucket, observed: bucket, ask: 12, quantiles: [null, null, 14, null, null], listed: 13, at_ask: null, bands: null,
  })
  const first = row('capture', today + 100), last = row('capture', today + hour + 67)
  const partial = row('hour', today + 2 * hour), daily = row('bulk', today - day)
  const rows = [last, first, row('live', first.bucket), partial, daily]
  const hours = distributionIndex(rows, true), days = distributionIndex(rows, false)
  assert.equal(hours.get(first.bucket), first)
  assert.equal(hours.get(partial.bucket), partial)
  assert.equal(hours.has(daily.bucket), false)
  assert.equal(hours.has(today + hour), false)
  assert.equal(days.get(today), last)
  assert.equal(days.get(today - day), daily)
  assert.equal(days.has(today - 2 * day), false)
})

test('the history cursor snaps to observations and exposes empty periods between them', () => {
  const first = today + 5 * 60, last = today + 4 * hour + 55 * 60
  assert.equal(priceUnderCursor([first, last], today + 11 * 60, hour), first)
  assert.equal(priceUnderCursor([first, last], today + 2 * hour + 17 * 60, hour), today + 2 * hour)
  assert.equal(priceUnderCursor([first, last], today + 4 * hour + 60, hour), last)
  assert.equal(priceUnderCursor([today, today + 3 * day], today + 1.6 * day, day), today + 2 * day)
})

test('a daily bulk summary yields to measured listing counts from the same UTC day', () => {
  const bulk: DistributionReading = { kind: 'bulk', bucket: today, observed: today + 4 * day,
    ask: 50, listed: 2318, at_ask: null, quantiles: [null,null,97,null,null], bands: null }
  const hourRow: DistributionReading = { ...bulk, kind: 'hour', bucket: today + 21 * hour,
    observed: today + 21 * hour + 85, depth5: 41, listed: 541 }
  const local: DistributionReading = { ...bulk, kind: 'live', bucket: today + 15 * hour,
    observed: today + 15 * hour, at_ask: 2, listed: 2 }
  for (const rows of [[hourRow, bulk, local], [local, bulk, hourRow]]) {
    assert.equal(distributionIndex(rows, false).get(today), hourRow)
    assert.equal(distributionIndex(rows, true).get(local.bucket), local)
  }
  assert.deepEqual(historicalSplit(hourRow), {nearAsk: true, units: 41, above: 500})
  assert.deepEqual(historicalSplit(local), {nearAsk: false, units: 2, above: 0})
  assert.equal(historicalSplit({...hourRow, depth5: 542}), undefined)
  assert.equal(historicalSplit({...bulk, at_ask: 5}), undefined)
})

test('item price line reaches the current ask across adjacent days and within the latest hour', () => {
  const x = (time: number) => time - today
  const y = (price: number) => price
  assert.equal(itemPricePath([[today - day, 16]], [today, 39], day, x, y), 'M-86400 16 L0 39')
  assert.equal(itemPricePath([[today - hour, 14], [today, 16]], [today + 900, 39], hour, x, y),
    'M-3600 14 L0 16 L900 39')
  assert.equal(itemPricePath([[today - 2 * hour, 16]], [today, 39], hour, x, y), 'M-7200 16 M0 39')
  assert.equal(itemPricePath([[today - 2 * day, 16]], [today, 39], day, x, y), 'M-172800 16 M0 39')
  assert.equal(itemPricePath([[today - day, 16]], undefined, day, x, y), 'M-86400 16')
  assert.equal(itemPricePath([], [today, 39], day, x, y), 'M0 39')
})

const obs = (item: number, t: number, ask: number, kind: Observation['kind'] = 'hour'): Observation => ({
  item,
  bucket: t,
  observed: t + 100,
  kind,
  ask,
  p5: null,
  p25: null,
  p50: ask,
  p75: null,
  p95: null,
  listed: 10,
  at_ask: null,
  demand: null,
  hours: null,
})
test('hourly margins use matching hours, yield and fee; each completed UTC day gets one vote', () => {
  const rows: Observation[] = []
  const t = today - day * 2
  for (let i = 0; i < 5; i++) rows.push(obs(1, t + i * hour, 100), obs(2, t + i * hour, 10))
  rows.push(obs(1, today - day, 10), obs(2, today - day, 30), obs(1, today, 1000), obs(2, today + hour, 1))
  const history = recipeHistory(rows, r, items, defaults, 7, today + hour)
  assert.equal(history.observedDays, 2)
  assert.equal(history.profitableDays, 1)
  assert.equal(history.median, (160 - 71) / 2)
  assert.equal(history.points.at(-2)?.profit.value, null)
  assert.equal(history.points.at(-1)?.profit.value, null)
  assert.equal(history.points.length, 168)
  assert.equal(recipeHistory(rows, r, items, { ...defaults, percentile: 75 }, 7, today).median, null)
})
test('profitability persistence counts consecutive completed priced days after a profitable day', () => {
  // Break-even ends a run. Missing days and the unfinished current day cannot resolve a transition.
  const sales = [40, 50, 30, null, 80, 20, 50, 80]
  const rows = sales.flatMap((sale, i) => {
    const t = today - (7 - i) * day
    return sale === null ? [] : [obs(1, t, sale), obs(2, t, 20)]
  })
  const settings = { ...defaults, feeBps: 0 }
  for (const resolution of ['daily', 'hourly'] as const) {
    const history = recipeHistory(rows, r, items, settings, 7, today + hour, resolution)
    assert.deepEqual(history.persistence, { persisted: 1, eligible: 3 })
    assert.deepEqual(recipeHistory(rows, r, items, settings, 1, today, resolution).persistence, { persisted: 0, eligible: 0 })
  }
  const sparse = rows.filter(row => row.bucket === today - 7 * day || row.bucket === today - 3 * day)
  assert.deepEqual(recipeHistory(sparse, r, items, settings, 7, today).persistence, { persisted: 0, eligible: 0 })
})
test('local capture matches the live scenario and uses each book and demand publication time', () => {
  const iso = (t: number) => new Date(t * 1000).toISOString()
  const snap: MarketSnapshot = {
    version: 1,
    source: 'blizzard',
    ...DEFAULT_MARKET,
    asOf: iso(today + 9),
    listingTimes: { auctions: iso(today + 9), commodities: iso(today + 12) },
    listings: [
      { itemId: 1, auctionId: '1', unitPrice: 17, buyout: 50, quantity: 3, commodity: false },
      { itemId: 2, auctionId: '2', unitPrice: 5, buyout: 5, quantity: 1, commodity: true },
      { itemId: 2, auctionId: '3', unitPrice: 12, buyout: 48, quantity: 4, commodity: true },
    ],
    demand: { 1: 35 },
    demandHours: { 1: 21 },
    demandAsOf: iso(today - hour),
  }
  const captured = captureMarket(snap)
  assert.deepEqual(captured.rows[1], [2, today + 12, 5, 5, 12, 12, 12, 12, 5, 1])
  assert.deepEqual(captured.rates, [[1, 35, 21]])
  assert.equal(captured.rate_at, today - hour)
  const rows = captured.rows.map(([id, t, ask, p5, p25, p50, p75, p95, listed, at_ask]) => ({
    ...obs(id, today, ask, 'live'),
    observed: t,
    p5,
    p25,
    p50,
    p75,
    p95,
    listed,
    at_ask,
  }))
  const withVendor = { ...items, 2: { ...items[2], vendorBuy: 10 } }
  for (const saleMode of ['lowest', 'percentile', 'custom'] as const) {
    const settings = { ...defaults, saleMode, customSales: { 1: 90 } }
    const current = scenario(r, withVendor, indexListings(snap.listings), settings, 75)
    assert.equal(
      recipeHistory(rows, r, withVendor, { ...settings, percentile: 75 }, 1, today).points.at(-1)?.profit
        .value,
      current.profit,
    )
  }
})

test('waterfall uses the last fully matched hour yesterday even outside the plotted range; all steps reconcile', () => {
  const recipe = { ...r, reagents: [...r.reagents, { itemId: 3, quantity: 1 }] }
  const catalog = { ...items, 2: { ...items[2], vendorBuy: 3.5 }, 3: { ...items[2], id: 3, vendorBuy: 1.5 } }
  const before = today - day + 2 * hour
  const obsRows = [obs(1, before, 25), obs(2, before, 2), obs(3, before, 5), obs(1, before + hour, 250)]
  const book = indexListings([{ itemId: 1, auctionId: 'out', buyout: 40, unitPrice: 40, quantity: 1, commodity: true }])
  for (const saleMode of ['lowest', 'custom'] as const) {
    const settings = { ...defaults, saleMode, customSales: { 1: 1 } }
    const current = scenario(recipe, catalog, book, settings, 50)
    const history = recipeHistory(obsRows, recipe, catalog, settings, 1, today + 23 * hour)
    assert.equal(history.yesterday?.t, before)
    const b = profitBridge(history.yesterday!, current, settings.feeBps)!
    assert.equal(b.outputChange, saleMode === 'custom' ? 0 : 28)
    assert.equal(b.start + b.outputChange + b.materials.reduce((sum, m) => sum + m.change, 0), b.end)
    assert.deepEqual(b.materials.map(m => m.id), [2, 3])
  }
  assert.equal(recipeHistory(obsRows, recipe, catalog, defaults, 7, today + day).yesterday, undefined)
})
test('seven-day unit range uses completed output hours before the snapshot independently of chart range or material coverage', () => {
  const snapshot = today - hour, start = snapshot - 7 * day
  const rows = [obs(1, start - hour, 2), obs(1, start, 10), obs(1, start + hour, 60),
    { ...obs(1, start + hour, 19, 'live'), p75: 80 }, { ...obs(1, snapshot - hour, 20), p75: 70 },
    obs(1, snapshot, 300), obs(1, today, 250), obs(2, start, 3), obs(1, today - day, 2, 'bulk')]
  for (const resolution of ['hourly', 'daily'] as const) {
    for (const saleMode of ['lowest', 'percentile', 'custom'] as const) {
      const settings = { ...defaults, saleMode, salePercentile: 75 as const, customSales: { 1: 500 } }
      const result = recipeHistory(rows, r, items, settings, 1, today, resolution, snapshot)
      assert.deepEqual(result.saleRange, saleMode === 'percentile'
        ? { low: 70, high: 80, median: 75, mad: 5, hours: 2 } : { low: 10, high: 20, median: 19, mad: 1, hours: 3 })
    }
  }
  assert.deepEqual(recipeHistory([obs(1, start, 9)], r, items, defaults, 30, today, 'daily', snapshot).saleRange,
    { low: 9, high: 9, median: 9, mad: 0, hours: 1 })
  assert.equal(recipeHistory([], r, items, defaults, 7, today).saleRange, null)
})
test('weekly sale deviations keep the median centered and map each side to its observed extreme', () => {
  const prices = [90, 95, 100, 105, 110]
  const ordinary = weeklySaleRange(prices)!
  const spiked = weeklySaleRange([90, 95, 100, 105, 800])!
  assert.equal(spiked.median, ordinary.median)
  assert.equal(spiked.mad, ordinary.mad)
  assert.equal(spiked.mad, 5)
  assert.deepEqual([85, 90, 95, 100, 450, 800, 900].map(price => saleRangePosition(spiked, price)),
    [0, 0, 25, 50, 75, 100, 100])
  const flat = weeklySaleRange([100, 100, 100])!
  assert.equal(flat.mad, 0)
  assert.deepEqual([99, 100, 101].map(price => saleRangePosition(flat, price)), [0, 50, 100])
  const repeated = weeklySaleRange([100, 100, 100, 150])!
  assert.equal(repeated.mad, 0)
  assert.equal(saleRangePosition(repeated, 125), 75)
  assert.deepEqual(weeklySaleRange([100, 101]), { low: 100, high: 101, median: 100.5, mad: 0.5, hours: 2 })
})
test('daily backfill and matched hourly results keep their distinct meanings', () => {
  const t = today - 45 * day
  const rows = [
    obs(1, t, 80, 'bulk'),
    obs(2, t, 20, 'bulk'),
    obs(1, today, 12),
    obs(1, today, 10, 'live'),
    { ...obs(1, today, 0, 'rate'), demand: 0, hours: 21 },
  ]
  const data = recipeHistory(rows, r, items, defaults, 90, today)
  const past = data.points.find((p) => p.t === t)!
  assert.equal(past.sale.value, 160)
  assert.equal(past.profit.value, null)
  assert.equal(past.cost.value, null)
  assert.equal(data.observedDays, 0)
  const last = data.points.at(-1)!
  assert.equal(last.sale.value, 20)
  assert.equal(last.demand.value, 0)
  assert.equal(last.hours, 21)
})

test('changing resolution preserves the range statistics and keeps daily-only prices out of hourly gaps', () => {
  const t = today - day
  const rows = [obs(1, t, 100), obs(2, t, 10), obs(1, t + hour, 90), obs(2, t + hour, 20), obs(1, t - day, 7, 'bulk')]
  const hourly = recipeHistory(rows, r, items, defaults, 30, today, 'hourly')
  const daily = recipeHistory(rows, r, items, defaults, 30, today, 'daily')
  assert.equal(hourly.points.length, 720)
  assert.equal(daily.points.length, 30)
  assert.equal(hourly.median, daily.median)
  assert.equal(hourly.observedDays, daily.observedDays)
  assert.equal(hourly.points.find(p => p.t === t - day)?.sale.value, null)
  assert.equal(daily.points.find(p => p.t === t - day)?.sale.value, 14)
  assert.deepEqual(daily.points.find(p => p.t === t)?.inputs, [{ id: 2, quantity: 3, unit: 15, source: 'Auction House' }])
})

test('profit changes color at the interpolated break-even point and never connects missing observations', () => {
  const identity = (v: number) => v
  const { strokes, dots } = historyLine([2, -6, 2, 0, 0, -2, null, -5, null, 0], identity, identity, true)
  assert.deepEqual(strokes.map((s) => s.negative), [false, true, false, true])
  assert.match(strokes[0].d, /L0\.25 0\.00$/)
  assert.match(strokes[1].d, /^M0\.25 0\.00 L1\.00 -6\.00 L1\.75 0\.00$/)
  assert.match(strokes[2].d, /^M1\.75 0\.00 .*L4\.00 0\.00$/)
  assert.equal(strokes[3].d, 'M4.00 0.00 L5.00 -2.00')
  assert.deepEqual(dots, [{ cx: 7, cy: -5, negative: true }, { cx: 9, cy: 0, negative: false }])
  const afterGap = historyLine([-4, -2, null, -1, -3], identity, identity, true)
  assert.equal(afterGap.strokes.length, 2)
  assert.ok(afterGap.strokes.every((s) => s.negative))
})

test('day shading follows local midnight across daylight saving changes and UTC for daily summaries', () => {
  const previousZone = process.env.TZ
  try {
    process.env.TZ = 'America/Denver'
    for (const [start, end, hours] of [
      ['2026-03-07T19:00:00Z', '2026-03-09T18:00:00Z', [12, 23, 12]],
      ['2026-10-31T18:00:00Z', '2026-11-02T19:00:00Z', [12, 25, 12]],
    ] as const) {
      const bands = historyDays(Date.parse(start) / 1000, Date.parse(end) / 1000, false)
      assert.deepEqual(bands.map((b) => (b.end - b.start) / hour), hours)
      assert.equal(bands[0].alternate, !bands[1].alternate)
      assert.equal(bands[0].alternate, bands[2].alternate)
    }
    const start = Date.UTC(2026, 9, 31) / 1000
    const days = historyDays(start, start + 3 * day, true)
    assert.deepEqual(days.map((b) => (b.start - start) / day), [0, 1, 2])
    assert.deepEqual(days.map((b) => (b.end - b.start) / hour), [24, 24, 24])
    assert.equal(historyDays(start + day, start + 3 * day, true)[0].alternate, days[1].alternate)
  } finally {
    if (previousZone === undefined) delete process.env.TZ
    else process.env.TZ = previousZone
  }
})
