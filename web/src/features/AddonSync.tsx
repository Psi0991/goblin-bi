import { useState } from 'react'
import { characterLabel, type useAddonSync } from './useAddonSync'
import { items } from '../data/catalog'
import { dateLabel, Money, WalletBalance } from '../components/Display'
import { download } from '../config'

export function AddonSync({ sync }: { sync: ReturnType<typeof useAddonSync> }) {
  const [manual, setManual] = useState(sync.path ?? '')
  const { save } = sync
  const paths = [...new Set([...sync.files, ...(sync.path ? [sync.path] : [])])]
  return <div className="form-stack">
    <label className="field">Character save
      <select value={sync.path ?? ''} onChange={e => { sync.selectFile(e.target.value); setManual(e.target.value) }}>
        <option value="">Select a character…</option>
        {paths.map(p => <option key={p} value={p} title={p}>{characterLabel(p)}</option>)}
      </select>
    </label>
    <details><summary>Use a different file</summary>
      <form className="form-stack" onSubmit={e => { e.preventDefault(); if (manual.trim()) sync.selectFile(manual.trim()) }}>
        <label className="field">SavedVariables file path<input value={manual} onChange={e => setManual(e.target.value)}
          placeholder="…\Character\SavedVariables\GoblinBI.lua" /></label>
        <button type="submit">Watch file</button>
      </form>
    </details>
    <p role="status">{sync.state}{sync.status && save ? ' Showing the last successful import.' : ''}</p>
    {save && <>
      <div className="field-grid">
        <div>Character gold<br/><WalletBalance copper={save.capital} /></div>
        <div>Known recipes<br/><b>{save.known.length}</b></div>
        <div>Tracked item records<br/><b>{Object.keys(save.inventory ?? save.bank).length}</b></div>
        <div>Saved in game<br/><b>{save.savedAt ? dateLabel(new Date(save.savedAt * 1000).toISOString()) : 'Older addon save'}</b></div>
      </div>
      {!!Object.keys(save.professions).length && <p>{Object.entries(save.professions).map(([id,p]) => (p.name || 'Profession ' + id) + (p.skill === undefined ? '' : ' · ' + p.skill)).join(' / ')}</p>}
      <details><summary>Vendor offers ({Object.keys(save.vendors).length})</summary>
        {Object.entries(save.vendors).map(([id, v]) => <div className="line-item" key={id}>
          <span>{items[+id]?.name ?? 'Item ' + id}</span><Money value={v.copper} /><small>{dateLabel(new Date(v.at * 1000).toISOString())}</small>
        </div>)}
      </details>
      <details><summary>In-game auction searches ({Object.keys(save.books).length})</summary>
        {Object.entries(save.books).map(([id, b]) => <div className="line-item" key={id}>
          <span>{items[+id]?.name ?? 'Item ' + id} · {b.full ? 'Full' : 'Partial'} · {b.levels.length} lots or price levels</span>
          <Money value={b.levels[0]?.unit} /><small>{dateLabel(new Date(b.at * 1000).toISOString())}</small>
        </div>)}
      </details>
      <button onClick={() => download('goblin-character-observations.json', save.raw)}>Export character observations</button>
    </>}
    <p className="hint">Open your professions, bank or auction house to record observations. WoW writes the file on /reload or logout. Character data updates your planning inputs while sync is active.</p>
    {sync.path !== '' && <button onClick={() => sync.selectFile('')}>Pause character sync</button>}
  </div>
}
