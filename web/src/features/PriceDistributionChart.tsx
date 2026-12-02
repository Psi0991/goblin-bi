import { useMemo } from 'react'
import { amount } from '../components/Display'
import type { MarketItem } from '../engine/economy'
import { priceDistribution } from './priceDistribution'
import { percentiles } from '../engine/economics'
import { useInspectedPrice } from './PriceInspection'
import { historicalSplit, type InspectedPrice } from './distributionHistory'

const gold = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 })
const priceLabel = (copper: number) => copper >= 10000 ? gold.format(copper / 10000) + 'g' : amount(copper)

const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const time = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })

function observationLabel({ reading, hourly, price }: InspectedPrice) {
  if (reading && historicalSplit(reading))
    return hourly ? 'Recorded listing counts.' : 'Last snapshot with listing counts that day.'
  switch (reading?.kind) {
    case 'capture': return hourly ? 'Captured auction listings.' : 'Last full snapshot of the day.'
    case 'live': return hourly ? 'Recorded price percentiles.' : 'Last local percentile snapshot of the day.'
    case 'hour': return hourly ? 'Downloaded hourly summary.' : 'Last hourly summary of the day.'
    case undefined: return price === undefined ? 'No observation for this period.' : 'Only the asking price is available for this point.'
    default: return 'Only summary prices were recorded for this day.'
  }
}

export function PriceDistributionChart({ item, name = item?.name }: { item?: MarketItem; name?: string }) {
  const selection = useInspectedPrice()
  const live = useMemo(() => item && priceDistribution(item), [item])
  if (!selection && !live) return null
  const row = selection?.reading
  const split = row && historicalSplit(row)
  const bands = selection ? row?.bands?.map(([low, high, units]) => ({ low, high, units })) ?? [] : live!.bands
  const quantiles = selection ? percentiles.flatMap((p, i) => {
    const price = row?.quantiles[i]
    return price == null ? [] : [{ p, price }]
  }) : live!.quantiles
  const dailySummary = row && ['bulk', 'liveDay', 'hourDay'].includes(row.kind)
  const ask = row?.ask ?? selection?.price
  const askLabel = dailySummary ? 'Daily low' : row ? 'Lowest ask' : 'Chart price'
  const counts = bands.map(({ low, high, units }) => ({
    label: low === high ? priceLabel(low) : priceLabel(low) + '–' + priceLabel(high), value: units,
  }))
  if (split) counts.push(
    { label: split.nearAsk ? 'Within 5% of lowest ask' : 'At lowest ask', value: split.units },
    { label: split.nearAsk ? 'Over 5% above lowest ask' : 'Above lowest ask', value: split.above },
  )
  const summaryPrices = counts.length === 0 && ask !== undefined
  const bars = summaryPrices ? [{ label: askLabel, value: ask }, ...quantiles.map(({ p, price }) => ({
    label: (dailySummary ? 'Mean P' : 'P') + p, value: price,
  }))] : counts
  const peak = Math.max(1, ...bars.map(bar => bar.value))
  const stamp = row && (dailySummary ? date.format(row.bucket * 1000) : time.format(row.observed * 1000)) + ' UTC'
  return <figure className="price-distribution" aria-label={'Price distribution for ' + name}>
    <figcaption>Price distribution <small>{selection ? row ? stamp :
      (selection.hourly ? time : date).format(selection.t * 1000) + ' UTC' : 'Current listings'}</small></figcaption>
    {selection && <p className="hint">{observationLabel(selection)}</p>}
    {bars.length > 0 && <table aria-label={summaryPrices ? 'Recorded price statistics' : 'Listed units by unit price'}>
      <thead><tr><th scope="col">{summaryPrices ? 'Statistic' : 'Unit price'}</th>
        <th scope="col" colSpan={2}>{summaryPrices ? 'Unit price' : 'Listed units'}</th></tr></thead>
      <tbody>{bars.map(({ label, value }) => <tr key={label}>
        <th scope="row">{label}</th>
        <td className="distribution-track" aria-hidden="true">
          {value > 0 && <span style={{ width: (100 * value / peak) + '%' }}/>}
        </td>
        <td>{summaryPrices ? priceLabel(value) : value.toLocaleString()}</td>
      </tr>)}</tbody>
    </table>}
    {row && (!summaryPrices || row.listed != null) && <dl aria-label="Market observation">
      {!summaryPrices && <div><dt>{askLabel}</dt><dd>{priceLabel(row.ask)}</dd></div>}
      {row?.listed != null && <div><dt>{dailySummary ? 'Average units listed' : 'Units listed'}</dt><dd>{row.listed.toLocaleString()}</dd></div>}
      {!split && row.at_ask != null && <div><dt>Units at lowest ask</dt><dd>{row.at_ask.toLocaleString()}</dd></div>}
    </dl>}
    {!summaryPrices && quantiles.length > 0 && <dl aria-label="Unit price percentiles">{quantiles.map(({ p, price }) =>
      <div key={p}><dt>P{p}</dt><dd>{priceLabel(price)}</dd></div>)}</dl>}
  </figure>
}
