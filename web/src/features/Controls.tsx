import { updateLocation, useNavField } from './navigation'
import { useEffect, useState, type ChangeEvent, type Dispatch, type SetStateAction } from 'react'
import { Database, Download, FileUp, PackageOpen, Search, Upload } from 'lucide-react'
import { percentiles, type Settings } from '../engine/economics'
import { materialName, type Item } from '../data/catalog'
import type { AddonSave } from '../providers/addon'
import { BlizzardSetup } from './BlizzardSetup'
import { dateLabel, IconTile, Numeric, Tip } from '../components/Display'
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
export type FilterState = { known: boolean; favorites: boolean; ready: boolean; profitable: boolean; priced: boolean }
type Common = { s: Settings; set: Setter }
export function Check({
  checked,
  onChange,
  children,
  disabled = false,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  children: React.ReactNode
  disabled?: boolean
}) {
  return (
    <label className="check">
      <input type="checkbox" disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  )
}
export function SettingsForm({ s, set, capitalSource }: Common & { capitalSource: 'manual' | 'waiting' | 'synced' }) {
  const change = (key: keyof Settings, v: unknown) => set((old) => ({ ...old, [key]: v }))
  return (
    <div className="form-stack">
      <h3>Capital & capacity</h3>
      <div className="field-grid">
        <Numeric
          label={capitalSource === 'manual' ? 'Character level' : 'Character level (addon)'}
          disabled={capitalSource !== 'manual'}
          value={s.characterLevel}
          min={1}
          nullable
          placeholder="Unknown"
          onChange={(v) => change('characterLevel', v)}
        />
        <Numeric
          label={capitalSource === 'manual' ? 'Available capital (gold)' : capitalSource === 'synced' ? 'Character gold (synced)' : 'Waiting for character gold'}
          disabled={capitalSource !== 'manual'}
          value={capitalSource === 'waiting' ? null : s.capital / 10000}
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
const inventoryQuantities = [
  ['total', 'Bags + Bank'], ['bags', 'Bags'], ['bank', 'Bank'], ['alts', 'Alts'], ['auctions', 'Auctions'],
] as const
const inventoryColumns = [['name', 'Item'], ...inventoryQuantities] as const
type InventoryColumn = (typeof inventoryColumns)[number][0]
type InventorySort = { column: InventoryColumn; descending: boolean }

export function readInventorySort(value: unknown): InventorySort {
  if (value && typeof value === 'object' && 'column' in value && 'descending' in value) {
    const column = inventoryColumns.find(([key]) => key === value.column)
    if (column && typeof value.descending === 'boolean') return { column: column[0], descending: value.descending }
  }
  return { column: 'total', descending: true }
}

export function Inventory({ s, set, report, items, addon, sort, onSort }: Common & {
  report: (s: string) => void
  items: Record<number, Item>
  addon: AddonSave | null
  sort: InventorySort
  onSort: (sort: InventorySort) => void
}) {
  const [query, search] = useNavField('inventoryQuery', '', 'replace'),
    [page, setPage] = useNavField('inventoryPage', 0, 'replace')
  const owned = Object.entries(s.inventory).flatMap(([key, holding]) => {
    const id = Number(key)
    const observed = addon?.inventory?.[id]
    const alts = observed ? observed.altBags + observed.altBank : holding.alts
    const total = holding.bags + holding.bank
    if (total + alts + holding.auctions === 0) return []
    return [{ id, name: items[id]?.name ?? materialName(id), ...holding, alts, total }]
  })
  const term = query.trim().toLowerCase()
  const filtered = owned.filter(row => row.name.toLowerCase().includes(term)).sort((a, b) => {
    const key = sort.column
    const comparison = key === 'name' ? a.name.localeCompare(b.name) : a[key] - b[key]
    return (sort.descending ? -comparison : comparison) || a.name.localeCompare(b.name) || a.id - b.id
  })
  function sortBy(column: InventoryColumn) {
    onSort({ column, descending: column === sort.column ? !sort.descending : column !== 'name' })
    setPage(0)
  }
  const pages = Math.ceil(filtered.length / 12)
  const current = Math.max(0, Math.min(page, pages - 1))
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
        {!addon?.inventory && <label className="button file">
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
        </label>}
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
      </div>
      <div className="scroll-x">
        <table className="inventory-table">
          <thead>
            <tr>
              {inventoryColumns.map(([key, label]) => (
                <th key={key} scope="col" aria-sort={sort.column === key ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                  <button type="button" onClick={() => sortBy(key)}>
                    {label}{sort.column === key && <span aria-hidden="true">{sort.descending ? '↓' : '↑'}</span>}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(current * 12, (current + 1) * 12).map(row => (
              <tr key={row.id}>
                <td>
                  <span className="item-name">
                    {items[row.id] ? <Tip item={items[row.id]}><IconTile item={items[row.id]} /></Tip> : <IconTile />}
                    {row.name}
                  </span>
                </td>
                {inventoryQuantities.map(([key]) => (
                  <td key={key}>{row[key].toLocaleString()}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!filtered.length && (
        <p className="empty">
          <PackageOpen />
          {owned.length ? 'No owned items match your search.' : 'No holdings recorded yet.'}
        </p>
      )}
      <div className="pagination">
        <span>{filtered.length} {filtered.length === 1 ? 'item' : 'items'}</span>
        {pages > 1 && (
          <>
            <button disabled={!current} onClick={() => updateLocation({ inventoryPage: current - 1 })}>Previous</button>
            <button disabled={current + 1 >= pages} onClick={() => updateLocation({ inventoryPage: current + 1 })}>Next</button>
          </>
        )}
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
