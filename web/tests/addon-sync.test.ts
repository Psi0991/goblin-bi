import assert from 'node:assert/strict'
import test from 'node:test'
import { characterItems, characterRecipes, characterSettings, parseAddonSave } from '../src/providers/addon'
import { availableGold, defaults } from '../src/engine/economics'
import { items, recipes } from '../src/data/catalog'
import { parseConfig } from '../src/config'

const fields = 'recipes={[3173]={id=3173,name="Lesser Mana Potion",output=3385,quantity=2,profession=171,reagents={{id=785,quantity=2}, -- [1]\n {id=3371,quantity=1}}}}, bank={[785]={count=3,at=100}}, vendors={[3371]={copper=7,at=100}}'
const parse = (extra = '') => parseAddonSave('GoblinBICharacter = {' + fields + extra + '}')

test('recipe levels belong to the selected character and include unlearned spells', () => {
  const base = parseConfig({ characterLevel: 30 })
  const save = parse(',characterLevel=18,professions={[171]={known={},skill=85,learnLevels={[7428]=24}}}')
  assert.equal(characterSettings(base, save, 101).characterLevel, 18)
  assert.equal(save.learnLevels[7428], 24)
  assert.ok(!save.known.includes(7428))
  assert.equal(characterSettings(base, parse(), 101).characterLevel, null)
  assert.equal(parseConfig({ capital: 100 }).characterLevel, null)
  for (const level of [0, -1, 1.5]) assert.throws(() => parseConfig({ characterLevel: level }))
})

test('original character saves import available observations and preserve manual fields without an observation', () => {
  const save = parse()
  const base = { ...structuredClone(defaults), capital: 123, reserve: 41, inventory: { 785: { bags: 2, bank: 0, alts: 1, auctions: 0 } } }
  const s = characterSettings(base, save, 101)
  assert.equal(s.capital, 123)
  assert.equal(s.reserve, 41)
  assert.deepEqual(s.known, [3173])
  assert.deepEqual(s.inventory[785], { bags: 2, bank: 3, alts: 1, auctions: 0 })
  assert.equal(base.inventory[785].bank, 0)
  assert.equal(characterItems(save, 101)[3371].vendorBuy, 7)
  assert.equal(characterItems(save, 86500)[3371].vendorBuy, items[3371].vendorBuy)
  assert.equal(characterRecipes(save).find(r => r.id === 3173)?.outputQty, 2)
  assert.deepEqual(recipes.find(r => r.id === 3173)?.outputQty, 1)
})

test('complete snapshots replace removed stock, use character gold, include service spells and retain native search depth', () => {
  const save = parse(',syncVersion=1,savedAt=101,capital=0,professions={[171]={known={[3173]=true,[7418]=true},skill=150}},inventory={[785]={bags=5,bank=3,altBags=4,altBank=2,auctions=1,transit=6}},marketBooks={[785]={at=100,fee=500,full=false,levels={{unit=9,quantity=2,total=17,auctionID=123}}}}')
  const base = { ...structuredClone(defaults), useBank: true, inventory: { 5: { bags: 100, bank: 2, alts: 0, auctions: 0 } } }
  const s = characterSettings(base, save, 105)
  assert.equal(s.capital, 0)
  assert.equal(s.inventory[5], undefined)
  assert.deepEqual(s.inventory[785], { bags: 5, bank: 3, alts: 6, auctions: 1 })
  assert.deepEqual(s.known, [3173, 7418])
  assert.equal(save.books[785].levels[0].total, 17)
  assert.equal(save.books[785].full, false)
})

test('a wallet observation takes priority over manual capital even before a full inventory snapshot', () => {
  const base = { ...defaults, capital: 5000000, reserve: 10000 }
  for (const copper of [49961, 6001, 0]) {
    const s = characterSettings(base, parse(',capital=' + copper), 101)
    assert.equal(s.capital, copper)
    assert.equal(availableGold(s), Math.max(0, copper - 10000))
  }
  assert.throws(() => parse(',capital=-1'))
})

test('truncated, unsupported or executable contents cannot replace the last valid save', () => {
  for (const text of ['GoblinBICharacter = {recipes={}', 'GoblinBICharacter = {}', 'GoblinBICharacter = dofile("x")',
    'GoblinBICharacter = {' + fields + '} print(123)', 'GoblinBICharacter = {' + fields + ',syncVersion=2}']) {
    assert.throws(() => parseAddonSave(text))
  }
})
