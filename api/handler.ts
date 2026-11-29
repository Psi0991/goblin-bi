import { createBlizzardClient, MarketError } from './blizzard'
import type { Credentials } from './blizzard'
import { createDemandReader } from './demand'
import { isRegion } from '../web/src/providers/snapshot'

/** A same-origin, read-only HTTP handler shared by the local server and server adapters. */
export function createMarketHandler(
  env: Credentials,
  request: typeof fetch = fetch,
  client = createBlizzardClient(env, request),
) {
  const demand = createDemandReader(request)
  const snapshots = new Map<string, { expires: number; body: string }>()
  const inflight = new Map<string, Promise<string>>()
  function json(body: string, status = 200, retryAfter?: string) {
    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    })
    if (retryAfter) headers.set('Retry-After', retryAfter)
    return new Response(body, { status, headers })
  }
  return async (url: URL, method = 'GET'): Promise<Response> => {
    try {
      if (method !== 'GET') throw new MarketError(405, 'Use GET for market data.')
      if (url.pathname === '/api/market/status') {
        return json(
          JSON.stringify({ configured: Boolean(env.BLIZZARD_CLIENT_ID && env.BLIZZARD_CLIENT_SECRET) }),
        )
      }
      const region = url.searchParams.get('region')
      if (!isRegion(region)) throw new MarketError(400, 'Choose a supported market region.')
      const rulesetId = Number(url.searchParams.get('rulesetId'))
      if (url.pathname === '/api/market/rulesets') return json(JSON.stringify(await client.rulesets(region)))
      if (url.pathname === '/api/market/houses')
        return json(JSON.stringify(await client.houses(region, rulesetId)))
      if (url.pathname !== '/api/market/snapshot') throw new MarketError(404, 'Unknown market route.')
      const auctionHouseId = Number(url.searchParams.get('auctionHouseId'))
      const key = [region, rulesetId, auctionHouseId].join('/')
      const cached = snapshots.get(key)
      if (cached && cached.expires > Date.now()) return json(cached.body)
      let pending = inflight.get(key)
      if (!pending) {
        if (inflight.size >= 4)
          throw new MarketError(429, 'Four markets are refreshing. Try again shortly.', '10')
        const selection = { region, rulesetId, auctionHouseId }
        pending = client
          .snapshot(selection)
          .then(async (snapshot) => {
            const body = JSON.stringify({ ...snapshot, ...(await demand(selection)) })
            if (!snapshots.has(key) && snapshots.size >= 2) {
              const oldest = snapshots.keys().next().value
              if (oldest !== undefined) snapshots.delete(oldest)
            }
            snapshots.set(key, { expires: Date.now() + 60_000, body })
            return body
          })
          .finally(() => inflight.delete(key))
        inflight.set(key, pending)
      }
      return json(await pending)
    } catch (cause) {
      const error =
        cause instanceof MarketError
          ? cause
          : new MarketError(502, 'The market service could not be reached or returned unreadable data.')
      return json(JSON.stringify({ error: error.message }), error.status, error.retryAfter)
    }
  }
}
