import yields from '../data/disenchant.json'
import { economyId } from '../data/economyCatalog'
import { netRevenue, quote, type Book } from './economics'

const gear: Record<number, (number | string)[]> = yields.gear
type Band = typeof yields.bands[number]
type Outcome = Band['outcomes'][number]

// Bounds on losing rolls consistent with the observed quantity total and both observed extrema.
function lossCounts(m: Outcome, proceeds: number, unitCost: number) {
  const k = Math.ceil(unitCost / proceeds) - 1
  if (k < m.low) return [0, 0]
  if (k >= m.high) return [m.count, m.count]
  const count = m.count - 2, sum = m.total - m.low - m.high
  return [
    1 + Math.max(0, Math.ceil((count * (k + 1) - sum) / (k + 1 - m.low))),
    1 + Math.min(count, Math.floor((count * m.high - sum) / (m.high - k))),
  ]
}

export function disenchantValue(band: Band, book: Book, fee: number) {
  const outcomes = []
  let total = 0
  for (const m of band.outcomes) {
    const price = book.get(m.item)?.[0].unitPrice
    if (!price) return null
    const net = netRevenue(price, fee)
    total += m.total * net
    outcomes.push({ ...m, price, net })
  }
  return { mean: total / band.samples, outcomes }
}

export function disenchantRows(book: Book, fee: number, wallet: number, requested: number) {
  const values = yields.bands.map(band => disenchantValue(band, book, fee))
  const rows = []
  for (const [id, lots] of book) {
    const meta = gear[id]
    if (!meta) continue
    const band = yields.bands[Number(meta[0])], value = values[Number(meta[0])]
    if (!value) continue
    const eligible = lots.filter(l => !l.commodity && !l.modifiedGear && (!l.bonusId || economyId(l) !== null))
    const purchase = quote(eligible, requested)
    if (!purchase || purchase.cost > wallet) continue
    let low = 0, high = 0
    for (const take of purchase.takes) {
      const paid = take.cost / take.quantity
      for (const m of value.outcomes) {
        const [least, most] = lossCounts(m, m.net, paid)
        low += least * take.quantity
        high += most * take.quantity
      }
    }
    const rolls = band.samples * purchase.quantity
    rows.push({ id, name: String(meta[1]), band, purchase, value,
      profit: purchase.quantity * value.mean - purchase.cost, low: low / rolls, high: high / rolls })
  }
  return rows.sort((a, b) => b.profit - a.profit || a.name.localeCompare(b.name))
}
