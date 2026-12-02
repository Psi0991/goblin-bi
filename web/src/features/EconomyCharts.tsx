import { amount } from '../components/Display'
import type { MarketItem } from '../engine/economy'
import { ItemPriceHistory, type PriceHistorySource } from './ItemPriceHistory'
import type { ScanRow } from './economyScan'

const left = 48,
  right = 345,
  top = 12,
  bottom = 105
export function EconomyCharts({ row, now, target, quantity, source }: {
  row: ScanRow; now: number; target: number; quantity: number; source: PriceHistorySource
}) {
  return <div className="econ-charts">
    <ItemPriceHistory id={row.item.id} name={row.item.name} listing={row.item} days={row.e.days} now={now} source={source}/>
    <AuctionDepth item={row.item} target={target} quantity={quantity}/>
  </div>
}

export function AuctionDepth({ item, target, quantity }: { item: MarketItem; target: number; quantity: number }) {
  const maxPrice = Math.max(item.ask + 1, Math.ceil(Math.max(item.ask * 1.25, target * 1.12)))
  const visible = item.tiers.filter((t) => t.price <= maxPrice)
  const maxUnits = visible.at(-1)?.cumulative ?? 1
  const xp = (p: number) => left + ((p - item.ask) / (maxPrice - item.ask)) * (right - left)
  const yu = (n: number) => bottom - (n / maxUnits) * (bottom - top)
  let depth = 'M' + left + ' ' + bottom
  for (const tier of visible) depth += ' H' + xp(tier.price) + ' V' + yu(tier.cumulative)
  depth += ' H' + right
  return (
      <figure>
        <figcaption>
          Auction depth <small>Cumulative units by ask</small>
        </figcaption>
        <svg
          viewBox="0 0 355 130"
          role="img"
          aria-label={item.total + ' units listed; ' + maxUnits + ' units through ' + amount(maxPrice)}
        >
          <path className="econ-depth-fill" d={depth + ' V' + bottom + ' Z'} />
          <path className="econ-depth" d={depth} />
          {target >= item.ask && (
            <line className="econ-short" x1={xp(target)} x2={xp(target)} y1={top} y2={bottom} />
          )}
          {quantity > 0 && quantity <= maxUnits && (
            <line className="econ-long" x1={left} x2={right} y1={yu(quantity)} y2={yu(quantity)} />
          )}
          <text x={left - 4} y={top + 3} textAnchor="end">
            {maxUnits.toLocaleString()}
          </text>
          <text x={left - 4} y={bottom} textAnchor="end">
            0
          </text>
          <text x={left} y="124">
            {amount(item.ask)}
          </text>
          <text x={right} y="124" textAnchor="end">
            {amount(maxPrice)}
          </text>
        </svg>
        <div className="econ-chart-key">
          <span className="short-key">– – Target {amount(target)}</span>
          {quantity > 0 && <span className="long-key">··· Buy {quantity.toLocaleString()} units</span>}
        </div>
        <details>
          <summary>Price tiers ({item.tiers.length})</summary>
          <div className="econ-tier-list">
            <table>
              <thead>
                <tr>
                  <th>Ask</th>
                  <th>Units</th>
                  <th>Cumulative</th>
                </tr>
              </thead>
              <tbody>
                {item.tiers.slice(0, 100).map((t) => (
                  <tr key={t.price}>
                    <td>{amount(t.price)}</td>
                    <td>{t.units}</td>
                    <td>{t.cumulative}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {item.tiers.length > 100 && <small>First 100 price tiers</small>}
          </div>
        </details>
      </figure>
  )
}
