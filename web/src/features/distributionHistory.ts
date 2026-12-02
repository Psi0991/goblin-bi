import { DAY } from '../engine/economy'

export type DistributionReading = {
  bucket: number; observed: number; ask: number
  kind: 'capture' | 'live' | 'hour' | 'bulk' | 'liveDay' | 'hourDay'
  quantiles: (number | null)[]; listed: number | null; at_ask: number | null
  depth5?: number | null
  bands: [number, number, number][] | null
}
export type InspectedPrice = {
  t: number; hourly: boolean; price?: number; reading?: DistributionReading
}
// Both counts in a split come from one snapshot. Daily averages cannot be split this way.
export function historicalSplit(row: DistributionReading) {
  if (row.listed == null || row.listed <= 0) return
  if (row.kind === 'hour' && row.depth5 != null && row.depth5 > 0 && row.depth5 <= row.listed)
    return { nearAsk: true, units: row.depth5, above: row.listed - row.depth5 }
  if (row.kind === 'live' && row.at_ask != null && row.at_ask > 0 && row.at_ask <= row.listed)
    return { nearAsk: false, units: row.at_ask, above: row.listed - row.at_ask }
}

const sourcePriority = { capture: 7, live: 5, liveDay: 4, bulk: 3, hourDay: 2, hour: 1 }
function priority(row: DistributionReading, hourly: boolean) {
  return !hourly && historicalSplit(row) ? 6 : sourcePriority[row.kind]
}

export function distributionIndex(readings: DistributionReading[], hourly: boolean) {
  const result = new Map<number, DistributionReading>()
  for (const row of readings) {
    if (hourly && row.kind !== 'capture' && row.kind !== 'live' && row.kind !== 'hour') continue
    const key = hourly ? row.bucket : Math.floor(row.bucket / DAY) * DAY
    const old = result.get(key)
    const rank = priority(row, hourly), previous = old ? priority(old, hourly) : 0
    if (!old || rank > previous || (rank === previous && row.observed > old.observed))
      result.set(key, row)
  }
  return result
}

// Snap near a plotted point, but leave a genuinely missing hour/day inspectable as a gap.
export function priceUnderCursor(times: number[], t: number, step: number) {
  let low = 0, high = times.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (times[mid] < t) low = mid + 1
    else high = mid
  }
  const before = times[low - 1], after = times[low]
  const nearest = after === undefined || (before !== undefined && t - before < after - t) ? before : after
  if (nearest !== undefined && Math.abs(nearest - t) <= step / 2) return nearest
  if (step === DAY) return Math.round(t / step) * step
  const bucket = Math.floor(t / step)
  for (const time of [before, after]) {
    if (time !== undefined && Math.floor(time / step) === bucket) return time
  }
  return bucket * step
}
