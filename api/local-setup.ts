import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { rename, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { join } from 'node:path'
import type { Connect } from 'vite'
import { createBlizzardClient, MarketError, type Credentials } from './blizzard'
import { createMarketHandler } from './handler'

// Vite's .env.* file deny rule and the repository's .gitignore cover this file and temporary writes.
export const localCredentialFile = '.env.goblin-bi.json'
const hosts = new Set(['localhost', '127.0.0.1', '[::1]'])
const peers = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

function loopback(req: IncomingMessage) {
  const host = req.headers.host
  if (!host || !peers.has(req.socket.remoteAddress ?? '')) return false
  if (Object.keys(req.headers).some((k) => k === 'forwarded' || k.startsWith('x-forwarded-'))) return false
  try {
    const url = new URL('http://' + host)
    return url.host === host && hosts.has(url.hostname) && Number(url.port || 80) === req.socket.localPort
  } catch {
    return false
  }
}

function credentials(value: unknown): Required<Credentials> {
  if (!value || typeof value !== 'object')
    throw new MarketError(400, 'Enter the client ID and client secret.')
  const { clientId, clientSecret } = value as Record<string, unknown>
  const printable = (s: unknown): s is string => typeof s === 'string' && /^[!-~]{1,512}$/.test(s)
  if (!printable(clientId) || clientId.includes(':') || !printable(clientSecret)) {
    throw new MarketError(400, 'Paste both values exactly as shown in your Battle.net client.')
  }
  return { BLIZZARD_CLIENT_ID: clientId, BLIZZARD_CLIENT_SECRET: clientSecret }
}

async function readInput(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new MarketError(415, 'Submit the credential form as JSON.')
  }
  const limit = 4096
  if (Number(req.headers['content-length']) > limit)
    throw new MarketError(413, 'Credential form is too large.')
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk)
    length += bytes.length
    if (length > limit) throw new MarketError(413, 'Credential form is too large.')
    chunks.push(bytes)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new MarketError(400, 'The credential form could not be read.')
  }
}

export function localMarketMiddleware(
  directory: string,
  fallback: Credentials,
  request: typeof fetch = fetch,
): Connect.NextHandleFunction {
  const path = join(directory, localCredentialFile)
  let env = fallback
  let storageWarning = ''
  try {
    env = credentials(JSON.parse(readFileSync(path, 'utf8')))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
      storageWarning = 'Goblin BI could not read the saved credentials. You can enter them again.'
  }
  let handler = createMarketHandler(env, request)
  let saving = false
  return async (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/market/')) return next()
    const reply = (status: number, body: object) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(JSON.stringify(body))
    }
    if (url.pathname === '/api/market/status' && req.method === 'GET') {
      return reply(200, {
        configured: Boolean(env.BLIZZARD_CLIENT_ID && env.BLIZZARD_CLIENT_SECRET),
        localSetup: loopback(req),
        storageWarning,
      })
    }
    if (url.pathname !== '/api/market/credentials') {
      const result = await handler(url, req.method)
      res.writeHead(result.status, Object.fromEntries(result.headers.entries()))
      res.end(await result.text())
      return
    }
    if (req.method !== 'POST') return reply(405, { error: 'Use the local setup form to save credentials.' })
    if (!loopback(req) || req.headers.origin !== 'http://' + req.headers.host) {
      return reply(403, { error: 'Open Goblin BI on localhost to set up credentials.' })
    }
    if (saving) return reply(409, { error: 'A credential check is in progress.' })
    saving = true
    try {
      const candidate = credentials(await readInput(req))
      const client = createBlizzardClient(candidate, request)
      try {
        await client.verifyCredentials()
      } catch (e) {
        if (e instanceof MarketError) throw e
        throw new MarketError(502, 'Could not reach Battle.net to check the credentials. Try again.')
      }
      const tmp = path + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(
          tmp,
          JSON.stringify({
            clientId: candidate.BLIZZARD_CLIENT_ID,
            clientSecret: candidate.BLIZZARD_CLIENT_SECRET,
          }),
          { flag: 'wx', mode: 0o600 },
        )
        await rename(tmp, path)
      } catch {
        await rm(tmp, { force: true }).catch(() => {})
        throw new MarketError(
          500,
          'Blizzard accepted the credentials, but Goblin BI could not save the local file.',
        )
      }
      env = candidate
      handler = createMarketHandler(env, request, client)
      storageWarning = ''
      reply(200, { configured: true })
    } catch (e) {
      const error = e instanceof MarketError ? e : new MarketError(500, 'Local credential setup failed.')
      reply(error.status, { error: error.message })
    } finally {
      saving = false
    }
  }
}
