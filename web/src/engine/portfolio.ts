import {
  batch,
  emptyHolding,
  production,
  type Book,
  type Item,
  type Recipe,
  type Settings,
} from './economics'

// One pass in the user's priority order. Never reinvest projected sales.
export function allocate(
  ordered: Recipe[],
  items: Record<number, Item>,
  original: Book,
  settings: Settings,
  demand: Record<string, number> = {},
) {
  const s: Settings = structuredClone(settings)
  const book = new Map(original)
  const committed: Record<number, number> = {}
  let remainingSeconds = s.minutes === null ? null : s.minutes * 60
  const result: { recipe: Recipe; count: number; cash: number; profit: number }[] = []
  for (const r of ordered) {
    if (s.maxBatch < 1) break
    const priorOutput = committed[r.outputId] ?? 0
    const plan = production(r, items, book, s, demand[r.outputId], priorOutput)
    if (!plan.recommended) continue
    const b = batch(r, items, book, s, plan.recommended)
    if (b.cash === null || b.profit === null) continue
    result.push({ recipe: r, count: b.count, cash: b.cash, profit: b.profit })
    for (const part of b.shopping) {
      const h = (s.inventory[part.itemId] ??= { ...emptyHolding })
      h.bags -= part.fromBags
      h.bank -= part.fromBank
      h.alts -= part.fromAlts
      h.bags += part.purchase!.quantity - part.missing
      const takes = new Map(
        part
          .purchase!.takes.filter((t) => t.auctionId !== null)
          .map((t) => [String(t.commodity) + t.auctionId, t]),
      )
      if (takes.size)
        book.set(
          part.itemId,
          (book.get(part.itemId) ?? []).flatMap((row) => {
            const take = takes.get(String(row.commodity) + row.auctionId)
            if (!take) return [row]
            return row.quantity === take.quantity
              ? []
              : [{ ...row, quantity: row.quantity - take.quantity, buyout: row.buyout - take.cost }]
          }),
        )
    }
    const out = (s.inventory[r.outputId] ??= { ...emptyHolding })
    const stack = items[r.outputId]?.stackSize
    if (s.slots !== null && stack)
      s.slots -=
        Math.ceil((out.bags + priorOutput + b.count * r.outputQty) / stack) -
        Math.ceil((out.bags + priorOutput) / stack)
    committed[r.outputId] = priorOutput + b.count * r.outputQty
    const group = r.cooldownGroup ?? String(r.id)
    if (plan.cooldownLimit !== null) s.cooldowns[group] = plan.cooldownLimit - b.count
    if (remainingSeconds !== null) {
      remainingSeconds -= b.count * (r.craftSeconds ?? 0)
      s.minutes = remainingSeconds / 60
    }
    s.capital -= b.cash
    s.maxBatch -= b.count
  }
  return result
}
