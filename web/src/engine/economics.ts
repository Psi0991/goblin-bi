import type { Item, Recipe } from '../data/catalog'
export type { Item, Recipe } from '../data/catalog'

export const percentiles = [5, 25, 50, 75, 95] as const
export type Percentile = (typeof percentiles)[number]
export type Listing = {
  itemId: number
  auctionId: string
  quantity: number
  unitPrice: number
  buyout: number
  commodity: boolean
  modifiedGear?: boolean
  bonusId?: number
}
export type Book = Map<number, Listing[]>
export function marketSupply(listings: Listing[] | undefined, demand?: number) {
  const listed = listings?.reduce((total, row) => total + row.quantity, 0) ?? 0
  const days = demand !== undefined && demand > 0 ? listed / demand : null
  return { listed, demand, days }
}
export type MarketSupply = ReturnType<typeof marketSupply>
export type Holdings = { bags: number; bank: number; alts: number; auctions: number }
export const emptyHolding: Holdings = { bags: 0, bank: 0, alts: 0, auctions: 0 }
export type Settings = {
  characterLevel: number | null
  capital: number
  reserve: number
  feeBps: number
  feeHouseId?: number
  percentile: Percentile
  minProfit: number
  minRoi: number
  maxBatch: number
  minutes: number | null
  slots: number | null
  demandCap: number | null
  useDemand: boolean
  useBank: boolean
  useAlts: boolean
  liquidation: boolean
  inventory: Record<number, Holdings>
  saleMode: 'lowest' | 'percentile' | 'custom'
  salePercentile: Percentile
  customSales: Record<number, number>
  bankAsOf: string | null
  known: number[]
  cooldowns: Record<string, number>
}
export const defaults: Settings = {
  characterLevel: null,
  capital: 5000000,
  reserve: 0,
  feeBps: 500,
  percentile: 50,
  minProfit: 0,
  minRoi: 0,
  maxBatch: 100,
  minutes: null,
  slots: null,
  demandCap: null,
  useDemand: true,
  useBank: false,
  useAlts: false,
  liquidation: false,
  inventory: {},
  saleMode: 'lowest',
  salePercentile: 50,
  customSales: {},
  bankAsOf: null,
  known: [],
  cooldowns: {},
}
export const availableGold = (s: Settings) => Math.max(0, s.capital - s.reserve)
export function owned(h: Holdings, s: Settings) {
  return h.bags + (s.useBank ? h.bank : 0) + (s.useAlts ? h.alts : 0)
}
export function indexListings(listings: Listing[]): Book {
  const book: Book = new Map()
  for (const row of listings) {
    const entries = book.get(row.itemId) ?? []
    entries.push(row)
    book.set(row.itemId, entries)
  }
  for (const rows of book.values())
    rows.sort(
      (a, b) => a.buyout / a.quantity - b.buyout / b.quantity || a.auctionId.localeCompare(b.auctionId),
    )
  return book
}
const percentileCache = new WeakMap<Listing[], Map<number, number>>()
const nearestRank = (units: number, percentile: number) => Math.max(1, Math.ceil(units * percentile / 100))

// Sample every percentile shown by the sparkline in one pass through the sorted book.
export function salePricePercentiles(sorted: Listing[] | undefined): number[] {
  if (!sorted?.length) return []
  const total = sorted.reduce((sum, row) => sum + row.quantity, 0)
  const prices: number[] = []
  let i = 0, unitsThrough = sorted[0].quantity
  for (let p = 0; p <= 95; p++) {
    const rank = nearestRank(total, p)
    while (unitsThrough < rank) unitsThrough += sorted[++i].quantity
    prices.push(sorted[i].unitPrice)
  }
  return prices
}

export function weightedPrice(sorted: Listing[], p: number): number | null {
  if (!sorted.length) return null
  const cache = percentileCache.get(sorted) ?? new Map<number, number>()
  if (cache.has(p)) return cache.get(p)!
  const total = sorted.reduce((sum, row) => sum + row.quantity, 0)
  let rank = nearestRank(total, p)
  for (const row of sorted) {
    rank -= row.quantity
    if (rank <= 0) {
      cache.set(p, row.unitPrice)
      percentileCache.set(sorted, cache)
      return row.unitPrice
    }
  }
  return null
}
// Gross value of the output at a single asking price, before fees.
export function listedSaleValue(listings: Listing[] | undefined, units = 1, percentile?: Percentile) {
  if (!listings?.length) return null
  const unitPrice = percentile === undefined ? listings[0].unitPrice : weightedPrice(listings, percentile)
  return unitPrice === null ? null : exactCopper(unitPrice * units)
}
export function cheapest(a: number | null | undefined, b: number | null | undefined) {
  if (a == null) return b ?? null
  return b == null ? a : Math.min(a, b)
}
export function netRevenue(gross: number, feeBps: number) {
  if (!Number.isSafeInteger(gross) || gross < 0 || !Number.isInteger(feeBps) || feeBps < 0 || feeBps >= 10000)
    throw new RangeError('Invalid gross revenue or auction fee')
  const fee = Number((BigInt(gross) * BigInt(feeBps)) / 10000n)
  return gross - fee
}
export function breakEven(cost: number, output: number, bps: number) {
  if (!cost) return 0
  // net(gross) = ceil(gross * retained / 10000). Find the first integer gross per output.
  return exactCopper(Number((BigInt(cost - 1) * 10000n) / (BigInt(10000 - bps) * BigInt(output))) + 1)
}
function exactCopper(value: number) {
  return Number.isSafeInteger(value) ? value : null
}
export function expectedSale(recipe: Recipe, book: Book, s: Settings) {
  if (s.saleMode === 'custom') return s.customSales[recipe.outputId] ?? null
  const rows = book.get(recipe.outputId) ?? []
  return s.saleMode === 'lowest' ? (rows[0]?.unitPrice ?? null) : weightedPrice(rows, s.salePercentile)
}
export function scenario(r: Recipe, items: Record<number, Item>, book: Book, s: Settings, p: Percentile) {
  const prices = r.reagents.map((x) =>
    cheapest(weightedPrice(book.get(x.itemId) ?? [], p), items[x.itemId]?.vendorBuy),
  )
  const cost = prices.includes(null)
    ? null
    : exactCopper(Math.round(prices.reduce<number>((sum, v, i) => sum + v! * r.reagents[i].quantity, 0)))
  const sale = expectedSale(r, book, s)
  const gross = sale === null ? null : exactCopper(sale * r.outputQty)
  const net = gross === null ? null : netRevenue(gross, s.feeBps)
  const profit = net === null || cost === null ? null : net - cost
  const affordable = cost === null ? null : cost === 0 ? s.maxBatch : Math.floor(availableGold(s) / cost)
  return {
    p,
    prices,
    sale,
    cost,
    gross,
    net,
    profit,
    roi: cost !== null && cost > 0 && profit !== null ? profit / cost : null,
    margin: gross !== null && gross > 0 && profit !== null ? profit / gross : null,
    affordable,
    batchProfit:
      profit === null || affordable === null ? null : exactCopper(profit * Math.min(s.maxBatch, affordable)),
    breakEven: cost === null ? null : breakEven(cost, r.outputQty, s.feeBps),
    perOutput: profit === null ? null : profit / r.outputQty,
    perMinute: profit !== null && r.craftSeconds ? (profit * 60) / r.craftSeconds : null,
    perSlot:
      profit !== null && items[r.outputId]?.stackSize
        ? (profit * items[r.outputId].stackSize!) / r.outputQty
        : null,
    maxCost: net === null ? null : Math.floor(Math.min(net - s.minProfit, net / (1 + s.minRoi / 100))),
  }
}
type Take = { auctionId: string | null; commodity: boolean; quantity: number; cost: number }
export type Purchase = { quantity: number; cost: number; takes: Take[] }
const freePurchase = (): Purchase => ({ quantity: 0, cost: 0, takes: [] })

// For a fixed whole-stack selection, filling the remainder from divisible offers in price order is optimal.
const partsCache = new WeakMap<Listing[], { units: Listing[]; stacks: Listing[] }>()
const noRows: Listing[] = []
export function quote(sorted: Listing[], needed: number, vendor?: number, packSize = 1): Purchase | null {
  if (!needed) return freePurchase()
  let parts = partsCache.get(sorted)
  if (!parts) {
    parts = { units: [], stacks: [] }
    for (const row of sorted) (row.commodity || row.quantity === 1 ? parts.units : parts.stacks).push(row)
    partsCache.set(sorted, parts)
  }
  const divisible = parts.units
  const fillUnits = (quantity: number) => {
    const purchase = freePurchase()
    for (const row of divisible) {
      if (purchase.quantity === quantity) break
      const take = Math.min(quantity - purchase.quantity, row.quantity)
      purchase.takes.push({
        auctionId: row.auctionId,
        commodity: row.commodity,
        quantity: take,
        cost: take * row.unitPrice,
      })
      purchase.quantity += take
      purchase.cost += take * row.unitPrice
    }
    return purchase.quantity === quantity ? purchase : null
  }
  const fill = (quantity: number) => {
    if (vendor === undefined) return fillUnits(quantity)
    let cheaper = 0
    for (const row of divisible) {
      if (row.unitPrice > vendor || cheaper >= quantity) break
      cheaper += row.quantity
    }
    // The minimum falls on either side of the last auction unit cheaper than a vendor unit.
    const packs = Math.max(0, quantity - cheaper) / packSize
    let best: Purchase | null = null
    for (const count of new Set([Math.floor(packs), Math.ceil(packs)])) {
      const vendorUnits = count * packSize
      const take = fillUnits(Math.max(0, quantity - vendorUnits))
      if (!take) continue
      if (count) {
        const packCost = Math.round(packSize * vendor) * count
        take.quantity += vendorUnits
        take.cost += packCost
        take.takes.push({
          auctionId: null,
          commodity: false,
          quantity: vendorUnits,
          cost: packCost,
        })
      }
      if (!best || take.cost < best.cost || (take.cost === best.cost && take.quantity < best.quantity))
        best = take
    }
    return best
  }
  let best = fill(needed)
  type StackChoice = { quantity: number; cost: number; row?: Listing; prev?: StackChoice }
  const combinations = new Map<number, StackChoice>([[0, { quantity: 0, cost: 0 }]])
  for (const row of parts.stacks) {
    if (best && row.buyout > best.cost) continue
    for (const previous of Array.from(combinations.values())) {
      if (previous.quantity >= needed) continue
      const quantity = previous.quantity + row.quantity,
        cost = previous.cost + row.buyout
      const key = Math.min(needed, quantity),
        existing = combinations.get(key)
      if (existing && (existing.cost < cost || (existing.cost === cost && existing.quantity <= quantity)))
        continue
      combinations.set(key, { quantity, cost, row, prev: previous })
    }
  }
  for (const choice of combinations.values()) {
    if (!choice.row || (best && choice.cost > best.cost)) continue
    const remainder = fill(Math.max(0, needed - choice.quantity))
    if (!remainder) continue
    const cost = choice.cost + remainder.cost,
      quantity = choice.quantity + remainder.quantity
    if (best && (cost > best.cost || (cost === best.cost && quantity >= best.quantity))) continue
    const takes = remainder.takes
    for (let step: StackChoice | undefined = choice; step?.row; step = step.prev)
      takes.push({
        auctionId: step.row.auctionId,
        commodity: false,
        quantity: step.row.quantity,
        cost: step.row.buyout,
      })
    best = { cost, quantity, takes }
  }
  return best && Number.isSafeInteger(best.cost) ? best : null
}
export function batchMaterials(r: Recipe, items: Record<number, Item>, book: Book, s: Settings, count: number) {
  let cash = 0,
    opportunity = 0,
    consumed = 0,
    supply = true,
    valued = true
  const shopping = r.reagents.map(({ itemId, quantity }) => {
    const holding = s.inventory[itemId] ?? emptyHolding,
      need = quantity * count
    const fromBags = Math.min(need, holding.bags)
    const fromBank = s.useBank ? Math.min(need - fromBags, holding.bank) : 0
    const fromAlts = s.useAlts ? Math.min(need - fromBags - fromBank, holding.alts) : 0
    const used = fromBags + fromBank + fromAlts,
      missing = need - used
    const rows = book.get(itemId) ?? noRows,
      item = items[itemId]
    const purchase = quote(rows, missing, item?.vendorBuy, item?.vendorPackSize)
    const replacement = cheapest(weightedPrice(rows, s.percentile), item?.vendorBuy)
    const liquidation = rows.length
      ? Math.max(item?.vendorSell ?? 0, netRevenue(rows[0].unitPrice, s.feeBps))
      : (item?.vendorSell ?? null)
    const valuation = s.liquidation ? liquidation : replacement
    if (used && valuation === null) valued = false
    else opportunity += used * (valuation ?? 0)
    if (!purchase) supply = false
    else {
      cash += purchase.cost
      if (purchase.quantity) {
        const numerator = BigInt(purchase.cost) * BigInt(missing)
        consumed += Number((numerator * 2n + BigInt(purchase.quantity)) / (2n * BigInt(purchase.quantity)))
      }
    }
    return {
      itemId,
      need,
      fromBags,
      fromBank,
      fromAlts,
      missing,
      purchase,
      valuation,
      replacement,
      liquidation,
    }
  })
  supply = supply && Number.isSafeInteger(cash)
  opportunity = Math.round(opportunity)
  valued = valued && Number.isSafeInteger(opportunity)
  const cost = supply && valued ? exactCopper(opportunity + consumed) : null
  return { shopping, cash: supply ? cash : null, opportunity: valued ? opportunity : null, cost }
}
export function batch(r: Recipe, items: Record<number, Item>, book: Book, s: Settings, count: number) {
  const materials = batchMaterials(r, items, book, s, count)
  const { cash, cost } = materials
  const sale = expectedSale(r, book, s),
    lotGross = sale === null ? null : exactCopper(sale * r.outputQty),
    gross = lotGross === null ? null : exactCopper(count * lotGross)
  const net = gross === null || lotGross === null ? null : count * netRevenue(lotGross, s.feeBps)
  return {
    count,
    ...materials,
    net,
    gross,
    profit: cost === null || net === null ? null : net - cost,
    balanceGain: net === null || cash === null ? null : net - cash,
    remaining: cash === null ? null : s.capital - cash,
  }
}

export function saleStress(cost: number | null, crafts: number, outputQty: number, feeBps: number) {
  if (cost === null || crafts <= 0) return null
  // A batch sells as one lot per craft. Each lot must cover its share of the total bill.
  const floor = breakEven(Math.ceil(cost / crafts), outputQty, feeBps)
  const maxPrice = Math.floor(Number.MAX_SAFE_INTEGER / (crafts * outputQty))
  if (floor === null || floor > maxPrice) return null
  function profitAt(price: number) {
    return crafts * netRevenue(price * outputQty, feeBps) - cost!
  }
  return { floor, maxPrice, profitAt }
}
export function craftLimits(r: Recipe, output: Item | undefined, s: Settings, committedOutput = 0) {
  const holding = s.inventory[r.outputId] ?? emptyHolding
  const group = r.cooldownGroup ?? String(r.id)
  const cooldownLimit = s.cooldowns[group] ?? (r.cooldownSeconds || r.cooldownGroup ? 1 : null)
  const timeLimit =
    s.minutes === null ? null : r.craftSeconds ? Math.floor((s.minutes * 60) / r.craftSeconds) : 0
  const space =
    s.slots === null
      ? null
      : !output?.stackSize
        ? 0
        : Math.floor(
            (s.slots * output.stackSize +
              ((output.stackSize - ((holding.bags + committedOutput) % output.stackSize)) %
                output.stackSize)) /
              r.outputQty,
          )
  return { cooldownLimit, timeLimit, space }
}
export function production(
  r: Recipe,
  items: Record<number, Item>,
  book: Book,
  s: Settings,
  demand?: number,
  committedOutput = 0,
) {
  const holding = s.inventory[r.outputId] ?? emptyHolding
  const demandUnits = Math.min(s.demandCap ?? Infinity, (s.useDemand ? demand : undefined) ?? Infinity)
  const demandLimit =
    demandUnits === Infinity
      ? null
      : Math.max(
          0,
          Math.floor((demandUnits - owned(holding, s) - holding.auctions - committedOutput) / r.outputQty),
        )
  const { cooldownLimit, timeLimit, space } = craftLimits(r, items[r.outputId], s, committedOutput)
  const has = Math.min(
    ...r.reagents.map((x) => Math.floor(owned(s.inventory[x.itemId] ?? emptyHolding, s) / x.quantity)),
  )
  let affordable = 0,
    available = 0,
    profitable = 0,
    recommended = 0,
    recommendedGross: number | null = null,
    bestProfit = 0,
    previous = batch(r, items, book, s, 0)
  const points: {
    count: number
    cash: number
    marginalCost: number | null
    marginalProfit: number | null
    profit: number | null
  }[] = []
  for (let count = 1; count <= s.maxBatch; count++) {
    const b = batch(r, items, book, s, count)
    if (b.cash === null) break
    available = count
    if (b.cash <= availableGold(s)) affordable = count
    const marginalCost = b.cost === null || previous.cost === null ? null : b.cost - previous.cost
    const marginalProfit = b.profit === null || previous.profit === null ? null : b.profit - previous.profit
    points.push({ count, cash: b.cash, marginalCost, marginalProfit, profit: b.profit })
    const qualifies =
      profitable === count - 1 &&
      marginalProfit !== null &&
      marginalCost !== null &&
      marginalProfit > 0 &&
      marginalProfit >= s.minProfit &&
      marginalProfit * 100 >= Math.max(0, marginalCost) * s.minRoi
    if (qualifies) profitable = count
    if (
      qualifies &&
      b.cash <= availableGold(s) &&
      count <=
        Math.min(
          demandLimit ?? Infinity,
          cooldownLimit ?? Infinity,
          timeLimit ?? Infinity,
          space ?? Infinity,
        ) &&
      b.profit! > bestProfit
    ) {
      bestProfit = b.profit!
      recommended = count
      recommendedGross = b.gross
    }
    previous = b
  }
  return {
    points,
    available,
    affordable,
    profitable,
    owned: has,
    cooldownLimit,
    demandLimit,
    timeLimit,
    space,
    recommended,
    recommendedGross,
    bestProfit,
  }
}
export type Plan = ReturnType<typeof production>
export type Scenario = ReturnType<typeof scenario>

export function profitSensitivity(curve: Scenario[], crafts: number) {
  const total = (value: number | null) =>
    crafts > 0 && value !== null ? exactCopper(value * crafts) : null
  return curve.map(({ p, cost, profit }) => ({ p, cost: total(cost), profit: total(profit) }))
}
export type Batch = ReturnType<typeof batch>
