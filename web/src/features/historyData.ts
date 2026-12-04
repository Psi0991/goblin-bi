import {
  cheapest,
  indexListings,
  netRevenue,
  percentiles,
  weightedPrice,
  type Item,
  type Listing,
  type Recipe,
  type Settings,
  type Scenario,
} from '../engine/economics'
import type { MarketSnapshot } from '../providers/snapshot'
import { exactMarketId, listingTiers, median } from '../engine/economy'
import { priceDistribution } from './priceDistribution'

export const hour = 3600,
  day = 24 * hour
const bucket = (t: number, size: number) => Math.floor(t / size) * size
const seconds = (s?: string | null) => (s ? Math.floor(Date.parse(s) / 1000) : 0)
type CapturedDistribution = [number, number, number, number[], [number, number, number][]]

function captureDistributions(lots: Listing[], auctions: number, commodities: number, result: CapturedDistribution[]) {
  const groups = new Map<number, Listing[]>()
  for (const lot of lots) {
    const id = exactMarketId(lot)
    if (id === null) continue
    const group = groups.get(id)
    if (group) group.push(lot)
    else groups.set(id, [lot])
  }
  for (const [id, group] of groups) {
    const ordinary = group.some(lot => !lot.commodity), goods = group.some(lot => lot.commodity)
    if ((ordinary && !auctions) || (goods && !commodities)) continue
    const stamp = Math.max(ordinary ? auctions : 0, goods ? commodities : 0)
    const tiers = listingTiers(group)
    const { bands, quantiles } = priceDistribution({ tiers })
    result.push([id, stamp, tiers[0].units, quantiles.map(q => q.price), bands.map(b => [b.low, b.high, b.units])])
  }
}

export function captureMarket(snap: MarketSnapshot, includeDistributions = false) {
  const auctions = seconds(snap.listingTimes?.auctions),
    commodities = seconds(snap.listingTimes?.commodities)
  const rows: number[][] = []
  const distributions: CapturedDistribution[] | undefined = includeDistributions ? [] : undefined
  for (const [id, lots] of indexListings(snap.listings)) {
    if (distributions) captureDistributions(lots, auctions, commodities, distributions)
    const ordinary = lots.some((l) => !l.commodity),
      goods = lots.some((l) => l.commodity)
    if (ordinary && goods && bucket(auctions, hour) !== bucket(commodities, hour)) continue
    const t = ordinary ? (goods ? Math.min(auctions, commodities) : auctions) : commodities
    if (!t) continue
    const ask = lots[0].unitPrice
    let listed = 0,
      atAsk = 0
    for (const lot of lots) {
      listed += lot.quantity
      if (lot.unitPrice === ask) atAsk += lot.quantity
    }
    rows.push([id, t, ask, ...percentiles.map((p) => weightedPrice(lots, p)!), listed, atAsk])
  }
  const rates = Object.entries(snap.demand ?? {}).flatMap(([id, v]) => {
    const hours = snap.demandHours?.[id]
    return hours ? [[Number(id), v, hours]] : []
  })
  return { auctions, commodities, rows, distributions, rates, rate_at: seconds(snap.demandAsOf) || null }
}

type Kind = 'live' | 'hour' | 'rate' | 'liveDay' | 'hourDay' | 'rateDay' | 'bulk' | 'candle'
type NumberOrGap = number | null
export interface Observation {
  item: number
  bucket: number
  observed: number
  kind: Kind
  ask: NumberOrGap
  p5: NumberOrGap
  p25: NumberOrGap
  p50: NumberOrGap
  p75: NumberOrGap
  p95: NumberOrGap
  listed: NumberOrGap
  at_ask: NumberOrGap
  demand: NumberOrGap
  hours: NumberOrGap
}
export type HistoryRange = 1 | 7 | 30 | 90
export type HistoryResolution = 'auto' | 'hourly' | 'daily'
type Value = { value: NumberOrGap; source: string }
export type HistoryPoint = {
  t: number
  observed: number | null
  profit: Value
  sale: Value
  cost: Value
  demand: Value
  listed: Value
  hours: NumberOrGap
  atAsk: NumberOrGap
  lowest: NumberOrGap
  inputs: { id: number; unit: NumberOrGap; quantity: number; source: string }[]
}
const gap: Value = { value: null, source: '' }
const value = (v: number | null | undefined, source: string): Value =>
  v == null ? gap : { value: v, source }
const sources: Record<Kind, string> = {
  live: 'Blizzard',
  hour: 'Auction House',
  rate: 'Auction House',
  liveDay: 'Blizzard daily summary',
  hourDay: 'Auction House daily summary',
  rateDay: 'Auction House daily rate',
  bulk: 'Umbral Market daily summary',
  candle: 'Auction House daily candle',
}
export function weeklySaleRange(prices: number[]) {
  const center = median(prices)
  if (center === null) return null
  return {
    median: center, mad: median(prices.map(price => Math.abs(price - center)))!,
    low: Math.min(...prices), high: Math.max(...prices), hours: prices.length,
  }
}

export function saleRangePosition(range: NonNullable<ReturnType<typeof weeklySaleRange>>, price: number) {
  if (price === range.median) return 50
  if (price <= range.low) return 0
  if (price >= range.high) return 100
  // Each half spans its own observed extreme so the median always sits in the center.
  const span = price < range.median ? range.median - range.low : range.high - range.median
  return 50 + 50 * (price - range.median) / span
}
function summarize(values: Value[]): Value {
  const known = values.filter((v): v is { value: number; source: string } => v.value !== null)
  return value(
    median(known.map((v) => v.value)),
    [...new Set(known.flatMap((v) => v.source.split(' / ')))].join(' / '),
  )
}
type ItemsAtTime = Map<number, Partial<Record<Kind, Observation>>>
export function recipeHistory(
  records: Observation[],
  r: Recipe,
  items: Record<number, Item>,
  s: Settings,
  range: HistoryRange,
  now: number,
  resolution: HistoryResolution = 'auto',
  snapshotTime = now,
) {
  const timeline = new Map<number, ItemsAtTime>()
  for (const obs of records) {
    const time = obs.kind === 'live' || obs.kind === 'rate' ? bucket(obs.observed, hour) : obs.bucket
    let byItem = timeline.get(time)
    if (!byItem) timeline.set(time, (byItem = new Map()))
    let byKind = byItem.get(obs.item)
    if (!byKind) byItem.set(obs.item, (byKind = {}))
    const previous = byKind[obs.kind]
    if (!previous || previous.observed <= obs.observed) byKind[obs.kind] = obs
  }
  const blank = (t: number): HistoryPoint => ({
    t,
    observed: null,
    profit: gap,
    sale: gap,
    cost: gap,
    demand: gap,
    listed: gap,
    hours: null,
    atAsk: null,
    lowest: null,
    inputs: [],
  })
  const matField = ('p' + s.percentile) as 'p5' | 'p25' | 'p50' | 'p75' | 'p95'
  const saleField = s.saleMode === 'percentile' ? (('p' + s.salePercentile) as typeof matField) : 'ask'
  const snapshotHour = bucket(snapshotTime, hour)
  const weekPrices: number[] = []
  for (let t = snapshotHour - 7 * day; t < snapshotHour; t += hour) {
    const product = timeline.get(t)?.get(r.outputId)
    const price = product?.live?.[saleField] ?? product?.hour?.[saleField]
    if (price != null) weekPrices.push(price)
  }
  const currentDay = bucket(now, day),
    currentHour = bucket(now, hour)
  const start = currentDay - range * day
  const hourly: HistoryPoint[] = [],
    byDay = new Map<number, HistoryPoint[]>()
  for (let t = start; t <= currentHour; t += hour) {
    const point = blank(t),
      series = timeline.get(t),
      product = series?.get(r.outputId)
    const output = product?.live ?? product?.hour,
      demand = product?.rate?.demand != null ? product.rate : product?.hour
    if (demand) {
      point.demand = value(demand.demand, sources[demand.kind])
      point.hours = demand.hours
      point.observed = demand.observed
    }
    if (output) {
      point.observed = output.observed
      point.listed = value(output.listed, sources[output.kind])
      point.atAsk = output.at_ask
      point.lowest = output.ask
      const unit = s.saleMode === 'custom' ? s.customSales[r.outputId] : output[saleField]
      const gross = unit == null ? null : unit * r.outputQty
      point.sale = value(
        Number.isSafeInteger(gross) ? gross : null,
        s.saleMode === 'custom' ? 'Custom sale assumption' : sources[output.kind],
      )
    }
    const costSources = new Set<string>()
    for (const reagent of r.reagents) {
      const observations = series?.get(reagent.itemId),
        row = observations?.live ?? observations?.hour
      if (row?.[matField] == null) {
        point.inputs.push({
          id: reagent.itemId,
          quantity: reagent.quantity,
          unit: null,
          source: 'No matching hourly price',
        })
        continue
      }
      const vendor = items[reagent.itemId]?.vendorBuy,
        unit = cheapest(row[matField], vendor)!
      const source = unit === vendor ? 'Vendor' : sources[row.kind]
      point.inputs.push({ id: reagent.itemId, unit, quantity: reagent.quantity, source })
      costSources.add(source)
    }
    if (point.inputs.length && point.inputs.every((x) => x.unit !== null)) {
      const cost = Math.round(point.inputs.reduce((sum, x) => sum + x.unit! * x.quantity, 0))
      point.cost = value(Number.isSafeInteger(cost) ? cost : null, [...costSources].join(' / '))
    }
    if (point.sale.value !== null && point.cost.value !== null) {
      point.profit = value(
        netRevenue(point.sale.value, s.feeBps) - point.cost.value,
        [...new Set([point.sale.source, ...costSources])].join(' / '),
      )
    }
    hourly.push(point)
    const d = bucket(t, day),
      group = byDay.get(d)
    if (group) group.push(point)
    else byDay.set(d, [point])
  }
  const daily: HistoryPoint[] = []
  const showDaily = resolution === 'daily' || (resolution === 'auto' && range > 7)
  for (const [d, group] of byDay) {
    const result = blank(d),
      observations = timeline.get(d)?.get(r.outputId)
    for (const metric of ['profit', 'sale', 'cost', 'demand', 'listed'] as const)
      result[metric] = summarize(group.map((p) => p[metric]))
    if (showDaily) result.inputs = r.reagents.map(({ itemId, quantity }, i) => {
      const v = summarize(group.map(p => value(p.inputs[i].unit, p.inputs[i].source)))
      return { id: itemId, quantity, unit: v.value, source: v.source || 'No matching hourly price' }
    })
    const price = observations?.liveDay ?? observations?.bulk ?? observations?.hourDay
    if (price && result.sale.value === null && s.saleMode !== 'custom' && price[saleField] != null) {
      result.sale = value(price[saleField]! * r.outputQty, sources[price.kind])
    }
    const supply = price ?? observations?.candle
    if (result.listed.value === null && supply) result.listed = value(supply.listed, sources[supply.kind])
    const rates = group.filter((p) => p.demand.value !== null && p.hours !== null).map((p) => p.hours!)
    result.hours = rates.length ? Math.min(...rates) : null
    const rate = [observations?.rateDay, observations?.hourDay, observations?.candle].find(p => p?.demand != null)
    if (result.demand.value === null && rate) {
      result.demand = value(rate.demand, sources[rate.kind])
      result.hours = rate.hours
    }
    daily.push(result)
  }
  const completed = daily.filter((p) => p.t < currentDay && p.profit.value !== null)
  let eligible = 0, persisted = 0
  for (let i = 1; i < completed.length; i++) {
    const previous = completed[i - 1], next = completed[i]
    if (next.t - previous.t !== day || previous.profit.value! <= 0) continue
    eligible++
    if (next.profit.value! > 0) persisted++
  }
  return {
    saleRange: weeklySaleRange(weekPrices),
    yesterday: byDay.get(currentDay - day)?.filter(p => p.profit.value !== null).at(-1),
    points: showDaily ? daily.slice(-range) : hourly.filter((p) => p.t > currentHour - range * day),
    daily: showDaily,
    median: median(completed.map((p) => p.profit.value!)),
    observedDays: completed.length,
    profitableDays: completed.filter((p) => p.profit.value! > 0).length,
    persistence: { eligible, persisted },
  }
}

export function profitBridge(previous: HistoryPoint, current: Scenario, feeBps: number) {
  if (previous.profit.value === null || previous.sale.value === null || current.net === null ||
      current.profit === null || previous.inputs.length !== current.prices.length) return null
  const outputChange = current.net - netRevenue(previous.sale.value, feeBps)
  let oldCost = 0, newCost = 0
  const materials: { id: number; change: number }[] = []
  for (const [i, input] of previous.inputs.entries()) {
    const price = current.prices[i]
    if (input.unit === null || price === null) return null
    // Round cumulative bills so fractional vendor-pack prices reconcile to the scenario's copper total.
    const priorDifference = Math.round(oldCost) - Math.round(newCost)
    oldCost += input.unit * input.quantity
    newCost += price * input.quantity
    materials.push({ id: input.id, change: Math.round(oldCost) - Math.round(newCost) - priorDifference })
  }
  return { start: previous.profit.value, end: current.profit, outputChange, materials }
}
