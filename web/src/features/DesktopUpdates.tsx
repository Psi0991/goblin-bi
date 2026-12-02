import { useCallback, useEffect, useRef, useState } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import { check, type Update } from '@tauri-apps/plugin-updater'

export function useDesktopUpdates(desktop: boolean) {
  const [version, setVersion] = useState('')
  const [offer, setOffer] = useState<Update | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const pending = useRef<Update | null>(null)
  const locked = useRef(false)
  const mounted = useRef(false)

  const checkNow = useCallback(async () => {
    if (!mounted.current || locked.current) return
    locked.current = true
    setBusy(true)
    setMessage('Checking for updates…')
    try {
      const next = await check({ timeout: 15000 })
      if (!mounted.current) {
        await next?.close()
        return
      }
      const previous = pending.current
      pending.current = next
      setOffer(next)
      setMessage(next ? 'Version ' + next.version + ' is available.' : 'You’re up to date.')
      await previous?.close()
    } catch (error) {
      if (mounted.current) setMessage('Could not check for updates. ' + String(error))
    } finally {
      locked.current = false
      if (mounted.current) setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (!desktop) return
    mounted.current = true
    void getVersion().then(v => { if (mounted.current) setVersion(v) }).catch(() => {})
    void checkNow()
    const timer = window.setInterval(checkNow, 6 * 60 * 60 * 1000)
    return () => {
      mounted.current = false
      clearInterval(timer)
      void pending.current?.close().catch(() => {})
      pending.current = null
    }
  }, [desktop, checkNow])

  async function install() {
    const update = pending.current
    if (!update || locked.current) return
    locked.current = true
    setBusy(true)
    setMessage('Downloading version ' + update.version + '…')
    let received = 0, total = 0
    try {
      await update.downloadAndInstall(event => {
        if (event.event === 'Started') total = event.data.contentLength ?? 0
        if (event.event === 'Progress') {
          received += event.data.chunkLength
          if (total) setMessage('Downloading update · ' + Math.min(100, Math.floor(received * 100 / total)) + '%')
        }
        if (event.event === 'Finished') setMessage('Verifying the update and starting the installer…')
      }, { timeout: 120000, restartAfterInstall: true })
      setMessage('The installer will restart Goblin BI.')
    } catch (error) {
      setMessage('Update failed. ' + String(error))
      setBusy(false)
      locked.current = false
    }
  }
  return { version, offer, busy, message, checkNow, install }
}

export function DesktopUpdates({ updates }: { updates: ReturnType<typeof useDesktopUpdates> }) {
  return <section className="form-stack" aria-label="App updates">
    <h3>Goblin BI{updates.version && ' ' + updates.version}</h3>
    <p role="status">{updates.message}</p>
    <div className="tool-row">
      {updates.offer && <button className="gold-button" disabled={updates.busy} onClick={updates.install}>
        Install {updates.offer.version} and restart
      </button>}
      <button disabled={updates.busy} onClick={updates.checkNow}>Check for updates</button>
    </div>
  </section>
}
