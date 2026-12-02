import {
  availableGold, batch, batchMaterials, craftLimits, emptyHolding, expectedSale, netRevenue,
  owned, percentiles, quote, scenario, type Book, type Item, type Recipe, type Settings,
} from './economics'

type Items = Record<number, Item>
type Step = { recipe: Recipe; count: number }

function addMaterials(bill: Map<number, number>, recipe: Recipe, count: number) {
  for (const part of recipe.reagents)
    bill.set(part.itemId, (bill.get(part.itemId) ?? 0) + count * part.quantity)
}

export function withinSkill(r: Recipe, caps: Record<string, number>) {
  return caps[r.profession] === undefined || (r.skill !== undefined && r.skill <= caps[r.profession])
}

function route(label: string, steps: Step[], bill: Map<number, number>, items: Items, book: Book, s: Settings) {
  const exit = steps[steps.length - 1]
  const reagents = Array.from(bill, ([itemId, quantity]) => ({ itemId, quantity })).filter(p => p.quantity > 0)
  const materials = batchMaterials({ ...exit.recipe, reagents }, items, book, s, 1)
  const price = expectedSale(exit.recipe, book, s)
  const gross = price === null ? null : price * exit.recipe.outputQty
  const proceeds = gross !== null && Number.isSafeInteger(gross) ? netRevenue(gross, s.feeBps) * exit.count : null
  const net = Number.isSafeInteger(proceeds) ? proceeds : null
  const cost = materials.cash === null || materials.opportunity === null ? null : materials.cash + materials.opportunity
  const profit = net !== null && cost !== null && Number.isSafeInteger(cost) ? net - cost : null
  const seconds = steps.every(v => v.recipe.craftSeconds) ?
    steps.reduce((n, v) => n + v.count * v.recipe.craftSeconds!, 0) : null
  const limits: string[] = []
  if (materials.cash === null) limits.push('Missing materials')
  else if (materials.cash > availableGold(s)) limits.push('Exceeds wallet')
  if (s.minutes !== null && (seconds === null || seconds > s.minutes * 60)) limits.push('Craft time limit')
  if (steps.reduce((n, step) => n + step.count, 0) > s.maxBatch) limits.push('Craft count limit')
  const uses = new Map<string, number>()
  for (const {recipe, count} of steps) {
    const { cooldownLimit, space } = craftLimits(recipe, items[recipe.outputId], s)
    const key = recipe.cooldownGroup ?? String(recipe.id)
    const total = (uses.get(key) ?? 0) + count
    uses.set(key, total)
    if (cooldownLimit !== null && total > cooldownLimit) limits.push('Cooldown limit')
    if (space !== null && count > space) limits.push('Output space limit')
  }
  return { label, steps, exit, price, net, cash: materials.cash, ownedValue: materials.opportunity,
    shopping: materials.shopping, profit, seconds, limits: [...new Set(limits)] }
}

export function craftRoutes(r: Recipe, recipes: Recipe[], items: Items, book: Book, s: Settings, count: number) {
  const base = new Map<number, number>()
  addMaterials(base, r, count)
  const finish = { recipe: r, count }
  const routes = [route('Buy materials', [finish], base, items, book, s)]
  for (const sub of recipes) {
    const id = sub.outputId, need = base.get(id)
    if (!need || id === r.outputId || !sub.reagents.length ||
        sub.reagents.some(p => p.itemId === id || p.itemId === r.outputId)) continue
    const held = Math.min(need, owned(s.inventory[id] ?? emptyHolding, s))
    const make = Math.ceil((need - held) / sub.outputQty)
    const material = items[id]?.name ?? sub.name
    if (make) {
      const bill = new Map(base)
      bill.set(id, held)
      addMaterials(bill, sub, make)
      routes.push(route('Make ' + material, [{recipe: sub, count: make}, finish], bill, items, book, s))
    }
    const countToSell = Math.ceil(need / sub.outputQty)
    const partBill = new Map<number, number>()
    addMaterials(partBill, sub, countToSell)
    routes.push(route('Sell ' + material, [{ recipe: sub, count: countToSell }], partBill, items, book, s))
  }
  return routes
}

export function recipePaybacks(recipes: Recipe[], items: Items, book: Book, s: Settings,
  demand: Record<string, number>, hours: Record<string, number>, share: number) {
  const known = new Set(s.known)
  return recipes.flatMap(recipe => {
    if (known.has(recipe.id) || !recipe.recipeItemIds?.length) return []
    const offers = recipe.recipeItemIds.flatMap(id => {
      if (owned(s.inventory[id] ?? emptyHolding, s) > 0) return [{id, cost: 0, units: 1, held: true}]
      const purchase = quote(book.get(id) ?? [], 1)
      return purchase ? [{id, cost: purchase.cost, units: purchase.quantity, held: false}] : []
    }).sort((a, b) => a.cost - b.cost)
    const teaching = offers[0]
    if (!teaching) return []
    const first = batch(recipe, items, book, s, 1)
    if (first.cash === null || first.profit === null || first.profit <= 0) return []
    const capital = teaching.cost + first.cash
    const crafts = Math.ceil(teaching.cost / first.profit)
    const units = crafts * recipe.outputQty
    const dailyUnits = demand[recipe.outputId]
    const rate = hours[recipe.outputId] >= 6 && dailyUnits > 0 ? dailyUnits * share / 100 : null
    const cooldownDays = recipe.cooldownSeconds ? Math.max(0, crafts - 1) * recipe.cooldownSeconds / 86400 : 0
    const sensitivity = percentiles.map(p => scenario(recipe, items, book, s, p).profit)
    return [{ recipe, teaching, cash: first.cash, profit: first.profit, sensitivity, crafts, units, capital,
      funded: capital <= availableGold(s), days: crafts === 0 ? 0 : rate === null ? null : Math.max(units / rate, cooldownDays) }]
  }).sort((a, b) => Number(b.funded) - Number(a.funded) ||
    a.crafts - b.crafts || a.capital - b.capital || a.recipe.name.localeCompare(b.recipe.name))
}
