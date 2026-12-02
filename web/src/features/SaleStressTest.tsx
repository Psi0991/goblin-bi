import { useState } from 'react'
import { amount, Money, pct, WalletBalance } from '../components/Display'
import { saleStress } from '../engine/economics'
import type { MarketSnapshot } from '../providers/snapshot'
import { recentTradePrice } from '../providers/tradeSample'
import { useTradeSample } from './TradeEvidence'

export function SaleStressTest({ cost, crafts, outputQty, id, feeBps, planned, ask, snap }: {
  cost: number | null; crafts: number; outputQty: number; id: number; feeBps: number
  planned: number | null; ask?: number; snap: MarketSnapshot
}) {
  const model = saleStress(cost, crafts, outputQty, feeBps)
  const { sample, load, error, loading } = useTradeSample(snap, id)
  const recent = sample && recentTradePrice(sample, Date.now())
  const [testPrice, setTestPrice] = useState<number | null>(null)
  if (!model) return <section><h3>Sale-price stress test</h3>
    <p className="hint">{crafts ? 'A fully priced batch is needed to calculate break-even.' : 'Choose a craft quantity to test a sale price.'}</p></section>

  const { floor, maxPrice, profitAt } = model
  const marks = new Map<number, string[]>()
  function mark(price: number | null | undefined, label: string) {
    if (price != null && price <= maxPrice) marks.set(price, [...(marks.get(price) ?? []), label])
  }
  mark(floor, 'Break-even')
  mark(planned, 'Plan price')
  mark(ask, 'Lowest ask')
  mark(recent?.price, '7-day trade median')
  const prices = [...marks.keys()].sort((a, b) => a - b)
  const first = prices[0], last = prices[prices.length - 1]
  const pad = Math.max(1, Math.ceil((last - first || last) * 0.15))
  const min = Math.max(0, first - pad), max = Math.min(maxPrice, last + pad)
  const price = Math.max(min, Math.min(max, testPrice ?? planned ?? floor))
  const bottom = Math.min(0, profitAt(min)), top = Math.max(0, profitAt(max))
  const x = (p: number) => 60 + 264 * (p - min) / (max - min || 1)
  const y = (profit: number) => 106 - 82 * (profit - bottom) / (top - bottom || 1)
  const line = Array.from({ length: 65 }, (_, i) => {
    const p = min + Math.round((max - min) * i / 64)
    return (i ? 'L' : 'M') + x(p) + ' ' + y(profitAt(p))
  }).join(' ')
  const canLoad = snap.source === 'blizzard' && ['us', 'eu'].includes(snap.region)
  return <section className="sale-stress" aria-label="Sale-price stress test">
    <div className="section-head"><h3>Sale-price stress test</h3><span className="meta">{crafts * outputQty} units</span></div>
    {planned != null && planned > 0 && <p className="stress-summary">
      {planned >= floor ? <>The price can fall <b>{pct((planned - floor) / planned)}</b> before this batch loses gold.</>
        : <>The plan price is <b>{amount(floor - planned)}</b> per unit below break-even.</>}
    </p>}
    <svg className="stress-chart" viewBox="0 0 340 133" role="img" aria-label="Batch profit against unit sale price. Exact reference values appear below.">
      <text x="12" y="12">Batch profit</text>
      <text x="54" y={y(0) + 3} textAnchor="end">0c</text>
      {y(0) - y(top) > 14 && <text x="54" y={y(top) + 3} textAnchor="end">{amount(top)}</text>}
      {y(bottom) - y(0) > 14 && <text x="54" y={y(bottom) + 3} textAnchor="end">{amount(bottom)}</text>}
      <path className="stress-zero" d={'M60 ' + y(0) + ' H324'}/>
      <path className="stress-line" d={line}/>
      {prices.map(p => <circle key={p} className="stress-mark" cx={x(p)} cy={y(profitAt(p))} r="3.5"><title>{marks.get(p)!.join(' / ')} · {amount(p)} each</title></circle>)}
      <circle className="stress-cursor" cx={x(price)} cy={y(profitAt(price))} r="6"/>
      <text x="60" y="127">{amount(min)}</text><text x="192" y="127" textAnchor="middle">Unit sale price</text>
      <text x="324" y="127" textAnchor="end">{amount(max)}</text>
    </svg>
    <table className="stress-values"><thead><tr><th>Reference</th><th>Unit price</th><th>Batch profit</th></tr></thead>
      <tbody>{prices.map(p => <tr key={p}><th scope="row">{marks.get(p)!.join(' / ')}</th>
        <td><WalletBalance copper={p}/></td><td><Money value={profitAt(p)} positive/></td></tr>)}</tbody>
    </table>
    <label className="stress-slider">Test unit price
      <input type="range" min={min} max={max} step={1} value={price} aria-valuetext={amount(price)}
        onChange={e => setTestPrice(e.currentTarget.valueAsNumber)}/>
    </label>
    <div className="line-item"><span>At <WalletBalance copper={price}/> each</span><Money value={profitAt(price)} positive/></div>
    {canLoad && !sample && <button disabled={loading} onClick={load}>{loading ? 'Loading trade prices…' : 'Load recent trade prices'}</button>}
    {sample && <p className="hint">{recent ? 'Trade median uses ' + recent.units.toLocaleString() + ' observed units in the past 7 days.' : 'No trade records in the past 7 days.'}
      {' '}Reported trades include inferred sales.{sample.capped && ' Sample limited to the latest 200 records.'}</p>}
    {error && <p role="status" className="econ-warning">{error}</p>}
  </section>
}
