import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X, FlaskConical } from 'lucide-react'
import type { IconArt } from '../data/catalog'
import type { Book, Item, MarketSupply, Percentile, Recipe } from '../engine/economics'
import { percentiles } from '../engine/economics'

export function amount(n: number | null | undefined) {
  if (n == null) return 'Unknown'
  const v = Math.round(Math.abs(n)),
    sign = n < 0 ? '−' : ''
  if (v >= 10000) return sign + (v / 10000).toLocaleString(undefined, { maximumFractionDigits: 2 }) + 'g'
  if (v >= 100) return sign + (v / 100).toLocaleString(undefined, { maximumFractionDigits: 2 }) + 's'
  return sign + v + 'c'
}
export function vendorPrice(item: Item) {
  const price = item.vendorBuy
  if (price === undefined || Number.isInteger(price) || !item.vendorPackSize) return amount(price)
  return `${price}c each (${amount(price * item.vendorPackSize)} for ${item.vendorPackSize})`
}
export function coinAmount(copper: number) {
  const gold = Math.floor(copper / 10000)
  const silver = Math.floor(copper / 100) % 100
  const change = copper % 100
  const coins = [gold && gold.toLocaleString() + 'g', silver && silver + 's', change && change + 'c'].filter(Boolean)
  return coins.join(' ') || '0c'
}
export function WalletBalance({ copper }: { copper: number | undefined }) {
  if (copper === undefined) return <span className="unknown" title="Waiting for character gold">—</span>
  return <span className="money" title={copper.toLocaleString() + ' copper'}>{coinAmount(copper)}</span>
}
export function Money({ value, positive = false }: { value: number | null | undefined; positive?: boolean }) {
  if (value == null)
    return (
      <span className="unknown" title="Price unavailable">
        —
      </span>
    )
  const str = amount(value)
  return (
    <span
      className={'money ' + (positive ? (value < 0 ? 'negative' : value > 0 ? 'positive' : '') : '')}
      title={Math.round(value).toLocaleString() + ' copper'}
    >
      {positive && value > 0 ? '+' : ''}
      {str.slice(0, -1)}
      <small>{str.slice(-1)}</small>
    </span>
  )
}
export const pct = (n: number | null | undefined) =>
  n == null ? '—' : (n * 100).toLocaleString(undefined, { maximumFractionDigits: 1 }) + '%'
export function DailyDemand({ units, hours, asOf, stale }: {
  units?: number; hours?: number; asOf?: string; stale: boolean
}) {
  if (units === undefined) return <span className="unknown">Unknown</span>
  const projected = hours !== undefined && hours < 24
  const description = projected ? 'Daily rate projected from ' + hours + ' of 24 measured hours' : 'Estimated units sold per day'
  return <span title={description + (asOf ? ' · Observed ' + dateLabel(asOf) : '')}>
    {projected ? '≈' : ''}{units.toLocaleString()}{stale ? ' (stale)' : ''}
  </span>
}
export function DaysOfSupply({ supply, stale }: { supply: MarketSupply; stale: boolean }) {
  const { listed, demand, days } = supply
  if (demand === undefined) return <span className="unknown" title="Daily sales estimate unavailable">Unknown</span>
  const label = days === null ? 'No measured sales'
    : days > 0 && days < 0.01 ? '<0.01' : days.toLocaleString(undefined, { maximumFractionDigits: 2 })
  return (
    <span title={listed.toLocaleString() + ' units listed · ' + demand.toLocaleString() + ' estimated units sold per day'}>
      {label}{stale ? ' (stale)' : ''}
    </span>
  )
}
export const dateLabel = (s: string | null) =>
  s
    ? new Date(s).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZoneName: 'short',
      })
    : 'Unknown'
export function GameIcon({ art, size }: { art: IconArt; size?: number }) {
  const [failed, setFailed] = useState({ icon: '', count: 0 })
  const attempt = failed.icon === art.icon ? failed.count : 0
  const src = attempt ? art.iconFallbacks?.[attempt - 1] : art.icon
  return src ? <img alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" src={src}
    onError={() => setFailed({ icon: art.icon, count: attempt + 1 })} /> : <FlaskConical />
}
export function IconTile({ item, large = false }: { item?: Item; large?: boolean }) {
  return (
    <span
      className={
        'item-icon ' + (large ? 'large ' : '') + 'quality-' + (item?.quality ?? 'common').toLowerCase()
      }
    >
      {item ? <GameIcon art={item} /> : <FlaskConical />}
    </span>
  )
}
export function RecipeAuction({ recipe, book }: { recipe: Pick<Recipe, 'recipeItemIds'>; book?: Book }) {
  if (!recipe.recipeItemIds?.length) return null
  const prices = recipe.recipeItemIds.flatMap(id => {
    const listing = book?.get(id)?.[0]
    return listing ? [listing.unitPrice] : []
  })
  return <span className="recipe-auction"><span>Recipe on AH</span>
    {prices.length ? <span><Money value={Math.min(...prices)} /> each</span> : book ? 'None listed' : 'Market unavailable'}
  </span>
}

let lastTipClose = -Infinity
export function Tip({ item, recipe, book, children }: {
  item: Item
  recipe?: Recipe
  book?: Book
  children: ReactNode
}) {
  const [open, setOpen] = useState(false),
    ref = useRef<HTMLSpanElement>(null),
    bubble = useRef<HTMLSpanElement>(null),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    id = useId()
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const close = () => {
    clearTimeout(timer.current)
    if (open) lastTipClose = performance.now()
    setOpen(false)
  }
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    const tip = bubble.current?.getBoundingClientRect()
    if (!open || !box || !tip) return
    const below = box.bottom + 6
    setPos({
      left: Math.max(8, Math.min(box.left, window.innerWidth - tip.width - 8)),
      top: below + tip.height <= window.innerHeight - 8 ? below : Math.max(8, box.top - tip.height - 6),
    })
  }, [open, item, recipe, book])
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    if (!open) return
    const hide = () => setOpen(false)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <span
      ref={ref}
      className="tip-host"
      role="group"
      aria-label={item.name}
      tabIndex={0}
      aria-describedby={open ? id : undefined}
      onFocus={() => { clearTimeout(timer.current); setOpen(true) }}
      onBlur={close}
      onMouseEnter={() => {
        if (performance.now() - lastTipClose < 300) setOpen(true)
        else timer.current = setTimeout(() => setOpen(true), 200)
      }}
      onMouseLeave={close}
    >
      {children}
      {open && createPortal(
        <span className="item-tip" id={id} role="tooltip" ref={bubble} style={pos}>
          <strong>{item.name}</strong>
          <small>{[item.quality, item.itemType].filter(Boolean).join(' · ') || 'Item ' + item.id}</small>
          {item.description && <span className="item-description">{item.description}</span>}
          {item.requiredLevel && <small>Requires level {item.requiredLevel}</small>}
          {recipe && <RecipeAuction recipe={recipe} book={book} />}
        </span>, document.body
      )}
    </span>
  )
}
export function Modal({ title, navigation, children, close }: { title: string; navigation: ReactNode; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    el?.showModal()
    return () => el?.close()
  }, [])
  return (
    <dialog
      className="modal"
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-head">
        <h2>{title}</h2>
        {navigation}
        <button className="icon-button" onClick={close} aria-label="Close dialog">
          <X size={18} />
        </button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}
export function Numeric({
  label,
  value,
  onChange,
  max = 100000000,
  min = 0,
  step = 1,
  nullable = false,
  placeholder,
  disabled = false,
}: {
  label: string
  value: number | null
  onChange: (n: number | null) => void
  min?: number
  max?: number
  step?: number
  nullable?: boolean
  placeholder?: string
  disabled?: boolean
}) {
  return (
    <label className="field">
      {label}
      <input
        type="number"
          disabled={disabled}
        min={min}
        max={max}
        step={step}
        value={value ?? ''}
        placeholder={placeholder ?? (nullable ? 'Unlimited' : undefined)}
        onChange={(e) => {
          if (nullable && e.target.value === '') {
            onChange(null)
            return
          }
          const n = Number(e.target.value)
          if (Number.isFinite(n) && n >= min && n <= max) onChange(step === 1 ? Math.floor(n) : n)
        }}
      />
    </label>
  )
}
export function Percentiles({ p, change }: { p: Percentile; change: (p: Percentile) => void }) {
  return (
    <div className="segments" aria-label="Material pricing scenario">
      {percentiles.map((v) => (
        <button key={v} aria-pressed={p === v} className={p === v ? 'active' : ''} onClick={() => change(v)}>
          P{v}
        </button>
      ))}
    </div>
  )
}
