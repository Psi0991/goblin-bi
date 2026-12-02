import test from 'node:test'
import assert from 'node:assert/strict'
import { createMarketHandler } from '../../api/handler'
import { createBlizzardReader, normalizeListings } from '../../api/blizzard'
import { readDemand } from '../../api/demand'
import {
  DEFAULT_MARKET,
  defaultFeeBps,
  isSnapshotStale,
  knownHouses,
  parseSnapshot,
  validateSnapshot,
} from '../src/providers/snapshot'

const url = new URL('http://localhost/api/market/snapshot?region=us&rulesetId=2&auctionHouseId=111')
const creds = { BLIZZARD_CLIENT_ID: 'test-client', BLIZZARD_CLIENT_SECRET: 'test-secret' }
const auctionTime = 'Sun, 29 Nov 2026 10:00:00 GMT'
const goodsTime = 'Sun, 29 Nov 2026 09:00:00 GMT'
const ordinary = {
  id: 111,
  auctions: [
    { id: 1, item: { id: 12 }, buyout: 5, quantity: 2 },
    { id: 2, item: { id: 13 }, bid: 100, quantity: 3 },
  ],
}
const commodities = { auctions: [{ id: 123456, item: { id: 19 }, quantity: 10, unit_price: 7 }] }
const snapshot = {
  version: 1,
  source: 'blizzard',
  ...DEFAULT_MARKET,
  asOf: new Date(goodsTime).toISOString(),
  listings: [...normalizeListings(ordinary, false, 111), ...normalizeListings(commodities, true, 111)],
}

test('ordinary total buyouts retain indivisible copper and commodity totals multiply exact units', () => {
  assert.deepEqual(
    snapshot.listings.map((row) => [row.unitPrice, row.quantity, row.buyout]),
    [
      [3, 2, 5],
      [7, 10, 70],
    ],
  )
  assert.equal(normalizeListings({ id: 111, name: 'Alliance', ruleset: {} }, false, 111).length, 0)
  assert.throws(() => normalizeListings({}, true, 111))
  assert.throws(() => normalizeListings({ id: 114, auctions: [] }, false, 111))
})
test('repeated live bids on one auction count once and preserve other auctions and both books', async () => {
  const row = { id: 295310556, item: { id: 10051 }, quantity: 1, buyout: 50000, bid: 9900 }
  const goods = { id: row.id, item: { id: 2447 }, quantity: 10, unit_price: 7 }
  const reader = createBlizzardReader(async (_region, path) => ({
    data: path.endsWith('/commodities') ? { auctions: [goods, goods] }
      : { id: 114, auctions: [row, { ...row, id: row.id + 1 }, { ...row, bid: 10400 }] },
    modified: null,
  }))
  const market = validateSnapshot(await reader.snapshot({ ...DEFAULT_MARKET, auctionHouseId: 114 }))
  assert.deepEqual(market.listings.map(r => [r.commodity, r.auctionId, r.itemId, r.quantity, r.buyout]), [
    [false, String(row.id), 10051, 1, 50000],
    [false, String(row.id + 1), 10051, 1, 50000],
    [true, String(row.id), 2447, 10, 70],
  ])
})

test('a repeated live auction ID must agree on the item, quantity and executable price', () => {
  const row = { id: 1, item: { id: 12 }, quantity: 2, buyout: 5 }
  for (const other of [{ ...row, item: { id: 13 } }, { ...row, quantity: 1 }, { ...row, buyout: 6 }])
    assert.throws(() => normalizeListings({ id: 114, auctions: [row, other] }, false, 114), /conflicting listings for ordinary auction 1/)
  const good = { ...row, unit_price: 3 }
  assert.throws(() => normalizeListings({ auctions: [good, { ...good, unit_price: 4 }] }, true, 114), /conflicting listings for commodity auction 1/)
})

test('import validates all records, origin, IDs, quantities, prices and demand metadata', () => {
  assert.equal(parseSnapshot(snapshot).source, 'import')
  assert.equal(parseSnapshot({ ...snapshot, source: 'fixture' }).source, 'fixture')
  assert.throws(() => validateSnapshot({ ...snapshot, asOf: 'yesterday' }))
  assert.throws(() =>
    validateSnapshot({ ...snapshot, listings: [...snapshot.listings, snapshot.listings[0]] }),
  )
  for (const patch of [
    { itemId: -1 },
    { quantity: 0 },
    { buyout: 0 },
    { unitPrice: 4.2 },
    { commodity: 'false' },
  ]) {
    assert.throws(() => validateSnapshot({ ...snapshot, listings: [{ ...snapshot.listings[0], ...patch }] }))
  }
  assert.throws(() => validateSnapshot({ ...snapshot, listings: [{ ...snapshot.listings[1], buyout: 80 }] }))
  assert.throws(() => validateSnapshot({ ...snapshot, demand: { 19: 42 } }))
  assert.throws(() => validateSnapshot({ ...snapshot, listingTimes: { auctions: null, commodities: null } }))
})
test('staleness uses publication time even if the last refresh just succeeded', () => {
  const now = Date.parse(goodsTime)
  assert.equal(isSnapshotStale(snapshot, now), false)
  assert.equal(isSnapshotStale(snapshot, now + 7_200_001), true)
  assert.equal(isSnapshotStale({ asOf: null }, now), true)
  assert.equal(isSnapshotStale(snapshot, now - 7_200_001), true)
})
test('house and fee are independent of repeated house IDs in other ruleset indexes', () => {
  assert.deepEqual(
    knownHouses(2).map((h) => h.id),
    [111, 114, 117],
  )
  assert.equal(defaultFeeBps(117), 1500)
  assert.equal(defaultFeeBps(114), 500)
})
test('credentials and selection failures do not make upstream requests', async () => {
  const handler = createMarketHandler({}, async () => {
    throw new Error('Unexpected request')
  })
  const statusUrl = new URL('http://localhost/api/market/status')
  assert.deepEqual(await (await handler(statusUrl)).json(), { configured: false })
  assert.deepEqual(await (await createMarketHandler(creds)(statusUrl)).json(), { configured: true })
  assert.equal((await handler(url)).status, 503)
  const wrongHouse = new URL(url)
  wrongHouse.searchParams.set('auctionHouseId', '999')
  assert.equal((await handler(wrongHouse)).status, 400)
  const wrongRegion = new URL(url)
  wrongRegion.searchParams.set('region', 'bad')
  assert.equal((await handler(wrongRegion)).status, 400)
})
test('concurrent loads share OAuth, both books and cache, preserving both source times', async () => {
  const calls: string[] = []
  const handler = createMarketHandler(creds, async (input, init) => {
    const path = new URL(String(input))
    calls.push(path.pathname)
    if (path.host === 'oauth.battle.net') {
      assert.equal(init?.method, 'POST')
      assert.match(new Headers(init?.headers).get('authorization') ?? '', /^Basic /)
      return Response.json({ access_token: 'demo-token', expires_in: 10000 })
    }
    if (path.host === 'auctionhouse.tk.gg') return new Response(null, { status: 503 })
    assert.equal(path.searchParams.get('namespace'), 'dynamic-forever-us')
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer demo-token')
    const goods = path.pathname.endsWith('/commodities')
    return Response.json(goods ? commodities : ordinary, {
      headers: { 'Last-Modified': goods ? goodsTime : auctionTime },
    })
  })
  const [a, b] = await Promise.all([handler(url), handler(url)])
  const aData = await a.json()
  assert.deepEqual(aData, await b.json())
  assert.deepEqual(aData, await (await handler(url)).json())
  assert.equal(calls.length, 4)
  assert.deepEqual(validateSnapshot(aData).listings, snapshot.listings)
  assert.equal(aData.asOf, new Date(goodsTime).toISOString())
  assert.equal(aData.listingTimes.auctions, new Date(auctionTime).toISOString())
  assert.equal(aData.demand, undefined)
})
test('a missing component invalidates the entire refresh', async () => {
  const handler = createMarketHandler(creds, async (input) => {
    const path = new URL(String(input))
    if (path.host === 'oauth.battle.net') return Response.json({ access_token: 'token', expires_in: 50 })
    if (path.pathname.endsWith('commodities')) return Response.json({ error: 'failed' }, { status: 502 })
    return Response.json(ordinary)
  })
  const response = await handler(url)
  assert.equal(response.status, 502)
  assert.equal((await response.json()).listings, undefined)
})
test('discovery handles the alternate house index and keeps only the selected ruleset group', async () => {
  const paths: string[] = []
  const handler = createMarketHandler(creds, async (input) => {
    const path = new URL(String(input)).pathname
    paths.push(path)
    if (path === '/token') return Response.json({ access_token: 'test', expires_in: 3600 })
    if (path === '/data/wow/ruleset/index')
      return Response.json({ rulesets: [{ id: 2, name: { en_US: 'Normal' } }] })
    if (path.endsWith('/auctions/')) return new Response(null, { status: 404 })
    return Response.json({
      auctions: [
        { id: 110, name: 'Alliance' },
        { id: 111, name: 'Alliance' },
      ],
    })
  })
  const rules = new URL('http://localhost/api/market/rulesets?region=us')
  const houses = new URL('http://localhost/api/market/houses?region=us&rulesetId=2')
  assert.deepEqual(await (await handler(rules)).json(), [{ id: 2, name: 'Normal' }])
  assert.deepEqual(await (await handler(houses)).json(), [{ id: 111, name: 'Alliance' }])
  assert.ok(paths.includes('/data/wow/ruleset/2/auctions/index'))
})
test('live discovery accepts unnamed ruleset references and uses labels only for supported IDs', async () => {
  const reader = createBlizzardReader(async () => ({
    data: { rulesets: [
      { key: { href: 'https://us.api.blizzard.com/data/wow/ruleset/1?namespace=dynamic-forever-us' }, id: 1 },
      { id: 15 }, { id: 999 }, { id: 2, name: { en_US: 'Live Normal' } }, { id: 3 },
    ] },
    modified: null,
  }))
  assert.deepEqual(await reader.rulesets('us'), [
    { id: 1, name: 'PvP' }, { id: 15, name: 'Roleplay PvP' },
    { id: 2, name: 'Live Normal' }, { id: 3, name: 'Roleplay' },
  ])
  assert.deepEqual(await reader.rulesets('kr'), [{ id: 1, name: 'PvP' }, { id: 2, name: 'Live Normal' }])
})
test('malformed discovery documents identify the failed list', async () => {
  const reader = createBlizzardReader(async () => ({
    data: { rulesets: [{ id: '2' }], auctions: {} }, modified: null,
  }))
  await assert.rejects(reader.rulesets('us'), /ruleset list/i)
  await assert.rejects(reader.houses('us', 2), /auction.house list/i)
})
test('rate limits carry Retry-After and prevent immediate retries', async () => {
  let attempts = 0
  const handler = createMarketHandler(creds, async () => {
    attempts++
    return new Response(null, { status: 429, headers: { 'Retry-After': '120' } })
  })
  const first = await handler(url)
  assert.equal(first.status, 429)
  assert.equal(first.headers.get('retry-after'), '120')
  assert.equal((await handler(url)).status, 429)
  assert.equal(attempts, 1)
})
test('daily demand scales each item by its measured hours and preserves zero versus unknown', () => {
  const t = Date.parse(goodsTime),
    key = 'us-2-111'
  const scan = {
    t,
    house: { key },
    f: ['flowHours', 'vol24'],
    items: [
      { id: 1, o: [24, 0] },
      { id: 2, o: [24, 19] },
      { id: 3, o: [21, 31] },
      { id: 4, o: [24, null] },
      { id: 5, o: [21, 0] },
      { id: 6, o: [0, 0] },
      { id: 7, o: [25, 100] },
      { id: 8, o: [null, 10] },
      { id: 9, o: [1, -1] },
    ],
  }
  const observation = readDemand(scan, key, t)
  assert.deepEqual(observation.demand, { 1: 0, 2: 19, 3: 35, 5: 0 })
  assert.deepEqual(observation.demandHours, { 1: 24, 2: 24, 3: 21, 5: 21 })
  const imported = parseSnapshot(JSON.stringify({ ...snapshot, ...observation }))
  assert.deepEqual(imported.demandHours, observation.demandHours)
  for (const demandHours of [{ 3: 25 }, { 3: 0 }, { 4: 12 }])
    assert.throws(() => validateSnapshot({ ...snapshot, ...observation, demandHours }))
  assert.deepEqual(readDemand(scan, 'eu-2-111', t), {})
  assert.deepEqual(readDemand(scan, key, t + 20_000_000), {})
})
