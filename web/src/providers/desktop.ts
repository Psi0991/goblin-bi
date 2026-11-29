import { invoke } from '@tauri-apps/api/core'
import { createBlizzardReader, MarketError } from '../../../api/blizzard'
import { cachedDemand } from '../../../api/demand'
import { isRecord, type MarketSelection, type MarketSnapshot } from './snapshot'

async function command<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(name, args)
  } catch (error) {
    if (isRecord(error) && typeof error.status === 'number' && typeof error.message === 'string')
      throw new MarketError(error.status, error.message)
    throw new Error('Goblin BI could not complete the desktop market request.')
  }
}

const decoder = new TextDecoder()
const reader = createBlizzardReader(async (region, path) => {
  const bytes = await command<ArrayBuffer>('market_document', { region, path })
  const doc: unknown = JSON.parse(decoder.decode(bytes))
  if (!isRecord(doc) || !isRecord(doc.data)) throw new Error('Blizzard returned an unreadable document.')
  const time = typeof doc.modified === 'string' ? Date.parse(doc.modified) : NaN
  return { data: doc.data, modified: Number.isFinite(time) ? new Date(time).toISOString() : null }
})
const demand = cachedDemand(async (key) => {
  const bytes = await command<ArrayBuffer>('demand_overview', { key })
  return JSON.parse(decoder.decode(bytes))
})

let cached: { key: string; expires: number; snapshot: Promise<MarketSnapshot> } | undefined
function snapshot(selection: MarketSelection) {
  const key = [selection.region, selection.rulesetId, selection.auctionHouseId].join('/')
  if (cached?.key === key && cached.expires > Date.now()) return cached.snapshot
  const next = reader.snapshot(selection).then(async (book) => ({ ...book, ...(await demand(selection)) }))
  cached = { key, expires: Date.now() + 60_000, snapshot: next }
  void next.catch(() => { if (cached?.snapshot === next) cached = undefined })
  return next
}

export async function readDesktopMarket(path: string, params: Record<string, string>) {
  switch (path) {
    case 'status': return command('credential_status')
    case 'rulesets': return reader.rulesets(params.region)
    case 'houses': return reader.houses(params.region, Number(params.rulesetId))
    case 'snapshot': return snapshot({
      region: params.region, rulesetId: Number(params.rulesetId), auctionHouseId: Number(params.auctionHouseId),
    })
    default: throw new Error('Unknown desktop market request.')
  }
}

export async function saveDesktopCredentials(clientId: string, clientSecret: string) {
  await command('save_credentials', { clientId, clientSecret })
  cached = undefined
}
