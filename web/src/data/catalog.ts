import game from './game.json'

export interface Item {
  id: number
  name: string
  icon: string
  iconFileDataId?: number
  quality?: string
  description?: string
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
export const catalogBuild = game.build
const textureIds: Record<string, number> = game.interfaceIcons
export const professionIcons: Record<string, string> = Object.fromEntries(
  [...new Set(recipes.map((recipe) => recipe.profession))].map((name) => [
    name,
    icon(textureIds[name], name === 'First Aid' ? 'linen' : 'violet'),
  ]),
)
export const interfaceIcons = {
  gold: icon(game.interfaceIcons.gold, 'gold'),
  silver: icon(game.interfaceIcons.silver, 'silver'),
  copper: icon(game.interfaceIcons.copper, 'copper'),
  qualityFrame: icon(game.interfaceIcons.qualityFrame, 'frame'),
  slot: icon(game.interfaceIcons.slot, 'frame'),
}
