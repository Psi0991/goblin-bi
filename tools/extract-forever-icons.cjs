// Use the installed wow.export reader and PNG encoder against a local, read-only client.
// The desktop bundle initializes its NW.js UI after its module-factory declarations.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const dataDir = path.join(root, 'web/src/data');
const assetDir = path.join(root, 'web/public/assets/native');

async function main() {
  const [install, game] = process.argv.slice(2);
  if (!install || !game) {
    throw Error('Usage: node tools/extract-forever-icons.cjs <wow.export installation> <World of Warcraft installation>');
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(install, 'package.json'), 'utf8'));
  if (manifest.name !== 'wow.export' || manifest.version !== '0.2.21') {
    throw Error('This offline reader adapter supports wow.export 0.2.21. Other versions can use the manual PNG import.');
  }
  const bundle = fs.readFileSync(path.join(install, 'src/app.js'), 'utf8');
  const end = bundle.indexOf('// src/app.js');
  if (end === -1) throw Error('Unrecognized wow.export module layout');
  const services = {
    core: {view: {config: {}, $watch: (_key, callback) => callback(2)}, progressLoadingScreen() {}},
    log: {write() {}, timeLog() {}, timeEnd() {}},
  };
  // Bind UI-only services before the reader factories are first called.
  const factory = new Function('require', 'nw', 'services', bundle.slice(0, end) + `
    require_core = () => services.core;
    require_log = () => services.log;
    require_listfile = () => ({getByID: () => undefined});
    require_mmap = require_webp_wasm = require_build_cache = require_casc_source_remote =
        require_cdn_resolver = require_dbd_manifest = () => ({});
    require_tact_keys = () => ({getKey: () => undefined});
    return {Casc: require_casc_source_local(), Blp: require_blp(), config: require_cdn_config()};
  `);
  const {Casc, Blp, config} = factory(require, {App:{dataPath:install, manifest}}, services);
  const casc = new Casc(game);
  await casc.init();
  const catalog = JSON.parse(fs.readFileSync(path.join(dataDir, 'game.json'), 'utf8'));
  casc.build = casc.builds.find(entry => entry.Product === 'wowf' && Number(entry.Active) === 1);
  if (!casc.build || casc.build.Version !== catalog.build) {
    throw Error('Local active wowf build must match catalog build ' + catalog.build);
  }
  casc.buildConfig = config(fs.readFileSync(casc.formatConfigPath(casc.build.BuildKey), 'utf8'));
  casc.getDataFileWithRemoteFallback = key => casc.getDataFile(key);
  await casc.loadIndexes();
  await casc.loadEncoding();
  await casc.loadRoot();
  services.core.view.casc = casc;
  const ids = new Set([...catalog.items.map(item => item.iconFileDataId),
    ...catalog.recipes.map(recipe => recipe.iconFileDataId), ...Object.values(catalog.interfaceIcons)].filter(Boolean));
  fs.mkdirSync(assetDir, {recursive:true});
  const assets = {};
  const identical = new Map();
  const missing = [];
  for (const id of [...ids].sort((a,b) => a-b)) {
    try {
      const texture = new Blp(await casc.getFile(id, false, true, false));
      const png = texture.toPNG();
      const digest = createHash('sha256').update(png.raw).digest('hex');
      let filename = identical.get(digest);
      if (!filename) {
        filename = id + '.png';
        await png.writeToFile(path.join(assetDir, filename));
        identical.set(digest, filename);
      }
      assets[id] = '/assets/native/' + filename;
    } catch (error) {
      missing.push(id + ' (' + error.message + ')');
    }
  }
  if (!Object.keys(assets).length) throw Error('No textures decoded. ' + missing.slice(0,3).join(', '));
  fs.writeFileSync(path.join(dataDir, 'native-icons.local.json'), JSON.stringify(assets, null, 2) + '\n');
  console.log('Extracted ' + Object.keys(assets).length + ' file IDs as ' + identical.size + ' private PNGs, build ' + catalog.build);
  if (missing.length) console.warn('Using fallback art for ' + missing.length + ' unavailable textures: ' + missing.join(', '));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
