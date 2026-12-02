import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, emptyHolding, indexListings, type Recipe, type Listing } from '../src/engine/economics'
import { craftRoutes, recipePaybacks } from '../src/engine/craftRoutes'
import { disenchantRows } from '../src/engine/disenchant'
import { parseTrades, nearTarget } from '../src/providers/tradeSample'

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
