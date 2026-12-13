import assert from 'node:assert/strict'
import test from 'node:test'
import { items, recipeBook } from '../src/data/catalog'
import { batch, defaults, indexListings } from '../src/engine/economics'
import { characterRecipes, parseAddonSave } from '../src/providers/addon'
import hotfix from '../../tools/alchemy-reagent-hotfix.json'

test('all December 11 Alchemy reagent bills remain available for auction modeling', () => {
  const modeled = new Map(characterRecipes(null).map(recipe => [recipe.id, recipe]))
  assert.equal(Object.keys(hotfix.recipes).length, 26)
  for (const [id, { after }] of Object.entries(hotfix.recipes)) {
    const recipe = modeled.get(Number(id))!
    assert.equal(recipe?.profession, 'Alchemy', id)
    assert.deepEqual(recipe.reagents.map(({ itemId, quantity }) => [itemId, quantity]), after, id)
    assert.deepEqual(recipeBook.find(row => row.id === recipe.id)?.reagents, recipe.reagents, id)
    assert.ok(recipe.reagents.every(({ itemId }) => items[itemId]), id)
  }
})

test('bundled flask bill drives shopping quantities and profit without an addon sync', () => {
  const flask = characterRecipes(null).find(recipe => recipe.id === 17635)!
  const book = indexListings([8846, 13423, 13468, 8925, flask.outputId].map((itemId, i) => ({
    auctionId: String(itemId), itemId, quantity: 100,
    unitPrice: i === 4 ? 1000 : 10, buyout: i === 4 ? 100000 : 1000, commodity: true,
  })))
  // Omit vendor data so the pricing check depends only on controlled auction quotes.
  const quote = batch(flask, {}, book, { ...defaults, feeBps: 0 }, 2)
  assert.deepEqual(quote.shopping.map(row => [row.itemId, row.need]),
    [[8846, 40], [13423, 12], [13468, 2], [8925, 2]])
  assert.equal(quote.cost, 560)
  assert.equal(quote.profit, 1440)
})

test('the bundled vial swap agrees with a freshly synced schematic', () => {
  const recipe = characterRecipes(null).find(row => row.id === 1250787)!
  const synced = parseAddonSave(`GoblinBICharacter = {
    recipes={[1250787]={output=${recipe.outputId},quantity=${recipe.outputQty},profession=171,
      reagents={{id=13463,quantity=3},{id=13464,quantity=2},{id=8925,quantity=1}}}},
    bank={},vendors={}
  }`)
  assert.deepEqual(recipe.reagents, [
    { itemId: 13463, quantity: 3 }, { itemId: 13464, quantity: 2 }, { itemId: 8925, quantity: 1 },
  ])
  assert.deepEqual(characterRecipes(synced).find(row => row.id === recipe.id)?.reagents, recipe.reagents)
})
