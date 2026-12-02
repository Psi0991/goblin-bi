import game from './game.json'
import { economyItem } from './economyCatalog'

export interface Item {
  id: number
  name: string
  icon: string
  iconFileDataId?: number
  quality?: string
  description?: string
  itemType?: string
  requiredLevel?: number
  stackSize?: number
  vendorBuy?: number
  vendorPackSize?: number
  vendorSell?: number
}

export interface Recipe {
  id: number
  name: string
  profession: string
  outputId: number
  outputQty: number
  reagents: { itemId: number; quantity: number }[]
  iconFileDataId?: number
  craftSeconds?: number
  cooldownSeconds?: number
  cooldownGroup?: string
  skill?: number
  learnLevel?: number
  acquisition?: string
  recipeItemIds?: number[]
  tools?: string[]
  station?: string
}

// A checkout without a private export builds normally. The Node-only pricing
// engine and its tests can also import the catalogue without Vite.
let native: Record<string, string> = {}
if (import.meta.env?.MODE) {
  const manifests = import.meta.glob<Record<string, string>>('./native-icons.local.json', {
    eager: true,
    import: 'default',
  })
  native = manifests['./native-icons.local.json'] ?? {}
}

function icon(id: number, family: string): string {
  return native[id] ?? '/assets/symbols/' + family + '.svg'
}

export const items: Record<number, Item> = Object.fromEntries(
  game.items.map(({ artFamily, ...item }) => [
    item.id,
    { ...item, icon: icon(item.iconFileDataId, artFamily) },
  ]),
)
export const recipes: Recipe[] = game.recipes
export type CatalogRecipe = Pick<Recipe, 'id' | 'name' | 'profession' | 'skill' | 'learnLevel' | 'reagents' | 'cooldownGroup' | 'cooldownSeconds' | 'recipeItemIds'> & {
  reason?: string
  acquisition?: string
  outputId?: number
  outputQty?: number
  outputRequiredLevel?: number
}
export const recipeBook: CatalogRecipe[] = [...recipes, ...game.catalogOnly]
  .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
const referenceMaterialNames: Record<number, string> = game.materialNames
export function materialName(id: number) {
  return items[id]?.name ?? referenceMaterialNames[id] ?? economyItem(id).name
}
export interface Harvest {
  itemId: number
  category: string
  sources: { name: string; skill?: number }[]
}
export const harvests: Record<string, Harvest[] | undefined> = game.harvests
export const catalogBuild = game.build
const textureIds: Record<string, number> = game.interfaceIcons
export const professions = [...new Set(recipeBook.map((recipe) => recipe.profession))].sort()
export function professionBanner(profession: string) {
  return '/art/' + profession.toLowerCase().replaceAll(' ', '-') + '-workbench.webp'
}
const professionSymbols: Record<string, string> = {
  Alchemy: 'vial', Blacksmithing: 'silver', Cooking: 'amber', Enchanting: 'violet',
  Engineering: 'copper', 'First Aid': 'linen', Fishing: 'azure', Herbalism: 'herb',
  Leatherworking: 'amber', Mining: 'mineral', Skinning: 'copper', Tailoring: 'linen',
}
export const professionIcons: Record<string, string> = Object.fromEntries(
  professions.map((name) => [name, icon(textureIds[name], professionSymbols[name])]),
)
export const interfaceIcons = {
  gold: icon(game.interfaceIcons.gold, 'gold'),
  silver: icon(game.interfaceIcons.silver, 'silver'),
  copper: icon(game.interfaceIcons.copper, 'copper'),
  qualityFrame: icon(game.interfaceIcons.qualityFrame, 'frame'),
  slot: icon(game.interfaceIcons.slot, 'frame'),
}
