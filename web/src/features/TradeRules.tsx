import { useEffect, useState } from 'react'
import { defaultRules, type Rules } from '../engine/economy'

const limits: Record<keyof Rules, [number, number]> = {
  window: [7, 30],
  hold: [0.05, 90],
  share: [0.1, 100],
  roi: [0, 10000],
}
function loadRules(): Rules {
  const result = { ...defaultRules }
  try {
    const saved = JSON.parse(localStorage.getItem('goblin-bi/economy-rules') ?? '{}')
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
export function useTradeRules() {
  const [rules, setRules] = useState(loadRules)
  useEffect(() => {
    try { localStorage.setItem('goblin-bi/economy-rules', JSON.stringify(rules)) }
    catch { /* session only */ }
  }, [rules])
  return [rules, setRules] as const
}

export function RuleInput({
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
