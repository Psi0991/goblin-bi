import { isPositiveInteger, isRecord } from '../web/src/providers/snapshot'
import type { MarketSelection, MarketSnapshot } from '../web/src/providers/snapshot'

type Demand = Pick<MarketSnapshot, 'demand' | 'demandAsOf' | 'demandSource'>
const HOUR = 3_600_000
export function readDemand(data: unknown, key: string, now: number): Demand {
  if (
    !isRecord(data) ||
    !isRecord(data.house) ||
    data.house.key !== key ||
    !isPositiveInteger(data.t) ||
    now - data.t > 2 * HOUR ||
    data.t - now > 300_000 ||
    !Array.isArray(data.f) ||
    !Array.isArray(data.items)
  )
    return {}
  const volume = data.f.indexOf('vol24'),
    hours = data.f.indexOf('flowHours')
  if (volume < 0 || hours < 0) return {}
  const demand: Record<number, number> = {}
  for (const row of data.items) {
    if (!isRecord(row) || !isPositiveInteger(row.id) || !Array.isArray(row.o) || row.o[hours] !== 24) continue
    const sold: unknown = row.o[volume]
    if (typeof sold === 'number' && Number.isSafeInteger(sold) && sold >= 0) demand[row.id] = sold
  }
  return {
    demand,
    demandAsOf: new Date(data.t).toISOString(),
    demandSource: 'Auction House (auctionhouse.tk.gg), inferred units over 24 hours',
  }
}

export function createDemandReader(request: typeof fetch = fetch) {
  return cachedDemand(async (key) => {
    const response = await request('https://auctionhouse.tk.gg/api/m/' + key, {
      signal: AbortSignal.timeout(6000),
      redirect: 'error',
    })
    return response.ok ? response.json() : null
  })
}

export function cachedDemand(overview: (key: string) => Promise<unknown>) {
  const cache = new Map<string, { expires: number; value: Promise<Demand> }>()
  return (selection: MarketSelection): Promise<Demand> => {
    if (selection.region !== 'us' && selection.region !== 'eu') return Promise.resolve({})
    // This provider indexes every house under API ruleset 2. House ID determines the player's market.
    const key = selection.region + '-2-' + selection.auctionHouseId
    const previous = cache.get(key)
    if (previous && previous.expires > Date.now()) return previous.value
    const value = (async (): Promise<Demand> => {
      try {
        return readDemand(await overview(key), key, Date.now())
      } catch {
        return {}
      }
    })()
    cache.set(key, { expires: Date.now() + HOUR, value })
    return value
  }
}
