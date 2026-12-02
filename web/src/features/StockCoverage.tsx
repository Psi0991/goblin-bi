import { useMemo } from 'react'
import { IconTile } from '../components/Display'
import type { Item, Recipe, Settings } from '../engine/economics'
import type { MarketSnapshot } from '../providers/snapshot'
import { Check, type Setter } from './Controls'
import { updateLocation, useNavField } from './navigation'
import { stockCoverage, type ProposedBatch } from '../engine/stockCoverage'
import { RuleInput, useTradeRules } from './TradeRules'

const days = (n: number) => n > 0 && n < 0.1 ? '<0.1' : n.toLocaleString(undefined, { maximumFractionDigits: 1 })

export function StockCoverage({ recipes, items, s, set, snap, batches, batchLabel, preview }: {
  recipes: Recipe[]; items: Record<number, Item>; s: Settings; set: Setter; snap: MarketSnapshot | null
  batches: ProposedBatch[]; batchLabel: string; preview: boolean
}) {
  const [rules, setRules] = useTradeRules()
  const [query, search] = useNavField('coverageQuery', '', 'replace')
  const [page, setPage] = useNavField('coveragePage', 0, 'replace')
  const [desc, setDesc] = useNavField('coverageDescending', true, 'replace')
  const nowMinute = Math.floor(Date.now() / 60000)
  const rows = useMemo(() => stockCoverage(recipes, batches, s, snap, rules.share, nowMinute * 60000),
    [recipes, batches, s, snap, rules.share, nowMinute])
  const sorted = rows.filter(row => items[row.id]?.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
      if ((a.days === null) !== (b.days === null)) return a.days === null ? 1 : -1
      const diff = (a.days ?? 0) - (b.days ?? 0)
      return (desc ? -diff : diff) || items[a.id].name.localeCompare(items[b.id].name)
    })
  const last = Math.max(0, Math.ceil(sorted.length / 12) - 1), current = Math.min(page, last)
  return <div className="form-stack stock-coverage">
    <div className="tool-row coverage-controls">
      <label className="field">Find finished goods<input type="search" value={query} onChange={e => {search(e.target.value); setPage(0)}}/></label>
      <RuleInput label="Share of demand (%)" value={rules.share} rule="share" onChange={share => setRules({ ...rules, share })}/>
      <Check checked={s.useBank} onChange={v => set(old => ({ ...old, useBank: v }))}>Include bank</Check>
      <Check checked={s.useAlts} onChange={v => set(old => ({ ...old, useAlts: v }))}>Include alts</Check>
    </div>
    <div className="coverage-source"><strong>{batchLabel}</strong>
      {preview ? <button onClick={() => updateLocation({ coverageBatch: null, coveragePage: 0, coverageQuery: '' })}>Show planner batches</button>
        : <button onClick={() => updateLocation({ screen: 'Planner' })}>Open Planner</button>}</div>
    <p className="hint">Days of stock includes on-hand and posted units at your share of estimated house sales. Estimates require at least six hours of fresh demand data.</p>
    <div className="scroll-x"><table className="inventory-table" aria-label="Finished goods stock coverage">
      <thead><tr><th>Finished good</th><th>On hand</th><th>Posted</th><th>Your units/day</th>
        <th aria-sort={desc ? 'descending' : 'ascending'}><button onClick={() => {setDesc(!desc); setPage(0)}}>Days of stock {desc ? '↓' : '↑'}</button></th>
        <th>Batch units</th><th>Added days</th></tr></thead>
      <tbody>{sorted.slice(current * 12, (current + 1) * 12).map(row => <tr key={row.id}>
        <td><span className="item-name"><IconTile item={items[row.id]}/>{items[row.id].name}</span></td>
        <td>{row.onHand}</td><td>{row.posted}</td><td title={row.hours == null ? undefined : row.hours + '/24 observed hours'}>
          {row.rate === null ? row.reason === 'No observed sales' ? '0' : '—' : days(row.rate)}</td>
        <td>{row.days === null ? <span className="meta">{row.reason}</span> : days(row.days)}</td>
        <td>{row.added}</td><td>{row.extraDays === null ? (row.added ? '—' : '0') : days(row.extraDays)}</td>
      </tr>)}</tbody>
    </table></div>
    {!sorted.length && <p className="empty">{rows.length ? 'No finished goods match your search.' : 'No finished goods in the included holdings or proposed batches.'}</p>}
    {last > 0 && <div className="pagination"><span>Page {current + 1} of {last + 1}</span>
      <button disabled={!current} onClick={() => setPage(current - 1)}>Previous</button>
      <button disabled={current === last} onClick={() => setPage(current + 1)}>Next</button>
    </div>}
  </div>
}
