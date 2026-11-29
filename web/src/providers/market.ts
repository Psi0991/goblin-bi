import { isTauri } from '@tauri-apps/api/core'
import { createFixtureSnapshot } from './fixture'
import { isPositiveInteger, isRecord, parseSnapshot, validateSnapshot } from './snapshot'
import type { MarketProvider, MarketSelection, MarketSnapshot } from './snapshot'
export * from './snapshot'
export { createFixtureSnapshot } from './fixture'

async function read(
  path: string,
  parameters: Record<string, string>,
  signal?: AbortSignal,
): Promise<unknown> {
  if (isTauri()) {
    signal?.throwIfAborted()
    const { readDesktopMarket } = await import('./desktop')
    const result = await readDesktopMarket(path, parameters)
    signal?.throwIfAborted()
    return result
  }
  const response = await fetch('/api/market/' + path + '?' + new URLSearchParams(parameters), {
    signal,
    cache: 'no-store',
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok)
    throw new Error(
      isRecord(body) && typeof body.error === 'string'
        ? body.error
        : 'Market service returned HTTP ' + response.status + '.',
    )
  if (body === null) throw new Error('The live market proxy is unavailable on this host.')
  return body
}

async function discover(
  path: string,
  parameters: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ id: number; name: string }[]> {
  const body = await read(path, parameters, signal)
  if (!Array.isArray(body)) throw new Error('Invalid market discovery response.')
  return body.map((entry: unknown) => {
    if (!isRecord(entry) || !isPositiveInteger(entry.id) || typeof entry.name !== 'string')
      throw new Error('Invalid market identifier.')
    return { id: entry.id, name: entry.name }
  })
}

export function discoverRulesets(region: string, signal?: AbortSignal) {
  return discover('rulesets', { region }, signal)
}
export async function marketStatus(signal?: AbortSignal) {
  const value = await read('status', {}, signal)
  if (!isRecord(value) || typeof value.configured !== 'boolean')
    throw new Error('The market proxy did not return its status.')
  return {
    configured: value.configured,
    localSetup: value.localSetup === true,
    storageWarning: typeof value.storageWarning === 'string' ? value.storageWarning : '',
  }
}
export async function isLiveConfigured(signal?: AbortSignal): Promise<boolean> {
  return (await marketStatus(signal)).configured
}
export async function saveBlizzardCredentials(clientId: string, clientSecret: string) {
  if (isTauri()) {
    const { saveDesktopCredentials } = await import('./desktop')
    return saveDesktopCredentials(clientId, clientSecret)
  }
  const response = await fetch('/api/market/credentials', {
    method: 'POST',
    mode: 'same-origin',
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, clientSecret }),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok || !isRecord(body) || body.configured !== true) {
    throw new Error(
      isRecord(body) && typeof body.error === 'string'
        ? body.error
        : 'Goblin BI could not save the credentials.',
    )
  }
}
export function discoverHouses(region: string, rulesetId: number, signal?: AbortSignal) {
  return discover('houses', { region, rulesetId: String(rulesetId) }, signal)
}
export async function fetchLiveSnapshot(
  selection: MarketSelection,
  signal?: AbortSignal,
): Promise<MarketSnapshot> {
  const { region, rulesetId, auctionHouseId } = selection
  const data = await read(
    'snapshot',
    { region, rulesetId: String(rulesetId), auctionHouseId: String(auctionHouseId) },
    signal,
  )
  const snapshot = validateSnapshot(data)
  if (
    snapshot.source !== 'blizzard' ||
    snapshot.region !== region ||
    snapshot.rulesetId !== rulesetId ||
    snapshot.auctionHouseId !== auctionHouseId
  ) {
    throw new Error('The proxy returned a snapshot from a different source or market.')
  }
  return snapshot
}

export const liveProvider: MarketProvider = { load: fetchLiveSnapshot }
export const fixtureProvider: MarketProvider = {
  async load(selection) {
    return createFixtureSnapshot(selection)
  },
}
export function importProvider(input: unknown): MarketProvider {
  const snapshot = parseSnapshot(input)
  return {
    async load(selection) {
      if (
        snapshot.region !== selection.region ||
        snapshot.rulesetId !== selection.rulesetId ||
        snapshot.auctionHouseId !== selection.auctionHouseId
      ) {
        throw new Error('The imported snapshot belongs to another market.')
      }
      return snapshot
    },
  }
}
