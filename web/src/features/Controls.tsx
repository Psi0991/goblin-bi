import { useEffect, useState, type ChangeEvent, type Dispatch, type SetStateAction } from 'react'
import { Database, Download, FileUp, PackageOpen, Search, Upload } from 'lucide-react'
import { emptyHolding, percentiles, type Holdings, type Settings } from '../engine/economics'
import { items } from '../data/catalog'
import { BlizzardSetup } from './BlizzardSetup'
import { dateLabel, IconTile, Numeric } from '../components/Display'
import { download, parseConfig } from '../config'
import {
  discoverHouses,
  discoverRulesets,
  knownHouses,
  knownRulesets,
  marketStatus,
  REGIONS,
  type MarketSelection,
  type MarketSnapshot,
} from '../providers/market'
export type Setter = Dispatch<SetStateAction<Settings>>
export type FilterState = { known: boolean; ready: boolean; profitable: boolean; priced: boolean }
type Common = { s: Settings; set: Setter }
export function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  children: React.ReactNode
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  )
}
export function SettingsForm({ s, set }: { s: Settings; set: Setter }) {
  const change = (key: keyof Settings, v: unknown) => set((old) => ({ ...old, [key]: v }))
  return (
    <div className="form-stack">
      <h3>Capital & capacity</h3>
      <div className="field-grid">
        <Numeric
          label="Available capital (gold)"
          value={s.capital / 10000}
          step={0.0001}
          onChange={(v) => change('capital', Math.round(v! * 10000))}
        />
        <Numeric
          label="Gold reserve"
          value={s.reserve / 10000}
          step={0.0001}
          onChange={(v) => change('reserve', Math.round(v! * 10000))}
        />
        <Numeric
          label="Maximum crafts per plan"
          min={1}
          max={500}
          value={s.maxBatch}
          onChange={(v) => change('maxBatch', v)}
        />
        <Numeric
          label="Crafting time (minutes)"
          value={s.minutes}
          nullable
          onChange={(v) => change('minutes', v)}
        />
        <Numeric
          label="Free finished-product slots"
          value={s.slots}
          nullable
          onChange={(v) => change('slots', v)}
        />
        <Numeric
          label="Demand limit (output units)"
          value={s.demandCap}
          nullable
          onChange={(v) => change('demandCap', v)}
        />
      </div>
      <Check checked={s.useDemand} onChange={(v) => change('useDemand', v)}>
        Limit production to one day of estimated demand when available
      </Check>
      <h3>Valuation</h3>
      <div className="field-grid">
        <Numeric
          label="Auction fee (%)"
          value={s.feeBps / 100}
          max={99.99}
          step={0.01}
          onChange={(v) => change('feeBps', Math.round(v! * 100))}
        />
        <label className="field">
          Owned materials
          <select
            value={s.liquidation ? 'sale' : 'replace'}
            onChange={(e) => change('liquidation', e.target.value === 'sale')}
          >
            <option value="replace">Replacement cost at selected P</option>
            <option value="sale">Net liquidation value</option>
          </select>
        </label>
        <label className="field">
          Output sale price
          <select value={s.saleMode} onChange={(e) => change('saleMode', e.target.value)}>
            <option value="lowest">Lowest listed price</option>
            <option value="percentile">Output percentile</option>
            <option value="custom">Custom per item</option>
          </select>
        </label>
        {s.saleMode === 'percentile' && (
          <label className="field">
            Output percentile
            <select value={s.salePercentile} onChange={(e) => change('salePercentile', +e.target.value)}>
              {percentiles.map((p) => (
                <option value={p} key={p}>
                  P{p}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {s.saleMode === 'custom' && (
        <p className="hint">Set each product’s sale price in the recipe inspector.</p>
      )}
    </div>
  )
}
export async function readJson(
  e: ChangeEvent<HTMLInputElement>,
  apply: (v: unknown) => void,
  report: (s: string) => void,
) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  try {
    if (file.size > 200 * 1024 * 1024) throw Error('The file exceeds 200 MB.')
    apply(JSON.parse(await file.text()))
    report('Imported ' + file.name)
  } catch (err) {
    report(err instanceof Error ? err.message : 'Could not read the file.')
  }
}
export function Inventory({ s, set, report }: Common & { report: (s: string) => void }) {
  const [query, search] = useState(''),
    [page, setPage] = useState(0)
  const filtered = Object.values(items)
    .filter((x) => x.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))
  const edit = (id: number, k: keyof Holdings, n: number) => {
    if (!Number.isSafeInteger(n) || n < 0 || n > 10000000) return
    set((old) => ({
      ...old,
      inventory: { ...old.inventory, [id]: { ...emptyHolding, ...old.inventory[id], [k]: n } },
    }))
  }
  return (
    <div className="form-stack">
      <div className="tool-row">
        <label className="search">
          <Search size={15} />
          <input
            aria-label="Find inventory item"
            placeholder="Find an item…"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              setPage(0)
            }}
          />
        </label>
        <label className="button file">
          <Upload size={14} />
          Import JSON
          <input
            type="file"
            accept=".json"
            onChange={(e) =>
              readJson(
                e,
                (v) => {
                  const cfg = parseConfig(v)
                  if (!v || typeof v !== 'object' || !('inventory' in v))
                    throw Error('Expected an inventory object.')
                  set((old) => ({ ...old, inventory: cfg.inventory, bankAsOf: cfg.bankAsOf }))
                },
                report,
              )
            }
          />
        </label>
        <button
          onClick={() => download('goblin-inventory.json', { inventory: s.inventory, bankAsOf: s.bankAsOf })}
        >
          <Download size={14} />
          Export
        </button>
      </div>
      <div className="tool-row">
        <Check checked={s.useBank} onChange={(v) => set((old) => ({ ...old, useBank: v }))}>
          Include bank
        </Check>
        <Check checked={s.useAlts} onChange={(v) => set((old) => ({ ...old, useAlts: v }))}>
          Include alts
        </Check>
      </div>
      <div className="tool-row">
        <p className="hint">
          Bank cache ·{' '}
          {s.bankAsOf
            ? dateLabel(s.bankAsOf) + (Date.now() - Date.parse(s.bankAsOf) > 86400000 ? ' · stale' : '')
            : 'timestamp unknown'}
          . Withdraw bank materials before crafting.
        </p>
        <button onClick={() => set((old) => ({ ...old, bankAsOf: new Date().toISOString() }))}>
          Mark all bank counts verified
        </button>
      </div>
      <div className="scroll-x">
        <table className="inventory-table">
          <thead>
            <tr>
              <th>Item</th>
              {['Bags', 'Bank', 'Alts', 'Auctions'].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(page * 12, page * 12 + 12).map((item) => (
              <tr key={item.id}>
                <td>
                  <span className="item-name">
                    <IconTile item={item} />
                    {item.name}
                  </span>
                </td>
                {(['bags', 'bank', 'alts', 'auctions'] as const).map((k) => (
                  <td key={k}>
                    <input
                      type="number"
                      min={0}
                      aria-label={item.name + ' ' + k}
                      value={s.inventory[item.id]?.[k] ?? 0}
                      onChange={(e) => edit(item.id, k, Number(e.target.value))}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && (
        <p className="empty">
          <PackageOpen />
          No matching items
        </p>
      )}
      <div className="pagination">
        <span>{filtered.length} items</span>
        <button disabled={!page} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <button disabled={(page + 1) * 12 >= filtered.length} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  )
}
type Source = 'fixture' | 'blizzard' | 'import'
export function MarketForm({
  selection,
  source,
  snapshot,
  refreshTime,
  onApply,
  onImport,
  report,
}: {
  selection: MarketSelection
  source: Source
  snapshot: MarketSnapshot | null
  refreshTime: string | null
  onApply: (selection: MarketSelection, source: 'fixture' | 'blizzard') => void
  onImport: (v: unknown) => void
  report: (v: string) => void
}) {
  const [draft, setDraft] = useState(selection),
    [mode, setMode] = useState<'fixture' | 'blizzard'>(
      source === 'blizzard' || new URLSearchParams(location.search).get('setup') === 'blizzard'
        ? 'blizzard'
        : 'fixture',
    )
  const [status, setStatus] = useState<Awaited<ReturnType<typeof marketStatus>> | null>(null)
  const [statusError, setStatusError] = useState('')
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (mode !== 'blizzard') return
    const ac = new AbortController()
    setStatusError('')
    marketStatus(ac.signal)
      .then((result) => {
        if (!ac.signal.aborted) setStatus(result)
      })
      .catch((e) => {
        if (!ac.signal.aborted) setStatusError(e.message)
      })
    return () => ac.abort()
  }, [mode])
  useEffect(() => {
    const url = new URL(location.href)
    if (url.searchParams.get('setup') === 'blizzard') {
      url.searchParams.delete('setup')
      history.replaceState(history.state, '', url.pathname + url.search + url.hash)
    }
  }, [])
  const [rules, setRules] = useState(knownRulesets(draft.region)),
    [houses, setHouses] = useState(knownHouses(draft.rulesetId)),
    [rulesError, setRulesError] = useState(''),
    [housesError, setHousesError] = useState('')
  useEffect(() => {
    const ac = new AbortController()
    setRulesError('')
    setRules(knownRulesets(draft.region))
    if (mode === 'blizzard' && status?.configured)
      discoverRulesets(draft.region, ac.signal)
        .then(setRules)
        .catch((e) => {
          if (!ac.signal.aborted) setRulesError(String(e.message))
        })
    return () => ac.abort()
  }, [draft.region, mode, status?.configured])
  useEffect(() => {
    const ac = new AbortController()
    setHousesError('')
    setHouses(knownHouses(draft.rulesetId))
    if (mode === 'blizzard' && status?.configured)
      discoverHouses(draft.region, draft.rulesetId, ac.signal)
        .then(setHouses)
        .catch((e) => {
          if (!ac.signal.aborted) setHousesError(String(e.message))
        })
    return () => ac.abort()
  }, [draft.region, draft.rulesetId, mode, status?.configured])
  return (
    <div className="form-stack">
      <label className="field">
        Data source
        <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="fixture">Development fixture</option>
          <option value="blizzard">Live Blizzard API</option>
        </select>
      </label>
      <div className="field-grid">
        <label className="field">
          Region
          <select
            value={draft.region}
            onChange={(e) => setDraft({ region: e.target.value, rulesetId: 2, auctionHouseId: 111 })}
          >
            {REGIONS.map((v) => (
              <option key={v} value={v}>
                {v.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Ruleset
          <select
            value={draft.rulesetId}
            onChange={(e) => {
              const id = +e.target.value
              setDraft({ ...draft, rulesetId: id, auctionHouseId: knownHouses(id)[0]?.id ?? 0 })
            }}
          >
            {rules.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Auction house
          <select
            value={draft.auctionHouseId}
            onChange={(e) => setDraft({ ...draft, auctionHouseId: +e.target.value })}
          >
            {houses.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} · {v.id}
              </option>
            ))}
          </select>
        </label>
      </div>
      {rulesError && <p className="notice">Showing built-in rulesets. {rulesError}</p>}
      {housesError && <p className="notice">Showing built-in auction houses. {housesError}</p>}
      {mode === 'blizzard' && (
        <>
          {statusError && (
            <p className="notice error" role="alert">
              {statusError}
            </p>
          )}
          {!status && !statusError && (
            <p className="hint" role="status">
              Checking local configuration…
            </p>
          )}
          {status?.storageWarning && <p className="notice">{status.storageWarning}</p>}
          {status?.localSetup && (!status.configured || editing) && (
            <BlizzardSetup onSaved={() => onApply(draft, 'blizzard')} />
          )}
          {status?.configured && status.localSetup && (
            <button type="button" onClick={() => setEditing(!editing)}>
              {editing ? 'Use saved credentials' : 'Change Blizzard credentials'}
            </button>
          )}
          {status && !status.localSetup && !status.configured && (
            <p className="hint">
              Open Goblin BI on localhost for credential setup, or configure the Blizzard client on this
              server.
            </p>
          )}
        </>
      )}
      {(mode === 'fixture' || (status?.configured && !editing)) && (
        <button
          className="gold-button"
          onClick={() => onApply(draft, mode)}
          disabled={!houses.some((v) => v.id === draft.auctionHouseId)}
        >
          <Database size={15} />
          Load market
        </button>
      )}
      <h3>Snapshot</h3>
      <p className="hint">
        Snapshot time · {dateLabel(snapshot?.asOf ?? null)}
        <br />
        Last successful refresh · {dateLabel(refreshTime)}
      </p>
      <div className="tool-row">
        <label className="button file">
          <FileUp size={15} />
          Import snapshot
          <input type="file" accept=".json" onChange={(e) => readJson(e, onImport, report)} />
        </label>
        <button disabled={!snapshot} onClick={() => download('goblin-snapshot.json', snapshot)}>
          <Download size={15} />
          Export snapshot
        </button>
      </div>
    </div>
  )
}
