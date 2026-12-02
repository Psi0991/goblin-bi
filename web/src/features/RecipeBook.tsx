import { useNavField } from './navigation'
import { Fragment } from 'react'
import { EconomyItemLink, ProductMarketLink } from '../components/EconomyItemLink'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { materialName, type CatalogRecipe } from '../data/catalog'
import { RecipeAuction } from '../components/Display'
import { RecipeRequirements } from '../components/RecipeRequirements'
import type { Book } from '../engine/economics'
import { FavoriteStar, type Favorites } from './RecipeFavorites'

export function RecipeBook({ profession, entries, initialQuery, focusId, known, unknownLabel, book, favorites }: {
  favorites: Favorites
  profession: string
  entries: CatalogRecipe[]
  initialQuery: string
  focusId?: number
  known: Set<number>
  unknownLabel: string
  book?: Book
}) {
  const [query, setQuery] = useNavField('bookQuery', initialQuery, 'replace')
  const [page, setPage] = useNavField('bookPage', 0, 'replace')
  const matches = entries.filter(r => r.name.toLowerCase().includes(query.trim().toLowerCase()))
  const size = 12
  const pages = Math.max(1, Math.ceil(matches.length / size))
  return <div className="recipe-book">
    <label className="search"><Search size={15} />
      <input type="search" aria-label={'Search ' + profession + ' recipe book'} value={query} autoFocus
        placeholder={'Search ' + profession + ' recipes…'} onChange={e => { setQuery(e.target.value); setPage(0) }} />
    </label>
    <div className="book-entries">
      {matches.slice(page * size, (page + 1) * size).map(r => <div className="book-favorite-row" key={r.id}><details data-unlearned={!known.has(r.id) || undefined}
        open={r.id === focusId || matches.length === 1 ? true : undefined}>
        <summary><span>{r.name}<RecipeRequirements recipe={r} warningsOnly /></span><small>{!known.has(r.id) && unknownLabel + ' · '}{r.skill === undefined ? 'Skill unknown' : 'Skill ' + r.skill}</small></summary>
        <div className="book-detail">
          {r.reason && <p>{r.reason} · Auction profit unavailable</p>}
          {r.outputId && <p>Produces {r.outputQty} × {materialName(r.outputId)} <ProductMarketLink outputId={r.outputId}/></p>}
          <RecipeRequirements recipe={r} />
          {r.reagents.length > 0 && <p>{r.reason === 'Conflicting reagent records' ? 'Client reagent record' : 'Materials'} · {r.reagents.map((m, i) =>
            <Fragment key={m.itemId}>{i > 0 && ', '}{m.quantity} × <EconomyItemLink id={m.itemId}/></Fragment>)}</p>}
          {r.acquisition && <p>Learn from {r.acquisition}</p>}
          <RecipeAuction recipe={r} book={book} />
          <small>Spell {r.id}</small>
        </div>
      </details><FavoriteStar recipe={r} favorites={favorites} /></div>)}
      {!matches.length && <p className="hint">No {profession} recipes match this search.</p>}
    </div>
    <div className="pagination"><span>{matches.length} of {entries.length} recipes</span>
      <button aria-label="Previous book page" disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft size={15} /></button>
      <b>{page + 1} / {pages}</b>
      <button aria-label="Next book page" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}><ChevronRight size={15} /></button>
    </div>
  </div>
}
