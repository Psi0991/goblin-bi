import assert from 'node:assert/strict'
import test from 'node:test'
import { DAY } from '../src/engine/economy'
import type { DistributionReading } from '../src/features/distributionHistory'
import { correlation, priceStatistics, supplyPairs, weeklySeasonality, type PriceArchive } from '../src/features/marketStatistics'

const today = Date.UTC(2026, 11, 7) / 1000 // Monday
const hour = 3600
function daily(prices: (number | null)[]): PriceArchive {
  return { hours: [], days: prices.flatMap((ask, i) =>
    ask === null ? [] : [[today - (prices.length - i) * DAY, ask, false]]) }
}

test('the rolling median, unscaled MAD and momentum use calendar windows before the visible range', () => {
  const archive = daily([10, 10, 11, 12, null, 13, 14, 90])
  archive.days.push([today, 1000, false])
  const point = priceStatistics(archive, today + hour, 1, false).points[0]
  assert.deepEqual(point, { t: today - DAY, ask: 90, center: 12.5, mad: 1.5, count: 6, momentum: 8 })
  const { points } = priceStatistics(daily([1, null, 2, null, null, null, null, null, null]), today, 7, false)
  assert.equal(points[0].center, null)
  assert.equal(points.at(-1)?.momentum, null)
})

test('hourly momentum compares exactly 24 buckets back and excludes the unfinished hour', () => {
  const archive: PriceArchive = { days: [], hours: [[today - 25 * hour + 30, 80],
    [today - 3 * hour + 900, 100], [today - 2 * hour, 100], [today - hour + 15, 100], [today + 20, 999]] }
  const { points } = priceStatistics(archive, today + 100, 1, true)
  assert.equal(points.length, 24)
  assert.deepEqual(points.at(-1), { t: today - hour, ask: 100, center: 100, mad: 0, count: 3, momentum: .25 })
  assert.equal(points.at(-2)?.momentum, null)
})

test('reversion uses the previous mean, counts reaching it, and excludes gaps and starts at the mean', () => {
  const { reversions, lagPairs } = priceStatistics(daily([10, 10, 16, 12, 12, null, 20, 18, 9]), today, 7, false)
  assert.deepEqual(reversions.map(e => [e.from, e.to, e.crossed]), [[16, 12, true], [20, 18, false], [18, 9, true]])
  assert.equal(reversions[0].mean, 12)
  assert.deepEqual(lagPairs.map(({ x, y }) => [x, y]), [[16, 12], [12, 12], [20, 18], [18, 9]])
  assert.deepEqual(priceStatistics(daily([10, 10, 10, 10]), today, 7, false).reversions, [])
})

test('lag-one Pearson r handles inverse, constant, short and uncorrelated series', () => {
  const stats = (asks: number[]) => priceStatistics(daily(asks), today, 7, false).lagPairs
  assert.equal(correlation(stats([1, 2, 1, 2, 1])), -1)
  assert.equal(correlation(stats([1, 2, 3, 4, 5])), 1)
  assert.equal(correlation(stats([7, 7, 7, 7])), null)
  assert.equal(correlation(stats([4, 5, 3])), null)
  assert.equal(correlation([{ t: 1, x: 1, y: 2 }, { t: 2, x: 2, y: 1 }, { t: 3, x: 3, y: 2 }]), 0)
})

test('weekly seasonality weights each completed UTC day once and requires a repeat weekday', () => {
  const archive = daily([30, null, null, null, null, null, null, 10, 60, null, null, null, null, 70])
  archive.days.push([today, 999, false], [today - 21 * DAY, 80, false])
  const groups = weeklySeasonality(archive.days, today + 14 * hour, 14)
  assert.deepEqual(groups[0], { count: 2, price: 20 })
  assert.deepEqual(groups[1], { count: 1, price: null })
  assert.deepEqual(groups[2], { count: 0, price: null })
  assert.deepEqual(groups[6], { count: 1, price: null })
})

test('seasonality windows include their first day, and all history includes years of sparse observations', () => {
  const daysAgo = [0, 7, 14, 35, 91, 182, 364, 371, 735]
  const history: PriceArchive['days'] = daysAgo.map(d => [today - d * DAY, d + 1, false])
  for (const [range, count, price] of [[30, 2, 11.5], [90, 3, 15], [180, 4, 25.5],
      [365, 6, 64], ['all', 8, 137.5]] as const)
    assert.deepEqual(weeklySeasonality(history, today + hour, range)[0], { count, price })
  for (const range of [30, 90, 180, 365]) {
    const boundary: PriceArchive['days'] = [[today - range * DAY, 20, true], [today - (range + 1) * DAY, 40, true]]
    assert.equal(weeklySeasonality(boundary, today + hour, range).reduce((n, g) => n + g.count, 0), 1)
  }
})

test('supply pairs match price and quantity from one record and count each day once', () => {
  const d = today - 2 * DAY
  const reading = (bucket: number, ask: number, listed: number | null, kind: DistributionReading['kind']): DistributionReading =>
    ({ bucket, observed: bucket, ask, listed, kind, quantiles: [], at_ask: null, bands: null })
  const archive: PriceArchive = {
    hours: [[d + 35, 10], [d + hour, 20], [d + 2 * hour, 30], [d + 3 * hour, 50], [today, 999]],
    days: [[d, 20, false], [d + DAY, 16, true]],
    readings: [reading(d + 35, 10, 6, 'capture'), reading(d + 35, 10, 99, 'hour'),
      reading(d + hour, 20, 2, 'hour'), reading(d + 2 * hour, 31, 12, 'hour'),
      reading(d + 3 * hour, 50, null, 'live'), reading(d, 12, 3, 'bulk'),
      reading(d + DAY, 16, 8, 'bulk'), reading(today, 999, 10, 'capture')],
  }
  assert.deepEqual(supplyPairs(archive, d, today, true), [{ t: d + 35, x: 6, y: 10 }, { t: d + hour, x: 2, y: 20 }])
  assert.deepEqual(supplyPairs(archive, d, today, false), [{ t: d, x: 4, y: 15 },
    { t: d + DAY, x: 8, y: 16, dailySummary: true }])
  assert.deepEqual(supplyPairs({ ...archive, readings: undefined }, d, today, false), [])
})
