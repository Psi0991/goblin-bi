import { isPositiveInteger, isRecord } from '../web/src/providers/snapshot'
import type { MarketSelection, MarketSnapshot } from '../web/src/providers/snapshot'

type Demand = Pick<MarketSnapshot, 'demand' | 'demandHours' | 'demandAsOf' | 'demandSource'>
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
  const demandHours: Record<number, number> = {}
  for (const row of data.items) {
    if (!isRecord(row) || !isPositiveInteger(row.id) || !Array.isArray(row.o)) continue
    const covered: unknown = row.o[hours]
    const sold: unknown = row.o[volume]
    if (!isPositiveInteger(covered) || covered > 24 || typeof sold !== 'number' || !Number.isSafeInteger(sold) || sold < 0) continue
    const daily = covered === 24 ? sold : Math.round(sold * 24 / covered)
    if (!Number.isSafeInteger(daily)) continue
    demand[row.id] = daily
    demandHours[row.id] = covered
  }
  return {
    demand,
    demandHours,
    demandAsOf: new Date(data.t).toISOString(),
    demandSource: 'Auction House (auctionhouse.tk.gg), inferred sales per measured hour scaled to 24 hours',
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
