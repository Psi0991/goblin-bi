import { useCallback, useEffect, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import {
  DEFAULT_MARKET,
  fixtureProvider,
  isLiveConfigured,
  isRegion,
  liveProvider,
  parseSnapshot,
  type MarketSelection,
  type MarketSnapshot,
} from '../providers/market'
export type MarketMode = 'fixture' | 'blizzard'
type Preference = { selection: MarketSelection; mode: MarketMode }
function preference(): Preference | null {
  try {
    const v = JSON.parse(localStorage.getItem('goblin-bi/market/v1') ?? 'null')
    return v &&
      ['fixture', 'blizzard'].includes(v.mode) &&
      isRegion(v.selection?.region) &&
      Number.isSafeInteger(v.selection.rulesetId) &&
      v.selection.rulesetId > 0 &&
      Number.isSafeInteger(v.selection.auctionHouseId) &&
      v.selection.auctionHouseId > 0
      ? v
      : null
  } catch {
    return null
  }
}
export function useMarket() {
  const [pref, setPref] = useState(preference),
    [version, refresh] = useState(0)
  const [snapshot, setSnapshot] = useState<MarketSnapshot | null>(null),
    [imported, setImported] = useState<MarketSnapshot | null>(null)
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [refreshed, setRefreshed] = useState<string | null>(null)
  const [mode, setMode] = useState<MarketMode>('fixture')
  const selection = pref?.selection ?? DEFAULT_MARKET
  const current = useRef<MarketSnapshot | null>(null)
  useEffect(() => {
    const ac = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      setLoading(true)
      setError('')
      if (imported) {
        current.current = imported
        setSnapshot(imported)
        setRefreshed(new Date().toISOString())
        setLoading(false)
        return
      }
      let source = pref?.mode
      if (!source) source = (await isLiveConfigured(ac.signal).catch(() => false)) ? 'blizzard' : 'fixture'
      if (ac.signal.aborted) return
      setMode(source)
      const old = current.current
      if (
        old &&
        (old.source !== source ||
          old.region !== selection.region ||
          old.rulesetId !== selection.rulesetId ||
          old.auctionHouseId !== selection.auctionHouseId)
      ) {
        setSnapshot(null)
        current.current = null
        setRefreshed(null)
      }
      try {
        const next = await (source === 'blizzard' ? liveProvider : fixtureProvider).load(selection, ac.signal)
        if (!ac.signal.aborted) {
          current.current = next
          setSnapshot(next)
          setRefreshed(new Date().toISOString())
        }
      } catch (e) {
        if (!ac.signal.aborted) setError(e instanceof Error ? e.message : 'Market unavailable.')
      } finally {
        if (!ac.signal.aborted) {
          setLoading(false)
          if (source === 'blizzard' && isTauri())
            timer = setTimeout(() => refresh(v => v + 1), 15 * 60_000)
        }
      }
    }
    void load()
    return () => { ac.abort(); clearTimeout(timer) }
  }, [pref, selection, version, imported])
  const apply = useCallback((selection: MarketSelection, mode: MarketMode) => {
    const value = { selection, mode }
    setImported(null)
    setPref(value)
    try {
      localStorage.setItem('goblin-bi/market/v1', JSON.stringify(value))
    } catch {
      /* Current selection remains usable in memory. */
    }
  }, [])
  return {
    snapshot,
    selection: imported ?? selection,
    mode: imported?.source ?? mode,
    loading,
    error,
    refreshed,
    imported: !!imported,
    refresh: () => refresh((v) => v + 1),
    apply,
    importFile: (v: unknown) => {
      const parsed = parseSnapshot(v)
      setImported(parsed)
      return parsed
    },
  }
}
