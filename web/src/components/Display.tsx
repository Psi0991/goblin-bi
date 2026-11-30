import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X, FlaskConical } from 'lucide-react'
import type { Book, Item, MarketSupply, Percentile, Recipe } from '../engine/economics'
import { percentiles, weightedPrice } from '../engine/economics'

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
export function IconTile({ item, large = false }: { item?: Item; large?: boolean }) {
  const [failed, setFailed] = useState('')
  return (
    <span
      className={
        'item-icon ' + (large ? 'large ' : '') + 'quality-' + (item?.quality ?? 'common').toLowerCase()
      }
    >
      {item?.icon && failed !== item.icon ? (
        <img loading="lazy" alt="" src={item.icon} onError={() => setFailed(item.icon)} />
      ) : (
        <FlaskConical />
      )}
    </span>
  )
}
export function Tip({
  item,
  book,
  demand,
  recipes,
  children,
}: {
  item: Item
  book: Book
  demand?: number
  recipes: Recipe[]
  children: ReactNode
}) {
  const [open, setOpen] = useState(false),
    ref = useRef<HTMLSpanElement>(null),
    id = useId()
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const show = () => {
    const box = ref.current?.getBoundingClientRect()
    if (box) {
      setPos({
        left: Math.max(8, Math.min(box.left, window.innerWidth - 295)),
        top: box.bottom + 260 < window.innerHeight ? box.bottom + 7 : Math.max(5, box.top - 248),
      })
      setOpen(true)
    }
  }
  useEffect(() => {
    if (!open) return
    const hide = () => setOpen(false)
    window.addEventListener('scroll', hide, true)
    return () => window.removeEventListener('scroll', hide, true)
  }, [open])
  const rows = book.get(item.id) ?? []
  const related = (produces: boolean) => {
    const matches = recipes.filter((r) =>
      produces ? r.outputId === item.id : r.reagents.some((x) => x.itemId === item.id),
    )
    return (
      matches
        .slice(0, 3)
        .map((r) => r.name)
        .join(', ') + (matches.length > 3 ? ' +' + (matches.length - 3) : '')
    )
  }
  return (
    <span
      ref={ref}
      className="tip-host"
      role="group"
      aria-label={item.name}
      tabIndex={0}
      aria-describedby={open ? id : undefined}
      onFocus={show}
      onBlur={() => setOpen(false)}
      onMouseEnter={show}
      onMouseLeave={() => setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false)
      }}
    >
      {children}
      {open && (
        <span className="item-tip" id={id} role="tooltip" style={pos}>
          <strong>{item.name}</strong>
          <small>
            {item.quality ?? 'Unknown quality'} · Item {item.id}
          </small>
          {item.description && <span>{item.description}</span>}
          <span>
            Lowest ask {amount(rows[0]?.unitPrice)} · Stack {item.stackSize ?? 'unknown'}
          </span>
          <span>{percentiles.map((p) => 'P' + p + ' ' + amount(weightedPrice(rows, p))).join(' · ')}</span>
          <span>
            Vendor buy {vendorPrice(item)} · Sell {amount(item.vendorSell)}
          </span>
          <span>
            {rows.reduce((a, r) => a + r.quantity, 0)} listed · Demand{' '}
            {demand == null ? 'unknown' : demand + '/day'}
          </span>
          {related(true) && <span>Made by {related(true)}</span>}
          {related(false) && <span>Used by {related(false)}</span>}
        </span>
      )}
    </span>
  )
}
export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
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
}: {
  label: string
  value: number | null
  onChange: (n: number | null) => void
  min?: number
  max?: number
  step?: number
  nullable?: boolean
}) {
  return (
    <label className="field">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value ?? ''}
        placeholder={nullable ? 'Unlimited' : undefined}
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
