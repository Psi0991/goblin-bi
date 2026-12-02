import test from 'node:test'
import assert from 'node:assert/strict'
import { historyDays, historyLine } from '../src/features/historyChart'
import { captureMarket, day, hour, recipeHistory, type Observation } from '../src/features/historyData'
import { defaults, indexListings, scenario, type Item, type Recipe } from '../src/engine/economics'
import { DEFAULT_MARKET, type MarketSnapshot } from '../src/providers/snapshot'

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
