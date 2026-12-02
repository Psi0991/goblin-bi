import { useState } from 'react'
import { Star } from 'lucide-react'
import type { CatalogRecipe } from '../data/catalog'

const storageKey = 'goblin-bi/favorite-recipes/v1'
export function useRecipeFavorites() {
  const [ids, setIds] = useState<Set<number>>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
      return new Set(Array.isArray(saved) ? saved.filter(id => Number.isSafeInteger(id) && id > 0) : [])
    } catch { return new Set() }
  })
  function toggle(id: number) {
    const next = new Set(ids)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setIds(next)
    try { localStorage.setItem(storageKey, JSON.stringify([...next])) } catch { /* session only */ }
  }
  return { ids, toggle }
}
export type Favorites = ReturnType<typeof useRecipeFavorites>
export function FavoriteStar({ recipe, favorites }: { recipe: CatalogRecipe; favorites: Favorites }) {
  const saved = favorites.ids.has(recipe.id)
  return <button type="button" className="favorite-star" aria-label={'Favorite ' + recipe.name}
    aria-pressed={saved} title={(saved ? 'Remove from' : 'Add to') + ' favorites'}
    onClick={e => { e.stopPropagation(); favorites.toggle(recipe.id) }}>
    <Star size={15} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
  </button>
}
export function FavoriteRecipes({ entries, favorites, openRecipe }: {
  entries: CatalogRecipe[]; favorites: Favorites; openRecipe: (r: CatalogRecipe) => void
}) {
  const saved = entries.filter(r => favorites.ids.has(r.id))
  if (!saved.length) return <p className="hint">Star a recipe in the crafting table or recipe book to find it here.</p>
  return <ul className="favorite-list">{saved.map(r => <li key={r.id}>
    <button className="favorite-link" onClick={() => openRecipe(r)}>{r.name}<small>{r.profession}</small></button>
    <FavoriteStar recipe={r} favorites={favorites} />
  </li>)}</ul>
}
