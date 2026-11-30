import { listedSaleValue, type Listing } from '../engine/economics'
import { Money } from './Display'

const salePercentiles = [25, 50, 75, 95] as const

export function SalePrices({ listings, units = 1, planValue }: {
  listings?: Listing[]
  units?: number
  planValue?: number | null
}) {
  return <dl className="sale-prices" aria-label={units === 1 ? 'Unit asking prices' : 'Asking prices for ' + units + ' units'}>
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
}
