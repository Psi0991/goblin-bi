import { useMemo } from 'react'
import { useNavField } from './navigation'
import { Money } from '../components/Display'
import { Curve } from '../components/Curve'
import { RecipeRequirements } from '../components/RecipeRequirements'
import { economyItem } from '../data/economyCatalog'
import { recipePaybacks } from '../engine/craftRoutes'
import { expectedSale, percentiles, type Recipe } from '../engine/economics'
import { isSnapshotStale } from '../providers/snapshot'
import type { CraftInputs } from './CraftChains'
import { TradeEvidence } from './TradeEvidence'

const percentileLabels = percentiles.map(p => 'P' + p)

export function RecipePayback({ recipes, items, book, s, snap, share, now, synced, openInTerminal }: CraftInputs &
  {share: number; now: number; synced: boolean; openInTerminal: (recipe: Recipe) => void}) {
  const [query, search] = useNavField('paybackQuery', '', 'replace')
  const [focus, select] = useNavField<number | undefined>('paybackRecipe', undefined)
  const stale = isSnapshotStale({asOf: snap.demandAsOf ?? null}, now * 1000)
  const rows = useMemo(() => recipePaybacks(recipes, items, book, s, stale ? {} : snap.demand ?? {},
    snap.demandHours ?? {}, share), [recipes, items, book, s, snap, stale, share])
  const matches = rows.filter(({recipe}) => (recipe.name + ' ' + recipe.profession).toLowerCase().includes(query.trim().toLowerCase()))
  const row = matches.find(r => r.recipe.id === focus) ?? matches[0]
  return <div className="econ-grid opportunity-scan">
    <section className="panel econ-scan" aria-label="Recipe payback rankings">
      <div className="econ-toolbar"><label>Find recipe<input type="search" value={query} onChange={e => search(e.target.value)} placeholder="Name or profession"/></label></div>
      <p className="hint econ-status">{matches.length} profitable unlocks · {synced ? 'Recorded professions and skill' : 'Manual learned list and skill caps'} · Affordable first</p>
      <div className="econ-scroll opportunity-rows"><table className="econ-table" aria-label="Recipe payback">
        <thead><tr><th>Recipe</th><th>Unlock cost</th><th title="Quoted margin and profit at P5–P95 reagent prices">Margin per craft</th><th>Crafts to repay</th><th>Est. days</th></tr></thead>
        <tbody>{matches.map(r => <tr key={r.recipe.id} className={row === r ? 'current' : ''} onClick={() => select(r.recipe.id)}>
          <td><button className="econ-item" aria-pressed={row === r} onClick={() => select(r.recipe.id)}><span>{r.recipe.name}
            <small>{r.recipe.profession}{!r.funded && ' · Exceeds wallet'}</small>
            <RecipeRequirements recipe={r.recipe} warningsOnly /></span></button></td>
          <td><Money value={r.teaching.cost}/></td>
          <td><div className="payback-margin">
            <Money value={r.profit} positive/>
            <Curve mini values={r.sensitivity} labels={percentileLabels} name="Profit per craft by reagent price percentile"/>
          </div></td>
          <td>{r.crafts}</td>
          <td>{r.days !== null && r.days > 0 && r.days < 0.1 ? '<0.1' : r.days?.toLocaleString(undefined,{maximumFractionDigits:1}) ?? '—'}</td>
        </tr>)}</tbody></table></div>
      {!row && <p className="econ-empty" role="status">No matching unlearned recipe has an available teaching item and a positive priced craft.</p>}
    </section>
    {row && <aside className="panel econ-detail" aria-label="Recipe payback details">
      <div className="econ-detail-head"><small>{row.recipe.profession}</small>
        <h2>{row.recipe.name}</h2><span>{row.teaching.units} × {items[row.teaching.id]?.name ?? economyItem(row.teaching.id).name}{row.teaching.held && ' · Already owned'}</span></div>
      <RecipeRequirements recipe={row.recipe} />
      <a href={'?recipe=' + row.recipe.id + '#terminal-recipe-details'} onClick={e => {
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        openInTerminal(row.recipe)
      }}>Open in Terminal</a>
      <dl className="econ-facts">
        <div><dt>Teaching item purchase</dt><dd><Money value={row.teaching.cost}/></dd></div>
        <div><dt>First craft purchases</dt><dd><Money value={row.cash}/></dd></div>
        <div><dt>Starting gold needed</dt><dd><Money value={row.capital}/></dd></div>
        <div><dt>Margin per craft</dt><dd><Money value={row.profit} positive/></dd></div>
        <div><dt>Sales to recover unlock cost</dt><dd>{row.units} units · {row.crafts} crafts</dd></div>
      </dl>
      <p className="hint">Payback assumes repeat sales at today’s unit margin. Estimated days use {share}% of recent house demand and the recipe cooldown. Missing or sparse demand leaves days unknown.</p>
      <TradeEvidence snap={snap} id={row.recipe.outputId} target={expectedSale(row.recipe, book, s)}/>
    </aside>}
  </div>
}
