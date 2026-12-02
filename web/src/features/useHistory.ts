import { useEffect, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { MarketSelection, MarketSnapshot } from '../providers/snapshot'
import { captureMarket, type Observation } from './historyData'

function selection({ region, rulesetId, auctionHouseId }: MarketSelection) {
  return { region, rulesetId, auctionHouseId }
}
export function useHistoryCapture(snapshot: MarketSnapshot | null) {
  const [status, setStatus] = useState({ revision: 0, warning: '' })
  useEffect(() => {
    if (!isTauri() || snapshot?.source !== 'blizzard') return
    let active = true
    const house = selection(snapshot)
    async function save(live: MarketSnapshot) {
      const results = await Promise.allSettled([
        invoke('history_record', { house, capture: captureMarket(live) }),
        invoke('history_backfill', { house, item: null }),
      ])
      if (active)
        setStatus((old) => ({
          revision: old.revision + 1,
          warning: results.flatMap((x) => (x.status === 'rejected' ? [String(x.reason)] : [])).join(' '),
        }))
    }
    void save(snapshot).catch((e) => {
      if (active) setStatus((old) => ({ ...old, warning: String(e) }))
    })
    return () => {
      active = false
    }
  }, [snapshot])
  return status
}
export function useRecipeHistory(market: MarketSelection, ids: number[], revision: number) {
  const { region, rulesetId, auctionHouseId } = market
  const idList = [...new Set(ids)].join(',')
  const key = [region, rulesetId, auctionHouseId, idList].join('/')
  const [result, setResult] = useState({ key: '', records: [] as Observation[], loading: true, error: '' })
  useEffect(() => {
    let active = true
    const house = { region, rulesetId, auctionHouseId },
      items = idList.split(',').map(Number)
    const run = async () => {
      const read = () => invoke<Observation[]>('history_read', { house, ids: items })
      const cached = await read()
      if (!active) return
      setResult({ key, records: cached, loading: true, error: '' })
      const errors = new Set<string>()
      // The item provider requests selective, sequential access. A recipe change cancels the remaining queue.
      for (const item of [null, ...items]) {
        if (!active) return
        try {
          await invoke('history_backfill', { house, item })
        } catch (e) {
          errors.add(String(e))
        }
      }
      if (!active) return
      const records = await read()
      if (active) setResult({ key, records, loading: false, error: [...errors].join(' ') })
    }
    void run().catch((e) => {
      if (active)
        setResult((old) => ({
          key,
          records: old.key === key ? old.records : [],
          loading: false,
          error: String(e),
        }))
    })
    return () => {
      active = false
    }
  }, [region, rulesetId, auctionHouseId, idList, key, revision])
  return result.key === key ? result : { records: [], loading: true, error: '' }
}
