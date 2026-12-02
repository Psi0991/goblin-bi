import { isPositiveInteger, isRecord, type MarketSelection } from './snapshot'

type Trade = { stamp: number; price: number; units: number; confirmed: number | null }
export type TradeSample = { trades: Trade[]; start: number | null; end: number; capped: boolean }

export function parseTrades(doc: unknown, house: string, id: number): TradeSample {
  if (!isRecord(doc) || !isRecord(doc.house) || doc.house.key !== house || !isRecord(doc.item) ||
      doc.item.id !== id || !Array.isArray(doc.trades) || !isRecord(doc.series) || !Array.isArray(doc.series.t))
    throw Error('The provider returned incomplete or mismatched trade evidence.')
  const stamps = doc.series.t.filter(isPositiveInteger)
  const end = doc.house.snapshot
  if (!isPositiveInteger(end)) throw Error('The provider omitted the auction publication time.')
  const trades = doc.trades.map((row): Trade => {
    if (!Array.isArray(row) || row.length !== 4 || !isPositiveInteger(row[0]) || row[0] > end ||
        !isPositiveInteger(row[1]) || !isPositiveInteger(row[2]) ||
        !(row[3] === null || (Number.isSafeInteger(row[3]) && row[3] >= 0 && row[3] <= row[2])))
      throw Error('The provider returned an invalid trade record.')
    return { stamp: row[0], price: row[1], units: row[2], confirmed: row[3] }
  })
  const capped = trades.length >= 200
  const start = capped ? Math.min(...trades.map(t => t.stamp)) :
    stamps.length || trades.length ? Math.min(...stamps, ...trades.map(t => t.stamp)) : null
  return { trades, start, end, capped }
}

export function nearTarget(sample: TradeSample, target: number) {
  const matches = sample.trades.filter(t => Math.abs(t.price - target) <= target * 0.1)
  const levels = new Map<number, number>()
  for (const trade of matches) levels.set(trade.price, (levels.get(trade.price) ?? 0) + trade.units)
  const units = matches.reduce((sum, t) => sum + t.units, 0)
  const confirmed = matches.reduce((sum, t) => sum + (t.confirmed ?? 0), 0)
  const unclassified = matches.reduce((sum, t) => sum + (t.confirmed === null ? t.units : 0), 0)
  return { units, confirmed, unclassified, levels: [...levels].sort((a, b) => a[0] - b[0]) }
}

export function recentTradePrice(sample: TradeSample, now: number) {
  const trades = sample.trades.filter(t => t.stamp >= now - 7 * 86400000 && t.stamp <= now)
    .sort((a, b) => a.price - b.price)
  const units = trades.reduce((sum, t) => sum + t.units, 0)
  let cumulative = 0
  for (const trade of trades) {
    cumulative += trade.units
    if (cumulative >= units / 2) return { price: trade.price, units }
  }
  return null
}

const cache = new Map<string, { expires: number; value: Promise<TradeSample> }>()
export function loadTrades(house: MarketSelection, id: number) {
  if (!['us','eu'].includes(house.region) || !isPositiveInteger(id))
    throw Error('Trade records require a US or EU base item.')
  const key = house.region + '-2-' + house.auctionHouseId
  const url = 'https://auctionhouse.tk.gg/api/m/' + key + '/item/' + id + '?hours=720'
  const prior = cache.get(url)
  if (prior && prior.expires > Date.now()) return prior.value
  const value = fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20000) })
    .then(async r => {
      if (!r.ok) throw Error(r.status === 404 ? 'No item history is available.' : 'Trade provider returned HTTP ' + r.status + '.')
      return parseTrades(await r.json(), key, id)
    }).catch(error => { cache.delete(url); throw error })
  if (cache.size >= 100) cache.delete(cache.keys().next().value!)
  cache.set(url, { expires: Date.now() + 3600000, value })
  return value
}
