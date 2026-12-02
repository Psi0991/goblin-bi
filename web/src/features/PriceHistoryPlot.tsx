import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import { amount } from '../components/Display'
import { DAY } from '../engine/economy'
import { distributionIndex, priceUnderCursor, type DistributionReading } from './distributionHistory'
import { useInspectPrice } from './PriceInspection'

export function PriceHistoryPlot({ children, name, hourly, start, end, left, right, top, bottom,
  historical, ask, readings, stamp }: {
  children: ReactNode; name: string; hourly: boolean; start: number; end: number
  left: number; right: number; top: number; bottom: number; historical: [number, number, boolean?][]
  ask?: number; readings?: DistributionReading[]; stamp: Intl.DateTimeFormat
}) {
  const inspect = useInspectPrice()
  const [cursor, setCursor] = useState<{ t: number; pinned: boolean } | null>(null)
  const index = useMemo(() => distributionIndex(readings ?? [], hourly), [readings, hourly])
  const points = useMemo(() => new Map(historical.map(([t, price]) => [t, price])), [historical])
  const times = useMemo(() => {
    const result = [...points.keys()]
    if (ask !== undefined) result.push(end)
    return result
  }, [points, ask, end])
  const step = hourly ? 3600 : DAY
  const t = cursor && cursor.t >= start && cursor.t <= end ? cursor.t : null
  const price = t === null ? undefined : points.get(t)
  const reading = t === null || price === undefined ? undefined : index.get(t)
  useEffect(() => {
    inspect(t === null ? null : { t, hourly, price, reading })
    return () => inspect(null)
  }, [inspect, t, hourly, price, reading])
  const pinned = cursor?.pinned
  useEffect(() => {
    if (!pinned) return
    const release = (event: KeyboardEvent) => { if (event.key === 'Escape') setCursor(null) }
    window.addEventListener('keydown', release)
    return () => window.removeEventListener('keydown', release)
  }, [pinned])

  function move(time: number, pinned: boolean) {
    if (time === end && ask !== undefined) { setCursor(null); return }
    setCursor(old => old?.t === time && old.pinned === pinned ? old : { t: time, pinned })
  }
  function locate(event: MouseEvent<SVGSVGElement>, pinned: boolean) {
    const marker = (event.target as Element).closest('circle[data-time]')
    if (marker) {
      move(Number(marker.getAttribute('data-time')), pinned)
      return
    }
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix || !historical.length) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    // Edge markers extend outside the plot rectangle, including the highest and oldest prices.
    if (point.x < left - 4 || point.x > right + 4 || point.y < top - 4 || point.y > bottom + 4) {
      if (!cursor?.pinned) setCursor(null)
      return
    }
    const clampedX = Math.min(right, Math.max(left, point.x))
    const time = start + (clampedX - left) / (right - left) * (end - start)
    move(priceUnderCursor(times, time, step), pinned)
  }
  const x = t === null ? 0 : left + (t - start) / (end - start) * (right - left)
  const label = t === null ? 'Current market' : stamp.format(t * 1000) + ' UTC · ' +
    (price === undefined ? 'No observation' : amount(price))
  const sliderIndex = t === null ? times.length - 1 : times.findIndex(time => time >= t)
  return <>
    <svg viewBox="0 0 355 130" role="img" aria-label={'Historical ' + (hourly ? 'hourly' : 'daily') + ' asking prices for ' + name}
      onPointerMove={event => { if (!cursor?.pinned && event.pointerType !== 'touch') locate(event, false) }}
      onPointerLeave={() => { if (!cursor?.pinned) setCursor(null) }}
      onClick={event => locate(event, true)}>
      {children}
      {t !== null && <line className="selected-line" pointerEvents="none" x1={x} x2={x} y1={top} y2={bottom}/>}
    </svg>
    {historical.length > 0 && <div className="price-history-inspect">
      <input className="history-cursor" type="range" aria-label="Inspect price distribution" min={0} max={times.length - 1}
        value={sliderIndex < 0 ? times.length - 1 : sliderIndex} aria-valuetext={label}
        onFocus={() => { if (!cursor && ask === undefined) move(times[times.length - 1], true) }}
        onChange={e => move(times[Number(e.target.value)], true)}/>
      <small>{t !== null ? label : 'Hover to inspect a distribution. Click or tap to pin it.'}</small>
      {cursor?.pinned && <button onClick={() => setCursor(null)}>Return to current</button>}
    </div>}
  </>
}
