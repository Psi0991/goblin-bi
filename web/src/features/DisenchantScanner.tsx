import { useMemo } from 'react'
import { useNavField } from './navigation'
import { EconomyItemLink } from '../components/EconomyItemLink'
import { Money, Numeric, pct } from '../components/Display'
import observed from '../data/disenchant.json'
import { disenchantRows } from '../engine/disenchant'
import { availableGold } from '../engine/economics'
import type { CraftInputs } from './CraftChains'

const risk = (low: number, high: number) => low === high ? pct(low) : pct(low) + '–' + pct(high)
export function DisenchantScanner({ items, book, s }: Pick<CraftInputs,'items'|'book'|'s'>) {
  const [query, search] = useNavField('disenchantQuery', '', 'replace')
  const [count, setCount] = useNavField('disenchantCount', 1, 'replace')
  const [focus, select] = useNavField<number | undefined>('disenchantItem', undefined)
  const wallet = availableGold(s)
  const rows = useMemo(() => disenchantRows(book, s.feeBps, wallet, count), [book, s.feeBps, wallet, count])
  const matches = rows.filter(r => (r.name + ' ' + r.band.label).toLowerCase().includes(query.trim().toLowerCase()))
  const row = matches.find(r => r.id === focus) ?? matches[0]
  return <div className="econ-grid opportunity-scan">
    <section className="panel econ-scan" aria-label="Disenchant scanner">
      <div className="econ-toolbar"><label>Find gear<input type="search" value={query} onChange={e => search(e.target.value)} placeholder="Item or gear bracket"/></label>
        <Numeric label="Items per batch" value={count} min={1} max={500} onChange={n => setCount(n ?? 1)}/></div>
      <p className="hint econ-status">{matches.length} affordable items · {observed.bands.length} observed gear brackets · Ranked by expected batch profit</p>
      <div className="econ-scroll opportunity-rows"><table className="econ-table" aria-label="Disenchant opportunities">
        <thead><tr><th>Gear</th><th>Batch cost</th><th>Expected profit</th><th>One-item loss</th></tr></thead>
        <tbody>{matches.map(r => <tr key={r.id} className={row === r ? 'current' : ''} onClick={() => select(r.id)}>
          <td><button className="econ-item" aria-pressed={row === r} onClick={() => select(r.id)}><span>{r.name}<small>{r.band.label}</small></span></button></td>
          <td><Money value={r.purchase.cost}/></td><td><Money value={r.profit} positive/></td><td>{risk(r.low,r.high)}</td>
        </tr>)}</tbody></table></div>
      {!row && <p className="econ-empty" role="status">No matching gear has a fundable batch, observed yields and prices for every material.</p>}
      <p className="hint econ-status">Observed yields adapted from <a href={observed.attribution.source} target="_blank" rel="noreferrer">Everloot</a> · <a href={observed.attribution.licenceUrl} target="_blank" rel="noreferrer">CC BY-SA 4.0</a></p>
    </section>
    {row && <aside className="panel econ-detail" aria-label="Disenchant details">
      <div className="econ-detail-head"><small>{row.band.label}</small><h2>{row.name}</h2><span>{row.band.samples} observed disenchants from {row.band.installs} installs</span></div>
      <dl className="econ-facts">
        <div><dt>Buy {row.purchase.quantity} {row.purchase.quantity === 1 ? 'item' : 'items'}</dt><dd><Money value={row.purchase.cost}/></dd></div>
        <div><dt>Expected proceeds per item</dt><dd><Money value={row.value.mean}/></dd></div>
        <div><dt>Expected batch profit</dt><dd><Money value={row.profit} positive/></dd></div>
        <div><dt>Estimated loss on one item</dt><dd>{risk(row.low,row.high)}</dd></div>
      </dl>
      <div className="econ-tier-list"><table><thead><tr><th>Material</th><th>Observed</th><th>Qty / drop</th><th>Net / unit</th></tr></thead>
        <tbody>{row.value.outcomes.map(m => <tr key={m.item}><th><EconomyItemLink id={m.item} name={items[m.item]?.name}/></th><td>{pct(m.count / row.band.samples)}</td>
          <td>{m.low === m.high ? m.low : m.low + '–' + m.high}</td><td><Money value={m.net}/></td></tr>)}</tbody></table></div>
      <p className="hint">Loss is estimated for a randomly chosen item in this purchase at its quoted cost. A range reflects incomplete quantity counts. Material values use the lowest asks after the fee on each unit.</p>
      <details><summary>Purchase lots</summary>{row.purchase.takes.map(t => <p key={t.auctionId}>Auction {t.auctionId} · {t.quantity} for <Money value={t.cost}/></p>)}</details>
    </aside>}
  </div>
}
