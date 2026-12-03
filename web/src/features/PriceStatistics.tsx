import { useMemo, useState, type ReactNode } from 'react'
import { pct } from '../components/Display'
import { DAY } from '../engine/economy'
import { historyLine } from './historyChart'
import { correlation, priceStatistics, supplyPairs, weeklySeasonality, type PriceArchive, type PricePair } from './marketStatistics'

export const statisticViews = ['Rolling median & MAD', 'Price momentum', 'Mean reversion frequency',
  'Price autocorrelation', 'Weekly seasonality', 'Price and supply correlation'] as const
export type StatisticView = typeof statisticViews[number]
type Points = ReturnType<typeof priceStatistics>['points']
type Stamp = (t: number) => string

const right = 343, top = 20, bottom = 105
const copper = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const silver = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 })
const gold = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 })
const price = (n: number) => n >= 10000 ? gold.format(n / 10000) + 'g'
  : n >= 100 ? silver.format(n / 100) + 's' : copper.format(n) + 'c'

function DataTable({ headers, children }: { headers: string[]; children: () => ReactNode }) {
  const [open, setOpen] = useState(false)
  return <details className="stat-data" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>View observations</summary>
    {open && <div className="econ-tier-list"><table>
      <thead><tr>{headers.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{children()}</tbody>
    </table></div>}
  </details>
}

function domain(values: number[], padding: number): [number, number] {
  const min = Math.min(...values), max = Math.max(...values)
  return min === max ? [min - padding, max + padding] : [min, max]
}

function Trend({ points, rolling, stamp, lookback }: {
  points: Points; rolling: boolean; stamp: Stamp; lookback: string
}) {
  const values = points.map(p => rolling ? p.center : p.momentum)
  const last = values.map(v => v !== null).lastIndexOf(true)
  if (last < 0) return <p className="history-gap">{rolling
    ? 'Needs three observed asks within the trailing ' + lookback + '.'
    : 'Needs an observed ask and a price exactly ' + lookback + ' earlier.'}</p>
  const bounds = rolling ? points.flatMap(p => p.center === null || p.mad === null
    ? (p.ask === null ? [] : [p.ask]) : [p.ask!, p.center - p.mad, p.center + p.mad])
    : [0, ...values.filter(v => v !== null)]
  const [low, high] = domain(bounds, rolling ? 1 : 0.01)
  const label = rolling ? price : pct
  const left = Math.max(52, 8 + 6 * Math.max(label(low).length, label(high).length))
  const dx = (right - left) / points.length
  const x = (i: number) => left + (i + 0.5) * dx
  const y = (v: number) => bottom - (v - low) / (high - low) * (bottom - top)
  const line = historyLine(values, x, y, false)
  const ticks = [low, high]
  if (low < 0 && high > 0 && Math.min(y(low) - y(0), y(0) - y(high)) > 13) ticks.push(0)
  const point = points[last]
  return <>
    <div className="stat-reading"><strong>{label(values[last]!)}</strong>
      {rolling && <span>Median · MAD {price(point.mad!)}</span>}
      <small>{stamp(point.t)} UTC</small></div>
    <svg viewBox="0 0 355 130" role="img" aria-label={rolling
      ? 'Rolling median asking price with a band of one median absolute deviation'
      : 'Percentage change in asking price over ' + lookback}>
      {ticks.map(v => <g key={v}><line className={v === 0 ? 'baseline' : 'grid-line'} x1={left} x2={right} y1={y(v)} y2={y(v)}/>
        <text x={left - 4} y={y(v) + 3} textAnchor="end">{label(v)}</text></g>)}
      {rolling && points.map((p, i) => <g key={p.t}>
        {p.center !== null && p.mad !== null && <rect className="stat-band" x={x(i) - dx / 2} width={dx}
          y={y(p.center + p.mad)} height={y(p.center - p.mad) - y(p.center + p.mad)}/>}
        {p.ask !== null && <circle className="stat-ask" cx={x(i)} cy={y(p.ask)} r="1.6"/>}
      </g>)}
      {line.strokes.map((s, i) => <path key={i} className="econ-price" d={s.d}/>)}
      {line.dots.map(p => <circle key={p.cx} className="econ-price-point" cx={p.cx} cy={p.cy} r="2.4"/>)}
      <text x={left} y="124">{stamp(points[0].t)}</text>
      {points.length > 1 && <text x={right} y="124" textAnchor="end">{stamp(points.at(-1)!.t)}</text>}
    </svg>
    {rolling && <div className="econ-chart-key stat-legend"><span>Rolling median</span>
      <span className="stat-band-key">±1 MAD</span><span className="stat-ask-key">Ask</span></div>}
    <p className="hint">{rolling
      ? 'Median and median absolute deviation of observed asks over ' + lookback + ', with at least three prices.'
      : 'Change from the ask exactly ' + lookback + ' earlier.'}</p>
    <DataTable headers={rolling ? ['UTC', 'Ask', 'Median', 'MAD', 'Prices'] : ['UTC', 'Ask', 'Momentum']}>
      {() => points.filter(p => p.ask !== null).map(p => <tr key={p.t}>
        <th scope="row">{stamp(p.t)}</th><td>{price(p.ask!)}</td>
        {rolling ? <><td>{p.center === null ? '—' : price(p.center)}</td>
          <td>{p.mad === null ? '—' : price(p.mad)}</td><td>{p.count}</td></> : <td>{pct(p.momentum)}</td>}
      </tr>)}
    </DataTable>
  </>
}

function PairChart({ pairs, supply, hourly, stamp }: { pairs: PricePair[]; supply: boolean; hourly: boolean; stamp: Stamp }) {
  const r = correlation(pairs)
  const unit = hourly ? 'hour' : 'day'
  const xLabel = supply ? 'Listed units' : 'Previous ask'
  const formatX = supply ? (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 1 }) : price
  const summaries = pairs.filter(p => p.dailySummary).length
  return <>
    <div className="stat-reading"><strong>{r === null ? '—' : r.toFixed(2)}</strong>
      <span>Pearson r</span><small>{pairs.length} paired observations</small></div>
    <p className="hint">{supply ? hourly ? 'Ask and listed units from the same hourly observation.'
      : 'Daily medians of asks and listed units from matched hours.' : 'Asking prices one ' + unit + ' apart.'}
      {summaries > 0 && ` ${summaries} archived daily ${summaries === 1 ? 'point uses' : 'points use'} the daily low and average supply.`}</p>
    {r === null && <p className="hint">{pairs.length < 3 ? 'The coefficient needs at least three pairs.'
      : 'The coefficient is undefined when either series is constant.'}</p>}
    {pairs.length > 0 && <>
      <Scatter pairs={pairs} xLabel={xLabel} formatX={formatX} stamp={stamp}/>
      <DataTable headers={['UTC', xLabel, 'Ask']}>{() => pairs.map(p => <tr key={p.t}>
        <th scope="row">{stamp(p.t)}{p.dailySummary && ' · daily low'}</th><td>{formatX(p.x)}</td><td>{price(p.y)}</td>
      </tr>)}</DataTable>
    </>}
  </>
}

function Scatter({ pairs, xLabel, formatX, stamp }: {
  pairs: PricePair[]; xLabel: string; formatX: (v: number) => string; stamp: Stamp
}) {
  const [xlow, xmax] = domain(pairs.map(p => p.x), 1), [ymin, ymax] = domain(pairs.map(p => p.y), 1)
  const xmin = Math.max(0, xlow)
  const left = Math.max(52, 8 + 6 * Math.max(price(ymin).length, price(ymax).length))
  const x = (v: number) => left + (v - xmin) / (xmax - xmin) * (right - left)
  const y = (v: number) => bottom - (v - ymin) / (ymax - ymin) * (bottom - top)
  return <svg viewBox="0 0 355 145" role="img" aria-label={'Asking price by ' + xLabel.toLowerCase()}>
    <text x={left} y="11">Asking price</text>
    {[ymin, ymax].map(v => <g key={v}><line className="grid-line" x1={left} x2={right} y1={y(v)} y2={y(v)}/>
      <text x={left - 4} y={y(v) + 3} textAnchor="end">{price(v)}</text></g>)}
    {pairs.map(p => <circle key={p.t} className="stat-pair" cx={x(p.x)} cy={y(p.y)} r="2.8">
      <title>{stamp(p.t)} UTC · {xLabel} {formatX(p.x)} · Ask {price(p.y)}</title>
    </circle>)}
    <text x={left} y="122">{formatX(xmin)}</text><text x={right} y="122" textAnchor="end">{formatX(xmax)}</text>
    <text x={(left + right) / 2} y="137" textAnchor="middle">{xLabel}</text>
  </svg>
}

export function WeekdayPrices({ history, now, range }: { history: PriceArchive['days']; now: number; range: number | 'all' }) {
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const groups = weeklySeasonality(history, now, range)
  const observed = groups.reduce((sum, group) => sum + group.count, 0)
  const max = Math.max(1, ...groups.map(g => g.price ?? 0))
  return <>
    <p className="hint">Median asking price by UTC weekday. Each weekday needs two observed weeks.</p>
    <table className="seasonality" aria-label="Median asking price by UTC weekday">
      <thead><tr><th>Weekday</th><th colSpan={2}>Median ask</th><th>Days</th></tr></thead>
      <tbody>{groups.map((g, i) => <tr key={i}><th scope="row">{weekdays[i]}</th>
        <td className="distribution-track" aria-hidden="true">{g.price !== null && <span style={{ width: 100 * g.price / max + '%' }}/>}</td>
        <td>{g.price === null ? '—' : price(g.price)}</td><td>{g.count}</td></tr>)}</tbody>
    </table>
    <small>{range === 'all' ? observed + ' observed ' + (observed === 1 ? 'day' : 'days') + ' in the archive.'
      : observed + ' of ' + range + ' completed days observed.'}</small>
  </>
}

export function PriceStatistics({ view, archive, now, range, hourly, formatter }: {
  view: Exclude<StatisticView, 'Weekly seasonality'>; archive: PriceArchive; now: number; range: number; hourly: boolean; formatter: Intl.DateTimeFormat
}) {
  const stats = useMemo(() => priceStatistics(archive, now, range, hourly), [archive, now, range, hourly])
  const stamp: Stamp = t => formatter.format(t * 1000)
  const lookback = hourly ? '24 hours' : '7 days'
  if (view === 'Price and supply correlation') {
    const step = hourly ? 3600 : DAY, end = Math.floor(now / step) * step
    return <PairChart pairs={supplyPairs(archive, end - range * DAY, end, hourly)} supply hourly={hourly} stamp={stamp}/>
  }
  if (view === 'Price autocorrelation') return <PairChart pairs={stats.lagPairs} supply={false} hourly={hourly} stamp={stamp}/>
  if (view === 'Mean reversion frequency') {
    const events = stats.reversions, crossed = events.filter(e => e.crossed).length
    return <>
      <div className="stat-reading"><strong>{pct(events.length ? crossed / events.length : null)}</strong>
        <span>{crossed} of {events.length} off-mean transitions</span></div>
      <p className="hint">How often the next {hourly ? 'hour' : 'day'} reached or crossed the previous period’s trailing mean.
        The mean uses {lookback} with at least three observed asks.</p>
      {events.length > 0 ? <DataTable headers={['UTC', 'Prior ask', 'Prior mean', 'Next ask', 'Reverted']}>
        {() => events.map(e => <tr key={e.t}><th scope="row">{stamp(e.t)}</th><td>{price(e.from)}</td>
          <td>{price(e.mean)}</td><td>{price(e.to)}</td><td>{e.crossed ? 'Yes' : 'No'}</td></tr>)}
      </DataTable> : <small>No off-mean period with an observed next {hourly ? 'hour' : 'day'} in this range.</small>}
    </>
  }
  return <Trend points={stats.points} rolling={view === 'Rolling median & MAD'} stamp={stamp} lookback={lookback}/>
}
