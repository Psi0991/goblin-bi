import { availableGold, emptyHolding, owned, type Settings } from '../engine/economics'
import {
  buyTrade,
  preferredReset,
  reference,
  resetAt,
  resetTargets,
  unknown,
  type HouseEvidence,
  type MarketItem,
  type Rules,
} from '../engine/economy'
import { isSnapshotStale, type MarketSnapshot } from '../providers/snapshot'

export type Side = 'Buy' | 'Sell' | 'Market resets'
export type Commitment = {
  id: number
  side: 'Buy' | 'Market resets'
  qty: number
  cost: number
  reserve: number
  target: number
  asOf: string
}
export const reservedGold = (entries: Commitment[]) => entries.reduce((n, e) => n + e.cost + e.reserve, 0)
export function readPlan(raw: string | null): Commitment[] {
  try {
    const rows: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(rows)) return []
    const seen = new Set<number>()
    return rows.filter((e) => {
      if (
        !e ||
        !Number.isSafeInteger(e.id) ||
        !e.id ||
        seen.has(e.id) ||
        !['Buy', 'Market resets'].includes(e.side) ||
        ![e.qty, e.cost, e.target].every((v) => Number.isSafeInteger(v) && v > 0) ||
        !Number.isSafeInteger(e.reserve) ||
        e.reserve < 0 ||
        typeof e.asOf !== 'string' ||
        !Number.isFinite(Date.parse(e.asOf))
      )
        return false
      seen.add(e.id)
      return true
    })
  } catch {
    return []
  }
}
export function scanItem(
  item: MarketItem,
  data: HouseEvidence,
  snap: MarketSnapshot,
  s: Settings,
  rules: Rules,
  plan: Commitment[],
  side: Side,
  now: number,
  transit: number,
  override?: number,
) {
  const e = data.items[item.id] ?? unknown
  const short = reference(e, 7, now),
    long = reference(e, 30, now),
    ref = rules.window === 30 ? long : short
  const existing = plan.find((p) => p.id === item.id)
  const cash = Math.max(
    0,
    availableGold(s) - reservedGold(plan) + (existing ? existing.cost + existing.reserve : 0),
  )
  const holding = s.inventory[item.base] ?? emptyHolding
  const ownedUnits = item.id > 0 ? owned(holding, s) : 0
  const inventory = ownedUnits + (item.id > 0 ? holding.auctions + transit : 0)
  const volume =
    item.id > 0 && !isSnapshotStale({ asOf: snap.demandAsOf ?? null }, now * 1000)
      ? (snap.demand?.[item.id] ?? null)
      : null
  const allowance =
    volume === null
      ? Infinity
      : Math.max(0, Math.floor((volume * rules.hold * rules.share) / 100) - inventory)
  const cheap =
    ref.price === null ? null : (item.tiers.filter((t) => t.price < ref.price!).at(-1)?.cumulative ?? 0)
  const delta = ref.price === null ? null : 100 * (item.ask / ref.price - 1)
  const buy =
    side === 'Buy' && ref.price !== null
      ? buyTrade(item, ref.price, cash, allowance, s.feeBps, rules.roi)
      : null
  const targets = side === 'Market resets' ? resetTargets(item, e, short.price, long.price) : []
  if (side === 'Market resets' && override && !targets.includes(override)) targets.push(override)
  const resets = targets.map((t) => resetAt(item, t, e, data.coverage, cash, inventory, s.feeBps, now))
  const reset = (override && resets.find((r) => r.target === override)) || preferredReset(resets)
  const reasons: string[] = []
  if (isSnapshotStale(snap, now * 1000)) reasons.push('Stale auction book')
  if (ref.count < Math.ceil(rules.window * 0.6))
    reasons.push(ref.count ? 'Only ' + ref.count + ' observed days' : 'No completed price history')
  if (side === 'Buy') {
    if (volume === null) reasons.push(item.id < 0 ? 'No suffix-specific sales rate' : 'Unknown sales rate')
    else if (volume === 0) reasons.push('No inferred sales')
    else if ((snap.demandHours?.[item.id] ?? 0) < 6) reasons.push('Sparse demand coverage')
    if (!buy)
      reasons.push(
        allowance === 0
          ? 'Owned stock fills the demand allowance'
          : cash < item.lots[0].buyout && !item.lots[0].commodity
            ? 'Whole lot exceeds budget'
            : 'No fundable discount',
      )
    else {
      if (buy.roi < rules.roi) reasons.push('Below minimum return')
      if (buy.empty) reasons.push('Purchase would empty the book')
    }
  }
  if (side === 'Sell' && volume === null) reasons.push('Unknown sales rate')
  if (side === 'Market resets') {
    if (reset) reasons.push(...reset.reasons)
    else reasons.push('No higher target in the book or history')
  }
  if (side !== 'Sell' && holding.auctions > 0) reasons.push('Your own auctions may be in the book')
  return {
    item,
    e,
    short,
    long,
    ref,
    cheap,
    delta,
    buy,
    reset,
    resets,
    reasons,
    cash,
    volume,
    allowance,
    ownedUnits,
    inventory,
    listedOwned: item.id > 0 ? holding.auctions : 0,
    fee: s.feeBps,
    existing,
  }
}
export type ScanRow = ReturnType<typeof scanItem>
