import {
  availableGold, batchMaterials, craftLimits, type Book, type Item, type Recipe, type Settings,
} from './economics'

type VendorBatch = {
  crafts: number
  units: number
  seconds: number
  payout: number
  cash: number
  ownedValue: number
  profit: number
  perMinute: number
}
type VendorResult = { recipe: Recipe; fastest: VendorBatch; mostGold: VendorBatch }

export function vendorBatches(
  recipes: Recipe[], items: Record<number, Item>, book: Book, s: Settings, reserved: number,
): VendorResult[] {
  const wallet = Math.max(0, availableGold(s) - reserved)
  const results: VendorResult[] = []
  for (const recipe of recipes) {
    const output = items[recipe.outputId]
    const price = output?.vendorSell
    const seconds = recipe.craftSeconds
    if (!price || price <= 0 || !seconds || seconds <= 0) continue
    const perCraft = price * recipe.outputQty
    const { cooldownLimit, timeLimit, space } = craftLimits(recipe, output, s)
    const limit = Math.min(s.maxBatch, cooldownLimit ?? Infinity, timeLimit ?? Infinity, space ?? Infinity)
    if (limit < 1) continue
    const first = batchMaterials(recipe, items, book, s, 1)
    if (first.cash === null || first.cash > wallet || first.opportunity === null) continue

    // Even a full batch cannot beat the cheapest possible unit price for every reagent.
    const floor = first.shopping.reduce((total, part) => {
      const lot = book.get(part.itemId)?.[0]
      const unit = Math.min(
        lot ? lot.buyout / lot.quantity : Infinity,
        items[part.itemId]?.vendorBuy ?? Infinity,
        part.need > part.missing ? part.valuation ?? Infinity : Infinity,
      )
      return total + part.need * Math.floor(unit)
    }, 0)
    if (floor >= perCraft) continue

    let fastest: VendorBatch | undefined
    let mostGold: VendorBatch | undefined
    for (let crafts = 1; crafts <= limit; crafts++) {
      const materials = crafts === 1 ? first : batchMaterials(recipe, items, book, s, crafts)
      const { cash, opportunity } = materials
      if (cash === null || cash > wallet || opportunity === null) break
      const units = crafts * recipe.outputQty
      const payout = units * price
      // Charge whole purchases up front. Surplus remains in bags and earns no vendor proceeds here.
      const cost = cash + opportunity
      if (!Number.isSafeInteger(payout) || !Number.isSafeInteger(cost)) break
      const profit = payout - cost
      if (profit <= 0 || profit < crafts * s.minProfit || profit * 100 < cost * s.minRoi) continue
      const perMinute = (profit / crafts) * (60 / seconds)
      const batch = { crafts, units, seconds: crafts * seconds, payout, cash, ownedValue: opportunity, profit, perMinute }
      if (!fastest || perMinute > fastest.perMinute || (perMinute === fastest.perMinute && profit > fastest.profit))
        fastest = batch
      if (!mostGold || profit > mostGold.profit) mostGold = batch
    }
    if (fastest && mostGold) results.push({ recipe, fastest, mostGold })
  }
  return results.sort((a, b) =>
    b.fastest.perMinute - a.fastest.perMinute || b.fastest.profit - a.fastest.profit ||
    a.recipe.name.localeCompare(b.recipe.name) || a.recipe.id - b.recipe.id)
}
