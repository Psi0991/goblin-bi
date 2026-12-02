import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { IconTile, Money } from '../components/Display'
import { availableGold, batchMaterials, type Book, type Item, type Recipe, type Settings } from '../engine/economics'
import { vendorBatches } from '../engine/vendor'
import { useNavField } from './navigation'
import { EconomyItemLink } from '../components/EconomyItemLink'
import { Check } from './Controls'

function craftTime(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return [minutes ? minutes + 'm' : '', rest ? Number(rest.toFixed(2)) + 's' : ''].filter(Boolean).join(' ')
}
const craftsLabel = (n: number) => n + (n === 1 ? ' craft' : ' crafts')

type Props = {
  book: Book
  s: Settings
  items: Record<number, Item>
  recipes: Recipe[]
  reserved: number
  skillLimits: Record<string, number>
}
type Result = ReturnType<typeof vendorBatches>[number]

function VendorDetail({ row, book, items, s }: Pick<Props, 'book' | 'items' | 's'> & { row: Result }) {
  const [mode, setMode] = useState<'fastest' | 'mostGold'>('fastest')
  const batch = row[mode]
  const { recipe } = row
  const shopping = useMemo(() => batchMaterials(recipe, items, book, s, batch.crafts).shopping,
    [recipe, items, book, s, batch.crafts])
  return <aside className="panel econ-detail" aria-label="Vendor batch details">
    <div className="econ-detail-head">
      <small>{recipe.profession}{recipe.skill !== undefined && ' · Skill ' + recipe.skill}</small>
      <h2>{recipe.name}</h2>
      <span>Vendor pays <Money value={items[recipe.outputId].vendorSell} /> each</span>
    </div>
    {row.fastest.crafts !== row.mostGold.crafts && <label className="econ-target">Compare batches
      <select value={mode} onChange={e => setMode(e.target.value === 'mostGold' ? 'mostGold' : 'fastest')}>
        <option value="fastest">Highest gold per minute · {craftsLabel(row.fastest.crafts)}</option>
        <option value="mostGold">Highest total profit · {craftsLabel(row.mostGold.crafts)}</option>
      </select>
    </label>}
    <dl className="econ-facts">
      <div><dt>Production</dt><dd>{craftsLabel(batch.crafts)} · {batch.units} {batch.units === 1 ? 'unit' : 'units'}</dd></div>
      <div><dt>Craft time</dt><dd>{craftTime(batch.seconds)}</dd></div>
      <div><dt>Vendor payout</dt><dd><Money value={batch.payout} /></dd></div>
      <div><dt>Material purchases</dt><dd><Money value={batch.cash} /></dd></div>
      <div><dt>Value of owned materials used</dt><dd><Money value={batch.ownedValue} /></dd></div>
      <div><dt>Net profit</dt><dd><Money value={batch.profit} positive /></dd></div>
      <div><dt>Gold per craft minute</dt><dd><Money value={batch.perMinute} /></dd></div>
    </dl>
    <div className="econ-tier-list">
      <table aria-label="Vendor batch materials">
        <thead><tr><th>Material</th><th>Owned used</th><th>Buy on AH</th><th>Buy at vendor</th><th>Spend</th></tr></thead>
        <tbody>{shopping.map(part => {
          const purchase = part.purchase!
          const vendorUnits = purchase.takes.reduce((n, take) => n + (take.auctionId === null ? take.quantity : 0), 0)
          return <tr key={part.itemId}>
            <th scope="row"><EconomyItemLink id={part.itemId} name={items[part.itemId]?.name}/> × {part.need}</th>
            <td>{part.need - part.missing}</td><td>{purchase.quantity - vendorUnits}</td><td>{vendorUnits}</td>
            <td><Money value={purchase.cost} /></td>
          </tr>
        })}</tbody>
      </table>
    </div>
    <p className="hint">Purchases include full stacks and vendor packs. Surplus stays in inventory. Time covers crafting only.</p>
    {(recipe.cooldownGroup || !!recipe.cooldownSeconds) && <p className="hint">Batch size is limited by available cooldown uses.</p>}
    {!s.known.includes(recipe.id) && <p className="hint">Recipe unconfirmed for this character{recipe.acquisition ? ' · ' + recipe.acquisition : ''}. Learning costs are excluded.</p>}
  </aside>
}

export function VendorScanner({ book, s, items, recipes, reserved, skillLimits }: Props) {
  const [query, setQuery] = useNavField('vendorQuery', '', 'replace')
  const [knownOnly, setKnownOnly] = useNavField('vendorKnown', false, 'replace')
  const [focus, setFocus] = useNavField<number | undefined>('vendorRecipe', undefined)
  const known = useMemo(() => new Set(s.known), [s.known])
  const rows = useMemo(() => vendorBatches(recipes.filter(r => skillLimits[r.profession] === undefined ||
    (r.skill !== undefined && r.skill <= skillLimits[r.profession])), items, book, s, reserved),
    [recipes, skillLimits, items, book, s, reserved])
  const search = query.trim().toLowerCase()
  const matches = rows.filter(({recipe}) => (!knownOnly || known.has(recipe.id)) &&
    (recipe.name + ' ' + recipe.profession).toLowerCase().includes(search))
  const selected = matches.find(row => row.recipe.id === focus) ?? matches[0]
  return <div className="econ-grid vendor-scanner">
    <section className="panel econ-scan" aria-label="Craft-to-vendor rankings">
      <div className="econ-toolbar">
        <label className="search"><Search size={15} aria-hidden="true" />
          <input aria-label="Search vendor recipes or professions" placeholder="Find a recipe or profession…"
            value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <Check checked={knownOnly} onChange={setKnownOnly}>Known recipes only</Check>
      </div>
      <p className="hint econ-status">{matches.length} profitable {matches.length === 1 ? 'recipe' : 'recipes'} · <Money value={Math.max(0, availableGold(s) - reserved)} /> available per batch</p>
      <div className="econ-scroll">
        <table className="econ-table" aria-label="Vendor batches ranked by gold per minute">
          <thead><tr><th>Recipe</th><th>Crafts</th><th>Craft time</th><th>Net profit</th>
            <th aria-sort="descending">Gold/min ↓</th></tr></thead>
          <tbody>{matches.map(row => <tr key={row.recipe.id} className={row === selected ? 'current' : ''}
            onClick={() => setFocus(row.recipe.id)}>
            <td><button className="econ-item" onClick={() => setFocus(row.recipe.id)} aria-pressed={row === selected}>
              <IconTile item={items[row.recipe.outputId]} /><span>{row.recipe.name}
                <small>{row.recipe.profession}{!known.has(row.recipe.id) && ' · Recipe unconfirmed'}</small>
              </span></button></td>
            <td>{row.fastest.crafts}</td><td>{craftTime(row.fastest.seconds)}</td>
            <td><Money value={row.fastest.profit} /></td><td><Money value={row.fastest.perMinute} /></td>
          </tr>)}</tbody>
        </table>
      </div>
      {!matches.length && <p className="econ-empty" role="status">{rows.length ?
        'No profitable recipes match these filters.' :
        'No profitable batches fit this book, budget and production settings. Ranking requires a vendor sell price and a known craft time.'}</p>}
    </section>
    {selected && <VendorDetail key={selected.recipe.id} row={selected} items={items} book={book} s={s} />}
  </div>
}
