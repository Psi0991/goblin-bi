import { useMemo } from 'react'
import { listedSaleValue, salePricePercentiles, type Listing } from '../engine/economics'
import { Money } from './Display'

const salePercentiles = [25, 50, 75, 95] as const

export const saleCurveDescription = 'The line runs from the lowest ask to P95. Height shows asking price. A flat stretch means those listed units share a price.'

function percentilePath(listings?: Listing[]) {
  const prices = salePricePercentiles(listings)
  if (!prices.length) return ''
  // Keep a narrow price spread visually narrow, even if the difference is a single copper.
  const ceiling = Math.max(2 * prices[50], prices[95])
  return prices.map((price, p) => {
    if (p > 0 && p < 95 && price === prices[p - 1] && price === prices[p + 1]) return ''
    const y = 96 - 92 * price / ceiling
    return (p === 0 ? 'M' : 'L') + p + ' ' + y.toFixed(3)
  }).join('')
}

export function SalePrices({ listings, units = 1, planValue }: {
  listings?: Listing[]
  units?: number
  planValue?: number | null
}) {
  const path = useMemo(() => percentilePath(listings), [listings])
  return <div className="sale-price-cell" title={path ? saleCurveDescription : undefined}>
    {path && <svg className="sale-distribution" role="img" aria-label={saleCurveDescription} focusable="false"
      viewBox="0 0 95 100" preserveAspectRatio="none">
      <path d={path} vectorEffect="non-scaling-stroke" />
    </svg>}
    <dl className="sale-prices" aria-label={units === 1 ? 'Unit asking prices' : 'Asking prices for ' + units + ' units'}>
      <div className="sale-lowest">
        <dt>Lowest</dt><dd><Money value={listedSaleValue(listings, units)} /></dd>
      </div>
      {salePercentiles.map(p => <div className="sale-percentile" key={p}
        title={p + '% of listed units are at or below this unit price' + (units === 1 ? '.' : ', shown for ' + units + ' units.')}>
        <dt>P{p}</dt><dd><Money value={listedSaleValue(listings, units, p)} /></dd>
      </div>)}
      {planValue !== undefined && <div className="sale-model" title="Sale value used for profit and production estimates">
        <dt>Plan price</dt><dd><Money value={planValue} /></dd>
      </div>}
    </dl>
  </div>
}
