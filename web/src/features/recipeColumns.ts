export const columns = {
  profit: 'Profit / craft',
  cost: 'Mat. cost',
  roi: 'ROI',
  curve: 'Sensitivity',
  sale: 'Sale price',
  affordable: 'Affordable',
  crafts: 'Planned crafts',
  batchUnit: 'Batch profit / craft',
  purchases: 'Batch purchases',
  owned: 'Owned crafts',
  cash: 'Cash required',
  demand: 'Est. units/day',
  daysOfSupply: 'Days of supply',
  cooldown: 'Cooldown',
  perMinute: 'Profit / min',
  perSlot: 'Profit / slot',
  batch: 'Batch profit',
} as const

export type Column = keyof typeof columns
const shared: Column[] = ['demand', 'daysOfSupply', 'curve']
const perCraftDefaults: Column[] = ['profit', 'cost', 'roi', ...shared]
const budgetDefaults: Column[] = ['batch', 'crafts', 'purchases', ...shared]
export const perCraftOptions: Column[] = [...perCraftDefaults, 'sale', 'cash', 'cooldown', 'perMinute', 'perSlot']
export const budgetOptions: Column[] = [...budgetDefaults, 'batchUnit', 'affordable', 'owned', 'sale', 'cooldown']
export const columnLayoutVersion = 3

export function moveColumn(order: Column[], source: Column, target: Column): Column[] {
  const from = order.indexOf(source)
  const to = order.indexOf(target)
  if (from < 0 || to < 0 || from === to) return order
  const next = [...order]
  next.splice(from, 1)
  next.splice(to, 0, source)
  return next
}

export function readRecipeColumns(view: { cols?: unknown; budgetCols?: unknown; columnVersion?: unknown }) {
  const version = typeof view.columnVersion === 'number' ? view.columnVersion : 1
  const restore = (value: unknown, allowed: Column[], defaults: Column[]) => {
    const valid: Column[] = Array.isArray(value) ? value.filter((key) => allowed.includes(key)) : []
    if (!valid.length) return [...defaults]
    if (version < 2) valid.push('demand', 'curve')
    const demandIndex = valid.indexOf('demand')
    if (version < 3 && demandIndex !== -1 && !valid.includes('daysOfSupply'))
      valid.splice(demandIndex + 1, 0, 'daysOfSupply')
    return [...new Set(valid)]
  }

  return {
    perCraft: restore(view.cols, perCraftOptions, perCraftDefaults),
    budget: restore(view.budgetCols, budgetOptions, budgetDefaults),
  }
}
