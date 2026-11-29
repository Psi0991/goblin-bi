import assert from 'node:assert/strict'
import test from 'node:test'
import { budgetOptions, columnLayoutVersion, moveColumn, perCraftOptions, readRecipeColumns, type Column } from '../src/features/recipeColumns'

test('both layouts default to demand and sensitivity and expose them in the column picker', () => {
  const { perCraft, budget } = readRecipeColumns({})
  for (const layout of [perCraft, budget, perCraftOptions, budgetOptions]) {
    assert.ok(layout.includes('demand') && layout.includes('curve'))
    assert.equal(layout[layout.indexOf('demand') + 1], 'daysOfSupply')
    assert.equal(layout.length, new Set(layout).size)
  }
  assert.ok(!perCraftOptions.includes('crafts'))
})

test('legacy layouts regain missing shared columns once and preserve other selections', () => {
  const restored = readRecipeColumns({ cols: ['sale', 'demand'], budgetCols: ['crafts', 'owned'] })
  assert.deepEqual(restored.perCraft, ['sale', 'demand', 'daysOfSupply', 'curve'])
  assert.deepEqual(restored.budget, ['crafts', 'owned', 'demand', 'daysOfSupply', 'curve'])
  const customized = readRecipeColumns({ cols: ['profit'], budgetCols: ['demand', 'batch'], columnVersion: columnLayoutVersion })
  assert.deepEqual(customized.perCraft, ['profit'])
  assert.deepEqual(customized.budget, ['demand', 'batch'])
})

test('existing layouts gain days of supply beside visible demand without restoring hidden columns', () => {
  const saved = { cols: ['roi', 'profit'], budgetCols: ['curve', 'demand', 'batch'], columnVersion: 2 }
  assert.deepEqual(readRecipeColumns(saved), {
    perCraft: ['roi', 'profit'],
    budget: ['curve', 'demand', 'daysOfSupply', 'batch'],
  })
  assert.deepEqual(readRecipeColumns({ ...saved, columnVersion: 3 }).budget, ['curve', 'demand', 'batch'])
})

test('moving selected columns preserves membership and the saved order for each view', () => {
  const original: Column[] = ['batch', 'crafts', 'demand', 'curve']
  const moved = moveColumn(original, 'batch', 'curve')
  assert.deepEqual(moved, ['crafts', 'demand', 'curve', 'batch'])
  assert.deepEqual(moveColumn(moved, 'batch', 'crafts'), original)
  assert.equal(moveColumn(original, 'crafts', 'crafts'), original)
  assert.equal(moveColumn(original, 'cash', 'crafts'), original)
  assert.equal(moveColumn(original, 'crafts', 'cash'), original)
  const restored = readRecipeColumns({ columnVersion: columnLayoutVersion, cols: ['roi', 'profit'], budgetCols: moved })
  assert.deepEqual(restored.perCraft, ['roi', 'profit'])
  assert.deepEqual(restored.budget, moved)
})
