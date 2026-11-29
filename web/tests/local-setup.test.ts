import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { localCredentialFile, localMarketMiddleware } from '../../api/local-setup'

const origin = 'http://127.0.0.1:5173'
const pair = { clientId: 'fixture-client', clientSecret: 'fixture-secret' }
type Middleware = ReturnType<typeof localMarketMiddleware>
async function call(
  middleware: Middleware,
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const request = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
    method: body === undefined ? 'GET' : 'POST',
    url,
    headers: { host: '127.0.0.1:5173', origin, 'content-type': 'application/json', ...headers },
    socket: { remoteAddress: '127.0.0.1', localPort: 5173 },
  })
  let status = 0,
    output = ''
  const response = {
    writeHead(code: number) {
      status = code
    },
    end(value: string) {
      output = value
    },
  }
  await middleware(request as unknown as IncomingMessage, response as unknown as ServerResponse, () =>
    assert.fail('Expected a handled route'),
  )
  return { status, body: JSON.parse(output), output }
}
test('local setup validates OAuth, preserves previous credentials on rejection, restarts, and serves both live books', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'goblin-setup-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let tokens = 0
  const request: typeof fetch = async (input, init) => {
    const target = new URL(String(input))
    if (target.origin === 'https://oauth.battle.net') {
      tokens++
      const auth = new Headers(init?.headers).get('Authorization')
      return auth === 'Basic ' + Buffer.from(pair.clientId + ':' + pair.clientSecret).toString('base64')
        ? Response.json({ access_token: 'fixture-token', expires_in: 1800 })
        : new Response(null, { status: 401 })
    }
    assert.equal(target.hostname, 'kr.api.blizzard.com')
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer fixture-token')
    const commodity = target.pathname.endsWith('/commodities')
    return Response.json(
      {
        id: 111,
        auctions: [
          { id: 1, item: { id: 2 }, quantity: 1, ...(commodity ? { unit_price: 850 } : { buyout: 1000 }) },
        ],
      },
      { headers: { 'last-modified': 'Sun, 29 Nov 2026 12:00:00 GMT' } },
    )
  }
  const app = localMarketMiddleware(dir, {}, request)
  const setup = '/api/market/credentials',
    status = '/api/market/status'
  assert.equal((await call(app, status)).body.configured, false)
  assert.equal((await call(app, setup, pair, { origin: 'https://example.org' })).status, 403)
  assert.equal((await call(app, setup, pair, { 'x-forwarded-host': 'example.org' })).status, 403)
  assert.equal((await call(app, setup, pair, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await call(app, setup, { ...pair, clientSecret: '' })).status, 400)
  assert.equal(tokens, 0)
  assert.deepEqual(await readdir(dir), [])
  assert.equal((await call(app, setup, pair)).output, '{"configured":true}')
  const stored = await readFile(join(dir, localCredentialFile), 'utf8')
  const result = await call(app, '/api/market/snapshot?region=kr&rulesetId=2&auctionHouseId=111')
  assert.equal(result.status, 200)
  assert.equal(result.body.source, 'blizzard')
  assert.deepEqual(
    result.body.listings.map((r: { commodity: boolean }) => r.commodity),
    [false, true],
  )
  assert.equal(tokens, 1, 'The first refresh reuses the verified token')
  assert.equal((await call(app, setup, { ...pair, clientSecret: 'rejected' })).status, 401)
  assert.equal(await readFile(join(dir, localCredentialFile), 'utf8'), stored)
  const reopened = localMarketMiddleware(dir, {}, request)
  const state = await call(reopened, status)
  assert.ok(state.body.configured && state.body.localSetup)
  assert.ok(!state.output.includes(pair.clientSecret))
  assert.equal((await call(reopened, setup)).status, 405)
})
