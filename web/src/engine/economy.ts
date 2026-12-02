import { netRevenue, type Book, type Listing } from './economics'
import { economyId, economyItem } from '../data/economyCatalog'

export const DAY = 86400
export type Evidence = {
  days: [number, number, boolean][]
  recent: number | null
  sales: [number, number, number][]
  proxy: [number, number, number][]
  arrivals: [number, number, number][]
}
export type Coverage = [number, number, number, number][]
export type HouseEvidence = { items: Record<number, Evidence>; coverage: Coverage }
export const unknown: Evidence = { days: [], recent: null, sales: [], proxy: [], arrivals: [] }
export const emptyEvidence: HouseEvidence = { items: {}, coverage: [] }
export const defaultRules = { window: 7, hold: 3, share: 10, roi: 10 }
export type Rules = typeof defaultRules
export const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2
}

export type MarketItem = ReturnType<typeof economyItem> & {
  id: number
  lots: Listing[]
  ask: number
  total: number
  tiers: { price: number; units: number; cumulative: number }[]
}
export function listingPricePercentiles(item: MarketItem): Map<number, number> {
  return new Map(item.tiers.map(tier => [tier.price, tier.cumulative / item.total]))
}

const groupedBooks = new WeakMap<Book, MarketItem[]>()
export function listingTiers(lots: Listing[]) {
  const tiers: MarketItem['tiers'] = []
  let total = 0
  for (const lot of lots) {
    total += lot.quantity
    const last = tiers.at(-1)
    if (last?.price === lot.unitPrice) {
      last.units += lot.quantity
      last.cumulative = total
    } else tiers.push({ price: lot.unitPrice, units: lot.quantity, cumulative: total })
  }
  return tiers
}
function marketItem(id: number, lots: Listing[]): MarketItem {
  const tiers = listingTiers(lots)
  return { id, ...economyItem(id), lots, ask: lots[0].unitPrice, total: tiers[tiers.length - 1].cumulative, tiers }
}
export function exactMarketId(lot: Listing) {
  return economyId(lot) ?? (!lot.modifiedGear && !lot.bonusId ? lot.itemId : null)
}
export function ingredientMarketItem(book: Book, id: number, name: string) {
  // Uncatalogued craft components can have ordinary listings. Keep modified gear and suffixes distinct.
  const lots = book.get(id)?.filter(lot => exactMarketId(lot) === id)
  return lots?.length ? { ...marketItem(id, lots), name } : undefined
}
export function economyBook(book: Book): MarketItem[] {
  const cached = groupedBooks.get(book)
  if (cached) return cached
  const groups: Book = new Map()
  for (const lots of book.values())
    for (const lot of lots) {
      const id = economyId(lot)
      if (id === null) continue
      const group = groups.get(id)
      if (group) group.push(lot)
      else groups.set(id, [lot])
    }
  const items = [...groups].map(([id, lots]) => marketItem(id, lots))
  groupedBooks.set(book, items)
  return items
}
export function reference(e: Evidence, window: number, now: number) {
  const start = Math.floor(now / DAY) * DAY - window * DAY
  const days = e.days.filter(([t]) => t >= start && t < Math.floor(now / DAY) * DAY)
  return {
    price: median(days.map((d) => d[1])),
    count: days.length,
    fallback: days.filter((d) => d[2]).length,
  }
}
export type Trade = { qty: number; cost: number; target: number; profit: number; roi: number; empty: boolean }
export function buyTrade(
  item: MarketItem,
  ref: number,
  wallet: number,
  limit: number,
  fee: number,
  minRoi: number,
) {
  let qty = 0,
    cost = 0,
    best: Trade | null = null
  for (const [i, lot] of item.lots.entries()) {
    if (lot.unitPrice >= ref) break
    const room = Math.min(lot.quantity, limit - qty)
    const n = lot.commodity
      ? Math.min(room, Math.floor((wallet - cost) / lot.unitPrice))
      : room >= lot.quantity && cost + lot.buyout <= wallet
        ? lot.quantity
        : 0
    if (!n) break
    qty += n
    cost += lot.commodity ? n * lot.unitPrice : lot.buyout
    const next = n < lot.quantity ? lot : item.lots[i + 1]
    if (next?.unitPrice !== lot.unitPrice || n < lot.quantity || qty >= limit) {
      const target = Math.floor(Math.min(ref, next?.unitPrice ?? ref))
      const gross = target * qty
      if (!Number.isSafeInteger(gross)) break
      const profit = netRevenue(gross, fee) - cost,
        roi = (100 * profit) / cost
      const qualifies = roi >= minRoi
      if (
        !best ||
        (qualifies && best.roi < minRoi) ||
        (qualifies === best.roi >= minRoi && profit > best.profit)
      ) {
        best = { qty, cost, target, profit, roi, empty: !next }
      }
    }
    if (n < lot.quantity || qty >= limit) break
  }
  return best
}
function targetRate(samples: Evidence['sales'], target: number) {
  let units = 0,
    hours = 0
  for (const [price, rate, count] of samples)
    if (Math.abs(price - target) <= target * 0.1) {
      units += rate * count
      hours += count
    }
  return { rate: hours ? units / hours : null, hours }
}
export function resetAt(
  item: MarketItem,
  target: number,
  evidence: Evidence,
  coverage: Coverage,
  wallet: number,
  inventory: number,
  fee: number,
  now: number,
) {
  let qty = 0,
    cost = 0,
    ahead = 0
  for (const lot of item.lots) {
    if (lot.unitPrice > target) break
    if (lot.unitPrice === target) ahead += lot.quantity
    else {
      qty += lot.quantity
      cost += lot.buyout
    }
  }
  const observed = targetRate(evidence.sales, target)
  const proxy = targetRate(evidence.proxy, target)
  const direct = observed.hours >= 3 || (observed.hours > 0 && proxy.hours === 0)
  const sales = direct ? observed : proxy
  const books = new Set(item.lots.map((l) => Number(l.commodity)))
  for (const [book] of evidence.arrivals) books.add(book)
  let inflow = 0,
    inflowCost = 0,
    cadence = 0,
    intervals = Infinity,
    measured = Infinity,
    fresh = true
  for (const book of books) {
    const [count, seconds, longest, last] = coverage[book] ?? [0, 0, 0, 0]
    intervals = Math.min(intervals, count)
    measured = Math.min(measured, seconds / 3600)
    cadence = Math.max(cadence, longest / 3600)
    fresh &&= now - last <= 2 * 3600
    if (seconds) {
      for (const [b, price, units] of evidence.arrivals) {
        if (b !== book || price >= target) continue
        const perHour = (units * 3600) / seconds
        inflow += perHour
        inflowCost += perHour * price
      }
    }
  }
  const arrival = intervals > 0 ? inflow : null
  const reservePrice = Math.max(1, target - 1)
  function scenario(rate: number | null, refill: number | null, refillPrice: number) {
    const remaining = wallet - cost
    const runway = remaining < 0 ? 0 : refill && refill > 0 ? remaining / (refill * reservePrice) : null
    const exit =
      rate !== null && refill !== null && rate > refill ? (qty + ahead + inventory) / (rate - refill) : null
    const extra = exit !== null && refill !== null ? Math.ceil(exit * refill) : null
    const reserve = extra === null ? null : extra * reservePrice
    const gross = extra === null ? null : (qty + extra) * target
    const profit =
      gross !== null && Number.isSafeInteger(gross) && extra !== null
        ? netRevenue(gross, fee) - cost - Math.ceil(extra * refillPrice)
        : null
    return {
      exit,
      reserve,
      profit,
      runway,
      perHour: exit && profit !== null ? profit / exit : null,
      peak: reserve === null ? null : cost + reserve,
    }
  }
  const normal = scenario(sales.rate, arrival, inflow > 0 ? inflowCost / inflow : reservePrice)
  const stress = scenario(
    sales.rate === null ? null : sales.rate / 2,
    arrival === null ? null : arrival * 2,
    reservePrice,
  )
  const reasons: string[] = []
  if (!qty) reasons.push('No cheaper units to clear')
  if (!direct || sales.hours < 3)
    reasons.push(sales.hours ? 'Limited demand evidence near target' : 'No demand observations near target')
  if (intervals < 3 || measured < 1 || !fresh) reasons.push('Limited replenishment history')
  if (normal.exit === null && arrival !== null && sales.rate !== null)
    reasons.push('Undercuts match or exceed sell-through')
  if (normal.exit !== null && normal.exit < cadence)
    reasons.push('Exit is shorter than the observation interval')
  if (cost > wallet || (normal.peak !== null && normal.peak > wallet)) reasons.push('Exceeds available gold')
  if (normal.profit !== null && normal.profit <= 0) reasons.push('No projected net profit')
  return {
    target,
    qty,
    cost,
    ahead,
    sales,
    direct,
    arrival,
    cadence,
    intervals,
    measured,
    normal,
    stress,
    reasons,
  }
}
export type Reset = ReturnType<typeof resetAt>
export function resetTargets(item: MarketItem, e: Evidence, ref: number | null, long: number | null) {
  const candidates = [...item.tiers.slice(1, 5).map((t) => t.price), ref, long, e.recent]
  return [
    ...new Set(
      candidates
        .filter((p): p is number => p !== null)
        .map(Math.floor)
        .filter((p) => p > item.ask),
    ),
  ].sort((a, b) => a - b)
}
export function preferredReset(resets: Reset[]) {
  return (
    [...resets].sort(
      (a, b) =>
        Number(!!a.reasons.length) - Number(!!b.reasons.length) ||
        (b.normal.perHour ?? -Infinity) - (a.normal.perHour ?? -Infinity) ||
        a.cost - b.cost,
    )[0] ?? null
  )
}
