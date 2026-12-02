import { useMemo, useState } from 'react'
import { EconomyItemLink, ProductMarketLink } from '../components/EconomyItemLink'
import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  FlaskConical,
  ListTree,
  ScanLine,
  Timer,
} from 'lucide-react'
import type { Item } from '../data/catalog'
import { amount, DailyDemand, dateLabel, DaysOfSupply, IconTile, Money, Numeric, pct, Tip, vendorPrice } from '../components/Display'
import { Curve } from '../components/Curve'
import { RecipeRequirements } from '../components/RecipeRequirements'
import { SalePrices } from '../components/SalePrices'
import {
  availableGold,
  batch,
  emptyHolding,
  percentiles,
  type profitSensitivity,
  weightedPrice,
  type Book,
  type MarketSupply,
  type Plan,
  type Recipe,
  type Scenario,
  type Settings,
} from '../engine/economics'
import { download } from '../config'
import { type MarketSnapshot } from '../providers/market'
import { Check as Toggle, type Setter } from './Controls'
import { RecipeHistory } from './RecipeHistory'
import { SaleStressTest } from './SaleStressTest'
import { updateLocation } from './navigation'

export function Inspector({
  tab: requestedTab, selectTab, history,
  items, synced, cooldownSynced,
  r,
  compareChain,
  curve,
  sensitivity,
  sensitivityLabel,
  plan,
  book,
  s,
  set,
  snapshot,
  supply,
  demandStale,
  withinBudget,
  report,
}: {
  tab:string; selectTab:(tab:string)=>void; history?:{revision:number;warning:string}
  items: Record<number, Item>
  synced: boolean
  cooldownSynced: boolean
  r: Recipe
  compareChain?: () => void
  curve: Scenario[]
  sensitivity: ReturnType<typeof profitSensitivity>
  sensitivityLabel: string
  plan: Plan
  book: Book
  s: Settings
  set: Setter
  snapshot: MarketSnapshot
  supply: MarketSupply
  demandStale: boolean
  withinBudget: boolean
  report: (v: string) => void
}) {
  const tab = requestedTab === 'History' && !history ? 'Analysis' : requestedTab
  const [qty, setQty] = useState<number | null>(null),
    [copied, setCopied] = useState(false)
  const graphOptions = {
    marginalCost: 'Marginal cost',
    marginalProfit: 'Marginal profit',
    profit: 'Cumulative profit',
    cash: 'Cumulative purchases',
  }
  const [measure, setMeasure] = useState<keyof typeof graphOptions>('marginalCost')
  const item = items[r.outputId],
    sc = curve.find((x) => x.p === s.percentile)!,
    count = Math.min(qty ?? plan.recommended, s.maxBatch)
  const detail = useMemo(() => batch(r, items, book, s, count), [r, items, book, s, count])
  const rows = book.get(r.outputId) ?? []
  const { listed, demand } = supply
  const demandHours = snapshot.demandHours?.[r.outputId]
  const from = rows
    .filter((x) => sc.sale !== null && x.unitPrice < sc.sale)
    .reduce((v, x) => v + x.quantity, 0)
  const spendable = availableGold(s)
  const batchCash = plan.points[plan.recommended - 1]?.cash ?? 0
  const listText = [
    'Goblin BI · ' + r.name + ' × ' + count,
    'Snapshot ' + (snapshot.asOf ?? 'unknown') + ' · ' + snapshot.source,
    ...detail.shopping.map(
      (x) =>
        items[x.itemId].name +
        ' — need ' +
        x.need +
        ', bags ' +
        x.fromBags +
        ', bank ' +
        x.fromBank +
        ', alts ' +
        x.fromAlts +
        ', buy ' +
        x.missing +
        (x.purchase
          ? ' (' +
            x.purchase.quantity +
            ' purchased for ' +
            x.purchase.cost +
            ' copper)' +
            x.purchase.takes
              .map(
                (t) =>
                  '\n  ' +
                  (t.auctionId === null ? 'Vendor' : 'Auction ' + t.auctionId) +
                  ' · ' +
                  t.quantity +
                  ' for ' +
                  t.cost +
                  ' copper',
              )
              .join('')
          : ' (supply unavailable)'),
    ),
  ].join('\n')
  const itemTip = (id: number, large = false) => (
    <Tip item={items[id]} book={book} recipe={large ? r : undefined}>
      <IconTile item={items[id]} large={large} />
    </Tip>
  )
  const go = (name: string) => {
    selectTab(name)
    setCopied(false)
  }
  return (
    <aside className="inspector panel">
      <div className="panel-kicker">
        <ScanLine size={15} />
        <span>Recipe inspector</span>
      </div>
      <div className="product-head">
        {itemTip(r.outputId, true)}
        <div>
          <span className="product-type">
            {r.profession} <i> / </i> {item.quality ?? 'Crafted item'}
          </span>
          <h2>{item.name}</h2>
          <span className="meta">
            {r.outputQty} output per craft{r.craftSeconds ? ' · ' + r.craftSeconds + 's cast' : ''}
          </span>
          <RecipeRequirements recipe={r} />
          <ProductMarketLink outputId={r.outputId} name={item.name}/>
        </div>
      </div>
      <div className="tabs">
        {['Analysis', 'Materials', 'Production', ...(history?['History']:[])].map((v) => (
          <button
            key={v}
            className={v === tab ? 'selected' : ''}
            aria-pressed={tab === v}
            onClick={() => go(v)}
          >
            {v}
          </button>
        ))}
      </div>
      {tab==='History' && history && <RecipeHistory market={snapshot} r={r} items={items} s={s} current={sc} asOf={snapshot.asOf} capture={history}/>}
      {tab === 'Analysis' && (
        <>
          {withinBudget && <div className="inspect-block">
            <div className="section-head">
              <h3>Batch within budget</h3>
              <span className="meta">{plan.recommended} {plan.recommended === 1 ? 'craft' : 'crafts'}</span>
            </div>
            {plan.recommended > 0 ? <>
              <div className="line-item">
                <span>Purchases / spendable gold</span>
                <span>{amount(batchCash)} / {amount(spendable)}</span>
              </div>
              <div className="line-item">
                <span>Profit if all {plan.recommended * r.outputQty} units sell</span>
                <Money value={plan.bestProfit} positive />
              </div>
            </> : <p className="hint">
              {plan.points[0] && plan.points[0].cash > spendable
                ? 'One craft needs ' + amount(plan.points[0].cash) + ' in purchases. You have ' + amount(spendable) + ' after reserve.'
                : 'No profitable batch fits your production limits at these prices.'}
            </p>}
          </div>}
          <div className="inspect-block">
            <div className="section-head"><h3>Market demand</h3><span className="meta">Selected house</span></div>
            <div className="line-item">
              <span>Estimated units sold per day</span>
              <strong><DailyDemand units={demand} hours={demandHours} asOf={snapshot.demandAsOf} stale={demandStale} /></strong>
            </div>
            <div className="line-item">
              <span>Units currently listed</span><span>{listed.toLocaleString()}</span>
            </div>
            {demand !== undefined && (
              <div className="line-item">
                <span>Days of supply at this pace</span>
                <DaysOfSupply supply={supply} stale={demandStale} />
              </div>
            )}
            {demand !== undefined ? <p className="hint">
              {snapshot.source === 'blizzard' ? <>
                <a href="https://auctionhouse.tk.gg/data/" target="_blank" rel="noreferrer">Auction House</a>
                {' estimates house-wide sales from changes in listings. '}
              </> : <>{snapshot.demandSource}. </>}
              Observed {dateLabel(snapshot.demandAsOf ?? null)}.
              {demandHours !== undefined && demandHours < 24 && ' The daily rate projects ' + demandHours + ' measured hours to a full day.'}
              {demandStale && ' This estimate is stale and excluded from the batch limit.'}
            </p> : <p className="hint">
              {snapshot.source === 'blizzard' ? 'No recent sales estimate is available for this item at this house.' : 'This snapshot has no sales estimate for this item.'}
            </p>}
            {withinBudget && <><Toggle checked={s.useDemand} onChange={(value) => set((old) => ({ ...old, useDemand: value }))}>
              Cap batches at one day of estimated sales
            </Toggle>
            <div className="line-item">
              <span>Demand limit after finished stock</span>
              <span>{plan.demandLimit === null ? 'Uncapped' : plan.demandLimit + ' crafts'}</span>
            </div></>}
          </div>
          <div className="inspect-block">
            <div className="dual-stat">
              <div>
                <span>Profit per craft</span>
                <strong>
                  <Money value={sc.profit} positive />
                </strong>
              </div>
              <div>
                <span>Return on investment</span>
                <strong className={(sc.roi ?? 0) < 0 ? 'negative' : 'positive'}>{pct(sc.roi)}</strong>
              </div>
            </div>
            <div className="line-item">
              <span>Material cost</span>
              <Money value={sc.cost} />
            </div>
            <div className="line-item sale-price-line">
              <span>Unit sale price</span>
              <SalePrices listings={rows} planValue={s.saleMode === 'lowest' ? undefined : sc.sale} />
            </div>
          </div>
          <div className="inspect-block">
            <div className="section-head">
              <h3>{withinBudget ? 'Batch profit sensitivity' : 'Profitability curve'}</h3>
              <span className="pill muted">P5–P95</span>
            </div>
            <Curve
              values={sensitivity.map((x) => x.profit)}
              name={sensitivityLabel}
              labels={percentiles.map((x) => 'P' + x)}
              active={percentiles.indexOf(s.percentile)}
            />
            <div className="legend">
              <span>
                <b className="green-key" />
                {sensitivityLabel}
              </span>
              <span>
                <b className="dash-key" />
                Break-even
              </span>
            </div>
            <details>
              <summary>
                Scenario breakdown <ChevronDown size={14} />
              </summary>
              <div className="scroll-x">
                <table className="tiny-table">
                  <thead>
                    <tr>
                      {(withinBudget ? ['Price', 'Batch cost', 'Batch profit', 'ROI', 'Affordable¹', 'Profit at limit¹'] : ['Price', 'Cost', 'Profit', 'ROI']).map((v) => (
                        <th key={v}>{v}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {curve.map((v, i) => (
                      <tr key={v.p}>
                        <td>P{v.p}</td>
                        <td>{amount(sensitivity[i].cost)}</td>
                        <td>
                          <Money value={sensitivity[i].profit} positive />
                        </td>
                        <td>{pct(v.roi)}</td>
                        {withinBudget && <><td>{v.affordable ?? '—'}</td><td>{amount(v.batchProfit)}</td></>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {withinBudget && <p className="hint">
                Batch cost and profit use the planned quantity at every percentile. ¹Affordable crafts use
                the scenario prices and spendable gold. Profit at that limit also respects your craft cap.
              </p>}
            </details>
          </div>
          <div className="inspect-block">
            <div className="section-head">
              <h3>Required reagents</h3>
              <span className="meta">Per craft</span>
            </div>
            {r.reagents.map((x) => (
              <div key={x.itemId} className="reagent">
                {itemTip(x.itemId)}
                <EconomyItemLink id={x.itemId} name={items[x.itemId].name} />
                <b>×{x.quantity}</b>
              </div>
            ))}
            <button className="gold-button full" onClick={() => go('Production')}>
              <ClipboardList size={15} />
              Plan production
            </button>
          </div>
          <details className="inspect-block">
            <summary>
              Recipe & market details <ChevronDown size={14} />
            </summary>
            <div className="line-item">
              <span>Gross output</span>
              <Money value={sc.gross} />
            </div>
            <div className="line-item">
              <span>Net output revenue</span>
              <Money value={sc.net} />
            </div>
            <div className="line-item">
              <span>Profit per output</span>
              <Money value={sc.perOutput} />
            </div>
            <div className="line-item">
              <span>Profit margin</span>
              {pct(sc.margin)}
            </div>
            <div className="line-item">
              <span>Break-even unit price</span>
              <Money value={sc.breakEven} />
            </div>
            <div className="line-item">
              <span>Maximum material cost</span>
              <Money value={sc.maxCost} />
            </div>
            <div className="line-item">
              <span>Profit per minute</span>
              <Money value={sc.perMinute} />
            </div>
            <div className="line-item">
              <span>Profit per output slot</span>
              <Money value={sc.perSlot} />
            </div>
            <div className="line-item">
              <span>Listed units / below target</span>
              {listed.toLocaleString()} / {from.toLocaleString()}
            </div>
            <div className="line-item">
              <span>Estimated daily turnover</span>
              {demand !== undefined && listed > 0 ? pct(demand / listed) : 'Unknown'}
            </div>
            <div className="line-item">
              <span>Acquisition</span>
              {r.acquisition ?? 'Unknown'}
            </div>
            {r.station && (
              <div className="line-item">
                <span>Requires station</span>
                {r.station}
              </div>
            )}
            {r.tools?.length && (
              <div className="line-item">
                <span>Required tools</span>
                {r.tools.join(', ')}
              </div>
            )}
            <div className="line-item">
              <span>Cooldown</span>
              {r.cooldownSeconds ? r.cooldownSeconds + 's' : 'None recorded'}
            </div>
          </details>
        </>
      )}
      {tab === 'Materials' && (
        <div className="inspect-block form-stack">
          <div className="section-head">
            <h3>Reagent prices</h3>
            <ListTree size={16} />
          </div>
            {compareChain && <button onClick={compareChain}>Compare craft chains</button>}
          {r.reagents.map((x) => {
            const it = items[x.itemId],
              h = s.inventory[x.itemId] ?? emptyHolding,
              entries = book.get(x.itemId) ?? []
            return (
              <div className="ingredient-card" key={x.itemId}>
                <div className="reagent">
                  {itemTip(x.itemId)}
                  <strong><EconomyItemLink id={x.itemId} name={it.name} /></strong>
                  <b>×{x.quantity}</b>
                </div>
                <div className="line-item">
                  <span>Bags / bank / alts</span>
                  {h.bags} / {h.bank} / {h.alts}
                </div>
                <div className="line-item">
                  <span>Vendor / lowest ask</span>
                  {vendorPrice(it)} / {amount(entries[0]?.unitPrice)}
                </div>
                <div className="percent-grid">
                  {percentiles.map((p) => (
                    <div key={p}>
                      <small>P{p}</small>
                      <span>{amount(weightedPrice(entries, p))}</span>
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {tab === 'Production' && (
        <div className="inspect-block form-stack">
          <div className="section-head">
            <h3>Batch plan</h3>
            <span className="pill muted">Order book</span>
          </div>
          <Numeric label="Craft quantity" value={count} max={s.maxBatch} onChange={(v) => setQty(v ?? 0)} />
          {detail.cash !== null && detail.cash > spendable && (
            <p className="notice" role="status">This quantity exceeds spendable gold by {amount(detail.cash - spendable)}.</p>
          )}
          <div className="quick-quantities">
            {[
              ['Recommended', plan.recommended],
              ['Affordable', plan.affordable],
              ['Profitable', plan.profitable],
              ['Owned', plan.owned],
            ].map(([label, n]) => (
              <button key={label} onClick={() => setQty(label === 'Recommended' ? null : Math.min(Number(n), s.maxBatch))}>
                {label} <b>{n}</b>
              </button>
            ))}
          </div>
          <div>
            <div className="line-item">
              <span>Additional cash required</span>
              <Money value={detail.cash} />
            </div>
            <div className="line-item">
              <span>Owned material value</span>
              <Money value={detail.opportunity} />
            </div>
            <div className="line-item">
              <span>Economic material cost</span>
              <Money value={detail.cost} />
            </div>
            <div className="line-item">
              <span>Average cost per craft</span>
              <Money value={detail.cost === null || !count ? null : detail.cost / count} />
            </div>
            <div className="line-item">
              <span>Net sale revenue</span>
              <Money value={detail.net} />
            </div>
            <div className="line-item">
              <span>Estimated economic profit</span>
              <Money value={detail.profit} positive />
            </div>
            <div className="line-item">
              <span>Balance after purchases</span>
              <Money value={detail.remaining} />
            </div>
            <div className="line-item">
              <span>Balance gain after sales</span>
              <Money value={detail.balanceGain} positive />
            </div>
            <div className="line-item">
              <span>Sell these raw materials instead</span>
              <Money
                value={
                  detail.shopping.some((x) => x.liquidation === null)
                    ? null
                    : detail.shopping.reduce((v, x) => v + x.need * x.liquidation!, 0)
                }
              />
            </div>
          </div>
          <button disabled={!count} onClick={() => updateLocation({ screen: 'Inventory', inventoryView: 'Stock coverage',
            coverageBatch: { recipe: r.id, crafts: count }, coverageQuery: '', coveragePage: 0 })}>View batch stock coverage</button>
          <SaleStressTest key={[snapshot.source, snapshot.region, snapshot.rulesetId, snapshot.auctionHouseId, snapshot.asOf].join('/')}
            cost={detail.cost} crafts={count} outputQty={r.outputQty} id={r.outputId}
            feeBps={s.feeBps} planned={sc.sale} ask={rows[0]?.unitPrice} snap={snapshot}/>
          <div>
            <div className="section-head">
              <h3>Production curve</h3>
              <select
                aria-label="Production curve metric"
                value={measure}
                onChange={(e) => setMeasure(e.target.value as keyof typeof graphOptions)}
              >
                {Object.entries(graphOptions).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <Curve
              values={plan.points.map((x) => x[measure])}
              labels={plan.points.map((x, i) =>
                i === 0 || i === plan.points.length - 1 ? String(x.count) : '',
              )}
              name={graphOptions[measure]}
              active={count - 1}
              cost={measure === 'cash' || measure === 'marginalCost'}
            />
            <div className="line-item">
              <span>First / selected craft cost</span>
              {amount(plan.points[0]?.marginalCost)} / {amount(plan.points[count - 1]?.marginalCost)}
            </div>
            <div className="line-item">
              <span>Selected marginal profit</span>
              <Money value={plan.points[count - 1]?.marginalProfit} positive />
            </div>
          </div>
          <details>
            <summary>
              Production limits <ChevronDown size={14} />
            </summary>
            {[
              ['Supply', plan.available],
              ['Budget', plan.affordable],
              ['Profit thresholds', plan.profitable],
              ['Owned materials', plan.owned],
              ['Cooldown', plan.cooldownLimit],
              ['Demand', plan.demandLimit],
              ['Time', plan.timeLimit],
              ['Output slots', plan.space],
            ].map(([k, v]) => (
              <div className="line-item" key={k}>
                <span>{k}</span>
                {v ?? 'Uncapped'}
              </div>
            ))}
            <p className="hint">
              Inspected up to {s.maxBatch} crafts. Active time and slot limits require known cast time and
              stack size.
            </p>
          </details>
          <div className="section-head">
            <h3>Shopping list</h3>
            <span className="meta">{count} crafts</span>
          </div>
          {detail.shopping.map((x) => (
            <div className="shopping-item" key={x.itemId}>
              <div className="reagent">
                {itemTip(x.itemId)}
                <strong><EconomyItemLink id={x.itemId} name={items[x.itemId].name} /></strong>
                <b>Buy {x.missing}</b>
              </div>
              <small>
                Bags {x.fromBags} · Withdraw {x.fromBank} · Transfer {x.fromAlts}
              </small>
              <small>
                {x.purchase
                  ? x.purchase.quantity + ' units for ' + amount(x.purchase.cost)
                  : 'Insufficient supply'}
              </small>
              {!!x.purchase?.takes.length && (
                <details>
                  <summary>Purchase breakdown</summary>
                  {x.purchase.takes.map((t, i) => (
                    <small key={i}>
                      {t.auctionId === null ? 'Vendor' : 'Auction ' + t.auctionId} · {t.quantity} for{' '}
                      {amount(t.cost)}
                    </small>
                  ))}
                </details>
              )}
            </div>
          ))}
          <div className="tool-row">
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(listText)
                  setCopied(true)
                } catch {
                  report('Clipboard unavailable. Use Export to save the list.')
                }
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy list'}
            </button>
            <button onClick={() => download('goblin-shopping-list.txt', listText)}>
              <ArrowDownToLine size={14} />
              Export
            </button>
          </div>
        </div>
      )}
      <div className="inspect-block preferences">
        <Toggle
          disabled={synced}
          checked={s.known.includes(r.id)}
          onChange={(v) =>
            set((old) => ({
              ...old,
              known: v ? [...old.known, r.id] : old.known.filter((id) => id !== r.id),
            }))
          }
        >
          Known recipe
        </Toggle>
        {s.saleMode === 'custom' && (
          <Numeric
            label="Custom unit sale price (gold)"
            value={s.customSales[r.outputId] === undefined ? null : s.customSales[r.outputId] / 10000}
            step={0.0001}
            onChange={(v) =>
              set((old) => ({
                ...old,
                customSales: { ...old.customSales, [r.outputId]: Math.round(v! * 10000) },
              }))
            }
          />
        )}
        {(!!r.cooldownSeconds || !!r.cooldownGroup) && (
          <label className="field">
            <span>
              <Timer size={13} /> Available cooldown uses
            </span>
            <input
              type="number"
              min="0"
              max="500"
              value={plan.cooldownLimit ?? 1}
              readOnly={cooldownSynced}
              onChange={(e) => {
                const n = +e.target.value
                if (Number.isInteger(n) && n >= 0 && n <= 500)
                  set((old) => ({
                    ...old,
                    cooldowns: { ...old.cooldowns, [r.cooldownGroup ?? String(r.id)]: n },
                  }))
              }}
            />
          </label>
        )}
        <span className="meta">
          <FlaskConical size={12} /> Spell {r.id}
        </span>
      </div>
    </aside>
  )
}
