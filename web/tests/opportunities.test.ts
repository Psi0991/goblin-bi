import test from 'node:test'
import assert from 'node:assert/strict'
import { batch, defaults, emptyHolding, indexListings, saleStress, type Recipe, type Listing } from '../src/engine/economics'
import { craftRoutes, recipePaybacks } from '../src/engine/craftRoutes'
import { disenchantRows } from '../src/engine/disenchant'
import { parseTrades, nearTarget, recentTradePrice } from '../src/providers/tradeSample'
import { stockCoverage } from '../src/engine/stockCoverage'
import { DEFAULT_MARKET, type MarketSnapshot } from '../src/providers/snapshot'

function lot(itemId: number, price: number, quantity: number, commodity = true, id = String(itemId)): Listing {
  return { itemId, quantity, auctionId: id, commodity, unitPrice: price, buyout: price * quantity }
}
const shell: Recipe = {id: 10, name: 'Shell', profession: 'Engineering', outputId: 2, outputQty: 1,
  reagents: [{itemId: 1, quantity: 2}], craftSeconds: 10}
const grenade: Recipe = {...shell, id: 11, name: 'Grenade', outputId: 3, recipeItemIds:[4,5],
  reagents:[{itemId: 2, quantity: 1},{itemId: 1, quantity: 2}]}
const book = indexListings([lot(1,10,2,true,'raw-a'),lot(1,20,10,true,'raw-b'),
  lot(2,100,3),lot(3,140,4),lot(4,20,5,false),lot(5,75,1,false)])
const s = {...defaults, feeBps:0}

test('batch stress prices reconcile with the production quote and find the first profitable or flat price', () => {
  const recipe = { ...shell, outputQty: 3 }
  for (const feeBps of [0, 500, 1500, 9999]) {
    const quote = batch(recipe, {}, book, { ...s, feeBps }, 3)
    const model = saleStress(quote.cost, 3, recipe.outputQty, feeBps)!
    assert.equal(model.profitAt(100), quote.profit)
    assert.ok(model.profitAt(model.floor) >= 0 && model.profitAt(model.floor - 1) < 0)
  }
  assert.equal(saleStress(null, 1, 1, 500), null)
  assert.equal(saleStress(0, 0, 1, 500), null)
  assert.equal(saleStress(0, 1, 1, 500)?.floor, 0)
})

test('trade marker weights units and drops trades older than seven days', () => {
  const end = Date.now(), trade = (price: number, units: number, age: number) =>
    ({ price, units, stamp: end - age * 86400000, confirmed: null })
  const sample = { end, start: null, capped: true, trades: [trade(100, 30, 8), trade(8, 6, 7), trade(5, 1, 2), trade(20, 1, 1)] }
  assert.deepEqual(recentTradePrice(sample, end), { price: 8, units: 8 })
  assert.equal(recentTradePrice(sample, end + 7 * 86400000), null)
})

test('stock coverage combines recipe yields, eligible stock and postings and distinguishes missing, sparse, stale and zero demand', () => {
  const now = Date.now(), asOf = new Date(now).toISOString()
  const snap: MarketSnapshot = { version: 1, ...DEFAULT_MARKET, source: 'import', listings: [], asOf,
    demandAsOf: asOf, demand: { 2: 40 }, demandHours: { 2: 6 } }
  const settings = { ...s, inventory: { 2: { bags: 4, bank: 7, alts: 3, auctions: 4 } } }
  const batches = [{ recipe: { ...shell, outputQty: 3 }, count: 2 }, { recipe: shell, count: 2 }]
  const read = (market: MarketSnapshot) => stockCoverage([shell], batches, settings, market, 10, now)[0]
  assert.deepEqual(read(snap), { id: 2, onHand: 4, posted: 4, added: 8, reason: '', hours: 6, rate: 4, days: 2, extraDays: 2 })
  assert.equal(stockCoverage([shell], batches, { ...settings, useBank: true, useAlts: true }, snap, 25, now)[0].days, 1.8)
  assert.equal(stockCoverage([shell], batches, s, snap, 10, now)[0].days, 0)
  for (const [changes, reason] of [[{ demand: {} }, 'No demand data'], [{ demand: { 2: 0 } }, 'No observed sales'],
    [{ demandHours: { 2: 5 } }, 'Insufficient hours'], [{ demandAsOf: new Date(now - 7200001).toISOString() }, 'Stale demand']] as const) {
    const row = read({ ...snap, ...changes })
    assert.equal(row.reason, reason)
    assert.equal(row.days, null)
    assert.equal(row.extraDays, null)
  }
})

test('route quotes combine shared raw demand and compare selling the intermediate', () => {
  const routes = craftRoutes(grenade,[shell,grenade],{},book,s,1)
  assert.deepEqual(routes.map(r=>[r.cash,r.profit,r.seconds]), [[120,20,10],[60,80,20],[20,80,10]])
  const limited = {...s, capital: 10, cooldowns:{shared:1}, inventory:{2:{...emptyHolding,bags:1}}}
  const plan = craftRoutes({...grenade,cooldownGroup:'shared'},[{...shell,cooldownGroup:'shared'}],{},book,limited,2)
  assert.deepEqual(plan[1].shopping.map(p=>[p.itemId,p.need,p.fromBags]), [[2,1,1],[1,6,0]])
  assert.ok(plan[1].limits.includes('Cooldown limit'))
  assert.ok(plan[1].limits.includes('Exceeds wallet'))
})

test('payback includes the full teaching lot and working capital, excludes learned spells, and gates demand days', () => {
  const [row] = recipePaybacks([grenade],{},book,{...s,capital:193},{3:40},{3:24},10)
  assert.equal(row.teaching.id,5)
  assert.deepEqual([row.capital,row.crafts,row.units,row.days,row.funded], [195,4,4,1,false])
  assert.equal(recipePaybacks([grenade],{},book,s,{3:40},{3:2},10)[0].days,null)
  assert.deepEqual(recipePaybacks([grenade],{},book,{...s,known:[11]},{},{},10),[])
  const [held] = recipePaybacks([grenade],{},book,{...s,inventory:{4:{...emptyHolding,bags:1}}},{},{},10)
  assert.deepEqual([held.teaching.held,held.capital,held.crafts,held.days], [true,120,0,0])
})

test('payback graphs one craft across reagent percentiles while payback uses the executable margin', () => {
  const tiers = indexListings([lot(1,10,2,true,'low'),lot(1,30,10,true,'high'),
    lot(2,100,3),lot(3,140,4),lot(5,75,1,false)])
  const [row] = recipePaybacks([grenade],{},tiers,s,{},{},10)
  assert.equal(row.profit,20)
  assert.equal(row.crafts,4)
  assert.deepEqual(row.sensitivity,[20,-20,-20,-20,-20])
})

test('disenchant estimates account for observed quantities, individual lot costs and missing material prices', () => {
  const mats = [lot(10940,100,100),lot(10938,100,100)]
  const gear = [lot(2300,40,1,false,'cheap'),lot(2300,300,1,false,'dear')]
  const rows = disenchantRows(indexListings([...mats,...gear]),0,340,2)
  assert.equal(rows.length,1)
  const r = rows[0]
  assert.deepEqual([r.purchase.cost,r.low,r.high],[340,0.5,0.5])
  assert.equal(r.profit, r.band.outcomes.reduce((v,m)=>v+m.total,0)*100/r.band.samples*2 - 340)
  assert.deepEqual(disenchantRows(indexListings([...mats,...gear]),0,339,2),[])
  assert.deepEqual(disenchantRows(indexListings([mats[0],...gear]),0,340,2),[])
  assert.deepEqual(disenchantRows(indexListings([...mats,{...gear[0],modifiedGear:true}]),0,340,1),[])
  const [split] = disenchantRows(indexListings([...mats,lot(2300,150,1,false)]),0,150,1)
  const observedOnes = split.band.outcomes.reduce((v,m)=>v+2*m.count-m.total,0)
  assert.equal(split.low, observedOnes/split.band.samples)
  assert.equal(split.high,split.low)
})

test('trade evidence uses trade prices, exposes capped windows, and preserves unknown confirmations', () => {
  const doc={house:{key:'us-2-114',snapshot:3000},item:{id:2},series:{t:[500,3000]},
    trades:[[1000,90,2,null],[2000,110,4,2],[2500,111,7,0]]}
  const sample=parseTrades(doc,'us-2-114',2)
  assert.deepEqual(nearTarget(sample,100), {units:6,confirmed:2,unclassified:2,levels:[[90,2],[110,4]]})
  assert.deepEqual([sample.start,sample.end,sample.capped],[500,3000,false])
  const capped=parseTrades({...doc,trades:Array(200).fill(doc.trades[0])},'us-2-114',2)
  assert.deepEqual([capped.start,capped.capped],[1000,true])
  assert.throws(()=>parseTrades(doc,'us-2-111',2))
  assert.throws(()=>parseTrades({...doc,trades:[[2000,100,1,2]]},'us-2-114',2))
})
