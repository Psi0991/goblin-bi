import { percentiles } from '../engine/economics'
import type { MarketItem } from '../engine/economy'

export type PriceBand = { low: number; high: number; units: number }
const maxBands = 8

export function priceDistribution({ tiers }: Pick<MarketItem, 'tiers'>) {
  const total = tiers[tiers.length - 1].cumulative
  let index = 0
  const quantiles = percentiles.map(p => {
    const rank = Math.ceil(total * p / 100)
    while (tiers[index].cumulative < rank) index++
    return { p, price: tiers[index].price }
  })
  if (tiers.length <= maxBands) {
    const bands = tiers.map(tier => ({ low: tier.price, high: tier.price, units: tier.units }))
    return { bands, quantiles }
  }

  const lowest = tiers[0].price
  const highest = tiers[tiers.length - 1].price
  // Give a distant tail a separate labeled bar so it can't compress the central prices into one band.
  const p5 = quantiles[0].price, p95 = quantiles[quantiles.length - 1].price
  const spread = Math.max(1, p95 - p5)
  const start = p5 - lowest > spread ? p5 : lowest
  const end = highest - p95 > spread ? p95 : highest
  const slots = maxBands - Number(start > lowest) - Number(end < highest)
  const width = Math.ceil((end - start + 1) / slots)
  const bands: PriceBand[] = []
  if (start > lowest) bands.push({ low: lowest, high: start - 1, units: 0 })
  for (let low = start; low <= end; low += width) {
    bands.push({ low, high: Math.min(low + width - 1, end), units: 0 })
  }
  if (end < highest) bands.push({ low: end + 1, high: highest, units: 0 })

  let band = 0
  for (const tier of tiers) {
    while (tier.price > bands[band].high) band++
    bands[band].units += tier.units
  }
  return { bands, quantiles }
}
