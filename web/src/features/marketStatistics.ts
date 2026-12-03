import { DAY, median, type Evidence } from '../engine/economy'
import { distributionIndex, type DistributionReading } from './distributionHistory'

const HOUR = 3600
export type PriceArchive = {
  hours: [number, number][]
  days: Evidence['days']
  readings?: DistributionReading[]
}

export type PricePair = { t: number; x: number; y: number; dailySummary?: boolean }

// Pearson's r for paired observations. Center first so small fluctuations in expensive items survive.
export function correlation(pairs: PricePair[]) {
  if (pairs.length < 3) return null
  const origin = pairs[0]
  const meanX = pairs.reduce((sum, p) => sum + (p.x - origin.x), 0) / pairs.length
  const meanY = pairs.reduce((sum, p) => sum + (p.y - origin.y), 0) / pairs.length
  let xx = 0, yy = 0, xy = 0
  for (const { x, y } of pairs) {
    const dx = (x - origin.x) - meanX, dy = (y - origin.y) - meanY
    xx += dx * dx
    yy += dy * dy
    xy += dx * dy
  }
  return xx > 0 && yy > 0 ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy))) : null
}

export function priceStatistics(archive: PriceArchive, now: number, days: number, hourly: boolean) {
  const step = hourly ? HOUR : DAY
  const window = hourly ? 24 : 7
  const end = Math.floor(now / step) * step
  const start = end - days * DAY
  const prices = new Map<number, number>()
  // The archive supplies one representative ask per UTC bucket, in chronological order.
  for (const [stamp, ask] of hourly ? archive.hours : archive.days) {
    if (Number.isFinite(ask) && ask > 0 && stamp < end)
      prices.set(Math.floor(stamp / step) * step, ask)
  }
  const lagPairs: PricePair[] = []
  const reversions: { t: number; from: number; mean: number; to: number; crossed: boolean }[] = []
  const points = []
  let priorMean: number | null = null
  for (let t = start; t < end; t += step) {
    const ask = prices.get(t) ?? null
    const sample: number[] = []
    if (ask !== null) {
      for (let i = 0; i < window; i++) {
        const price = prices.get(t - i * step)
        if (price !== undefined) sample.push(price)
      }
    }
    const center = sample.length >= 3 ? median(sample) : null
    const mad = center === null ? null : median(sample.map(price => Math.abs(price - center)))
    const baseline = prices.get(t - window * step)
    const momentum = ask !== null && baseline !== undefined ? ask / baseline - 1 : null
    const previous = prices.get(t - step)
    if (t > start && previous !== undefined && ask !== null) {
      lagPairs.push({ t, x: previous, y: ask })
      if (priorMean !== null && previous !== priorMean) {
        const crossed = previous > priorMean ? ask <= priorMean : ask >= priorMean
        reversions.push({ t, from: previous, mean: priorMean, to: ask, crossed })
      }
    }
    priorMean = sample.length >= 3 ? sample.reduce((sum, price) => sum + price, 0) / sample.length : null
    points.push({ t, ask, center, mad, count: sample.length, momentum })
  }
  return { points, lagPairs, reversions }
}

export function supplyPairs(archive: PriceArchive, start: number, end: number, hourly: boolean) {
  const readings = distributionIndex(archive.readings ?? [], true)
  const pairs: PricePair[] = []
  const byDay = new Map<number, PricePair[]>()
  for (const [t, ask] of archive.hours) {
    if (t < start || t >= end) continue
    const row = readings.get(t)
    if (row?.ask !== ask || row.listed == null || !Number.isFinite(row.listed) || row.listed < 0) continue
    const pair = { t, x: row.listed, y: ask }
    if (hourly) pairs.push(pair)
    else {
      const day = Math.floor(t / DAY) * DAY
      const group = byDay.get(day)
      if (group) group.push(pair)
      else byDay.set(day, [pair])
    }
  }
  for (const [t, group] of byDay)
    pairs.push({ t, x: median(group.map(p => p.x))!, y: median(group.map(p => p.y))! })
  if (!hourly) {
    const summaries = distributionIndex((archive.readings ?? []).filter(row =>
      row.kind === 'liveDay' || row.kind === 'hourDay' || row.kind === 'bulk'), false)
    for (const [t, ask, dailyLow] of archive.days) {
      const row = summaries.get(t)
      if (t >= start && t < end && !byDay.has(t) && dailyLow && row?.ask === ask &&
          row.listed != null && Number.isFinite(row.listed) && row.listed >= 0)
        pairs.push({ t, x: row.listed, y: ask, dailySummary: true })
    }
    pairs.sort((a, b) => a.t - b.t)
  }
  return pairs
}

export function weeklySeasonality(history: Evidence['days'], now: number, days: number | 'all') {
  const today = Math.floor(now / DAY) * DAY
  const start = days === 'all' ? -Infinity : today - days * DAY
  const groups = Array.from({ length: 7 }, () => [] as number[])
  for (const [t, ask] of history) {
    if (t < start || t >= today || !Number.isFinite(ask) || ask <= 0) continue
    const mondayFirst = (new Date(t * 1000).getUTCDay() + 6) % 7
    groups[mondayFirst].push(ask)
  }
  return groups.map(prices => ({ count: prices.length, price: prices.length >= 2 ? median(prices) : null }))
}
