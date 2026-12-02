import game from './game.json'
import iconIndex from './game-icons.json'
import { economyItem } from './economyCatalog'

export interface IconArt {
  icon: string
  iconFallbacks?: string[]
}

export interface Item extends IconArt {
  id: number
  name: string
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

const iconNames: Record<number, string> = iconIndex.names
const itemTextures: Record<number, number> = iconIndex.items

function artwork(id: number, family: string): IconArt {
  const name = iconNames[id]
  const urls: string[] = []
  if (native[id]) urls.push(native[id])
  if (name) urls.push('https://render.worldofwarcraft.com/us/icons/56/' + name + '.jpg',
    'https://wow.zamimg.com/images/wow/icons/large/' + name + '.jpg')
  urls.push('/assets/symbols/' + family + '.svg')
  return { icon: urls[0], iconFallbacks: urls.slice(1) }
}

export function itemArtwork(itemId: number, family: string, fileDataId?: number) {
  return artwork(fileDataId || itemTextures[itemId], family)
}

export const items: Record<number, Item> = Object.fromEntries(
  game.items.map(({ artFamily, ...item }) => [
    item.id,
    { ...item, ...itemArtwork(item.id, artFamily, item.iconFileDataId) },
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
export const professionIcons: Record<string, IconArt> = Object.fromEntries(
  professions.map((name) => [name, artwork(textureIds[name], professionSymbols[name])]),
)
export const interfaceIcons = {
  gold: artwork(game.interfaceIcons.gold, 'gold').icon,
  silver: artwork(game.interfaceIcons.silver, 'silver').icon,
  copper: artwork(game.interfaceIcons.copper, 'copper').icon,
  qualityFrame: artwork(game.interfaceIcons.qualityFrame, 'frame').icon,
  slot: artwork(game.interfaceIcons.slot, 'frame').icon,
}
