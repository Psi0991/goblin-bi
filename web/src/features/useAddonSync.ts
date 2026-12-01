import { useEffect, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { parseAddonSave, type AddonSave } from '../providers/addon'

const choiceKey = 'goblin-bi/addon-file/v1'
type FileData = { revision: string; content: string }
const cache = () => new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open('goblin-bi-addon', 1)
  req.onupgradeneeded = () => req.result.createObjectStore('characters')
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
  req.onblocked = () => reject(Error('Character cache is busy.'))
})
async function cachedFile(path: string, value?: FileData): Promise<FileData | undefined> {
  const db = await cache()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('characters', value ? 'readwrite' : 'readonly')
      const store = tx.objectStore('characters')
      const req = value ? store.put(value, path) : store.get(path)
      tx.oncomplete = () => resolve(value ?? req.result)
      tx.onabort = tx.onerror = () => reject(tx.error)
    })
  } finally { db.close() }
}

export function characterLabel(path: string) {
  const parts = path.replaceAll('\\', '/').split('/')
  return parts.length >= 4 ? parts.at(-3) + ' · ' + parts.at(-4) : path
}

export function useAddonSync() {
  const desktop = isTauri()
  const [path, choose] = useState<string | null>(() => desktop ? localStorage.getItem(choiceKey) : null)
  const [files, setFiles] = useState<string[]>([])
  const [result, setResult] = useState<{ path: string; save: AddonSave } | null>(null)
  const [status, setStatus] = useState('')
  const [clock, setClock] = useState(() => Math.floor(Date.now() / 1000))
  function selectFile(next: string) {
    choose(next)
    localStorage.setItem(choiceKey, next)
  }
  useEffect(() => {
    if (!desktop) return
    let stop = false, timer: ReturnType<typeof setTimeout>
    const discover = async () => {
      try {
        const found = await invoke<string[]>('addon_files')
        if (stop) return
        setFiles(found)
        if (path === null && found.length === 1) selectFile(found[0])
      } catch { if (!stop && path === null) setStatus('Could not locate the WoW installation. Enter the save file path.') }
      if (!stop) timer = setTimeout(discover, 30000)
    }
    void discover()
    return () => { stop = true; clearTimeout(timer) }
  }, [desktop, path])
  useEffect(() => {
    setStatus('')
    if (!desktop || !path) return
    let stop = false, timer: ReturnType<typeof setTimeout>, revision: string | null = null
    const accept = (file: FileData) => {
      const save = parseAddonSave(file.content)
      const now = Math.floor(Date.now() / 1000)
      setResult({ path, save })
      setClock(now)
      revision = file.revision
    }
    const poll = async () => {
      try {
        const file = await invoke<FileData | null>('addon_read', { path, previous: revision })
        if (stop) return
        if (file) {
          accept(file)
          await cachedFile(path, file)
        }
        if (!stop) setStatus('')
      } catch (e) {
        if (!stop) setStatus(e instanceof Error ? e.message : String(e))
      }
      if (!stop) timer = setTimeout(poll, 2000)
    }
    const start = async () => {
      try {
        const file = await cachedFile(path)
        if (file && !stop) accept(file)
      } catch { /* The source file can restore the cache. */ }
      if (!stop) void poll()
    }
    void start()
    return () => { stop = true; clearTimeout(timer) }
  }, [desktop, path])
  const active = result?.path === path ? result : null
  useEffect(() => {
    if (!active) return
    const expires = [...Object.values(active.save.schematics).map(r => r.readyAt ?? 0),
      ...Object.values(active.save.vendors).map(v => v.at + 86400)]
      .reduce((next, t) => t > clock ? Math.min(next, t) : next, Infinity)
    if (!Number.isFinite(expires)) return
    const timer = setTimeout(() => setClock(Math.floor(Date.now() / 1000)), Math.min(86400000, Math.max(1000, expires * 1000 - Date.now())))
    return () => clearTimeout(timer)
  }, [active, clock])
  return { desktop, files, path, selectFile, save: active?.save ?? null, clock, status,
    state: status || (active ? 'Watching' : path ? 'Reading save…' : path === '' ? 'Paused' : 'Waiting for a character save') }
}
