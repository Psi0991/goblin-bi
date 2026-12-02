import {
  isPositiveInteger,
  isRecord,
  isRegion,
  knownHouses,
  knownRulesets,
} from '../web/src/providers/snapshot'
import type { MarketListing, MarketSelection, MarketSnapshot } from '../web/src/providers/snapshot'

export interface Credentials {
  BLIZZARD_CLIENT_ID?: string
  BLIZZARD_CLIENT_SECRET?: string
}
export class MarketError extends Error {
  readonly status: number
  readonly retryAfter?: string
  constructor(status: number, message: string, retryAfter?: string) {
    super(message)
    this.status = status
    this.retryAfter = retryAfter
  }
}
export type MarketDocument = { data: Record<string, unknown>; modified: string | null }

async function readDocument(response: Response): Promise<Record<string, unknown>> {
  const data: unknown = await response.json()
  if (!isRecord(data)) throw new MarketError(502, 'The market service returned an unreadable document.')
  return data
}
function badSchema(): never {
  throw new MarketError(502, 'The upstream market format changed. The snapshot could not be loaded.')
}
const LOCALES: Record<string, string> = { us: 'en_US', eu: 'en_GB', kr: 'ko_KR', tw: 'zh_TW' }

export function normalizeListings(
  data: Record<string, unknown>,
  commodity: boolean,
  houseId: number,
): MarketListing[] {
  if (!commodity && data.id !== houseId) badSchema()
  // Known empty houses may omit the auction array from the ordinary house document.
  if (!commodity && data.auctions === undefined && isRecord(data.ruleset) && data.name !== undefined)
    return []
  if (!Array.isArray(data.auctions)) badSchema()
  const listings = new Map<string, MarketListing>()
  for (const row of data.auctions) {
    if (
      !isRecord(row) ||
      !isPositiveInteger(row.id) ||
      !isRecord(row.item) ||
      !isPositiveInteger(row.item.id) ||
      !isPositiveInteger(row.quantity)
    )
      badSchema()
    if (!commodity && (row.buyout === undefined || row.buyout === 0) && isPositiveInteger(row.bid)) continue
    const price = commodity ? row.unit_price : row.buyout
    if (!isPositiveInteger(price)) badSchema()
    const auctionId = String(row.id)
    const bonuses = row.item.bonus_lists
    const bonusId = Array.isArray(bonuses) && bonuses.length === 1 && isPositiveInteger(bonuses[0]) ? bonuses[0] : undefined
    const modifiedGear = ['rand', 'random_property_id', 'random_suffix', 'random_suffix_id', 'context', 'modifiers', 'bonus_list_ids']
      .some(key => {
        const value = (row.item as Record<string, unknown>)[key]
        return Array.isArray(value) ? value.length > 0 : value != null && value !== 0 && value !== '0'
      }) || (Array.isArray(bonuses) ? bonuses.length > 0 && !bonusId : bonuses != null)
    const buyout = commodity ? price * row.quantity : price
    if (!Number.isSafeInteger(buyout)) badSchema()
    // A bid update can appear as a second row for the same buyout and stock.
    const existing = listings.get(auctionId)
    if (existing) {
      if (modifiedGear || existing.bonusId !== bonusId) existing.modifiedGear = true
      if (existing.itemId !== row.item.id || existing.quantity !== row.quantity || existing.buyout !== buyout)
        throw new MarketError(502, `Blizzard returned conflicting listings for ${commodity ? 'commodity' : 'ordinary'} auction ${auctionId}.`)
      continue
    }
    listings.set(auctionId, {
      itemId: row.item.id,
      auctionId,
      quantity: row.quantity,
      buyout,
      unitPrice: commodity ? price : Math.ceil(price / row.quantity),
      commodity,
      ...(bonusId ? { bonusId } : {}),
      ...(modifiedGear ? { modifiedGear: true } : {}),
    })
  }
  return [...listings.values()]
}

export function createBlizzardClient(env: Credentials, request: typeof fetch = fetch) {
  let token: { value: string; expires: number } | undefined
  let pendingToken: Promise<string> | undefined
  let retryAt = 0
  function checkBackoff() {
    if (retryAt > Date.now())
      throw new MarketError(
        429,
        'Blizzard is limiting requests. Try again after the indicated delay.',
        String(Math.ceil((retryAt - Date.now()) / 1000)),
      )
  }
  function checkResponse(response: Response) {
    if (response.ok) return
    if (response.status === 429) {
      const header = response.headers.get('retry-after') ?? '60'
      const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now()
      const seconds = Number.isFinite(delay) ? Math.max(1, Math.ceil(delay / 1000)) : 60
      retryAt = Date.now() + seconds * 1000
      throw new MarketError(
        429,
        'Blizzard is limiting requests. Try again after ' + seconds + ' seconds.',
        String(seconds),
      )
    }
    if (response.status === 404)
      throw new MarketError(404, 'Blizzard has no market document at this Forever ruleset and house.')
    if (response.status === 401 || response.status === 403)
      throw new MarketError(
        503,
        'Blizzard declined the server credentials. Check the configured Battle.net client.',
      )
    throw new MarketError(502, 'Blizzard returned HTTP ' + response.status + '. Refresh to try again.')
  }
  async function authenticate(): Promise<string> {
    if (!env.BLIZZARD_CLIENT_ID || !env.BLIZZARD_CLIENT_SECRET) {
      throw new MarketError(
        503,
        'Live data requires BLIZZARD_CLIENT_ID and BLIZZARD_CLIENT_SECRET on the server.',
      )
    }
    const auth = Buffer.from(env.BLIZZARD_CLIENT_ID + ':' + env.BLIZZARD_CLIENT_SECRET).toString('base64')
    const response = await request('https://oauth.battle.net/token', {
      method: 'POST',
      headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(12_000),
      redirect: 'error',
    })
    if (response.status === 400 || response.status === 401 || response.status === 403)
      throw new MarketError(
        401,
        'Battle.net declined these credentials. Copy the ID and secret from the same developer client and try again.',
      )
    checkResponse(response)
    const body = await readDocument(response)
    if (typeof body.access_token !== 'string' || !body.access_token || !isPositiveInteger(body.expires_in))
      throw new MarketError(502, 'Battle.net returned an invalid token response.')
    token = { value: body.access_token, expires: Date.now() + Math.max(0, body.expires_in - 60) * 1000 }
    return token.value
  }
  function accessToken() {
    if (token && token.expires > Date.now()) return Promise.resolve(token.value)
    return (pendingToken ??= authenticate().finally(() => {
      pendingToken = undefined
    }))
  }
  async function document(region: string, path: string): Promise<MarketDocument> {
    if (!isRegion(region)) throw new MarketError(400, 'Unknown Forever region.')
    checkBackoff()
    const url = new URL(path, 'https://' + region + '.api.blizzard.com')
    url.search = new URLSearchParams({
      namespace: 'dynamic-forever-' + region,
      locale: LOCALES[region],
    }).toString()
    async function get(value: string) {
      return request(url, {
        headers: { Authorization: 'Bearer ' + value },
        signal: AbortSignal.timeout(30_000),
        redirect: 'error',
      })
    }
    const value = await accessToken()
    let response = await get(value)
    if (response.status === 401) {
      if (token?.value === value) token = undefined
      response = await get(await accessToken())
    }
    checkResponse(response)
    const lastModified = Date.parse(response.headers.get('Last-Modified') ?? '')
    return {
      data: await readDocument(response),
      modified: Number.isFinite(lastModified) ? new Date(lastModified).toISOString() : null,
    }
  }

  return {
    ...createBlizzardReader(document),
    async verifyCredentials() {
      await accessToken()
    },
  }
}

export function createBlizzardReader(document: (region: string, path: string) => Promise<MarketDocument>) {
  function choices(value: unknown, supported: { id: number; name: string }[], list: string) {
    const invalid = () => new MarketError(502, `Blizzard returned an unreadable ${list} list.`)
    if (!Array.isArray(value)) throw invalid()
    const result: { id: number; name: string }[] = []
    for (const entry of value) {
      if (!isRecord(entry) || !isPositiveInteger(entry.id)) throw invalid()
      const known = supported.find((option) => option.id === entry.id)
      if (!known) continue
      // Blizzard can return an index reference with just a key and ID.
      const labels = isRecord(entry.name) ? [entry.name.en_US, ...Object.values(entry.name)] : [entry.name]
      const name = labels.find((label): label is string => typeof label === 'string' && !!label.trim())
      result.push({ id: entry.id, name: name?.trim() ?? known.name })
    }
    return result
  }
  return {
    async rulesets(region: string) {
      const index = await document(region, '/data/wow/ruleset/index')
      return choices(index.data.rulesets, knownRulesets(region), 'ruleset')
    },
    async houses(region: string, rulesetId: number) {
      if (!knownRulesets(region).some((rule) => rule.id === rulesetId))
        throw new MarketError(400, 'Unsupported Forever ruleset.')
      const path = '/data/wow/ruleset/' + rulesetId + '/auctions/'
      let index: MarketDocument
      try {
        index = await document(region, path)
      } catch (error) {
        if (!(error instanceof MarketError) || error.status !== 404) throw error
        index = await document(region, path + 'index')
      }
      return choices(index.data.auctions, knownHouses(rulesetId), 'auction house')
    },
    async snapshot(selection: MarketSelection): Promise<MarketSnapshot> {
      const { region, rulesetId, auctionHouseId } = selection
      if (
        !knownRulesets(region).some((rule) => rule.id === rulesetId) ||
        !knownHouses(rulesetId).some((h) => h.id === auctionHouseId)
      ) {
        throw new MarketError(400, 'Choose an auction house matching the selected region and ruleset.')
      }
      const path = '/data/wow/ruleset/' + rulesetId + '/auctions/' + auctionHouseId
      const [house, commodity] = await Promise.all([
        document(region, path),
        document(region, path + '/commodities'),
      ])
      const listings = [
        ...normalizeListings(house.data, false, auctionHouseId),
        ...normalizeListings(commodity.data, true, auctionHouseId),
      ]
      return {
        version: 1,
        source: 'blizzard',
        ...selection,
        listings,
        asOf: house.modified && commodity.modified ? [house.modified, commodity.modified].sort()[0] : null,
        listingTimes: { auctions: house.modified, commodities: commodity.modified },
      }
    },
  }
}
