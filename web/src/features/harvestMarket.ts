import { items, type Harvest } from '../data/catalog'
import { marketSupply, type Book } from '../engine/economics'

export type HarvestSort = 'name' | 'price' | 'listed' | 'demand' | 'days'
export interface HarvestFilters {
  maxSkill: number | null
  includeUnranked: boolean
  category: string
  query: string
  sort: HarvestSort
  descending: boolean
}

export function harvestRows(entries: Harvest[], book: Book, demand: Record<string, number> | undefined,
  { maxSkill, includeUnranked, category, query, sort, descending }: HarvestFilters) {
  const needle = query.trim().toLowerCase()
  const rows = entries.flatMap(({ itemId, category: kind, sources }) => {
    if (category && category !== kind) return []
    const eligible = maxSkill === null ? sources : sources.filter(s => s.skill === undefined ? includeUnranked : s.skill <= maxSkill)
    if (!eligible.length) return []
    const item = items[itemId]
    if (![item.name, kind, ...eligible.map(s => s.name)].some(text => text.toLowerCase().includes(needle))) return []
    const listings = book.get(itemId)
    const supply = marketSupply(listings, demand?.[itemId])
    return [{ item, category: kind, sources: eligible, price: listings?.[0].unitPrice ?? null, ...supply }]
  })
  return rows.sort((a, b) => {
    const byName = a.item.name.localeCompare(b.item.name)
    if (sort === 'name') return descending ? -byName : byName
    const x = a[sort], y = b[sort]
    if (x == null || y == null) return x == null && y == null ? byName : x == null ? 1 : -1
    return (descending ? y - x : x - y) || byName
  })
}
