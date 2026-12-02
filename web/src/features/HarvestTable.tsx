import { useMemo, type RefObject } from 'react'
import { useNavField, updateLocation } from './navigation'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import type { Harvest } from '../data/catalog'
import { netRevenue, type Book } from '../engine/economics'
import type { MarketSnapshot } from '../providers/snapshot'
import { DailyDemand, DaysOfSupply, IconTile, Money, Numeric, Tip } from '../components/Display'
import { SalePrices, saleCurveDescription } from '../components/SalePrices'
import { harvestRows, type HarvestSort } from './harvestMarket'

interface Props {
  profession: string
  entries: Harvest[]
  book: Book
  snapshot: MarketSnapshot | null
  feeBps: number
  demandStale: boolean
  maxSkill: number | null
  changeSkill: (level: number | null) => void
  searchRef: RefObject<HTMLInputElement | null>
}

const pageSize = 12
const labels: Record<HarvestSort, string> = {
  name: 'Material', price: 'Sale price / unit', listed: 'Units listed', demand: 'Est. units/day', days: 'Days of supply',
}

function sourceLabel(source: Harvest['sources'][number]) {
  return source.name + (source.skill === undefined ? '' : ' · Skill ' + source.skill)
}

export function HarvestTable({ profession, entries, book, snapshot, feeBps, demandStale,
  maxSkill, changeSkill, searchRef }: Props) {
  const [query, setQuery] = useNavField(profession + '/query', '', 'replace')
  const [category, setCategory] = useNavField(profession + '/category', '', 'replace')
  const [sort, setSort] = useNavField<HarvestSort>(profession + '/sort', 'price', 'replace')
  const [descending, setDescending] = useNavField(profession + '/descending', true, 'replace')
  const [page, setPage] = useNavField(profession + '/page', 0, 'replace')
  const [includeUnranked, setIncludeUnranked] = useNavField(profession + '/unranked', profession === 'Fishing' || profession === 'Skinning', 'replace')
  const hasUnranked = entries.some(row => row.sources.some(s => s.skill === undefined))
  const categories = useMemo(() => [...new Set(entries.map(row => row.category))].sort(), [entries])
  const rows = useMemo(() => harvestRows(entries, book, snapshot?.demand, { maxSkill, includeUnranked, category, query, sort, descending }),
    [entries, book, snapshot, maxSkill, includeUnranked, category, query, sort, descending])
  const pages = Math.max(1, Math.ceil(rows.length / pageSize))
  const current = Math.min(page, pages - 1)
  const disenchant = profession === 'Enchanting'

  function sortHeader(key: HarvestSort) {
    return <th scope="col" aria-sort={sort === key ? descending ? 'descending' : 'ascending' : undefined}>
      <button title={key === 'price' ? saleCurveDescription : undefined} onClick={() => {
        setDescending(key === sort ? !descending : key !== 'name' && key !== 'days')
        setSort(key)
        setPage(0)
      }}>{labels[key]}{sort === key && <span aria-hidden="true">{descending ? '↓' : '↑'}</span>}</button>
    </th>
  }

  return <section className="panel harvest-panel" aria-labelledby="harvest-title">
    <div className="table-title"><h2 id="harvest-title">{disenchant ? 'Disenchanting materials' : profession + ' harvests'}</h2></div>
    {disenchant && <p className="budget-note">Disenchanting consumes the gear. Uncommon armor usually yields dust, uncommon weapons usually yield essences, and rare gear usually yields shards.</p>}
    <div className="table-tools harvest-tools">
      <label className="search"><Search size={15} />
        <input type="search" ref={searchRef} aria-label="Search materials and sources" placeholder="Search materials or sources…"
          value={query} onChange={e => { setQuery(e.target.value); setPage(0) }} /><kbd>/</kbd>
      </label>
      <select aria-label="Material type" value={category} onChange={e => { setCategory(e.target.value); setPage(0) }}>
        <option value="">All material types</option>
        {categories.map(name => <option key={name}>{name}</option>)}
      </select>
      <Numeric label="Max skill" value={maxSkill} nullable onChange={level => { changeSkill(level); setPage(0) }} />
    </div>
    {maxSkill !== null && <div className="budget-note harvest-limit">
      <span>Source skill ≤ {maxSkill}</span>
      {hasUnranked && <label><input type="checkbox" checked={includeUnranked}
        onChange={e => { setIncludeUnranked(e.target.checked); setPage(0) }} /> Include variable or unknown skill</label>}
      <button onClick={() => changeSkill(null)}>Clear skill limit</button></div>}
    <div className="scroll-x"><table className="harvest-table">
      <thead><tr>{sortHeader('name')}
        {sortHeader('price')}<th scope="col" title={'After the ' + feeBps / 100 + '% auction fee'}>Net / unit</th>
        <th scope="col" className="harvest-source">{disenchant ? 'Gear to disenchant' : 'Gathered from'}</th>
        {sortHeader('listed')}{sortHeader('demand')}{sortHeader('days')}</tr></thead>
      <tbody>{rows.slice(current * pageSize, (current + 1) * pageSize).map(row =>
        <tr key={row.item.id}>
          <td><Tip item={row.item}>
            <span className="harvest-item"><IconTile item={row.item} /><span>{row.item.name}<small>{row.category}</small></span></span>
          </Tip></td>
          <td><SalePrices listings={book.get(row.item.id)} /></td><td><Money value={row.price === null ? null : netRevenue(row.price, feeBps)} /></td>
          <td className="harvest-source">{row.sources.length === 1 ? sourceLabel(row.sources[0]) : <details>
            <summary>{sourceLabel(row.sources[0])} <span>+{row.sources.length - 1} more</span></summary>
            <ul>{row.sources.slice(1).map(s => <li key={s.name}>{sourceLabel(s)}</li>)}</ul>
          </details>}</td>
          <td>{snapshot ? row.listed.toLocaleString() : '—'}</td>
          <td><DailyDemand units={row.demand} hours={snapshot?.demandHours?.[row.item.id]} asOf={snapshot?.demandAsOf} stale={demandStale} /></td>
          <td><DaysOfSupply supply={row} stale={demandStale} /></td>
        </tr>)}</tbody>
    </table></div>
    {!rows.length && <p className="harvest-empty">No materials match these filters.</p>}
    <div className="pagination"><span>{rows.length} {rows.length === 1 ? 'material' : 'materials'}</span>
      <button aria-label="Previous materials" disabled={!current} onClick={() => updateLocation({ [profession + '/page']: current - 1 })}><ChevronLeft size={15} /></button>
      <b>{current + 1} / {pages}</b>
      <button aria-label="Next materials" disabled={current + 1 >= pages} onClick={() => updateLocation({ [profession + '/page']: current + 1 })}><ChevronRight size={15} /></button>
    </div>
  </section>
}
