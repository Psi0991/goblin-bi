import { useMemo } from 'react'
import { useNavField } from './navigation'
import { EconomyItemLink } from '../components/EconomyItemLink'
import { Money, Numeric } from '../components/Display'
import { craftRoutes } from '../engine/craftRoutes'
import type { Book, Item, Recipe, Settings } from '../engine/economics'
import type { MarketSnapshot } from '../providers/snapshot'
import { Check } from './Controls'
import { TradeEvidence } from './TradeEvidence'

export type CraftInputs = { recipes: Recipe[]; items: Record<number, Item>; book: Book; s: Settings; snap: MarketSnapshot }

export function CraftChains({ recipes, items, book, s, snap }: CraftInputs) {
  const [search, setSearch] = useNavField('chainQuery', '', 'replace')
  const [focus, select] = useNavField<number | undefined>('chainRecipe', undefined)
  const [knownOnly, setKnown] = useNavField('chainKnown', false, 'replace')
  const [count, setCount] = useNavField('chainCount', 1, 'replace')
  const eligible = useMemo(() => recipes.filter(r => !knownOnly || s.known.includes(r.id)), [recipes, s.known, knownOnly])
  const choices = useMemo(() => {
    const outputs = new Set(eligible.map(r => r.outputId))
    const needle = search.trim().toLowerCase()
    return eligible.filter(r => r.reagents.some(p => p.itemId !== r.outputId && outputs.has(p.itemId)) &&
      (r.name + ' ' + r.profession).toLowerCase().includes(needle))
      .sort((a,b) => Number(book.has(b.outputId)) - Number(book.has(a.outputId)) || a.name.localeCompare(b.name))
  }, [eligible, search, book])
  const recipe = choices.find(r => r.id === focus) ?? choices[0]
  const routes = useMemo(() => recipe ? craftRoutes(recipe, eligible, items, book, s, count) : [],
    [recipe, eligible, items, book, s, count])
  const ranked = [...routes].sort((a,b) => Number(!!a.limits.length) - Number(!!b.limits.length) ||
    (b.profit ?? -Infinity) - (a.profit ?? -Infinity))
  const [selection, choose] = useNavField('chainSelection', '')
  const key = (r: typeof routes[number]) => recipe?.id + '/' + r.label + '/' + r.steps.map(v => v.recipe.id).join('/')
  const row = ranked.find(r => key(r) === selection) ?? ranked[0]
  return <div className="econ-grid opportunity-scan">
    <section className="panel econ-scan" aria-label="Craft chains">
      <div className="econ-toolbar">
        <label>Find recipe<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name or profession"/></label>
        <Check checked={knownOnly} onChange={setKnown}>Known recipes only</Check>
      </div>
      <div className="econ-toolbar">
        <label>Finished recipe<select value={recipe?.id ?? ''} onChange={e => select(+e.target.value)}>
          {choices.map(r => <option key={r.id} value={r.id}>{r.name} · {r.profession}</option>)}
        </select></label>
        <Numeric label="Finished crafts" value={count} min={1} max={500} onChange={n => setCount(n ?? 1)}/>
      </div>
      <p className="hint econ-status">Compare one component at a time. Each route sells its final output at the configured sale price.</p>
      <div className="econ-scroll"><table className="econ-table" aria-label="Craft route comparison">
        <thead><tr><th>Route</th><th>Purchase cost</th><th>Net proceeds</th><th>Profit</th></tr></thead>
        <tbody>{ranked.map(r => <tr key={key(r)} className={r === row ? 'current' : ''} onClick={() => choose(key(r))}>
          <td><button className="econ-item" aria-pressed={r === row} onClick={() => choose(key(r))}><span>{r.label}
            <small>{r.limits.join(' · ') || r.exit.recipe.name + ' × ' + r.exit.count * r.exit.recipe.outputQty}</small></span></button></td>
          <td><Money value={r.cash}/></td><td><Money value={r.net}/></td><td><Money value={r.profit} positive/></td>
        </tr>)}</tbody></table></div>
      {!row && <p role="status" className="econ-empty">No recipes with craftable components match these filters.</p>}
    </section>
    {row && <aside className="panel econ-detail" aria-label="Craft route details">
      <div className="econ-detail-head"><small>{recipe.profession}</small><h2>{row.label}</h2>
        <span>{row.exit.count * row.exit.recipe.outputQty} {row.exit.count * row.exit.recipe.outputQty === 1 ? 'unit' : 'units'} to sell · {row.seconds == null ? 'Unknown cast time' : row.seconds + 's of casting'}</span></div>
      <ol>{row.steps.map(v => <li key={v.recipe.id}>Craft {v.count} × {v.recipe.name}{!s.known.includes(v.recipe.id) && ' · Learning unconfirmed'}</li>)}</ol>
      <dl className="econ-facts">
        {row.shopping.map(p => <div key={p.itemId}><dt><EconomyItemLink id={p.itemId} name={items[p.itemId]?.name}/> × {p.need}
          <small>{p.need - p.missing} owned · {p.purchase?.quantity ?? '—'} to buy</small></dt><dd><Money value={p.purchase?.cost}/></dd></div>)}
        <div><dt>Owned material value</dt><dd><Money value={row.ownedValue}/></dd></div>
        <div><dt>Profit after fees and materials</dt><dd><Money value={row.profit} positive/></dd></div>
      </dl>
      <TradeEvidence snap={snap} id={row.exit.recipe.outputId} target={row.price}/>
    </aside>}
  </div>
}
