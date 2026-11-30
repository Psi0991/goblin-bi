import assert from 'node:assert/strict'
import test from 'node:test'
import { harvests, items, recipes } from '../src/data/catalog'
import { indexListings } from '../src/engine/economics'
import { harvestRows, type HarvestFilters } from '../src/features/harvestMarket'

const filters: HarvestFilters = { maxSkill: null, includeUnranked: false, category: '', query: '', sort: 'price', descending: true }

test('gathered materials have real item IDs and independent sources in each profession', () => {
  const examples = {
    Mining: [2770, 774, 12363, 248815], Herbalism: [765, 3820, 248822, 268415],
    Skinning: [2318, 15417, 249429], Fishing: [6291, 3820, 251524],
    Enchanting: [10940, 16203, 14344, 20725],
  }
  for (const [profession, ids] of Object.entries(examples)) {
    const rows = harvests[profession]!
    const present = new Set(rows.map(row => row.itemId))
    assert.equal(present.size, rows.length)
    for (const id of ids) assert.ok(present.has(id), profession + ' is missing ' + id)
    for (const row of rows) {
      assert.ok(items[row.itemId]?.name)
      assert.ok(row.sources.length)
      assert.equal(new Set(row.sources.map(s => s.name)).size, row.sources.length)
    }
  }
  for (const [profession, craft] of [['Mining', 2840], ['Skinning', 279979], ['Fishing', 279967], ['Enchanting', 247786]] as const) {
    assert.ok(recipes.some(r => r.profession === profession && r.outputId === craft))
    assert.ok(!harvests[profession]!.some(row => row.itemId === craft))
  }
  assert.ok(recipes.every(recipe => recipe.reagents.length > 0))
})

test('skill filter applies to eligible sources, including the option for variable requirements', () => {
  const get = (profession: string, opts: Partial<HarvestFilters>) =>
    harvestRows(harvests[profession]!, new Map(), undefined, { ...filters, ...opts })
  const tier = get('Mining', { maxSkill: 1, category: 'Gems' })
  assert.ok(tier.some(r => r.item.id === 774))
  assert.ok(tier.every(r => r.sources.every(s => s.skill === 1)))
  assert.deepEqual(get('Mining', { maxSkill: 65, query: 'Thorium' }), [])
  assert.deepEqual(get('Fishing', { maxSkill: 20, query: 'Whimsyfin' }), [])
  assert.equal(get('Fishing', { maxSkill: 20, includeUnranked: true, query: 'Whimsyfin' })[0].item.id, 251524)
  assert.equal(get('Enchanting', { maxSkill: 1, category: 'Crystals', query: 'Epic gear' })[0].item.id, 20725)
})

test('harvest pricing uses unit asks, sums units and leaves missing auction or demand data unknown', () => {
  const book = indexListings([
    { itemId: 2770, auctionId: 'stack', quantity: 10, unitPrice: 21, buyout: 205, commodity: false },
    { itemId: 2770, auctionId: 'units', quantity: 30, unitPrice: 20, buyout: 600, commodity: true },
  ])
  const result = harvestRows(harvests.Mining!, book, { 2770: 8, 2771: 0 }, filters)
  const [copper] = result
  assert.deepEqual([copper.item.name, copper.price, copper.listed, copper.demand, copper.days], ['Copper Ore', 20, 40, 8, 5])
  const tin = result.find(row => row.item.id === 2771)!
  assert.deepEqual([tin.price, tin.listed, tin.demand, tin.days], [null, 0, 0, null])
  const gem = result.find(row => row.item.id === 774)!
  assert.deepEqual([gem.price, gem.demand, gem.days], [null, undefined, null])
  assert.equal(harvestRows(harvests.Mining!, book, {}, { ...filters, descending: false })[0].item.id, 2770)
})
