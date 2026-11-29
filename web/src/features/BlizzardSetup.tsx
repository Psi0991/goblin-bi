import { useState, type FormEvent } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { ExternalLink, KeyRound, LoaderCircle } from 'lucide-react'
import { saveBlizzardCredentials } from '../providers/market'

export function BlizzardSetup({ onSaved }: { onSaved: () => void }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const form = event.currentTarget
    const fields = new FormData(form)
    setSaving(true)
    setError('')
    try {
      await saveBlizzardCredentials(
        String(fields.get('clientId') ?? '').trim(),
        String(fields.get('clientSecret') ?? '').trim(),
      )
      form.reset()
      if (form.isConnected) onSaved()
    } catch (e) {
      if (form.isConnected) setError(e instanceof Error ? e.message : 'Could not check these credentials.')
    } finally {
      if (form.isConnected) setSaving(false)
    }
  }

  return (
    <form className="blizzard-setup form-stack" autoComplete="off" onSubmit={submit}>
      <div>
        <h3>
          <KeyRound size={16} /> Blizzard credentials
        </h3>
        <p className="hint">
          Create or open a developer client for Goblin BI, then paste its two credentials below.
        </p>
        <a href="https://community.developer.battle.net/access/clients" target="_blank" rel="noreferrer">
          Open Battle.net clients <ExternalLink size={12} />
        </a>
      </div>
      <label className="field">
        Client ID
        <input
          name="clientId"
          required
          maxLength={512}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          disabled={saving}
        />
      </label>
      <label className="field">
        Client secret
        <input
          name="clientSecret"
          type="password"
          required
          maxLength={512}
          autoComplete="off"
          spellCheck={false}
          disabled={saving}
        />
      </label>
      <p className="hint">
        {isTauri()
          ? 'Goblin BI checks the credentials with Blizzard and saves them in Windows Credential Manager.'
          : 'Goblin BI checks the credentials with Blizzard and saves them in a private project file on this computer.'}
      </p>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <button type="submit" className="gold-button" disabled={saving}>
        {saving ? <LoaderCircle size={15} className="spin" /> : <KeyRound size={15} />}
        {saving ? 'Checking with Blizzard…' : 'Save and load auctions'}
      </button>
    </form>
  )
}
