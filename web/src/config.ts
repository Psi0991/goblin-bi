import { defaults, emptyHolding, percentiles, type Settings } from './engine/economics'
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const number = (v: unknown, max = 1000000000000): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max
const plainMap = (v: unknown) =>
  object(v) && Object.entries(v).every(([k, n]) => /^\d+$/.test(k) && +k > 0 && number(n))
export function parseConfig(raw: unknown): Settings {
  if (!object(raw)) throw Error('Expected a configuration object.')
  if (!Object.keys(raw).some((key) => Object.hasOwn(defaults, key)))
    throw Error('No Goblin BI planning settings found in this file.')
  const value = structuredClone(defaults)
  if (raw.characterLevel != null) {
    if (!number(raw.characterLevel) || raw.characterLevel < 1) throw Error('Invalid character level')
    value.characterLevel = raw.characterLevel
  }
  if (raw.feeHouseId !== undefined) {
    if (!number(raw.feeHouseId) || !raw.feeHouseId) throw Error('Invalid fee auction house')
    value.feeHouseId = raw.feeHouseId
  }
  for (const k of ['capital', 'reserve', 'minProfit', 'feeBps', 'maxBatch'] as const)
    if (raw[k] !== undefined) {
      const n = raw[k]
      if (
        !number(n, k === 'feeBps' ? 9999 : k === 'maxBatch' ? 500 : undefined) ||
        (k === 'maxBatch' && n < 1)
      )
        throw Error('Invalid ' + k)
      value[k] = n
    }
  for (const k of ['minutes', 'slots', 'demandCap'] as const)
    if (raw[k] !== undefined && raw[k] !== null) {
      const n = raw[k]
      if (!number(n, 1000000)) throw Error('Invalid ' + k)
      value[k] = n
    }
  if (raw.minRoi !== undefined) {
    if (typeof raw.minRoi !== 'number' || !Number.isFinite(raw.minRoi) || raw.minRoi < 0)
      throw Error('Invalid minimum ROI')
    value.minRoi = raw.minRoi
  }
  for (const k of ['useBank', 'useAlts', 'liquidation', 'useDemand'] as const)
    if (raw[k] !== undefined) {
      if (typeof raw[k] !== 'boolean') throw Error('Invalid ' + k)
      value[k] = raw[k]
    }
  for (const k of ['percentile', 'salePercentile'] as const)
    if (raw[k] !== undefined) {
      if (!percentiles.some((p) => p === raw[k])) throw Error('Unknown percentile')
      value[k] = raw[k] as Settings[typeof k]
    }
  if (raw.saleMode !== undefined) {
    if (raw.saleMode !== 'lowest' && raw.saleMode !== 'custom' && raw.saleMode !== 'percentile')
      throw Error('Unknown sale-price mode')
    value.saleMode = raw.saleMode
  }
  if (raw.customSales !== undefined) {
    if (!plainMap(raw.customSales)) throw Error('Invalid custom prices')
    value.customSales = raw.customSales as Record<number, number>
  }
  if (raw.known !== undefined) {
    if (!Array.isArray(raw.known) || !raw.known.every((n) => number(n) && n > 0))
      throw Error('Invalid known recipes')
    value.known = [...new Set(raw.known as number[])]
  }
  if (raw.cooldowns !== undefined) {
    if (
      !object(raw.cooldowns) ||
      !Object.entries(raw.cooldowns).every(
        ([k, v]) =>
          /^[\w .:-]{1,100}$/.test(k) &&
          !['__proto__', 'constructor', 'prototype'].includes(k) &&
          number(v, 500),
      )
    )
      throw Error('Invalid cooldowns')
    value.cooldowns = raw.cooldowns as Record<string, number>
  }
  if (raw.inventory !== undefined) {
    if (!object(raw.inventory)) throw Error('Invalid inventory')
    for (const [key, h] of Object.entries(raw.inventory)) {
      if (!/^\d+$/.test(key) || +key < 1 || !object(h)) throw Error('Invalid inventory item')
      const holding = { ...emptyHolding }
      for (const k of ['bags', 'bank', 'alts', 'auctions'] as const)
        if (h[k] !== undefined) {
          if (!number(h[k], 10000000)) throw Error('Invalid inventory quantity')
          holding[k] = h[k]
        }
      value.inventory[+key] = holding
    }
  }
  if (raw.bankAsOf !== undefined && raw.bankAsOf !== null) {
    if (typeof raw.bankAsOf !== 'string' || !Number.isFinite(Date.parse(raw.bankAsOf)))
      throw Error('Invalid bank snapshot date')
    value.bankAsOf = raw.bankAsOf
  }
  return value
}
export function readSettings(): { settings: Settings; warning: string } {
  try {
    const raw = localStorage.getItem('goblin-bi/settings/v1')
    return { settings: raw ? parseConfig(JSON.parse(raw)) : structuredClone(defaults), warning: '' }
  } catch {
    return {
      settings: structuredClone(defaults),
      warning: 'Saved settings could not be read. Defaults are in use.',
    }
  }
}
export function download(name: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([typeof data === 'string' ? data : JSON.stringify(data, null, 2)], {
      type: typeof data === 'string' ? 'text/plain' : 'application/json',
    }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
