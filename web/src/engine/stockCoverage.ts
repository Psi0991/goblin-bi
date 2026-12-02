import { emptyHolding, owned, type Recipe, type Settings } from './economics'
import { isSnapshotStale, type MarketSnapshot } from '../providers/snapshot'

export type ProposedBatch = { recipe: Recipe; count: number }
export function stockCoverage(recipes: Recipe[], batches: ProposedBatch[], s: Settings,
  snap: MarketSnapshot | null, share: number, now: number) {
  const proposed = new Map<number, number>()
  for (const { recipe, count } of batches)
    proposed.set(recipe.outputId, (proposed.get(recipe.outputId) ?? 0) + recipe.outputQty * count)
  const stale = isSnapshotStale({ asOf: snap?.demandAsOf ?? null }, now)
  return [...new Set(recipes.map(r => r.outputId))].flatMap(id => {
    const holding = s.inventory[id] ?? emptyHolding
    const onHand = owned(holding, s), posted = holding.auctions, added = proposed.get(id) ?? 0
    if (!onHand && !posted && !added) return []
    const volume = snap?.demand?.[id], hours = snap?.demandHours?.[id]
    const reason = volume === undefined ? 'No demand data' : stale ? 'Stale demand'
      : (hours ?? 0) < 6 ? 'Insufficient hours' : volume === 0 ? 'No observed sales' : ''
    const rate = reason || volume === undefined ? null : volume * share / 100
    return [{ id, onHand, posted, added, reason, hours, rate,
      days: rate === null ? null : (onHand + posted) / rate, extraDays: rate === null ? null : added / rate }]
  })
}
