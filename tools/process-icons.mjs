// Import numeric FileDataID PNG exports made in the wow.export texture browser.
import { createHash } from 'node:crypto'
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const catalog = JSON.parse(await readFile(path.join(root, 'web/src/data/game.json'), 'utf8'))
const [, , source, build] = process.argv
if (!source || build !== catalog.build) {
  throw Error('Usage: node tools/process-icons.mjs <wow.export PNG directory> ' + catalog.build)
}
const ids = new Set([...catalog.items, ...catalog.recipes].map(record => record.iconFileDataId)
  .concat(Object.values(catalog.interfaceIcons)).filter(Boolean))
const out = path.join(root, 'web/public/assets/native')
const manifestPath = path.join(root, 'web/src/data/native-icons.local.json')
const manifest = {}
const hashes = new Map()
await mkdir(out, { recursive: true })

async function importDirectory(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const filename = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await importDirectory(filename)
      continue
    }
    const match = /^(\d+)\.png$/i.exec(entry.name)
    if (!entry.isFile() || !match || !ids.has(Number(match[1]))) continue
    const png = await readFile(filename)
    if (png.length < 24 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
      throw Error('Invalid PNG: ' + filename)
    }
    const hash = createHash('sha256').update(png).digest('hex')
    const name = hashes.get(hash) ?? (match[1] + '.png')
    if (!hashes.has(hash)) await writeFile(path.join(out, name), png)
    hashes.set(hash, name)
    const url = '/assets/native/' + name
    if (manifest[match[1]] && manifest[match[1]] !== url) {
      throw Error('Conflicting textures for file ID ' + match[1])
    }
    manifest[match[1]] = url
  }
}

await importDirectory(path.resolve(source))
if (!Object.keys(manifest).length) throw Error('No catalogue FileDataID PNGs found. Disable “Name Exported File” in wow.export.')
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
console.log('Imported ' + hashes.size + ' unique private textures for ' + Object.keys(manifest).length + ' file IDs.')
