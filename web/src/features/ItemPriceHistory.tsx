import { useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { amount } from '../components/Display'
import { DAY, median, type Evidence, type MarketItem } from '../engine/economy'
import type { MarketSelection } from '../providers/snapshot'
import { useNavField } from './navigation'
import { itemPricePath } from './historyChart'
import { PriceHistoryPlot } from './PriceHistoryPlot'
import { PriceInspection } from './PriceInspection'
import { PriceDistributionChart } from './PriceDistributionChart'
import { PriceStatistics, statisticViews, WeekdayPrices, type StatisticView } from './PriceStatistics'
import type { PriceArchive } from './marketStatistics'

export type PriceHistorySource = { house: MarketSelection; revision: string }
const hour = 3600
const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const time = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })

export function ItemPriceHistory({ id, name, listing, days, now, source }: {
  id: number; name: string; listing?: MarketItem; days?: Evidence['days']; now: number; source?: PriceHistorySource
}) {
  const ask = listing?.ask
  const [view, setView] = useNavField<'Asking price' | StatisticView>('priceHistoryView', 'Asking price', 'replace')
  const [resolution, setResolution] = useNavField<'hourly' | 'daily'>('priceResolution', 'daily', 'replace')
  const [range, setRange] = useNavField('priceRange', 30, 'replace')
  const [seasonRange, setSeasonRange] = useNavField<number | 'all'>('seasonalityRange', 90, 'replace')
  const seasonal = view === 'Weekly seasonality'
  const hourly = resolution === 'hourly' && !seasonal
  const { region, rulesetId, auctionHouseId } = source?.house ?? {}
  const request = source ? [region, rulesetId, auctionHouseId, id, source.revision].join('/') : ''
  const [result, setResult] = useState<{ key: string; prices?: PriceArchive; loadingDepth?: boolean; error?: string }>()
  useEffect(() => {
    if (!request) return
    let active = true
    const args = { house: { region, rulesetId, auctionHouseId }, item: id }
    const read = () => invoke<PriceArchive>('economy_item_prices', args)
    async function load() {
      const cached = await read()
      // The native cache limits downloads to once per item per hour. A local price alone
      // doesn't tell us whether the preceding weeks have archived listing depth.
      if (active && id > 0 && (region === 'us' || region === 'eu')) {
        setResult({ key: request, prices: cached, loadingDepth: !cached.readings?.some(r => r.depth5 != null) })
        await invoke('history_backfill', args)
        if (active) return read()
      }
      return cached
    }
    void load()
      .then(prices => { if (active) setResult({ key: request, prices }) })
      .catch(error => { if (active) setResult(old => ({
        key: request, prices: old?.key === request ? old.prices : undefined, error: String(error),
      })) })
    return () => { active = false }
  }, [request, region, rulesetId, auctionHouseId, id])
  const current = result?.key === request ? result : undefined
  const archive = useMemo(() => current?.prices ?? { hours: [], days: days ?? [] }, [current?.prices, days])
  const daily = archive.days
  const today = Math.floor(now / DAY) * DAY
  const start = hourly ? Math.floor(now / hour) * hour - range * DAY + hour : today - range * DAY
  const end = hourly ? Math.max(now, start + 1) : today
  const samples: [number, number, boolean?][] = (hourly ? current?.prices?.hours ?? [] : daily)
    .filter(([t]) => t >= start && t <= end)
  const references = [7, 30].map(n => median(daily.filter(([t]) => t >= today - n * DAY && t < today).map(d => d[1])))
  const high = Math.max(1, ask ?? 0, ...references.map(p => p ?? 0), ...samples.map(d => d[1]))
  const left = 48, right = 345, top = 12, bottom = 105
  const x = (t: number) => left + (t - start) / (end - start) * (right - left)
  const y = (p: number) => bottom - p / high * (bottom - top)
  const historical = ask === undefined ? samples : samples.filter(([t]) => t < end)
  const path = itemPricePath(historical, ask === undefined ? undefined : [end, ask], hourly ? hour : DAY, x, y)
  const stamp = hourly ? time : date
  return <PriceInspection key={[region, rulesetId, auctionHouseId, id].join('/')}><figure>
    <figcaption>Price history <small>{hourly ? view === 'Asking price' ? 'Latest ask per hour' : 'Completed hours' : 'Completed days'} · UTC</small></figcaption>
    <div className="price-history-controls">
      <label className="price-chart-choice">Chart <select aria-label="Price history chart" value={view} onChange={e => setView(e.target.value as typeof view)}>
        {(['Asking price', ...statisticViews] as const).map(v => <option key={v}>{v}</option>)}
      </select></label>
      <label>Range <select aria-label="Price history range" value={seasonal ? seasonRange : range} onChange={e => {
        const value = e.target.value
        if (seasonal) setSeasonRange(value === 'all' ? 'all' : Number(value))
        else setRange(Number(value))
      }}>
        {seasonal ? <>
          {[30, 90, 180, 365].map(days => <option key={days} value={days}>{days}d</option>)}
          <option value="all">All history</option>
        </> : <><option value={1}>24h</option><option value={7}>7d</option><option value={30}>30d</option></>}
      </select></label>
      {view !== 'Weekly seasonality' && <label>Resolution <select aria-label="Price history resolution" value={resolution} onChange={e => setResolution(e.target.value as typeof resolution)}>
        <option value="hourly">Hourly</option><option value="daily">Daily</option>
      </select></label>}
    </div>
    {view === 'Asking price' ? <><PriceHistoryPlot key={[region, rulesetId, auctionHouseId, id, range, resolution].join('/')}
      name={name} hourly={hourly} start={start} end={end} left={left} right={right} top={top} bottom={bottom}
      historical={historical} ask={ask} readings={current?.prices?.readings} stamp={stamp}>
      {[0, high].map(p => <g key={p}>
        <line className="grid-line" x1={left} x2={right} y1={y(p)} y2={y(p)} />
        <text x={left - 4} y={y(p) + 3} textAnchor="end">{amount(p)}</text>
      </g>)}
      {references.map((p, i) => p !== null && <line key={i} className={i ? 'econ-long' : 'econ-short'}
        x1={left} x2={right} y1={y(p)} y2={y(p)}/>)}
      <path className="econ-price" d={path}/>
      {historical.map(([t, p, low]) => <circle key={t} data-time={t} className="econ-price-point" r="2" cx={x(t)} cy={y(p)}>
        <title>{stamp.format(t * 1000)} UTC · {amount(p)} · {hourly ? 'hourly ask' : low ? 'daily low' : 'typical ask'}</title>
      </circle>)}
      {ask !== undefined && <circle className="econ-now" data-time={end} cx={right} cy={y(ask)} r="3"><title>Current ask · {amount(ask)}</title></circle>}
      <text x={left} y="124">{stamp.format(start * 1000)}</text>
      <text x={right} y="124" textAnchor="end">{hourly ? stamp.format(end * 1000) : 'Today'}</text>
    </PriceHistoryPlot>
    <div className="econ-chart-key"><span>● Ask</span>
      {references.map((p, i) => <span key={i} className={i ? 'long-key' : 'short-key'}>
        {i ? '··· 30d ' : '– – 7d '}{p === null ? '—' : amount(p)}</span>)}
    </div></> : seasonal ? <WeekdayPrices history={daily} now={now} range={seasonRange}/>
      : <PriceStatistics key={view} view={view} archive={archive} now={now} range={range} hourly={hourly} formatter={stamp}/>}
    {current?.error ? <small role="status">{current.error}</small> : current?.loadingDepth ?
      <small role="status">Loading archived listing counts…</small> : !(seasonal ? daily : samples).length && (view === 'Asking price' || !source || !current) && <small role="status">
      {request && !current ? 'Reading item history…' : !source && !days ? 'Price history is available for live desktop markets.' :
        hourly ? 'No hourly observations for this item in this period.' : 'No completed days for this item in this period.'}
    </small>}
  </figure><PriceDistributionChart item={listing} name={name}/></PriceInspection>
}
