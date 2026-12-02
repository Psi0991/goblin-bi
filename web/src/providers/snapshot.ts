export interface MarketSelection {
  region: string
  rulesetId: number
  auctionHouseId: number
}

export interface MarketListing {
  itemId: number
  auctionId: string
  quantity: number
  unitPrice: number
  buyout: number
  commodity: boolean
  modifiedGear?: boolean
  bonusId?: number
}

export interface MarketSnapshot extends MarketSelection {
  version: 1
  source: 'fixture' | 'blizzard' | 'import'
  asOf: string | null
  listingTimes?: { auctions: string | null; commodities: string | null }
  listings: MarketListing[]
  demand?: Record<string, number>
  demandHours?: Record<string, number>
  demandSource?: string
  demandAsOf?: string
}

export interface MarketProvider {
  load(selection: MarketSelection, signal?: AbortSignal): Promise<MarketSnapshot>
}

export const REGIONS = ['us', 'eu', 'kr', 'tw'] as const
export const DEFAULT_MARKET: MarketSelection = { region: 'us', rulesetId: 2, auctionHouseId: 111 }
export const KNOWN_RULESETS = [
  { id: 2, name: 'Normal' },
  { id: 1, name: 'PvP' },
  { id: 3, name: 'Roleplay' },
  { id: 15, name: 'Roleplay PvP' },
]
const housesByRuleset: Record<number, number[]> = {
  1: [110, 113, 116],
  2: [111, 114, 117],
  3: [119, 120, 121],
  4: [112, 115, 118],
  15: [123, 124, 125],
}
const NEUTRAL = new Set([116, 117, 118, 121, 125])
export function defaultFeeBps(houseId: number): number {
  return NEUTRAL.has(houseId) ? 1500 : 500
}
export function knownHouses(rulesetId: number) {
  return (housesByRuleset[rulesetId] ?? []).map((id, i) => ({
    id,
    name: ['Alliance', 'Horde', 'Blackwater'][i],
  }))
}
export function knownRulesets(region: string) {
  return region === 'us' || region === 'eu' ? KNOWN_RULESETS : KNOWN_RULESETS.filter((rule) => rule.id <= 2)
}
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}
export function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
export function isRegion(value: unknown): value is (typeof REGIONS)[number] {
  return REGIONS.some((region) => region === value)
}

function timestamp(value: unknown): string | null {
  if (value === null) return null
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d\d:\d\d)$/i.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    throw new Error('Snapshot timestamps must include a date, time and time zone.')
  return new Date(value).toISOString()
}

export function validateSnapshot(input: unknown): MarketSnapshot {
  if (
    !isRecord(input) ||
    input.version !== 1 ||
    !isRegion(input.region) ||
    !isPositiveInteger(input.rulesetId) ||
    !isPositiveInteger(input.auctionHouseId) ||
    !Array.isArray(input.listings) ||
    input.listings.length > 2_000_000
  ) {
    throw new Error('Expected a version 1 market snapshot with a region, ruleset, house and listings.')
  }
  const source = input.source
  if (source !== 'fixture' && source !== 'import' && source !== 'blizzard')
    throw new Error('Unknown snapshot source.')
  const seen = new Set<string>()
  const listings = input.listings.map((row: unknown, index): MarketListing => {
    if (
      !isRecord(row) ||
      !isPositiveInteger(row.itemId) ||
      !isPositiveInteger(row.quantity) ||
      !isPositiveInteger(row.unitPrice) ||
      !isPositiveInteger(row.buyout) ||
      typeof row.commodity !== 'boolean' ||
      typeof row.auctionId !== 'string' ||
      row.auctionId.length > 120 ||
      !row.auctionId.trim()
    ) {
      throw new Error('Listing ' + (index + 1) + ' has invalid quantities, prices or identifiers.')
    }
    if (
      row.commodity
        ? row.unitPrice * row.quantity !== row.buyout
        : Math.ceil(row.buyout / row.quantity) !== row.unitPrice
    ) {
      throw new Error('Listing ' + (index + 1) + ' has inconsistent unit price and total buyout.')
    }
    const key = (row.commodity ? 'c:' : 'a:') + row.auctionId
    if (seen.has(key)) throw new Error('Duplicate auction ID on listing ' + (index + 1) + '.')
    seen.add(key)
    return {
      itemId: row.itemId,
      auctionId: row.auctionId,
      quantity: row.quantity,
      unitPrice: row.unitPrice,
      buyout: row.buyout,
      commodity: row.commodity,
      ...(row.modifiedGear === true ? { modifiedGear: true } : {}),
      ...(isPositiveInteger(row.bonusId) ? { bonusId: row.bonusId } : {}),
    }
  })
  const snapshot: MarketSnapshot = {
    version: 1,
    source,
    region: input.region,
    rulesetId: input.rulesetId,
    auctionHouseId: input.auctionHouseId,
    asOf: timestamp(input.asOf),
    listings,
  }
  if (input.listingTimes !== undefined) {
    if (!isRecord(input.listingTimes)) throw new Error('Invalid upstream publication times.')
    snapshot.listingTimes = {
      auctions: timestamp(input.listingTimes.auctions),
      commodities: timestamp(input.listingTimes.commodities),
    }
    const { auctions, commodities } = snapshot.listingTimes
    const oldest = auctions && commodities ? [auctions, commodities].sort()[0] : null
    if (oldest !== snapshot.asOf)
      throw new Error('Combined timestamp must match the oldest upstream publication time.')
  }
  if (input.demand !== undefined) {
    if (
      !isRecord(input.demand) ||
      typeof input.demandSource !== 'string' ||
      !input.demandSource.trim() ||
      input.demandSource.length > 200
    ) {
      throw new Error('Daily demand estimates must identify their source.')
    }
    const asOf = timestamp(input.demandAsOf)
    if (!asOf) throw new Error('Daily demand estimates must include an observation time.')
    snapshot.demand = {}
    for (const [id, estimate] of Object.entries(input.demand)) {
      if (
        !/^[1-9]\d*$/.test(id) ||
        !isPositiveInteger(Number(id)) ||
        typeof estimate !== 'number' ||
        !Number.isFinite(estimate) ||
        estimate < 0
      ) {
        throw new Error('Invalid daily demand estimate.')
      }
      snapshot.demand[id] = estimate
    }
    snapshot.demandSource = input.demandSource
    snapshot.demandAsOf = asOf
  }
  if (input.demandHours !== undefined) {
    if (!isRecord(input.demandHours) || !snapshot.demand) throw new Error('Invalid demand coverage.')
    snapshot.demandHours = {}
    for (const [id, hours] of Object.entries(input.demandHours)) {
      if (!Object.hasOwn(snapshot.demand, id) || !isPositiveInteger(hours) || hours > 24)
        throw new Error('Invalid demand coverage.')
      snapshot.demandHours[id] = hours
    }
  }
  return snapshot
}

export function parseSnapshot(input: unknown): MarketSnapshot {
  const result = validateSnapshot(typeof input === 'string' ? JSON.parse(input) : input)
  if (result.source !== 'fixture') result.source = 'import'
  return result
}

export function isSnapshotStale(
  snapshot: Pick<MarketSnapshot, 'asOf'>,
  nowMs = Date.now(),
  maxAgeMs = 2 * 60 * 60 * 1000,
): boolean {
  if (!snapshot.asOf) return true
  const elapsed = nowMs - Date.parse(snapshot.asOf)
  return !Number.isFinite(elapsed) || elapsed < -5 * 60 * 1000 || elapsed > maxAgeMs
}
