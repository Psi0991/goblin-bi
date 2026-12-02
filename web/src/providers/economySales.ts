import { isPositiveInteger, isRecord } from './snapshot'

export function hourlySales(data: unknown, key: string, now: number) {
  if (
    !isRecord(data) ||
    !isRecord(data.house) ||
    data.house.key !== key ||
    !isPositiveInteger(data.t) ||
    !Array.isArray(data.items) ||
    data.t < now - 7200000 ||
    data.t > now + 300000
  )
    return null
  const end = Math.floor(data.t / 3600000) * 3600
  const rows: [number, number, number, number][] = []
  for (const item of data.items) {
    if (
      !isRecord(item) ||
      !isPositiveInteger(item.id) ||
      !Array.isArray(item.s) ||
      !Array.isArray(item.v) ||
      item.s.length !== 24 ||
      item.v.length !== 24
    )
      continue
    for (let i = 0; i < 24; i++) {
      const ask: unknown = item.s[i],
        sold: unknown = item.v[i]
      if (isPositiveInteger(ask) && typeof sold === 'number' && Number.isSafeInteger(sold) && sold >= 0)
        rows.push([item.id, end - (23 - i) * 3600, ask, sold])
    }
  }
  return { key, stamp: Math.floor(data.t / 1000), rows }
}
