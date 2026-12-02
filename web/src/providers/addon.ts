import { readCharacterTable, type LuaTable, type LuaValue } from './savedVariables'
import { itemArtwork, items, recipes } from '../data/catalog'
import { emptyHolding, type Settings } from '../engine/economics'

function table(value: LuaValue | undefined): LuaTable {
  if (!value || typeof value !== 'object') throw Error('Invalid table in character save.')
  return value
}
function integer(value: LuaValue | undefined, min = 0) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) throw Error('Invalid quantity in character save.')
  return value
}
function optional(value: LuaValue | undefined) { return value == null ? undefined : integer(value) }
function timestamp(v: LuaValue | undefined) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 253402300799) throw Error('Invalid time in character save.')
  return Math.ceil(v)
}
function optionalTime(value: LuaValue | undefined) { return value == null ? undefined : timestamp(value) }
function entries<T>(value: LuaValue | undefined, parse: (row: LuaTable, id: number) => T): Record<number, T> {
  const result: Record<number, T> = {}
  for (const [key, row] of Object.entries(table(value))) {
    const id = integer(Number(key), 1)
    result[id] = parse(table(row), id)
  }
  return result
}
function label(value: LuaValue | undefined) { return typeof value === 'string' ? value : '' }

export function parseAddonSave(source: string) {
  const data = readCharacterTable(source)
  if (data.syncVersion !== undefined && data.syncVersion !== 1) throw Error('Unsupported Goblin BI addon save version.')
  const schematics = entries(data.recipes, (r, id) => ({
    id, name: label(r.name), output: integer(r.output, 1), quantity: integer(r.quantity, 1),
    profession: integer(r.profession, 1), observed: optionalTime(r.observed),
    readyAt: optionalTime(r.readyAt), charges: optional(r.charges), cooldownKnown: r.cooldownKnown === true,
    reagents: Object.values(entries(r.reagents, m => ({ itemId: integer(m.id, 1), quantity: integer(m.quantity, 1) }))),
  }))
  const known = new Set(Object.keys(schematics).map(Number))
  const learnLevels: Record<number, number> = {}
  const professions = entries(data.professions ?? {}, r => {
    for (const [id, learned] of Object.entries(table(r.known))) if (learned === true) known.add(integer(Number(id), 1))
    for (const [id, level] of Object.entries(table(r.learnLevels ?? {}))) learnLevels[integer(Number(id), 1)] = integer(level, 1)
    return { name: label(r.name), skill: optional(r.skill) }
  })
  const bank = entries(data.bank, r => ({ count: integer(r.count), at: optionalTime(r.at) }))
  const vendors = entries(data.vendors, r => ({ copper: integer(r.copper, 1), at: timestamp(r.at) }))
  const books = entries(data.marketBooks ?? {}, r => ({
    at: timestamp(r.at), full: r.full === true, fee: optional(r.fee),
    levels: Object.values(entries(r.levels, l => ({ unit: integer(l.unit, 1), quantity: integer(l.quantity, 1),
      total: optional(l.total), auctionId: optional(l.auctionID) }))),
  }))
  const inventory = data.syncVersion === 1 ? entries(data.inventory, r => ({
    bags: integer(r.bags), bank: integer(r.bank), altBags: integer(r.altBags), altBank: integer(r.altBank),
    auctions: optional(r.auctions), transit: optional(r.transit),
  })) : undefined
  return { schematics, known: [...known], professions, learnLevels, bank, vendors, books, inventory, names: table(data.itemNames ?? {}),
    characterLevel: data.characterLevel == null ? null : integer(data.characterLevel, 1),
    capital: inventory ? integer(data.capital) : optional(data.capital), savedAt: inventory ? timestamp(data.savedAt) : undefined,
    fee: optional(data.fee), raw: data }
}
export type AddonSave = ReturnType<typeof parseAddonSave>

export function characterSettings(base: Settings, save: AddonSave, now: number): Settings {
  const inventory = save.inventory ? {} as Settings['inventory'] : { ...base.inventory }
  if (save.inventory) {
    for (const [id, h] of Object.entries(save.inventory)) {
      inventory[+id] = { bags: h.bags, bank: h.bank, alts: h.altBags + (base.useBank ? h.altBank : 0), auctions: h.auctions ?? 0 }
    }
  } else {
    for (const [id, entry] of Object.entries(save.bank)) {
      inventory[+id] = { ...(inventory[+id] ?? emptyHolding), bank: entry.count }
    }
  }
  const bankStock = Object.values(save.bank).filter(h => h.count > 0)
  const at = bankStock.reduce((oldest, h) => Math.min(oldest, h.at ?? 0), Infinity)
  return { ...base, characterLevel: save.characterLevel, capital: save.capital ?? base.capital, known: save.known, inventory,
    cooldowns: { ...base.cooldowns, ...observedCooldowns(save, now) },
    bankAsOf: at && Number.isFinite(at) ? new Date(at * 1000).toISOString() : null }
}

export function observedCooldowns(save: AddonSave, now: number) {
  const observations = new Map<string, AddonSave['schematics'][number]>()
  for (const r of recipes) {
    if (!(r.cooldownSeconds || r.cooldownGroup)) continue
    const observation = save.schematics[r.id]
    if (!observation?.cooldownKnown) continue
    const key = r.cooldownGroup ?? String(r.id)
    if (!observations.has(key) || (observation.observed ?? 0) >= (observations.get(key)?.observed ?? 0)) observations.set(key, observation)
  }
  const cooldowns: Record<string, number> = {}
  for (const [key, observation] of observations) {
    cooldowns[key] = observation.readyAt && observation.readyAt <= now
      ? Math.max(1, observation.charges ?? 0) : observation.charges ?? (observation.readyAt ? 0 : 1)
  }
  return cooldowns
}

export function characterItems(save: AddonSave | null, now: number) {
  if (!save) return items
  const updated = { ...items }
  for (const id of Object.keys(save.inventory ?? save.bank)) {
    if (!updated[+id]) updated[+id] = { id: +id, name: label(save.names[id]) || 'Item ' + id, ...itemArtwork(+id, 'amber') }
  }
  for (const [id, offer] of Object.entries(save.vendors)) {
    if (updated[+id] && offer.at <= now && now - offer.at < 86400)
      updated[+id] = { ...updated[+id], vendorBuy: offer.copper, vendorPackSize: 1 }
  }
  return updated
}

export function characterRecipes(save: AddonSave | null) {
  if (!save) return recipes
  return recipes.map(r => {
    const seen = save.schematics[r.id]
    if (!seen || r.outputId !== seen.output || !seen.reagents.length || !seen.reagents.every(m => items[m.itemId])) return r
    return { ...r, outputQty: seen.quantity, reagents: seen.reagents }
  })
}
