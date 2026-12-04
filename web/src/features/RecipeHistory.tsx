import { useMemo, useState } from 'react'
import type { Item, Recipe, Scenario, Settings } from '../engine/economics'
import type { MarketSelection } from '../providers/snapshot'
import { amount, coinAmount, IconTile, Money, pct, Tip } from '../components/Display'
import { historyDays, historyLine } from './historyChart'
import { day, hour, profitBridge, recipeHistory, saleRangePosition, type HistoryPoint, type HistoryRange, type HistoryResolution } from './historyData'
import { EconomyItemLink } from '../components/EconomyItemLink'
import { useNavField } from './navigation'
import { useRecipeHistory } from './useHistory'

const modes = ['Sale, cost & profit', 'Demand & supply'] as const
type Mode = (typeof modes)[number]
type Metric = 'profit' | 'sale' | 'cost' | 'demand' | 'listed'
const metrics: Record<Mode, Metric[]> = {
  'Sale, cost & profit': ['sale', 'cost', 'profit'],
  'Demand & supply': ['demand', 'listed'],
}
const labels: Record<Metric | 'loss', string> = {
  profit: 'Profit / craft',
  loss: 'Loss / craft',
  sale: 'Sale value / craft',
  cost: 'Material cost / craft',
  demand: 'Inferred units / day',
  listed: 'Units listed',
}
const format = (n: number, units: boolean) =>
  units
    ? n.toLocaleString(undefined, { maximumFractionDigits: 1 })
    : Math.abs(n) < 100 && !Number.isInteger(n)
      ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) + 'c'
      : amount(n)
const dateParts = { weekday: 'short', month: 'short', day: 'numeric' } as const
const utcDate = new Intl.DateTimeFormat(undefined, { ...dateParts, timeZone: 'UTC' })
const localTime = new Intl.DateTimeFormat(undefined, {
  ...dateParts, hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
})
const localTick = new Intl.DateTimeFormat(undefined, { ...dateParts, hour: 'numeric' })
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' })

function HistoryMaterials({ inputs, items, prices, daily }: {
  inputs: HistoryPoint['inputs']; items: Record<number, Item>; prices: boolean; daily: boolean
}) {
  return <ul className="history-materials" aria-label="Materials per craft">
    {inputs.map(({ id, unit, quantity, source }) => {
      const item = items[id]
      return <li key={id}>
        {item ? <Tip item={item}><IconTile item={item}/></Tip> : <IconTile/>}
        <EconomyItemLink className="history-material-name" id={id} name={item?.name}/>
        <span className="history-material-quantity" aria-label={'Quantity ' + quantity}>×{quantity}</span>
        {prices && <span className="history-unit-price" title={source}>
          {unit === null ? '—' : format(unit, false) + (daily ? ' median each' : ' each')}
        </span>}
      </li>
    })}
  </ul>
}

function HistoryChart({
  points,
  mode,
  daily,
  items,
}: {
  points: HistoryPoint[]
  mode: Mode
  daily: boolean
  items: Record<number, Item>
}) {
  const keys = metrics[mode],
    units = mode === 'Demand & supply'
  const [cursor, move] = useState<number | null>(null)
  const left = 54, right = 416, top = 12, bottom = 150
  const chart = useMemo(() => {
    const step = daily ? day : hour
    const start = points[0].t, end = points[points.length - 1].t + step
    const timeX = (t: number) => left + (t - start) / (end - start) * (right - left)
    const x = (i: number) => timeX(points[i].t + step / 2)
    const values = points.flatMap((p) => keys.map((k) => p[k].value).filter((v) => v !== null))
    const low = Math.min(0, ...values), high = Math.max(low === 0 ? 1 : 0, ...values)
    const y = (v: number) => bottom - (v - low) / (high - low) * (bottom - top)
    const series = keys.map((key) => ({
      key, ...historyLine(points.map((p) => p[key].value), x, y, key === 'profit'),
    }))
    const days = historyDays(start, end, daily).map((band) => ({
      ...band, x: timeX(band.start), width: timeX(band.end) - timeX(band.start),
    }))
    const observed = points.map((p) => keys.some((k) => p[k].value !== null))
    // Keep a labeled break-even line even when a small loss is close to the bottom tick.
    const ticks = (low < 0 ? [high, low] : [high, high / 2])
      .filter((v) => Math.abs(y(v) - y(0)) > 12)
    return { x, y, ticks: [...ticks, 0], days, series, last: observed.lastIndexOf(true), count: observed.filter(Boolean).length }
  }, [points, keys, daily])
  const { x, y, last } = chart
  const i = cursor === null ? last : Math.min(cursor, points.length - 1),
    current = points[i]
  if (last < 0) return <>
    <p className="history-gap">No measurements for this view in the selected period.</p>
    <HistoryMaterials inputs={points[points.length - 1].inputs} items={items} prices={false} daily={daily}/>
  </>
  const timestamp = daily
    ? utcDate.format(current.t * 1000) + ' UTC'
    : localTime.format((current.observed ?? current.t) * 1000)
  const tickDate = daily ? utcDate : localTick
  const legend: (Metric | 'loss')[] = units ? keys : [...keys, 'loss']
  return (
    <>
      <div className={'history-legend' + (units ? '' : ' financial-legend')}>
        {legend.map((key) => (
          <span key={key}>
            <svg aria-hidden="true" width="26" height="8" viewBox="0 0 26 8" className={'history-series metric-' + key}>
              <path d="M1 4 H25" />
            </svg>
            {labels[key]}
          </span>
        ))}
        <small>
          {chart.count}/{points.length}{' '}
          {daily ? 'days' : 'hours'} with data
        </small>
      </div>
      <svg
        className="history-plot"
        viewBox="0 0 428 180"
        role="img"
        aria-label={mode + ' over time. Use the observation slider to inspect individual points.'}
        onPointerMove={(event) => {
          const svg = event.currentTarget,
            matrix = svg.getScreenCTM()
          if (!matrix) return
          const pos = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
          move(
            Math.max(
              0,
              Math.min(
                points.length - 1,
                Math.floor(((pos.x - left) / (right - left)) * points.length),
              ),
            ),
          )
        }}
      >
        {chart.days.map((band) => (
          <rect key={band.start} className={'history-day' + (band.alternate ? ' alternate' : '')}
            x={band.x} y={top} width={band.width} height={bottom - top} />
        ))}
        {chart.ticks.map((v) => (
          <g key={v}>
            <line className={v === 0 ? 'baseline' : 'grid-line'} x1={left} x2={right} y1={y(v)} y2={y(v)} />
            <text x={left - 5} y={y(v) + 4} textAnchor="end">
              {format(v, units)}
            </text>
          </g>
        ))}
        {chart.series.map(({ key, strokes, dots }) => (
          <g className={'history-series metric-' + key} key={key}>
            {strokes.map(({ d, negative }, j) => <path key={j} d={d} className={negative ? 'metric-loss' : undefined} />)}
            {dots.map(({ cx, cy, negative }) => negative ? (
              <polygon key={cx} className="metric-loss" fill="currentColor" points="-3,-2 3,-2 0,3" transform={`translate(${cx} ${cy})`} />
            ) : (
              <circle key={cx} cx={cx} cy={cy} r="2" fill="currentColor" />
            ))}
          </g>
        ))}
        {current && <line className="selected-line" x1={x(i)} x2={x(i)} y1={top} y2={bottom} />}
        {!daily && points.length > 24 && points.length <= 168 ? chart.days.filter((band) => band.width >= 28).map((band) => (
          <text key={band.start} x={band.x + band.width / 2} y="173" textAnchor="middle">
            {weekday.format(band.start * 1000)}
          </text>
        )) : (
          <>
            <text x={left} y="173">{tickDate.format(points[0].t * 1000)}</text>
            <text x={right} y="173" textAnchor="end">{tickDate.format(points.at(-1)!.t * 1000)}</text>
          </>
        )}
      </svg>
      <input
        className="history-cursor"
        type="range"
        aria-label="Inspect historical observation"
        min={0}
        max={points.length - 1}
        value={i}
        aria-valuetext={timestamp}
        onChange={(e) => move(Number(e.target.value))}
      />
      <div className="history-reading">
        <strong>{timestamp}</strong>
        {keys.map((k) => (
          <div className="line-item" key={k}>
            <span>{labels[k]} {current[k].value !== null && <small>{current[k].source}</small>}</span>
            <span className={k === 'profit' && current.profit.value !== null
              ? current.profit.value < 0 ? 'metric-loss' : 'metric-profit' : undefined}>
              {current[k].value === null ? '—' : format(current[k].value!, units)}
            </span>
          </div>
        ))}
        {!units && current.profit.value !== null && !daily && (
          <small>
            Auction fee {format(current.sale.value! - current.cost.value! - current.profit.value, false)}
          </small>
        )}
        <HistoryMaterials inputs={current.inputs} items={items} prices={!units} daily={daily}/>
        {units && current.demand.value !== null && (
          <small>
            {current.hours === null
              ? 'Daily inferred volume · measured hours unavailable'
              : (daily ? 'Minimum coverage · ' : 'Coverage · ') + current.hours + '/24 hours'}
          </small>
        )}
        {units && current.atAsk !== null && current.lowest !== null && (
          <small>
            {current.atAsk.toLocaleString()} units at the lowest ask of {format(current.lowest, false)}
          </small>
        )}
        {keys.every((k) => current[k].value === null) && <small>No observation</small>}
      </div>
    </>
  )
}

function ProfitWaterfall({ bridge, items }: {
  bridge: NonNullable<ReturnType<typeof profitBridge>>; items: Record<number, Item>
}) {
  let total = bridge.start
  const steps = [
    { label: 'Yesterday', from: 0, to: total, subtotal: true },
    ...[{ label: 'Sale price change', change: bridge.outputChange },
      ...bridge.materials.map(m => ({ label: items[m.id]?.name ?? 'Item ' + m.id, change: m.change }))].map(step => {
      const from = total
      total += step.change
      return { ...step, from, to: total, subtotal: false }
    }),
    { label: 'Today', from: 0, to: bridge.end, subtotal: true },
  ]
  const low = Math.min(0, ...steps.map(row => row.to)), high = Math.max(0, ...steps.map(row => row.to))
  const x = (value: number) => (value - low) / (high - low || 1) * 100
  return <ol className="profit-waterfall" aria-label="Change in projected profit per craft after auction fees">
    {steps.map((step, i) => <li key={i}>
      <span>{step.label}</span>
      <span className="waterfall-track" aria-hidden="true">
        <i className="waterfall-zero" style={{ left: x(0) + '%' }}/>
        <i className={'waterfall-bar ' + (step.subtotal ? 'total' : step.to < step.from ? 'loss' : 'gain')}
          style={{ left: x(Math.min(step.from, step.to)) + '%', width: Math.abs(x(step.to) - x(step.from)) + '%' }}/>
      </span>
      <Money value={step.to - step.from} positive={!step.subtotal}/>
    </li>)}
  </ol>
}

function deviationLabel(delta: number, mad: number) {
  const sign = delta < 0 ? '−' : delta > 0 ? '+' : ''
  if (!mad) return sign + coinAmount(Math.abs(delta))
  const multiples = Math.abs(delta) / mad
  const precision = multiples > 0 && multiples < 0.1 ? { maximumSignificantDigits: 1 }
    : { minimumFractionDigits: multiples ? 1 : 0, maximumFractionDigits: 1 }
  return sign + multiples.toLocaleString(undefined, precision) + ' MAD'
}

function SalePriceDeviation({ range, price, settings, loading }: {
  range: ReturnType<typeof recipeHistory>['saleRange']; price: number | null; settings: Settings; loading: boolean
}) {
  const basis = settings.saleMode === 'percentile' ? 'P' + settings.salePercentile + ' asks' : 'lowest asks'
  const heading = settings.saleMode === 'custom' ? 'Custom price vs. 7-day median' : 'Price vs. 7-day median'
  if (!range) return <section className="waterfall-range" aria-label={heading}>
    <h4>{heading}</h4><p className="hint">{loading ? 'Loading hourly prices…' : 'No hourly ' + basis + ' observed in the previous seven days.'}</p>
  </section>
  const { median, mad, low, high, hours } = range
  const position = price === null ? null : saleRangePosition(range, price)
  const score = price === null ? 'Price unavailable' : !mad && price === median ? 'At median' : deviationLabel(price - median, mad)
  const outside = price === null ? '' : price < low ? 'Below weekly low' : price > high ? 'Above weekly high' : ''
  const details = [
    (settings.saleMode === 'custom' ? 'Custom price ' : 'Current price ') + (price === null ? 'unavailable' : coinAmount(price)),
    'Median ' + coinAmount(median), 'Median absolute deviation ' + coinAmount(mad),
    'Low ' + coinAmount(low), 'High ' + coinAmount(high), hours + '/168 hours of ' + basis,
  ].join(' · ')
  return <section className="waterfall-range" aria-label={heading}>
    <details>
      <summary title={details}>
        <span className="sale-range-heading"><strong>{heading}</strong><b>{score}</b></span>
        <span className="sale-range-track" aria-hidden="true">
          {position !== null && <i style={{ left: position + '%' }}/>}
        </span>
        <span className="sale-range-bounds">
          <span><span className="sr-only">Observed low </span>{deviationLabel(low - median, mad)}</span>
          <span>Median</span>
          <span><span className="sr-only">Observed high </span>{deviationLabel(high - median, mad)}</span>
        </span>
        {outside && <small className="sale-range-outside">{outside}</small>}
      </summary>
      <p className="hint">{details}</p>
    </details>
  </section>
}

export function RecipeHistory({
  market,
  r,
  items,
  s,
  current, asOf,
  capture,
}: {
  market: MarketSelection
  r: Recipe
  items: Record<number, Item>
  s: Settings
  current?: Scenario
  asOf?: string | null
  capture: { revision: number; warning: string }
}) {
  const [range, setRange] = useNavField<HistoryRange>('recipeHistoryRange', 7, 'replace'),
    [mode, setMode] = useNavField<Mode>('recipeHistoryMode', modes[0], 'replace'),
    [resolution, setResolution] = useNavField<HistoryResolution>('recipeHistoryResolution', 'auto', 'replace')
  const data = useRecipeHistory(market, [r.outputId, ...r.reagents.map((m) => m.itemId)], capture.revision)
  const currentHour = Math.floor(Date.now() / (hour * 1000)) * hour
  const snapshotHour = asOf ? Math.floor(Date.parse(asOf) / (hour * 1000)) * hour : currentHour
  const history = useMemo(
    () => recipeHistory(data.records, r, items, s, range, currentHour, resolution, snapshotHour),
    [data.records, r, items, s, range, currentHour, resolution, snapshotHour],
  )
  const today = !!asOf && Math.floor(Date.parse(asOf) / (1000 * day)) === Math.floor(currentHour / day)
  const bridge = today && current && history.yesterday && profitBridge(history.yesterday, current, s.feeBps)
  const missed = range - history.observedDays
  const { persisted, eligible } = history.persistence
  return (
    <section className="inspect-block history-panel" aria-label="Recipe history">
      <div className="section-head">
        <h3>Market history</h3>
        <div className="segments">
          {([1, 7, 30, 90] as const).map((n) => (
            <button
              key={n}
              className={n === range ? 'active' : ''}
              aria-pressed={n === range}
              onClick={() => setRange(n)}
            >
              {n === 1 ? '24h' : n + 'd'}
            </button>
          ))}
        </div>
      </div>
      <div className="history-stats">
        <div>
          <small>Profit now</small>
          <Money value={current?.profit} positive />
        </div>
        <div>
          <small>{range}-day median profit</small>
          <span
            className={
              'money ' + (history.median === null ? 'unknown' : history.median < 0 ? 'negative' : 'positive')
            }
            title={history.median === null ? 'No matched days' : history.median + ' copper'}
          >
            {history.median === null ? '—' : format(history.median, false)}
          </span>
        </div>
      </div>
      <p>
        {history.observedDays
          ? 'Profitable on ' + history.profitableDays + ' of ' + history.observedDays + ' observed days'
          : 'No completed days with matched prices'}
        {missed > 0 ? ' · ' + missed + ' missing' : ''}
      </p>
      <div className="persistence-stat">
        <div className="line-item"><span>Profitability persistence</span>
          <strong>{pct(eligible ? persisted / eligible : null)}</strong></div>
        <small>{eligible
          ? `${persisted} of ${eligible} profitable days with a priced next day stayed profitable.`
          : 'Needs a profitable day followed by another priced, completed UTC day in this range.'}</small>
      </div>
      <label className="history-select">
        Chart
        <select aria-label="History chart" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
          {modes.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <label className="history-select">Resolution
        <select aria-label="Recipe history resolution" value={resolution} onChange={e => setResolution(e.target.value as HistoryResolution)}>
          <option value="auto">Automatic</option><option value="hourly">Hourly</option><option value="daily">Daily</option>
        </select>
      </label>
      <HistoryChart
        key={range + '/' + mode + '/' + resolution}
        points={history.points}
        daily={history.daily}
        mode={mode}
        items={items}
      />
      <small className="hint">
        {' '}
        {history.daily ? 'Daily summaries · UTC dates. ' : 'Hourly observations · local time. '}Typical profit
        gives each completed UTC day equal weight. Current fee, vendor prices and sale settings apply.
        {!history.daily && range > 30 && ' Hourly detail is retained for 30 days.'}
      </small>
      <section className="profit-bridge" aria-label="Profit change since yesterday">
        <div className="section-head"><h3>Profit change since yesterday</h3>
          {bridge && <Money value={bridge.end - bridge.start} positive/>}</div>
        {bridge && history.yesterday ? <>
          <ProfitWaterfall bridge={bridge} items={items}/>
          <p className="hint">Per craft, from {localTime.format(history.yesterday.t * 1000)} to {localTime.format(Date.parse(asOf!))}.
            Both use the selected prices and auction fee.</p>
        </> : <p className="hint">{!today || current?.profit == null ? 'A priced snapshot from today is needed for this comparison.'
          : data.loading ? 'Checking yesterday’s hourly prices…' : 'Yesterday has no hour with matching output and reagent prices.'}</p>}
        {today && <SalePriceDeviation range={history.saleRange} price={current?.sale ?? null} settings={s} loading={data.loading}/>}
      </section>
      {data.loading && <small role="status">Loading market history…</small>}
      {(data.error || capture.warning) && <small role="status">{data.error || capture.warning}</small>}
      <div className="history-credit">
        {['us', 'eu'].includes(market.region) ? (
          <>
            <a href="https://umbralmarket.com/forever" target="_blank" rel="noreferrer">
              Data by Umbral Market
            </a>{' '}
            ·{' '}
            <a href="https://auctionhouse.tk.gg/data/" target="_blank" rel="noreferrer">
              Auction House
            </a>{' '}
            · Blizzard
          </>
        ) : (
          'Blizzard · collected while Goblin BI is open'
        )}
      </div>
    </section>
  )
}
