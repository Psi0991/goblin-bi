import index from './economy-items.json'
import type { Listing } from '../engine/economics'

const goods: Record<number, string> = index.goods
const gear: Record<number, (string | number)[]> = index.gear
const suffixes: Record<number, string> = index.suffixes
const stride = 1_000_000

export function economyId(lot: Listing) {
  if (Object.hasOwn(goods, lot.itemId)) return lot.itemId
  const item = gear[lot.itemId]
  if (!item || lot.modifiedGear) return null
  if (item.length === 2) return lot.bonusId ? null : lot.itemId
  const bonus = lot.bonusId
  return bonus && bonus < stride && suffixes[bonus] && item.includes(bonus, 2)
    ? -(lot.itemId * stride + bonus)
    : null
}
export function economyItem(id: number) {
  const base = id < 0 ? Math.floor(-id / stride) : id
  const item = gear[base]
  const name = (item ? String(item[0]) : goods[base]) || 'Item #' + base
  return {
    base,
    name: id < 0 ? name + ' ' + suffixes[-id % stride] : name,
    quality: item
      ? ['Poor', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Artifact', 'Heirloom'][Number(item[1])]
      : undefined,
  }
}
