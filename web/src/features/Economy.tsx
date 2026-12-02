import { useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Search, SlidersHorizontal, ShoppingBasket, Wallet, Layers3, Coins } from 'lucide-react'
import { amount, IconTile, WalletBalance } from '../components/Display'
import { availableGold, emptyHolding, owned, netRevenue, type Book, type Item, type Recipe, type Settings } from '../engine/economics'
import { defaultRules, economyBook, ingredientMarketItem, emptyEvidence, type HouseEvidence, type Rules } from '../engine/economy'
import { materialName } from '../data/catalog'
import IngredientMarket from './IngredientMarket'
import type { PriceHistorySource } from './ItemPriceHistory'
import { economyItem } from '../data/economyCatalog'
import { isSnapshotStale, type MarketSnapshot } from '../providers/snapshot'
import { readPlan, reservedGold, scanItem, type Commitment, type ScanRow, type Side } from './economyScan'
import { EconomyCharts } from './EconomyCharts'
import { VendorScanner } from './VendorScanner'
import { CraftChains } from './CraftChains'
import { RecipePayback } from './RecipePayback'
import { DisenchantScanner } from './DisenchantScanner'
import { TradeEvidence } from './TradeEvidence'
import { withinSkill } from '../engine/craftRoutes'
import { updateLocation, useNavField } from './navigation'

const sides: Side[] = ['Buy', 'Sell', 'Market resets']
const productionViews = ['Craft to vendor', 'Craft chains', 'Recipe payback', 'Disenchant'] as const
type EconomyView = Side | typeof productionViews[number]
const scopes = ['Ranked', 'Speculative', 'All'] as const
type Sort =
  | 'name'
  | 'ask'
  | 'delta'
  | 'qty'
  | 'profit'
  | 'roi'
  | 'peak'
  | 'exit'
  | 'hour'
  | 'owned'
  | 'volume'
const defaultSort: { key: Sort; desc: boolean } = { key: 'profit', desc: true }
const money = (n: number | null | undefined) => (n == null ? '—' : amount(n))
const number = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 1 })
const duration = (h: number | null | undefined) =>
  h == null ? '—' : h < 1 ? Math.ceil(h * 60) + 'm' : h >= 48 ? number(h / 24) + 'd' : number(h) + 'h'
const pct = (n: number | null | undefined) => (n == null ? '—' : number(n) + '%')
function readLocal(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function storeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* session remains usable */
  }
}
const limits: Record<keyof Rules, [number, number]> = {
  window: [7, 30],
  hold: [0.05, 90],
  share: [0.1, 100],
  roi: [0, 10000],
}
function loadRules(): Rules {
  const result = { ...defaultRules }
  try {
    const saved = JSON.parse(readLocal('goblin-bi/economy-rules') ?? '{}')
    for (const key of Object.keys(result) as (keyof Rules)[]) {
      const v = saved[key],
        [min, max] = limits[key]
      if (Number.isFinite(v) && v >= min && v <= max && (key !== 'window' || v === 7 || v === 30))
        result[key] = v
    }
  } catch {
    /* use defaults */
  }
  return result
}
function sortValue(row: ScanRow, key: Sort, side: Side) {
  switch (key) {
    case 'ask':
      return row.item.ask
    case 'delta':
      return row.delta
    case 'qty':
      return side === 'Market resets' ? row.reset?.qty : (row.buy?.qty ?? row.cheap)
    case 'profit':
      return side === 'Market resets' ? row.reset?.normal.profit : row.buy?.profit
    case 'roi':
      return row.buy?.roi
    case 'hour':
      return row.reset?.normal.perHour
    case 'exit':
      return row.reset?.normal.exit
    case 'peak':
      return row.reset?.normal.peak
    case 'volume':
      return row.volume
    case 'owned':
      return row.item.id < 0 ? null : row.ownedUnits
    default:
      return null
  }
}
const columns: Record<Side, [Sort, string][]> = {
  Buy: [
    ['delta', 'vs. reference'],
    ['qty', 'Buy units'],
    ['profit', 'Net profit'],
    ['roi', 'Return'],
  ],
  Sell: [
    ['delta', 'vs. reference'],
    ['owned', 'Owned'],
    ['volume', 'Units/day'],
  ],
  'Market resets': [
    ['qty', 'Clear units'],
    ['peak', 'Peak gold'],
    ['exit', 'Time to exit'],
    ['hour', 'Net / hour'],
  ],
}
function cell(row: ScanRow, key: Sort, side: Side) {
  const n = sortValue(row, key, side)
  if (key === 'exit') return duration(n)
  if (key === 'delta' || key === 'roi') return pct(n)
  if (['ask', 'peak', 'hour', 'profit'].includes(key)) return money(n)
  return number(n)
}
function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="econ-facts">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
function RuleInput({
  label,
  value,
  rule,
  onChange,
}: {
  label: string
  value: number
  rule: keyof Rules
  onChange: (n: number) => void
}) {
  const [min, max] = limits[rule]
  return (
    <label>
      {label}
      <input
        key={value}
        aria-label={label}
        type="number"
        step="any"
        min={min}
        max={max}
        defaultValue={value}
        onBlur={(e) => {
          const n = e.target.valueAsNumber
          if (Number.isFinite(n) && n >= min && n <= max) onChange(n)
          else e.target.value = String(value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
    </label>
  )
}
function TradeDetail({
  snap,
  row,
  side,
  rules,
  now,
  override,
  setTarget,
  add,
  canAdd,
  hourly,
  loading,
  historySource,
  ingredient,
}: {
  snap: MarketSnapshot
  row: ScanRow
  side: Side
  rules: Rules
  now: number
  override?: number
  setTarget: (n?: number) => void
  add: () => void
  canAdd: boolean
  hourly: () => void
  loading: boolean
  historySource: PriceHistorySource
  ingredient: boolean
}) {
  const { item, buy, reset, ref, e } = row
  const target =
    side === 'Market resets'
      ? (reset?.target ?? item.ask)
      : side === 'Sell'
        ? (override ?? item.ask)
        : (buy?.target ?? item.ask)
  const quantity = side === 'Market resets' ? (reset?.qty ?? 0) : side === 'Sell' ? 0 : (buy?.qty ?? 0)
  const competing = item.tiers.filter((t) => t.price <= target).at(-1)?.cumulative ?? 0
  return (
    <aside className="panel econ-detail" aria-label="Trade details">
      <div className="econ-detail-head">
        <small>{item.quality ?? 'Auction house'}</small>
        <h2>{ingredient ? 'Buy analysis' : item.name}</h2>
        <span>
          Lowest ask <b>{money(item.ask)}</b> · {number(item.total)} listed
        </span>
      </div>
      {row.reasons.length > 0 && <p className="econ-warning">{row.reasons.join(' · ')}</p>}
      {side === 'Buy' && (
        <>
          <Facts
            rows={[
              [rules.window + 'd reference', money(ref.price)],
              ['Units below reference', number(row.cheap)],
              [row.reasons.length ? 'What-if purchase' : 'Suggested purchase', number(buy?.qty) + ' units'],
              ['Buy cost', money(buy?.cost)],
              ['Resale target / unit', money(buy?.target)],
              ['Estimated net profit', money(buy?.profit)],
              ['After-fee return', pct(buy?.roi)],
            ]}
          />
          <small>
            {row.allowance === Infinity
              ? 'Demand limit unknown'
              : number(row.allowance) + ' units of demand allowance after owned stock'}{' '}
            · {money(row.cash)} available.
            {buy &&
              (buy.qty >= row.allowance
                ? ' Limited by demand.'
                : buy.empty
                  ? ' Clears every listing.'
                  : buy.qty === (row.cheap ?? 0)
                    ? ' Limited by discounted supply.'
                    : ' Sized for executable lots, gold and net return.')}
          </small>
        </>
      )}
      {side === 'Sell' && (
        <>
          <label className="econ-target">
            Proposed sale price (copper)
            <input
              key={item.id}
              type="number"
              min={1}
              defaultValue={target}
              onChange={(e) =>
                setTarget(
                  Number.isSafeInteger(e.target.valueAsNumber) && e.target.valueAsNumber > 0
                    ? e.target.valueAsNumber
                    : undefined,
                )
              }
            />
          </label>
          <Facts
            rows={[
              [rules.window + 'd reference', money(ref.price)],
              ['Price premium', pct(row.delta)],
              ['Available owned units', item.id < 0 ? 'Suffix inventory unknown' : number(row.ownedUnits)],
              ['Your auctions (base item)', item.id < 0 ? '—' : number(row.listedOwned)],
              ['Listed at or below target', number(competing)],
              ['Net proceeds / unit', money(netRevenue(target, row.fee))],
            ]}
          />
        </>
      )}
      {side === 'Market resets' && (
        <>
          <label className="econ-target">
            Test resale target (copper)
            <input
              type="number"
              min={item.ask + 1}
              key={item.id + '-' + target}
              defaultValue={target}
              onBlur={(e) => {
                const n = e.target.valueAsNumber
                if (Number.isSafeInteger(n) && n > item.ask) setTarget(n)
                else e.currentTarget.value = String(target)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
          </label>
          {row.resets.length > 0 && (
            <label className="econ-target">
              Compare levels
              <select
                value={override ?? ''}
                onChange={(e) => setTarget(e.target.value ? Number(e.target.value) : undefined)}
              >
                <option value="">Suggested target</option>
                {row.resets.map((r) => (
                  <option key={r.target} value={r.target}>
                    {money(r.target)} · {r.qty} units to clear
                  </option>
                ))}
              </select>
            </label>
          )}
          {reset && (
            <>
              <Facts
                rows={[
                  [number(reset.qty) + ' units to clear', money(reset.cost)],
                  ['Hold back for undercuts', money(reset.normal.reserve)],
                  ['Peak gold required', money(reset.normal.peak)],
                  ['Competing units at target', number(reset.ahead)],
                  ['Sell-through near target', number(reset.sales.rate) + ' / hr'],
                  ['Newly listed below target', number(reset.arrival) + ' / hr'],
                  ['Estimated exit', duration(reset.normal.exit)],
                  ['Net profit', money(reset.normal.profit)],
                  ['Net gold / hour', money(reset.normal.perHour)],
                ]}
              />
              <p className="hint">
                {reset.sales.hours} sampled hours within 10% of target ·{' '}
                {reset.direct ? 'hourly inferred sales paired with the asking price' : 'daily-rate proxy'}. {number(reset.measured)}h of
                listing comparisons · longest interval {duration(reset.cadence)}.
              </p>
              <details>
                <summary>Slower sales and faster undercuts</summary>
                <p className="hint">Half the sell-through and twice the observed undercuts.</p>
                <Facts
                  rows={[
                    ['Time to exit', duration(reset.stress.exit)],
                    ['Peak gold', money(reset.stress.peak)],
                    ['Net profit', money(reset.stress.profit)],
                    [
                      'Wallet exhausted',
                      reset.stress.runway === null
                        ? '—'
                        : reset.stress.exit !== null && reset.stress.runway >= reset.stress.exit
                          ? 'Funded through exit'
                          : duration(reset.stress.runway),
                    ],
                  ]}
                />
              </details>
              <p className="hint">
                To exit in {number(rules.hold * 24)}h, sell{' '}
                {number((reset.qty + reset.ahead + row.inventory) / (rules.hold * 24))} units/hr plus incoming
                undercuts. Remaining gold can absorb{' '}
                {number(Math.max(0, Math.floor((row.cash - reset.cost) / Math.max(1, target - 1))))} more
                units just below target.
              </p>
            </>
          )}
        </>
      )}
      {side !== 'Sell' && (
        <button className="econ-add" disabled={!canAdd} onClick={add}>
          <ShoppingBasket size={15} />
          {row.existing ? 'In shopping plan' : 'Add to shopping plan'}
        </button>
      )}
      <EconomyCharts row={row} now={now} target={target} quantity={quantity} source={historySource}/>
      <TradeEvidence snap={snap} id={item.id} target={target}/>
      <Facts
        rows={[
          [rules.window + 'd reference coverage', ref.count + ' / ' + rules.window + ' completed days'],
          ['Daily-low fallback', ref.fallback + ' days'],
          ['Typical ask · last 24h', money(e.recent)],
          ['Inferred units / day', number(row.volume)],
          ['Days of supply', row.volume ? number(item.total / row.volume) : '—'],
        ]}
      />
      {e.recent !== null && ref.price !== null && e.recent < ref.price * 0.9 && (
        <p className="econ-warning">The typical ask over the last 24 hours is below the reference.</p>
      )}
      {item.id > 0 && (
        <button disabled={loading} onClick={hourly}>
          {loading ? 'Loading hourly evidence…' : 'Load hourly item evidence'}
        </button>
      )}
      {item.id < 0 && (
        <small>
          This suffix uses locally observed prices. Market-wide demand and character inventory are reported by
          base item.
        </small>
      )}
    </aside>
  )
}

export default function Economy({
  snap,
  book,
  s,
  items,
  recipes,
  skillLimits,
  characterSkills,
  openInTerminal,
  auctionTrades,
  revision,
  warning,
  character,
  transit,
}: {
  snap: MarketSnapshot
  book: Book
  s: Settings
  items: Record<number, Item>
  recipes: Recipe[]
  skillLimits: Record<string, number>
  characterSkills?: Record<string, number | null>
  openInTerminal: (recipe: Recipe) => void
  auctionTrades: boolean
  revision: number
  warning: string
  character: string
  transit: Record<number, number>
}) {
  const { region, rulesetId, auctionHouseId } = snap
  const planKey = ['goblin-bi/economy-plan/v1', region, rulesetId, auctionHouseId, character].join('/')
  const [plan, setPlan] = useState<Commitment[]>(() => readPlan(readLocal(planKey)))
  const [rules, setRules] = useState(loadRules),
    [view, setView] = useNavField<EconomyView>('economyView', 'Buy')
  const side: Side = view === 'Buy' || view === 'Sell' || view === 'Market resets' ? view : 'Buy'
  const [itemId, setItemId] = useNavField<number | undefined>('economyItem', undefined)
  const ingredientId = view === 'Buy' ? itemId : undefined
  const ingredient = useMemo(() => ingredientId ? ingredientMarketItem(book, ingredientId,
    items[ingredientId]?.name ?? materialName(ingredientId)) : undefined, [book, items, ingredientId])
  const activeView = !auctionTrades && !ingredientId && view === side ? 'Craft to vendor' : view
  const productionView = activeView !== side
  const needsHouseEvidence = auctionTrades && !productionView && (!ingredientId || !!ingredient)
  const [scope, setScope] = useNavField<(typeof scopes)[number]>('economyScope', side === 'Market resets' ? 'Ranked' : 'All'),
    [query, search] = useNavField('economyQuery', '', 'replace'),
    [page, setPage] = useNavField('economyPage', 0, 'replace')
  const [category, setCategory] = useNavField('economyCategory', 'All items')
  const [sort, setSort] = useNavField<{ key: Sort; desc: boolean }>('economySort', defaultSort, 'replace')
  const [focus, setFocus] = useNavField<number | undefined>('economyFocus', undefined),
    [overrides, setOverrides] = useState<Record<number, number | undefined>>({})
  const [data, setData] = useState<HouseEvidence | null>(null),
    [pending, setPending] = useState(true),
    [error, setError] = useState('')
  const [enriching, enrich] = useState(false),
    [generation, reload] = useState(0)
  useEffect(() => {
    const syncPlan = (event: StorageEvent) => {
      if (event.key === planKey || event.key === null) setPlan(readPlan(readLocal(planKey)))
    }
    window.addEventListener('storage', syncPlan)
    return () => window.removeEventListener('storage', syncPlan)
  }, [planKey])
  function changePlan(update: (previous: Commitment[]) => Commitment[]) {
    const save = () => {
      try {
        const next = update(readPlan(localStorage.getItem(planKey)))
        localStorage.setItem(planKey, JSON.stringify(next))
        setPlan(next)
      } catch {
        setPlan(update)
      }
    }
    if (navigator.locks) void navigator.locks.request(planKey, save).catch(save)
    else save()
  }
  useEffect(() => {
    storeLocal('goblin-bi/economy-rules', rules)
  }, [rules])
  useEffect(() => {
    if (!needsHouseEvidence) return
    let alive = true
    setPending(true)
    void invoke<HouseEvidence>('economy_read', { house: { region, rulesetId, auctionHouseId } })
      .then((d) => {
        if (alive) {
          setData(d)
          setError('')
        }
      })
      .catch((e) => {
        if (alive) { setError(String(e)); setData(previous => previous ?? emptyEvidence) }
      })
      .finally(() => {
        if (alive) setPending(false)
      })
    return () => {
      alive = false
    }
  }, [needsHouseEvidence, region, rulesetId, auctionHouseId, revision, generation])
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000))
    tick()
    const timer = setInterval(tick, 60000)
    return () => clearInterval(timer)
  }, [snap])
  const allItems = useMemo(() => productionView ? [] : ingredientId ? (ingredient ? [ingredient] : []) : economyBook(book),
    [book, productionView, ingredientId, ingredient])
  const rows = useMemo(
    () =>
      !data ? [] : allItems.map(item =>
        scanItem(item, data, snap, s, rules, plan, side, now, transit[item.base] ?? 0)),
    [allItems, data, snap, s, rules, plan, side, now, transit],
  )
  const matches = useMemo(
    () =>
      rows.filter(
        (r) =>
          (category === 'All items' ||
            (category === 'Goods'
              ? !r.item.quality
              : category === 'Exact suffix'
                ? r.item.id < 0
                : category === 'Uncommon gear'
                  ? r.item.quality === 'Uncommon'
                  : !!r.item.quality)) &&
          (r.item.name + ' ' + r.item.base).toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [rows, query, category],
  )
  const counts = [
    matches.filter((r) => !r.reasons.length).length,
    matches.filter((r) => r.reasons.length).length,
    matches.length,
  ]
  const sorted = useMemo(
    () =>
      matches
        .filter((r) => scope === 'All' || (scope === 'Speculative') === !!r.reasons.length)
        .sort((a, b) => {
          if (side === 'Sell' && sort.key !== 'owned' && a.ownedUnits > 0 !== b.ownedUnits > 0)
            return Number(b.ownedUnits > 0) - Number(a.ownedUnits > 0)
          if (sort.key === 'name') return (sort.desc ? -1 : 1) * a.item.name.localeCompare(b.item.name)
          const av = sortValue(a, sort.key, side),
            bv = sortValue(b, sort.key, side)
          if (av == null || bv == null)
            return Number(av == null) - Number(bv == null) || a.item.name.localeCompare(b.item.name)
          return (sort.desc ? bv - av : av - bv) || a.item.name.localeCompare(b.item.name)
        }),
    [matches, scope, sort, side],
  )
  const lastPage = Math.max(0, Math.ceil(sorted.length / 25) - 1),
    pageNumber = Math.min(page, lastPage)
  const visible = sorted.slice(pageNumber * 25, pageNumber * 25 + 25)
  const suggested = ingredientId ? rows[0] : visible.find((r) => r.item.id === focus) ?? visible[0]
  const override = suggested && overrides[suggested.item.id]
  const selected =
    suggested && data && side === 'Market resets' && override
      ? scanItem(
          suggested.item,
          data,
          snap,
          s,
          rules,
          plan,
          side,
          now,
          transit[suggested.item.base] ?? 0,
          override,
        )
      : suggested
  const held = reservedGold(plan),
    cash = availableGold(s),
    free = cash - held
  const quote =
    selected &&
    (side === 'Buy' && selected.buy
      ? { qty: selected.buy.qty, cost: selected.buy.cost, target: selected.buy.target, reserve: 0 }
      : side === 'Market resets' && selected.reset?.normal.reserve != null
        ? {
            qty: selected.reset.qty,
            cost: selected.reset.cost,
            target: selected.reset.target,
            reserve: selected.reset.normal.reserve,
          }
        : null)
  const canAdd = !!(
    selected &&
    !selected.existing &&
    quote &&
    quote.qty > 0 &&
    quote.cost + quote.reserve <= free &&
    !isSnapshotStale(snap)
  )
  function add() {
    if (!canAdd || !selected || !quote || !snap.asOf || side === 'Sell') return
    const entry: Commitment = { id: selected.item.id, side, ...quote, asOf: snap.asOf }
    changePlan((previous) =>
      previous.some((x) => x.id === entry.id) || reservedGold(previous) + entry.cost + entry.reserve > cash
        ? previous
        : [...previous, entry],
    )
  }
  function openSide(next: EconomyView) {
    if (next === activeView && !ingredientId) return
    setItemId(undefined)
    setView(next)
    setPage(0)
    setFocus(undefined)
    setOverrides({})
    setSort({ key: next === 'Buy' ? 'profit' : next === 'Sell' ? 'delta' : 'hour', desc: true })
  }
  function header(key: Sort, label: string) {
    return (
      <th key={key} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
        <button
          onClick={() => {
            setSort({
              key,
              desc: sort.key === key ? !sort.desc : !['name', 'ask', 'exit', 'peak'].includes(key),
            })
            setPage(0)
          }}
        >
          {label}
          {sort.key === key ? (sort.desc ? ' ↓' : ' ↑') : ''}
        </button>
      </th>
    )
  }
  const tradeViews = <div className="segments econ-views" role="group" aria-label="Trade views">
    {[...sides, ...productionViews].map(name => {
      const active = activeView === name
      return <button key={name} disabled={!auctionTrades && sides.includes(name as Side) && !(ingredientId && name === 'Buy')} aria-pressed={active}
        className={active ? 'active' : ''} onClick={() => openSide(name)}>{name}</button>
    })}
  </div>
  const limitedRecipes = useMemo(() => recipes.filter(r => withinSkill(r, skillLimits)), [recipes, skillLimits])
  const unlockRecipes = useMemo(() => limitedRecipes.filter(r => !characterSkills ||
    (Object.hasOwn(characterSkills, r.profession) && (characterSkills[r.profession] === null ||
      (r.skill !== undefined && r.skill <= characterSkills[r.profession]!)))), [limitedRecipes, characterSkills])
  const reserved = snap.source === 'fixture' ? 0 : held
  const researchSettings = useMemo(() => ({ ...s, capital: Math.max(0, s.capital - reserved) }), [s, reserved])
  const inputs = { recipes: limitedRecipes, items, book, s: researchSettings, snap }
  const historySource = { house: { region, rulesetId, auctionHouseId }, revision: revision + '/' + generation }
  const tradeDetail = auctionTrades && selected ? (
    <TradeDetail
      snap={snap} historySource={historySource} ingredient={!!ingredientId}
      row={selected}
      side={side}
      rules={rules}
      now={now}
      override={overrides[selected.item.id]}
      setTarget={(value) => setOverrides((old) => ({ ...old, [selected.item.id]: value }))}
      add={add}
      canAdd={canAdd}
      loading={enriching}
      hourly={() => {
        enrich(true)
        void invoke('history_backfill', {
          house: { region, rulesetId, auctionHouseId },
          item: selected.item.base,
        })
          .then(() => reload((n) => n + 1))
          .catch((e) => setError(String(e)))
          .finally(() => enrich(false))
      }}
    />
  ) : null
  if (ingredientId) return <section className="economy" aria-label="Player economy">
    {tradeViews}
    <IngredientMarket id={ingredientId} item={items[ingredientId]} listing={ingredient} snapshotLoaded
      owned={owned(s.inventory[ingredientId] ?? emptyHolding, s)} source={auctionTrades ? historySource : undefined}>
      {tradeDetail}
    </IngredientMarket>
    {auctionTrades && (error || warning) && <p className="econ-warning" role="status">{error || warning}</p>}
  </section>
  if (productionView) return <section className="economy" aria-label="Player economy">
    {tradeViews}
    {!auctionTrades && <p className="hint">Buy, Sell and Market resets use live auction history in Goblin BI Desktop.</p>}
    {activeView === 'Craft to vendor' && <VendorScanner book={book} s={s} items={items} recipes={recipes} skillLimits={skillLimits} reserved={reserved}/>}
    {activeView === 'Craft chains' && <CraftChains {...inputs}/>}
    {activeView === 'Recipe payback' && <RecipePayback {...inputs} recipes={unlockRecipes} share={rules.share} now={now} synced={!!characterSkills} openInTerminal={openInTerminal}/>}
    {activeView === 'Disenchant' && <DisenchantScanner {...inputs}/>}
  </section>
  return (
    <section className="economy" aria-label="Player economy">
      {tradeViews}
      <div className="metrics">
        {[
          [Wallet, 'Character capital', <WalletBalance copper={s.capital} />],
          [ShoppingBasket, 'Reserved in plan', money(held)],
          [Coins, 'Available for trades', money(Math.max(0, free))],
          [Layers3, 'Items and variants', number(allItems.length)],
        ].map(([Icon, title, value]) => {
          const Symbol = Icon as typeof Wallet
          return (
            <div className="metric" key={String(title)}>
              <span className="metric-label">
                <Symbol size={15} />
                {String(title)}
              </span>
              <strong>{value as React.ReactNode}</strong>
            </div>
          )
        })}
      </div>
      <section className="panel econ-plan">
        <details open={plan.length > 0}>
          <summary>
            Shopping plan <b>{plan.length}</b>
          </summary>
          {!plan.length ? (
            <p className="hint">Add a buy or market reset to reserve gold from this wallet.</p>
          ) : (
            plan.map((entry) => (
              <div className="econ-order" key={entry.id}>
                <span>
                  <b>{economyItem(entry.id).name}</b>
                  <small>
                    {entry.side} · {entry.qty} units · target {money(entry.target)}
                    {entry.asOf !== snap.asOf ? ' · Earlier quote' : ''}
                  </small>
                </span>
                <span>
                  Spend {money(entry.cost)}
                  {entry.reserve > 0 ? ' · Hold ' + money(entry.reserve) : ''}
                </span>
                <button onClick={() => changePlan((previous) => previous.filter((e) => e.id !== entry.id))}>
                  Release
                </button>
              </div>
            ))
          )}
          {free < 0 && <p className="econ-warning">Plan exceeds the current wallet by {money(-free)}.</p>}
        </details>
      </section>
      <div className="econ-grid">
        <section className="panel econ-scan">
          <div className="econ-toolbar">
            <label className="search">
              <Search size={15} />
              <input
                aria-label="Search economy items"
                placeholder="Find an item or suffix…"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  setPage(0)
                }}
              />
            </label>
            <select
              aria-label="Economy item category"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value)
                setPage(0)
                setScope('All')
              }}
            >
              {['All items', 'Goods', 'Gear', 'Uncommon gear', 'Exact suffix'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <details className="econ-settings">
            <summary>
              <SlidersHorizontal size={14} /> Trade settings · {rules.window}d reference
            </summary>
            <div className="econ-rules">
              <label>
                Reference window
                <select
                  value={rules.window}
                  onChange={(e) => setRules({ ...rules, window: Number(e.target.value) })}
                >
                  <option value={7}>7 days</option>
                  <option value={30}>30 days</option>
                </select>
              </label>
              <RuleInput
                label="Holding period (days)"
                rule="hold"
                value={rules.hold}
                onChange={(hold) => setRules({ ...rules, hold })}
              />
              <RuleInput
                label="Share of demand (%)"
                rule="share"
                value={rules.share}
                onChange={(share) => setRules({ ...rules, share })}
              />
              <RuleInput
                label="Minimum return (%)"
                rule="roi"
                value={rules.roi}
                onChange={(roi) => setRules({ ...rules, roi })}
              />
            </div>
          </details>
          <div className="econ-scopes">
            {scopes.map((name, i) => (
              <button
                aria-pressed={scope === name}
                key={name}
                onClick={() => {
                  setScope(name)
                  setPage(0)
                }}
              >
                {name} <b>{counts[i].toLocaleString()}</b>
              </button>
            ))}
          </div>
          {(pending || error || warning) && (
            <p className="hint econ-status" role="status">
              {error || warning || 'Reading market history…'}
            </p>
          )}
          <div className="econ-scroll">
            <table className="econ-table">
              <thead>
                <tr>
                  {header('name', 'Item')}
                  {header('ask', 'Lowest ask')}
                  {columns[side].map(([key, label]) => header(key, label))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.item.id}
                    className={row === suggested ? 'current' : ''}
                    onClick={() => setFocus(row.item.id)}
                  >
                    <td>
                      <button className="econ-item" onClick={() => setFocus(row.item.id)}>
                        <IconTile
                          item={{
                            ...items[row.item.base],
                            id: row.item.base,
                            name: row.item.name,
                            quality: row.item.quality ?? items[row.item.base]?.quality,
                            icon:
                              items[row.item.base]?.icon ??
                              '/assets/symbols/' + (row.item.quality ? 'silver' : 'amber') + '.svg',
                          }}
                        />
                        <span>
                          {row.item.name}
                          {row.reasons.length > 0 && <small>{row.reasons[0]}</small>}
                        </span>
                      </button>
                    </td>
                    <td>{money(row.item.ask)}</td>
                    {columns[side].map(([key]) => (
                      <td key={key}>{cell(row, key, side)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!visible.length && (
            <p className="econ-empty">
              {pending ? 'Loading observations…' : 'No ' + scope.toLowerCase() + ' matches for this view.'}
              {scope === 'Ranked' && counts[1] > 0 && (
                <button
                  onClick={() => {
                    setScope('Speculative')
                    setPage(0)
                  }}
                >
                  Inspect speculative candidates
                </button>
              )}
            </p>
          )}
          <div className="pagination">
            <span>
              {sorted.length
                ? number(pageNumber * 25 + 1) +
                  '–' +
                  number(pageNumber * 25 + visible.length) +
                  ' of ' +
                  number(sorted.length)
                : '0 items'}
            </span>
            <button disabled={pageNumber === 0} onClick={() => updateLocation({ economyPage: pageNumber - 1 })}>
              Previous
            </button>
            <button disabled={pageNumber >= lastPage} onClick={() => updateLocation({ economyPage: pageNumber + 1 })}>
              Next
            </button>
          </div>
        </section>
        {tradeDetail}
      </div>
      <footer className="history-credit">
        Blizzard auction listings
        {['us', 'eu'].includes(region) && (
          <>
            {' '}
            ·{' '}
            <a href="https://umbralmarket.com/forever" target="_blank" rel="noreferrer">
              Data by Umbral Market
            </a>{' '}
            ·{' '}
            <a href="https://auctionhouse.tk.gg/data/" target="_blank" rel="noreferrer">
              Inferred sales by Auction House
            </a>
          </>
        )}
        {' · '}
        <a href="https://github.com/wowsims/forever" target="_blank" rel="noreferrer">
          Equipment data by WoWSims
        </a>
      </footer>
    </section>
  )
}
