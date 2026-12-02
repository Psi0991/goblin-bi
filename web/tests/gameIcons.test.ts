import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { items, itemArtwork, professionIcons } from '../src/data/catalog'
import config from '../../src-tauri/tauri.conf.json'

test('public builds resolve item, default appearance, Economy and profession icons', () => {
  const blizzard = 'https://render.worldofwarcraft.com/us/icons/56/'
  assert.equal(items[118].icon, blizzard + 'inv_potion_49.jpg')
  assert.equal(items[3469].icon, blizzard + 'inv_boots_01.jpg')
  assert.equal(itemArtwork(15369, 'silver').icon, blizzard + 'inv_belt_02.jpg')
  assert.equal(professionIcons.Alchemy.icon, blizzard + 'trade_alchemy.jpg')
  assert.equal(items[277010].iconFallbacks?.[0], 'https://wow.zamimg.com/images/wow/icons/large/inv_chest-_cloth_skybornec60_b_01.jpg')
  assert.equal(itemArtwork(-1, 'amber').icon, '/assets/symbols/amber.svg')

  const allowed = config.app.security.csp.split(';').find(d => d.trim().startsWith('img-src '))!.trim().split(/\s+/)
  const symbols = new Set<string>()
  for (const art of [...Object.values(items), ...Object.values(professionIcons)]) {
    const urls = [art.icon, ...art.iconFallbacks ?? []]
    assert.equal(urls.length, 3)
    for (const url of urls.slice(0, -1)) assert.ok(allowed.includes(new URL(url).origin))
    symbols.add(urls.at(-1)!)
  }
  for (const path of symbols) assert.ok(existsSync(new URL('../public' + path, import.meta.url)), path)
})
