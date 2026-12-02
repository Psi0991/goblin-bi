import { useState } from 'react'
import { dateLabel, WalletBalance } from '../components/Display'
import { loadTrades, nearTarget, type TradeSample } from '../providers/tradeSample'
import type { MarketSnapshot } from '../providers/snapshot'

export function useTradeSample(snap: MarketSnapshot, id: number) {
  const [sample, setSample] = useState<TradeSample>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  async function load() {
    setLoading(true)
    setError('')
    try { setSample(await loadTrades(snap, id)) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setLoading(false) }
  }
  return { sample, loading, error, load }
}

function ItemTrades({ snap, id, target }: { snap: MarketSnapshot; id: number; target: number }) {
  const { sample, loading, error, load } = useTradeSample(snap, id)
  const tally = sample && nearTarget(sample, target)
  return <section className="trade-evidence" aria-label="Trades near target">
    <h3>Trades near <WalletBalance copper={target}/></h3>
    {tally && sample && <>
      <p><b>{tally.units.toLocaleString()} units</b> observed within 10% of target · {tally.confirmed} provider-confirmed
        {tally.unclassified > 0 && ' · ' + tally.unclassified + ' without a confirmation breakdown'}</p>
      <p className="hint">{sample.trades.length} price records · {sample.start ? dateLabel(new Date(sample.start).toISOString()) + ' – ' : ''}
        {dateLabel(new Date(sample.end).toISOString())}{sample.capped && ' · latest 200 records only'}. Ordinary gear trades are inferred.</p>
      {tally.levels.length > 0 && <details><summary>Units by trade price</summary>
        <dl className="econ-facts">{tally.levels.map(([price, units]) => <div key={price}><dt><WalletBalance copper={price}/></dt><dd>{units} units</dd></div>)}</dl>
      </details>}
    </>}
    {!sample && <button disabled={loading} onClick={load}>{loading ? 'Loading trade records…' : 'Load trades at this price'}</button>}
    {error && <p role="status" className="econ-warning">{error}</p>}
  </section>
}
export function TradeEvidence(props: { snap: MarketSnapshot; id: number; target: number | null }) {
  const { snap, id, target } = props
  if (!target) return null
  if (id <= 0 || snap.source !== 'blizzard' || !['us','eu'].includes(snap.region))
    return <p className="hint">{id <= 0 ? 'No suffix-specific trade records.' : 'Price-level trade records require a live US or EU house.'}</p>
  return <ItemTrades key={[snap.region,snap.auctionHouseId,id,snap.asOf].join('/')} snap={snap} id={id} target={target}/>
}
