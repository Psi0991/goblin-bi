import { useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { MarketSelection, MarketSnapshot } from '../providers/snapshot'
import { captureMarket, type Observation } from './historyData'
import { economyId } from '../data/economyCatalog'

function selection({ region, rulesetId, auctionHouseId }: MarketSelection) {
  return { region, rulesetId, auctionHouseId }
}
export function useHistoryCapture(snapshot: MarketSnapshot | null) {
  const [status, setStatus] = useState({ revision: 0, warning: '' })
  const receipts = useRef(new Map<string, { books: string; sales?: string | null }>())
  useEffect(() => {
    if (!isTauri() || snapshot?.source !== 'blizzard') return
    let active = true
    const house = selection(snapshot)
    async function save(live: MarketSnapshot) {
      const key = [house.region, house.rulesetId, house.auctionHouseId].join('/')
      const previous = receipts.current.get(key)
      const books = [live.listingTimes?.auctions, live.listingTimes?.commodities].join('/')
      const { salesForCapture } = await import('../providers/desktop')
      const sales = previous?.sales === live.demandAsOf ? undefined : salesForCapture(live)
      const results = await Promise.allSettled([
        invoke('history_record', {
          house,
          capture: {
            ...captureMarket(live, previous?.books !== books),
            sales,
            lots:
              previous?.books === books
                ? undefined
                : live.listings.flatMap((lot) => {
                    const id = economyId(lot)
                    return id === null
                      ? []
                      : [[lot.commodity, lot.auctionId, id, lot.unitPrice, lot.quantity]]
                  }),
          },
        }).then(() => receipts.current.set(key, { books, sales: sales ? live.demandAsOf : previous?.sales })),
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
