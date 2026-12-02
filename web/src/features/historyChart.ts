import { day } from './historyData'

export function itemPricePath(
  history: readonly [number, number, boolean?][],
  current: [number, number] | undefined,
  interval: number,
  x: (time: number) => number,
  y: (price: number) => number,
) {
  const points = current ? [...history, current] : history
  return points.map(([time, price], i) => {
    const bucket = Math.floor(time / interval)
    const connected = i > 0 && bucket - Math.floor(points[i - 1][0] / interval) <= 1
    return (connected ? 'L' : 'M') + x(time) + ' ' + y(price)
  }).join(' ')
}

// Hourly observations follow the local calendar. Daily summaries use UTC throughout.
export function historyDays(start: number, end: number, daily: boolean) {
  const bands: { start: number; end: number; alternate: boolean }[] = []
  for (let t = start; t < end;) {
    const date = new Date(t * 1000)
    const calendarDay = daily
      ? Math.floor(t / day)
      : Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / (day * 1000)
    const midnight = daily ? date.setUTCHours(24, 0, 0, 0) : date.setHours(24, 0, 0, 0)
    const next = Math.min(end, midnight / 1000)
    bands.push({ start: t, end: next, alternate: calendarDay % 2 !== 0 })
    t = next
  }
  return bands
}

export function historyLine(
  values: (number | null)[],
  x: (index: number) => number,
  y: (value: number) => number,
  signed: boolean,
) {
  type Stroke = { d: string; negative: boolean }
  const strokes: Stroke[] = []
  const dots: { cx: number; cy: number; negative: boolean }[] = []
  const point = (px: number, py: number) => px.toFixed(2) + ' ' + py.toFixed(2)
  let stroke: Stroke | undefined
  function connect(from: string, to: string, negative: boolean) {
    if (!stroke || stroke.negative !== negative) {
      stroke = { d: 'M' + from, negative }
      strokes.push(stroke)
    }
    stroke.d += ' L' + to
  }
  values.forEach((value, i) => {
    if (value === null) {
      stroke = undefined
      return
    }
    const previous = values[i - 1]
    if (previous == null) {
      if (values[i + 1] == null) dots.push({ cx: x(i), cy: y(value), negative: signed && value < 0 })
      return
    }
    const from = point(x(i - 1), y(previous)), to = point(x(i), y(value))
    if (signed && ((previous < 0 && value > 0) || (previous > 0 && value < 0))) {
      const crossing = point(x(i - 1) + (x(i) - x(i - 1)) * (-previous / (value - previous)), y(0))
      connect(from, crossing, previous < 0)
      connect(crossing, to, value < 0)
    } else {
      connect(from, to, signed && (previous < 0 || value < 0))
    }
  })
  return { strokes, dots }
}
