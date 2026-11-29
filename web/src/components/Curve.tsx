import { useId } from 'react'
import { amount } from './Display'

export function Curve({
  values,
  labels,
  active = -1,
  mini = false,
  name = 'Profit per craft',
  cost = false,
}: {
  values: (number | null)[]
  labels?: string[]
  active?: number
  mini?: boolean
  name?: string
  cost?: boolean
}) {
  const id = useId().replace(/:/g, '')
  if (values.length === 0 || values.some((v) => v == null))
    return <span className="unknown">{mini ? '—' : 'Insufficient price data'}</span>
  const data = values as number[],
    w = mini ? 84 : 390,
    h = mini ? 28 : 154
  const l = mini ? 1 : 44,
    r = mini ? 1 : 12,
    t = mini ? 2 : 15,
    b = mini ? 2 : 24
  const max = Math.max(1, ...data, 0) * 1.12,
    min = Math.min(0, ...data) * 1.12
  const y = (v: number) => t + ((max - v) / (max - min)) * (h - t - b),
    x = (i: number) => l + (i * (w - l - r)) / Math.max(1, data.length - 1)
  const pts = data.map((v, i) => x(i) + ',' + y(v)).join(' '),
    zero = y(0),
    threshold = ((zero / h) * 100).toFixed(3) + '%'
  const green = cost ? '#d6b578' : '#78c69b',
    red = '#d9817e'
  const description = name + '. ' + data.map((v, i) => (labels?.[i] ?? String(i + 1)) + ' ' + amount(v)).join(', ')
  return (
    <svg
      className={mini ? 'spark' : 'chart'}
      viewBox={'0 0 ' + w + ' ' + h}
      role="img"
      aria-label={description}
    >
      {mini && <title>{description}</title>}
      <defs>
        <linearGradient
          id={'line' + id}
          x1="0"
          x2="0"
          y1="0"
          y2="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform={'scale(1 ' + h + ')'}
        >
          <stop offset={threshold} stopColor={green} />
          <stop offset={threshold} stopColor={red} />
        </linearGradient>
        <linearGradient
          id={'fill' + id}
          x1="0"
          x2="0"
          y1="0"
          y2="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform={'scale(1 ' + h + ')'}
        >
          <stop stopColor={green} stopOpacity=".24" />
          <stop offset={threshold} stopColor={green} stopOpacity=".05" />
          <stop offset={threshold} stopColor={red} stopOpacity=".05" />
          <stop offset="1" stopColor={red} stopOpacity=".23" />
        </linearGradient>
      </defs>
      {!mini &&
        [max / 1.12, max / 2.24, ...(min < 0 ? [min / 1.12] : [])].map((v, i) => (
          <g key={i}>
            <line className="grid-line" x1={l} x2={w - r} y1={y(v)} y2={y(v)} />
            <text x={l - 7} y={y(v) + 3} textAnchor="end">
              {amount(v)}
            </text>
          </g>
        ))}
      <line x1={l} x2={w - r} y1={zero} y2={zero} className="baseline" />
      {!mini && (
        <text x={l - 7} y={zero + 3} textAnchor="end">
          0g
        </text>
      )}
      {active >= 0 && data[active] !== undefined && !mini && (
        <line className="selected-line" x1={x(active)} x2={x(active)} y1={t} y2={h - b} />
      )}
      <polygon
        points={x(0) + ',' + zero + ' ' + pts + ' ' + x(data.length - 1) + ',' + zero}
        fill={'url(#fill' + id + ')'}
      />
      <polyline
        fill="none"
        points={pts}
        stroke={'url(#line' + id + ')'}
        strokeWidth={mini ? 1.7 : 2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {!mini &&
        data.map((v, i) => (
          <g key={i}>
            {(data.length <= 8 || i === active) && (
              <circle
                cx={x(i)}
                cy={y(v)}
                r={i === active ? 4.8 : 3}
                fill={v < 0 ? red : green}
                stroke="#19201d"
                strokeWidth="1.8"
              />
            )}
            {labels?.[i] && (
              <text className={i === active ? 'chart-active' : ''} x={x(i)} y={h - 5} textAnchor="middle">
                {labels[i]}
              </text>
            )}
          </g>
        ))}
    </svg>
  )
}
