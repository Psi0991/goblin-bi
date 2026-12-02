import { amount } from '../components/Display'
import { DAY } from '../engine/economy'
import type { ScanRow } from './economyScan'

const left = 48,
  right = 345,
  top = 12,
  bottom = 105
const shortDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})
const dayLabel = (t: number) => shortDate.format(t * 1000)
export function EconomyCharts({
  row,
  now,
  target,
  quantity,
}: {
  row: ScanRow
  now: number
  target: number
  quantity: number
}) {
  const { item, e, short, long } = row
  const today = Math.floor(now / DAY) * DAY,
    start = today - 30 * DAY
  const xs = (t: number) => left + ((t - start) / (30 * DAY)) * (right - left)
  const high = Math.max(1, item.ask, ...e.days.map((d) => d[1]))
  const yp = (p: number) => bottom - (p / high) * (bottom - top)
  const maxPrice = Math.max(item.ask + 1, Math.ceil(Math.max(item.ask * 1.25, target * 1.12)))
  const visible = item.tiers.filter((t) => t.price <= maxPrice)
  const maxUnits = visible.at(-1)?.cumulative ?? 1
  const xp = (p: number) => left + ((p - item.ask) / (maxPrice - item.ask)) * (right - left)
  const yu = (n: number) => bottom - (n / maxUnits) * (bottom - top)
  let depth = 'M' + left + ' ' + bottom
  for (const tier of visible) depth += ' H' + xp(tier.price) + ' V' + yu(tier.cumulative)
  depth += ' H' + right
  const path = e.days
    .map(([t, p], i) => (i && t - e.days[i - 1][0] === DAY ? 'L' : 'M') + xs(t) + ' ' + yp(p))
    .join(' ')
  return (
    <div className="econ-charts">
      <figure>
        <figcaption>
          Price history <small>30 completed days · UTC</small>
        </figcaption>
        <svg
          viewBox="0 0 355 130"
          role="img"
          aria-label={'Historical daily asking prices for ' + item.name + '. Current ask ' + amount(item.ask)}
        >
          {[0, high].map((v) => (
            <g key={v}>
              <line className="grid-line" x1={left} x2={right} y1={yp(v)} y2={yp(v)} />
              <text x={left - 4} y={yp(v) + 3} textAnchor="end">
                {amount(v)}
              </text>
            </g>
          ))}
          {[short.price, long.price].map(
            (p, i) =>
              p !== null && (
                <line
                  key={i}
                  className={i ? 'econ-long' : 'econ-short'}
                  x1={left}
                  x2={right}
                  y1={yp(p)}
                  y2={yp(p)}
                />
              ),
          )}
          <path className="econ-price" d={path} />
          {e.days.map(([t, p, low]) => (
            <circle key={t} className="econ-price-point" r="2" cx={xs(t)} cy={yp(p)}>
              <title>{dayLabel(t) + ' · ' + amount(p) + (low ? ' · daily low' : ' · typical ask')}</title>
            </circle>
          ))}
          <circle className="econ-now" cx={right} cy={yp(item.ask)} r="3">
            <title>Current ask · {amount(item.ask)}</title>
          </circle>
          <text x={left} y="124">
            {dayLabel(start)}
          </text>
          <text x={right} y="124" textAnchor="end">
            Now
          </text>
        </svg>
        <div className="econ-chart-key">
          <span>● Ask</span>
          <span className="short-key">– – 7d {short.price === null ? '—' : amount(short.price)}</span>
          <span className="long-key">··· 30d {long.price === null ? '—' : amount(long.price)}</span>
        </div>
        {e.days.length === 0 && <small>No completed days for this exact item yet.</small>}
      </figure>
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
    </div>
  )
}
