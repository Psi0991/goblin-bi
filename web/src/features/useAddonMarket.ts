import { useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { isSnapshotStale, type MarketSnapshot } from '../providers/snapshot'

export function useAddonMarket(snapshot: MarketSnapshot | null, character: string | null) {
  const pending = useRef(Promise.resolve())
  const [report, setReport] = useState<{ snapshot: MarketSnapshot; character: string | null; message: string; path?: string } | null>(null)
  const live = snapshot?.source === 'blizzard' ? snapshot : null
  useEffect(() => {
    setReport(null)
    if (!isTauri() || !live) return
    let active = true
    const send = async () => {
      if (!active) return
      try {
        const times = live.listingTimes
        if (!times?.auctions || !times.commodities || [times.auctions, times.commodities].some(asOf => isSnapshotStale({ asOf })))
          throw new Error('Waiting for fresh Blizzard publication times.')
        const path = await invoke<string>('publish_addon_market', {
          character: character || null,
          data: {
            region: live.region, ruleset: live.rulesetId, house: live.auctionHouseId,
            auctionsAt: Math.floor(Date.parse(times.auctions) / 1000),
            commoditiesAt: Math.floor(Date.parse(times.commodities) / 1000),
            rows: live.listings.map(row => [row.itemId, row.unitPrice, row.quantity, row.commodity ? 0 : row.buyout]),
          },
        })
        if (active) setReport({ snapshot: live, character, path, message: 'Ready for WoW' })
      } catch (error) {
        if (active) setReport({ snapshot: live, character, message: error instanceof Error ? error.message : String(error) })
      }
    }
    // Write in selection order even if the user switches houses during an export.
    pending.current = pending.current.then(send)
    return () => { active = false }
  }, [live, character])
  return live && report?.snapshot === live && report.character === character ? report : null
}
