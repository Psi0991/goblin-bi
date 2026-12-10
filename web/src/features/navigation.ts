import { useSyncExternalStore, type SetStateAction } from 'react'

type Fields = Record<string, unknown>
type Entry = { stack: string; index: number; openedDialog: boolean; fields: Fields }
const entryKey = 'goblinNavigationV1'
const listeners = new Set<() => void>()
let entry: Entry
let lastIndex: number
let pending: Fields | undefined
let push = false
const notify = () => listeners.forEach(listener => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function endKey() { return entryKey + '/' + entry.stack }

export function startNavigation(fields: Fields) {
  if (entry) return
  entry = history.state?.[entryKey] ?? { stack: crypto.randomUUID(), index: 0, fields, openedDialog: false }
  lastIndex = entry.index
  try { lastIndex = Math.max(lastIndex, Number(sessionStorage.getItem(endKey())) || 0) } catch { /* session only */ }
  history.replaceState({ ...history.state, [entryKey]: entry }, '')
  window.addEventListener('popstate', event => {
    const target: Entry | undefined = event.state?.[entryKey]
    if (target?.stack === entry.stack) {
      // Table settings and filters take effect immediately in the workspace below the dialog.
      if (entry.openedDialog && target.index === entry.index - 1 &&
          (entry.fields.dialog === 'Table columns' || entry.fields.dialog === 'Recipe filters')) {
        const { sort, desc, page, recipeSearch } = entry.fields
        target.fields = { ...target.fields, sort, desc: desc ?? true, page: page ?? 0, recipeSearch }
        history.replaceState({ ...history.state, [entryKey]: target }, '', workspaceUrl(target.fields))
      }
      entry = target
      notify()
    }
  })
  window.addEventListener('keydown', event => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      travel(event.key === 'ArrowLeft' ? -1 : 1)
    }
  })
}

function workspaceUrl(fields: Fields) {
  const url = new URL(location.href)
  url.searchParams.delete('setup')
  if (fields.screen === 'Economy' && fields.economyView === 'Buy' && typeof fields.economyItem === 'number')
    url.searchParams.set('item', String(fields.economyItem))
  else url.searchParams.delete('item')
  if (fields.screen === 'Terminal' && typeof fields.recipeSearch === 'number') {
    url.searchParams.set('recipe', String(fields.recipeSearch))
  } else {
    url.searchParams.delete('recipe')
    if (url.hash === '#terminal-recipe-details') url.hash = ''
  }
  return url
}

function flush() {
  if (!pending) return
  const fields = pending
  pending = undefined
  const url = workspaceUrl(fields)
  if (push) {
    entry = { ...entry, index: entry.index + 1, fields, openedDialog: !!fields.dialog && fields.dialog !== entry.fields.dialog }
    history.pushState({ [entryKey]: entry }, '', url)
    lastIndex = entry.index
    try { sessionStorage.setItem(endKey(), String(lastIndex)) } catch { /* session only */ }
  } else {
    entry = { ...entry, fields }
    history.replaceState({ ...history.state, [entryKey]: entry }, '', url)
  }
  push = false
  notify()
}

export function updateLocation(changes: Fields, mode: 'push' | 'replace' = 'push') {
  const current = pending ?? entry.fields
  if (Object.entries(changes).every(([key, value]) => Object.is(current[key], value))) return
  // A single UI action may change the workspace, recipe, page and detail tab together.
  if (!pending) queueMicrotask(flush)
  pending = { ...current, ...changes }
  push ||= mode === 'push'
}

export function travel(direction: -1 | 1) {
  flush()
  if (direction < 0 ? entry.index > 0 : entry.index < lastIndex) history.go(direction)
}
export function economyItemLocation(id: number) {
  return { screen: 'Economy', economyView: 'Buy', economyItem: id, ingredientListingPage: null, dialog: '' }
}
export function dismissDialog() {
  if (entry.openedDialog) travel(-1)
  else updateLocation({ dialog: '' }, 'replace')
}
function useEntry() { return useSyncExternalStore(subscribe, () => entry) }
export function useTravel() {
  const { index } = useEntry()
  return { back: index > 0, forward: index < lastIndex }
}
export function useNavField<T>(key: string, fallback: T, mode: 'push' | 'replace' = 'push') {
  const { fields } = useEntry()
  const read = (values: Fields) => (Object.hasOwn(values, key) ? values[key] as T : fallback)
  const set = (change: SetStateAction<T>) => {
    const previous = read(pending ?? entry.fields)
    const next = typeof change === 'function' ? (change as (value: T) => T)(previous) : change
    if (!Object.is(previous, next)) updateLocation({ [key]: next }, mode)
  }
  return [read(fields), set] as const
}
