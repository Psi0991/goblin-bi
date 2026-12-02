import { useMemo, useSyncExternalStore } from 'react'
import type { Settings } from '../engine/economics'
import type { MarketSelection, MarketSnapshot } from '../providers/snapshot'

export type Commitment = {
  id: number
  side: 'Buy' | 'Market resets'
  qty: number
  cost: number
  reserve: number
  target: number
  asOf: string
}
export const reservedGold = (entries: Commitment[]) => entries.reduce((n, e) => n + e.cost + e.reserve, 0)

export function craftingBudget(wallet: Settings, held: number): Settings {
  return held ? { ...wallet, reserve: wallet.reserve + held } : wallet
}

export function economyPlanKey(market: MarketSelection, character: string, source: MarketSnapshot['source']) {
  return source === 'fixture' ? null
    : ['goblin-bi/economy-plan/v1', market.region, market.rulesetId, market.auctionHouseId, character].join('/')
}

export function readPlan(raw: string | null): Commitment[] {
  try {
    const rows: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(rows)) return []
    const seen = new Set<number>()
    return rows.filter((e) => {
      if (
        !e ||
        !Number.isSafeInteger(e.id) ||
        !e.id ||
        seen.has(e.id) ||
        !['Buy', 'Market resets'].includes(e.side) ||
        ![e.qty, e.cost, e.target].every((v) => Number.isSafeInteger(v) && v > 0) ||
        !Number.isSafeInteger(e.reserve) ||
        e.reserve < 0 ||
        typeof e.asOf !== 'string' ||
        !Number.isFinite(Date.parse(e.asOf))
      )
        return false
      seen.add(e.id)
      return true
    })
  } catch {
    return []
  }
}

const changes = new EventTarget()
const unsaved = new Map<string, string>()

function snapshot(key: string | null) {
  if (key === null) return null
  const fallback = unsaved.get(key)
  if (fallback !== undefined) return fallback
  try { return localStorage.getItem(key) } catch { return null }
}

function subscribe(notify: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key === null) unsaved.clear()
    else unsaved.delete(event.key)
    notify()
  }
  window.addEventListener('storage', sync)
  changes.addEventListener('change', notify)
  return () => {
    window.removeEventListener('storage', sync)
    changes.removeEventListener('change', notify)
  }
}

export function useEconomyPlan(key: string | null) {
  const raw = useSyncExternalStore(subscribe, () => snapshot(key))
  const entries = useMemo(() => readPlan(raw), [raw])
  function change(update: (previous: Commitment[]) => Commitment[]) {
    if (key === null) return
    const save = () => {
      const next = JSON.stringify(update(readPlan(snapshot(key))))
      try {
        localStorage.setItem(key, next)
        unsaved.delete(key)
      } catch { unsaved.set(key, next) }
      changes.dispatchEvent(new Event('change'))
    }
    if (navigator.locks) void navigator.locks.request(key, save).catch(save)
    else save()
  }
  return { entries, held: reservedGold(entries), change }
}
