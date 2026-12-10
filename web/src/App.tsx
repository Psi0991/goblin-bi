import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownUp,
  ArrowUpRight,
  Backpack,
  BookOpen,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Coins,
  Columns3,
  Database,
  Download,
  FlaskConical,
  Globe2,
  Layers3,
  LayoutDashboard,
  Package,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Timer,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react'
import { harvests, professionBanner, professionIcons, professions, recipeBook, recipes as catalogRecipes, type CatalogRecipe } from './data/catalog'
import { characterItems, characterRecipes, characterSettings, observedCooldowns } from './providers/addon'
import { useAddonSync } from './features/useAddonSync'
import { useAddonMarket } from './features/useAddonMarket'
import { useHistoryCapture } from './features/useHistory'
import { RecipeHistory } from './features/RecipeHistory'
import { AddonSync } from './features/AddonSync'
import { DesktopUpdates, useDesktopUpdates } from './features/DesktopUpdates'
import {
  availableGold,
  batch,
  emptyHolding,
  indexListings,
  listedSaleValue,
  marketSupply,
  owned,
  percentiles,
  production,
  profitSensitivity,
  scenario,
  type Plan,
  type Recipe,
  type Settings,
} from './engine/economics'
import { allocate } from './engine/portfolio'
import { download, parseConfig, readSettings } from './config'
import { DailyDemand, dateLabel, DaysOfSupply, GameIcon, IconTile, Modal, Money, Numeric, pct, Percentiles, Tip, WalletBalance } from './components/Display'
import { Curve } from './components/Curve'
import { RecipeCharacter, RecipeRequirements } from './components/RecipeRequirements'
import { SalePrices } from './components/SalePrices'
import {
  Check as Toggle,
  Inventory,
  MarketForm,
  readInventorySort,
  readJson,
  SettingsForm,
  type FilterState,
} from './features/Controls'
import { Inspector } from './features/Inspector'
import { StockCoverage } from './features/StockCoverage'
import { HarvestTable } from './features/HarvestTable'
import { RecipeBook } from './features/RecipeBook'
import { FavoriteStar, useRecipeFavorites } from './features/RecipeFavorites'
import { dismissDialog, economyItemLocation, startNavigation, travel, updateLocation, useNavField, useTravel } from './features/navigation'
import { ProductMarketLink } from './components/EconomyItemLink'
import { ColumnPicker, RecipeColumnHeaders } from './features/ColumnControls'
import { budgetOptions, columnLayoutVersion, columns, moveColumn, perCraftOptions, readRecipeColumns, type Column } from './features/recipeColumns'
import { useMarket } from './features/useMarket'
import { craftingBudget, economyPlanKey, useEconomyPlan } from './features/economyPlan'
import { defaultFeeBps, isSnapshotStale, knownHouses, knownRulesets } from './providers/market'

const Economy = lazy(() => import('./features/Economy'))
const IngredientMarket = lazy(() => import('./features/IngredientMarket'))

const allFilters: FilterState = { known: false, favorites: false, ready: false, profitable: false, priced: false }
const quickFilters = { known: 'Known recipes only', favorites: 'Favorites' } as const
function loadView() {
  try {
    return JSON.parse(localStorage.getItem('goblin-bi/view/v1') ?? '{}') ?? {}
  } catch {
    return {}
  }
}
const initial = readSettings(),
  view = loadView()
const entryParams = new URLSearchParams(location.search)
const entryRecipe = catalogRecipes.find(r => String(r.id) === entryParams.get('recipe'))
const entryItem = Number(entryParams.get('item'))
const initialBudget = view.withinBudget !== false
startNavigation({
  screen: 'Terminal', dialog: entryParams.get('setup') === 'blizzard' ? 'Market connection' : '',
  recipeSearch: entryRecipe?.id ?? '',
  profession: entryRecipe?.profession ?? (professions.includes(view.profession) ? view.profession : 'Alchemy'),
  craftTabs: professions.filter(name => name === entryRecipe?.profession || (Array.isArray(view.craftTabs) && view.craftTabs.includes(name))),
  withinBudget: initialBudget, sort: initialBudget ? 'batch' : 'profit',
  ...(Number.isInteger(entryItem) && entryItem > 0 && entryItem <= 0xffffffff ? economyItemLocation(entryItem) : {}),
})
function App() {
  const favorites = useRecipeFavorites()
  const [economyItemId] = useNavField<number | undefined>('economyItem', undefined)
  const [economyView] = useNavField('economyView', 'Buy')
  const { back, forward } = useTravel()
  const historyButtons = <div className="workspace-history" role="group" aria-label="Navigation history">
    <button aria-label="Go back" title="Back (Alt+Left)" disabled={!back} onClick={() => travel(-1)}><ChevronLeft size={17}/></button>
    <button aria-label="Go forward" title="Forward (Alt+Right)" disabled={!forward} onClick={() => travel(1)}><ChevronRight size={17}/></button>
  </div>
  const market = useMarket(),
    snap = market.snapshot
  const sync = useAddonSync()
  const updates = useDesktopUpdates(sync.desktop)
  const liveSnapshot = !market.imported && market.mode === 'blizzard' && snap?.region === market.selection.region
    && snap.rulesetId === market.selection.rulesetId && snap.auctionHouseId === market.selection.auctionHouseId ? snap : null
  const addonMarket = useAddonMarket(liveSnapshot, sync.path)
  const historyCapture = useHistoryCapture(liveSnapshot)
  const [inspectTab, setInspectTab] = useNavField('inspectTab', 'Analysis')
  const [manual, set] = useState<Settings>(() => {
      const saved = initial.settings
      return saved.feeHouseId && saved.feeHouseId !== market.selection.auctionHouseId
        ? { ...saved, feeBps: defaultFeeBps(market.selection.auctionHouseId) }
        : saved
    }),
    [notice, report] = useState(initial.warning)
  const capitalSource = !sync.desktop || sync.path === '' ? 'manual' : sync.save?.capital === undefined ? 'waiting' : 'synced'
  const walletSettings = useMemo(() => {
    const settings = sync.save ? characterSettings(manual, sync.save, sync.clock) : manual
    return capitalSource === 'waiting' ? { ...settings, capital: 0, characterLevel: sync.save?.characterLevel ?? null } : settings
  }, [manual, sync.save, sync.clock, capitalSource])
  const shoppingPlan = useEconomyPlan(economyPlanKey(snap ?? market.selection, sync.path ?? 'manual', snap?.source ?? market.mode))
  const s = useMemo(() => craftingBudget(walletSettings, shoppingPlan.held), [walletSettings, shoppingPlan.held])
  const wallet = capitalSource === 'waiting' ? undefined : walletSettings.capital
  const spendable = wallet === undefined ? undefined : availableGold(s)
  const items = useMemo(() => characterItems(sync.save, sync.clock), [sync.save, sync.clock])
  const incoming = useMemo(() => Object.fromEntries(Object.entries(sync.save?.inventory ?? {}).map(([id,h])=>[id,h.transit ?? 0])),[sync.save])
  const recipes = useMemo(() => characterRecipes(sync.save), [sync.save])
  const characterSkills = useMemo(() => sync.save ? Object.fromEntries(
    Object.values(sync.save.professions).map(p => [p.name, p.skill ?? null])) : undefined, [sync.save])
  const recipeCharacter = useMemo(() => ({ level: s.characterLevel, skills: characterSkills, learnLevels: sync.save?.learnLevels }),
    [s.characterLevel, characterSkills, sync.save])
  const addonCooldowns = useMemo(() => sync.save ? observedCooldowns(sync.save, sync.clock) : {}, [sync.save, sync.clock])
  const [dialog, setDialog] = useNavField('dialog', ''),
    [screen, navigate] = useNavField('screen', 'Terminal'),
    [recipeSearch, setQuery] = useNavField<string | number>('recipeSearch', '', 'replace')
  const open = (title: string) => title ? setDialog(title) : dismissDialog()
  const linkedRecipe = typeof recipeSearch === 'number' ? recipes.find(r => r.id === recipeSearch) : undefined
  const query = typeof recipeSearch === 'string' ? recipeSearch : linkedRecipe?.name ?? ''
  const [profession, setProfession] = useNavField('profession', 'Alchemy')
  const [craftTabs, setCraftTabs] = useNavField<string[]>('craftTabs', [])
  const materials = harvests[profession]
  const showMaterials = !!materials && !craftTabs.includes(profession)
  const materialTab = profession === 'Enchanting' ? 'Disenchanting' : 'Harvests'
  const selectProfessionView = (crafts: boolean, name = profession) => setCraftTabs(old =>
    old.includes(name) === crafts ? old : [...old.filter(p => p !== name), ...(crafts ? [name] : [])])
  const [skillLimits, setSkillLimits] = useState<Record<string, number>>(() =>
    Object.fromEntries(professions.flatMap((name) => {
      const level = view.skillLimits?.[name]
      return Number.isSafeInteger(level) && level >= 0 ? [[name, level]] : []
    })),
  )
  const maxSkill = skillLimits[profession] ?? null
  const outputs = useMemo(() => new Set(recipes.filter(r => skillLimits[r.profession] === undefined ||
    (r.skill !== undefined && r.skill <= skillLimits[r.profession])).map(r => r.outputId)), [recipes, skillLimits])
  const professionBook = useMemo(() => recipeBook.filter(r => r.profession === profession), [profession])
  const [bookId, setBookId] = useNavField<number | undefined>('bookId', undefined)
  const bookFocus = bookId === undefined ? undefined : professionBook.find(r => r.id === bookId)
  const openBook = (recipe?: CatalogRecipe) => {
    setBookId(recipe?.id)
    updateLocation({ bookQuery: recipe?.name ?? (showMaterials ? '' : query), bookPage: 0 }, 'replace')
    open('Recipe book')
  }
  const changeSkill = (level: number | null) => {
    setSkillLimits((old) => {
      const next = { ...old }
      if (level === null) delete next[profession]
      else next[profession] = level
      return next
    })
    setPage(0)
  }
  const [filter, setFilter] = useState<FilterState>(
    () =>
      Object.fromEntries(Object.keys(allFilters).map((k) => [k, view.filter?.[k] === true])) as FilterState,
  )
  const [withinBudget, setWithinBudget] = useNavField('withinBudget', initialBudget)
  const [inventorySort, setInventorySort] = useState(() => readInventorySort(view.inventorySort))
  const [inventoryView, setInventoryView] = useNavField('inventoryView', 'Holdings')
  const [coverageBatch] = useNavField<{ recipe: number; crafts: number } | null>('coverageBatch', null)
  const [layouts, setLayouts] = useState(() => readRecipeColumns(view))
  const layout = withinBudget ? 'budget' : 'perCraft'
  const columnOptions = withinBudget ? budgetOptions : perCraftOptions
  const columnLabel = (key: Column) => withinBudget && key === 'sale' ? 'Batch sale value' : columns[key]
  const cols = layouts[layout]
  const compactSignals = cols.filter((key) => key === 'demand' || key === 'daysOfSupply' || key === 'curve')
  const reorderColumns = (source: Column, target: Column) =>
    setLayouts((old) => ({ ...old, [layout]: moveColumn(old[layout], source, target) }))
  const [sort, setSort] = useNavField<Column>('sort', 'batch', 'replace'),
    [desc, setDesc] = useNavField('desc', true, 'replace'),
    [page, setPage] = useNavField('page', 0, 'replace'),
    [selectedId, select] = useNavField<number | null>('selectedId', null)
  const changeFilter = (key: keyof FilterState, checked: boolean) => {
    setFilter(old => ({ ...old, [key]: checked }))
    if (key in quickFilters && linkedRecipe && screen === 'Terminal') setQuery(query)
    setPage(0)
  }
  const [optimized, setOptimized] = useState(false),
    searchRef = useRef<HTMLInputElement>(null),
    inspectRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    try {
      localStorage.setItem(
        'goblin-bi/settings/v1',
        JSON.stringify({ ...manual, feeHouseId: market.selection.auctionHouseId }),
      )
    } catch {
      report('Storage unavailable. Changes apply to this session.')
    }
  }, [manual, market.selection.auctionHouseId])
  useEffect(() => {
    try {
      localStorage.setItem('goblin-bi/view/v1', JSON.stringify({
        filter, cols: layouts.perCraft, budgetCols: layouts.budget, columnVersion: columnLayoutVersion,
        withinBudget, profession, skillLimits, craftTabs, inventorySort,
      }))
    } catch {
      /* session only */
    }
  }, [filter, layouts, withinBudget, profession, skillLimits, craftTabs, inventorySort])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => report(''), 6500)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        !dialog &&
        screen === 'Terminal' &&
        !['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)
      ) {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [dialog, screen])
  const book = useMemo(() => indexListings(snap?.listings ?? []), [snap])
  const knownRecipes = useMemo(() => new Set(s.known), [s.known])
  const matchesQuickFilters = useCallback((id: number) =>
    (!filter.known || knownRecipes.has(id)) && (!filter.favorites || favorites.ids.has(id)),
    [filter.known, filter.favorites, knownRecipes, favorites.ids])
  const unknownLabel = sync.save && !Object.values(sync.save.professions).some(p => p.name === profession)
    ? 'Not recorded' : 'Not learned'
  const linkedTerminalId = screen === 'Terminal' ? linkedRecipe?.id : undefined
  const crafting = screen === 'Terminal' && !showMaterials
  const showingCoverage = screen === 'Inventory' && inventoryView === 'Stock coverage'
  const needsPortfolio = optimized && (screen === 'Planner' || (showingCoverage && !coverageBatch))
  const needsRecipes = crafting || needsPortfolio
  const universe = useMemo(() => !needsRecipes ? [] : recipes.filter((r) => r.profession === profession &&
    (maxSkill === null || (r.skill !== undefined && r.skill <= maxSkill) || r.id === linkedTerminalId)),
    [needsRecipes, recipes, profession, maxSkill, linkedTerminalId])
  const rows = useMemo(
    () =>
      universe.map((r) => {
        const curve = percentiles.map((p) => scenario(r, items, book, s, p))
        const supply = marketSupply(book.get(r.outputId), snap?.demand?.[r.outputId])
        return { r, curve, sc: curve[percentiles.indexOf(s.percentile)], supply }
      }),
    [universe, book, s, snap, items],
  )
  const ranked = useMemo(
    () =>
      [...rows].sort(
        (a, b) => (b.sc.profit ?? -Infinity) - (a.sc.profit ?? -Infinity) || a.r.name.localeCompare(b.r.name),
      ),
    [rows],
  )
  const demandStale = !!snap?.demandAsOf && isSnapshotStale({ asOf: snap.demandAsOf })
  const dailyEstimates = demandStale ? undefined : snap?.demand
  const getPlan = useMemo(() => {
    const cache = new Map<number, Plan>()
    return (r: Recipe) => {
      if (!cache.has(r.id)) cache.set(r.id, production(r, items, book, s, dailyEstimates?.[r.outputId]))
      return cache.get(r.id)!
    }
  }, [book, s, dailyEstimates, items])
  const funded = useMemo(() => crafting && withinBudget ? ranked.filter(({ r }) => getPlan(r).recommended > 0) : [],
    [crafting, withinBudget, ranked, getPlan])
  const bestBatch = useMemo(() => funded.reduce<(typeof rows)[number] | undefined>((best, row) =>
    !best || getPlan(row.r).bestProfit > getPlan(best.r).bestProfit ? row : best, undefined), [funded, getPlan])
  const viewRows = useMemo(() => !crafting ? [] : ranked.map((row) => {
    const crafts = withinBudget ? getPlan(row.r).recommended : 1
    return {
      ...row,
      saleUnits: withinBudget ? crafts * row.r.outputQty : 1,
      sensitivity: profitSensitivity(row.curve, crafts),
      sensitivityLabel: withinBudget
        ? 'Batch profit for ' + crafts + (crafts === 1 ? ' craft' : ' crafts')
        : 'Profit per craft',
    }
  }), [crafting, ranked, withinBudget, getPlan])
  const metric = useCallback((row: (typeof viewRows)[number], key: Column): number | null => {
    const { sc, r } = row
    if (key === 'profit') return sc.profit
    if (key === 'curve') {
      const first = row.sensitivity[0].profit,
        last = row.sensitivity[row.sensitivity.length - 1].profit
      return first === null || last === null ? null : first - last
    }
    if (key === 'cooldown') return r.cooldownSeconds ?? 0
    if (key === 'demand') return row.supply.demand ?? null
    if (key === 'daysOfSupply') return row.supply.days
    if (key === 'owned' || key === 'affordable') return getPlan(r)[key]
    if (key === 'crafts') return getPlan(r).recommended
    if (key === 'sale') return row.saleUnits ? listedSaleValue(book.get(r.outputId), row.saleUnits) : null
    if (key === 'purchases') {
      const plan = getPlan(r)
      return plan.points[plan.recommended - 1]?.cash ?? null
    }
    if (key === 'batch' || key === 'batchUnit') {
      const plan = getPlan(r)
      if (!plan.recommended) return null
      return key === 'batch' ? plan.bestProfit : plan.bestProfit / plan.recommended
    }
    if (key === 'cash') return batch(r, items, book, s, 1).cash
    return sc[key]
  }, [book, items, s, getPlan])
  const search = query.trim().toLowerCase()
  const filtered = useMemo(() => viewRows
    .filter(
      ({ r, sc, saleUnits }) => linkedRecipe ? r.id === linkedRecipe.id :
        r.name.toLowerCase().includes(search) &&
        (!withinBudget || saleUnits > 0 || (!s.minProfit && !s.minRoi)) &&
        matchesQuickFilters(r.id) &&
        (!filter.ready ||
          !(r.cooldownGroup || r.cooldownSeconds) ||
          s.cooldowns[r.cooldownGroup ?? String(r.id)] !== 0) &&
        (withinBudget || (
          (!filter.priced || sc.profit !== null) &&
          (!filter.profitable || (sc.profit !== null && sc.profit > 0)) &&
          (!s.minProfit || (sc.profit !== null && sc.profit >= s.minProfit)) &&
          (!s.minRoi || (sc.roi !== null && sc.roi * 100 >= s.minRoi))
        )),
    )
    .map(row => ({ row, value: metric(row, sort) }))
    .sort(({ row: a, value: x }, { row: b, value: y }) => {
      if (withinBudget && Boolean(a.saleUnits) !== Boolean(b.saleUnits)) return a.saleUnits ? -1 : 1
      return x === null ? (y === null ? 0 : 1) : y === null ? -1 : desc ? y - x : x - y
    }).map(({ row }) => row), [viewRows, linkedRecipe, search, withinBudget, s, filter, matchesQuickFilters, metric, sort, desc])
  const referenceRows = linkedRecipe ? [] : professionBook.filter(r => r.reason && r.name.toLowerCase().includes(search)
    && (maxSkill === null || (r.skill !== undefined && r.skill <= maxSkill))
    && matchesQuickFilters(r.id)
    && (!filter.ready || !(r.cooldownGroup || r.cooldownSeconds) || s.cooldowns[r.cooldownGroup ?? String(r.id)] !== 0)
    && !s.minProfit && !s.minRoi && (withinBudget || (!filter.priced && !filter.profitable)))
  const matchCount = filtered.length + referenceRows.length
  const pages = Math.max(1, Math.ceil(matchCount / 9)),
    curPage = Math.min(page, pages - 1),
    pageStart = curPage * 9,
    visible = filtered.slice(pageStart, pageStart + 9),
    visibleReferences = referenceRows.slice(Math.max(0, pageStart - filtered.length), Math.max(0, pageStart + 9 - filtered.length))
  const selected = visible.find(x => x.r.id === selectedId) ?? visible[0]
  const priced = rows.filter((x) => x.sc.profit !== null).length
  const filterCount =
    Number(filter.known) + Number(filter.favorites) + Number(filter.ready) + (withinBudget ? 0 : Number(filter.profitable) + Number(filter.priced)) +
    Number(s.minProfit > 0) + Number(s.minRoi > 0) + Number(maxSkill !== null)
  const marketName =
    knownHouses(market.selection.rulesetId).find((x) => x.id === market.selection.auctionHouseId)?.name ??
    'AH ' + market.selection.auctionHouseId
  const rule =
    knownRulesets(market.selection.region).find((x) => x.id === market.selection.rulesetId)?.name ??
    'Ruleset ' + market.selection.rulesetId
  const source =
    market.mode === 'fixture'
      ? 'Development fixture'
      : market.mode === 'import'
        ? 'Imported snapshot'
        : 'Blizzard API'
  const liveCounts = useMemo(() => {
    if (snap?.source !== 'blizzard') return null
    const commodities = snap.listings.reduce((count, row) => count + Number(row.commodity), 0)
    return { ordinary: snap.listings.length - commodities, commodities }
  }, [snap])
  const portfolio = useMemo(
    () =>
      needsPortfolio
        ? allocate(
            ranked
              .filter((x) => matchesQuickFilters(x.r.id))
              .map((x) => x.r),
            items,
            book,
            s,
            dailyEstimates,
          )
        : [],
    [ranked, book, s, dailyEstimates, needsPortfolio, items, matchesQuickFilters],
  )
  const previewRecipe = coverageBatch && recipes.find(r => r.id === coverageBatch.recipe)
  const plannedCash = portfolio.reduce((total, row) => total + row.cash, 0)
  const changeView = (budget: boolean) => {
    setWithinBudget(budget)
    setSort(budget ? 'batch' : 'profit')
    setDesc(true)
    setPage(0)
  }
  const changeSort = (key: Column) => {
    if (key === sort) setDesc(!desc)
    else {
      setSort(key)
      setDesc(key !== 'cash' && key !== 'cost' && key !== 'purchases' && key !== 'daysOfSupply')
    }
    setPage(0)
  }
  const pick = (id: number) => {
    select(id)
    if (window.innerWidth < 1050)
      requestAnimationFrame(() => inspectRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const openInTerminal = (recipe: Recipe) => {
    setDialog('')
    updateLocation({ recipeSearch: recipe.id })
    setProfession(recipe.profession)
    if (harvests[recipe.profession]) selectProfessionView(true, recipe.profession)
    select(recipe.id)
    setPage(0)
    setInspectTab('Analysis')
    navigate('Terminal')
    requestAnimationFrame(() => inspectRef.current?.focus())
  }
  const cell = (row: (typeof viewRows)[number], key: Column) => {
    if (!row.saleUnits && (key === 'sale' || key === 'curve')) return <span className="unknown" title="No planned batch">—</span>
    if (key === 'sale') return <SalePrices listings={book.get(row.r.outputId)} units={row.saleUnits}
      planValue={s.saleMode === 'lowest' ? undefined : withinBudget ? getPlan(row.r).recommendedGross : row.sc.sale} />
    if (key === 'daysOfSupply') return <DaysOfSupply supply={row.supply} stale={demandStale} />
    if (key === 'curve') return (
      <Curve values={row.sensitivity.map((v) => v.profit)} labels={row.sensitivity.map((v) => 'P' + v.p)}
        name={row.sensitivityLabel} mini />
    )
    const val = metric(row, key)
    if (key === 'roi')
      return <span className={val === null ? 'unknown' : val < 0 ? 'negative' : 'positive'}>{pct(val)}</span>
    if (key === 'demand')
      return <DailyDemand units={row.supply.demand} hours={snap?.demandHours?.[row.r.outputId]} asOf={snap?.demandAsOf} stale={demandStale} />
    if (['affordable', 'owned', 'crafts'].includes(key)) return val ?? <span className="unknown">—</span>
    if (key === 'cooldown')
      return val ? (
        <span>
          <Timer size={12} /> {Math.round(val / 60)}m
        </span>
      ) : (
        '—'
      )
    return <Money value={val} positive={['profit', 'perMinute', 'perSlot', 'batch', 'batchUnit'].includes(key)} />
  }
  return (
    <RecipeCharacter.Provider value={recipeCharacter}>
      <header className="topbar">
        <div className="top-inner">
          {historyButtons}
          <button className="brand" onClick={() => navigate('Terminal')}>
            <img src="/mark.svg" alt="" />
            <span>
              Goblin <b>BI</b>
            </span>
          </button>
          <nav aria-label="Workspace">
            {(
              [
                ['Terminal', LayoutDashboard],
                ['Economy', TrendingUp],
                ['Planner', Layers3],
                ['Inventory', Backpack],
              ] as const
            ).map(([label, Icon]) => (
              <button
                key={label}
                className={screen === label ? 'nav-active' : ''}
                onClick={() => navigate(label)}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </nav>
          <div className="head-tools">
            {sync.desktop && <button onClick={() => open('Addon sync')} title={sync.state}><RefreshCw size={14} /> Addon sync</button>}
            <button className="source-chip" onClick={() => open('Market connection')}>
              <i />
              {source}
            </button>
            <button className="icon-button" onClick={() => open('Settings')} aria-label="Settings">
              <Settings2 size={18} />
            </button>
          </div>
        </div>
      </header>
      <main>
        <section className="hero">
          <div className="hero-art" aria-hidden="true">
            <img src={professionBanner(profession)} alt="" />
          </div>
          <div className="hero-content">
            <div className="eyebrow">
              <span className="diamond" />
              World of Warcraft <span className="slash">/</span> Forever
            </div>
            <h1>
              {screen === 'Terminal'
                ? (showMaterials ? (profession === 'Enchanting' ? 'Disenchanting terminal' : 'Gathering terminal') : 'Crafting terminal')
                : screen === 'Economy' ? 'Player economy' : screen === 'Planner'
                  ? 'Production planner'
                  : 'Inventory ledger'}
            </h1>
            <p>
              {screen === 'Terminal'
                ? (showMaterials
                  ? (profession === 'Enchanting' ? 'Compare the auction value of materials recovered from gear.' : 'Compare auction prices and demand for the materials you gather.')
                  : 'Find the most profitable crafts for your capital and materials.')
                : screen === 'Economy' ? 'Compare auction trades, crafting routes and profession investments.' : screen === 'Planner'
                  ? 'Allocate gold, materials, and crafting time across recipes.'
                  : 'Manage the materials available to your production plans.'}
            </p>
          </div>
        </section>
        <div className="context-bar">
          <div className="context-left">
            <button className="market-select" onClick={() => open('Market connection')}>
              <Globe2 size={15} />
              {market.selection.region.toUpperCase()} <i>/</i> {rule} <i>/</i> {marketName}
              <ChevronDown size={13} />
            </button>
            {screen !== 'Economy' && <><span className="context-divider" />
            <label className="profession">
              <GameIcon art={professionIcons[profession]} size={17} />
              <select
                aria-label="Profession"
                value={profession}
                onChange={(e) => {
                  setProfession(e.target.value)
                  setQuery('')
                  setPage(0)
                  select(null)
                }}
              >
                {professions.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label></>}
          </div>
          <div className="context-right">
            <span title={'Refreshed ' + dateLabel(market.refreshed)} className="snapshot-date">
              Snapshot · {dateLabel(snap?.asOf ?? null)}
            </span>
            <button
              onClick={() => (market.imported ? open('Market connection') : market.refresh())}
              disabled={market.loading}
            >
              <RefreshCw size={14} className={market.loading ? 'spin' : ''} />
              {market.loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
        </div>
        {updates.offer && <div className="notice">
          Goblin BI {updates.offer.version} is available. <button onClick={() => open('Settings')}>Review update</button>
        </div>}
        {market.error && (
          <div className="notice error" role="alert">
            {market.error} {snap ? 'Showing the last successful snapshot.' : ''}
            <button onClick={() => open('Market connection')}>Market connection</button>
          </div>
        )}
        {liveCounts && !market.loading && !market.error && (
          <p className="live-receipt" role="status">
            Blizzard refresh complete · {liveCounts.ordinary.toLocaleString()} ordinary auctions ·{' '}
            {liveCounts.commodities.toLocaleString()} commodity listings · Received{' '}
            {dateLabel(market.refreshed)}
          </p>
        )}
        {snap && snap.source !== 'fixture' && isSnapshotStale(snap) && (
          <div className="notice">
            Snapshot timestamp is stale or unknown. Check the market before buying.
          </div>
        )}
        {s.useBank &&
          Object.values(s.inventory).some((h) => h.bank > 0) &&
          (!s.bankAsOf || Date.now() - Date.parse(s.bankAsOf) > 86400000) && (
            <div className="notice">
              Plans include bank counts with a stale or unknown verification time.{' '}
              <button onClick={() => navigate('Inventory')}>Review inventory</button>
            </div>
          )}
        {screen === 'Economy' && (snap ?
          <Suspense fallback={<p role="status">Opening economy…</p>}><Economy
            key={[snap.region,snap.rulesetId,snap.auctionHouseId,sync.path].join('/')}
            snap={snap} book={book} s={walletSettings} items={items} recipes={recipes} skillLimits={skillLimits}
            characterSkills={characterSkills}
            openInTerminal={openInTerminal}
            auctionTrades={sync.desktop && !!liveSnapshot} revision={historyCapture.revision} warning={historyCapture.warning}
            shoppingPlan={shoppingPlan} craftingSettings={s} transit={incoming}/></Suspense> : economyItemId && economyView === 'Buy' ?
          <Suspense fallback={<p role="status">Opening item…</p>}><IngredientMarket id={economyItemId} item={items[economyItemId]}
            snapshotLoaded={false} owned={owned(s.inventory[economyItemId] ?? emptyHolding, s)}
            source={sync.desktop && market.mode === 'blizzard' ? { house: market.selection, revision: String(historyCapture.revision) } : undefined}
            /></Suspense> :
          <section className="panel econ-empty">{market.loading ? 'Loading the auction house…' : 'Load an auction snapshot to scan for profitable batches.'}
            {!market.loading && <button onClick={()=>open('Market connection')}>Market connection</button>}</section>)}
        {screen === 'Terminal' && <div className="segments profession-views" role="group" aria-label="Profession activity">
          {materials && <button aria-pressed={showMaterials} className={showMaterials ? 'active' : ''} onClick={() => selectProfessionView(false)}>{materialTab}</button>}
          <button aria-pressed={!showMaterials} className={!showMaterials ? 'active' : ''} onClick={() => selectProfessionView(true)}>Crafts</button>
          <button onClick={() => openBook()}><BookOpen size={14} /> Recipe book</button>
        </div>}
        {screen === 'Terminal' && showMaterials && materials && <HarvestTable key={profession} profession={profession} entries={materials}
          book={book} snapshot={snap} feeBps={s.feeBps} demandStale={demandStale} maxSkill={maxSkill}
          changeSkill={changeSkill} searchRef={searchRef} />}
        {screen === 'Terminal' && !showMaterials && (
          <>
            <section className="metrics">
              <button className="metric" onClick={() => open(capitalSource === 'waiting' ? 'Addon sync' : 'Settings')}>
                <span className="metric-label">
                  <Wallet />
                  Available capital
                  <Settings2 className="metric-edit" />
                </span>
                <strong className="gold">
                  <WalletBalance copper={wallet} />
                </strong>
                <small>{capitalSource === 'waiting' ? 'Waiting for character gold' : s.reserve
                  ? <><WalletBalance copper={spendable} /> after reserve</>
                  : capitalSource === 'synced' ? 'From character save' : 'Available for crafting'}</small>
              </button>
              <div className="metric">
                <span className="metric-label">
                  <BookOpen />
                  Recipes analyzed
                </span>
                <strong>
                  {priced}
                  <em> / {rows.length}</em>
                </strong>
                <small>{maxSkill === null ? profession : profession + ' ≤ ' + maxSkill} recipes with prices</small>
              </div>
              <div className="metric">
                <span className="metric-label">
                  <TrendingUp />
                  {withinBudget ? 'Fundable recipes' : 'Profitable recipes'}
                </span>
                <strong className="positive">{withinBudget ? funded.length : rows.filter((x) => x.sc.profit !== null && x.sc.profit > 0).length}</strong>
                <small>{withinBudget ? 'With a profitable batch you can fund' : 'At P' + s.percentile + ' material prices'}</small>
              </div>
              <div className="metric">
                <span className="metric-label">
                  <Coins />
                  {withinBudget ? 'Best batch profit' : 'Best profit / craft'}
                </span>
                <strong className="positive">
                  <Money value={withinBudget ? bestBatch && getPlan(bestBatch.r).bestProfit : ranked[0]?.sc.profit} positive />
                </strong>
                <small>{withinBudget ? (bestBatch ? bestBatch.r.name + ' × ' + getPlan(bestBatch.r).recommended : 'No fundable batch')
                  : (ranked[0]?.sc.profit != null ? ranked[0].r.name : 'No priced recipes')}</small>
              </div>
            </section>
            <div className="terminal-grid">
              <section className="opportunities panel">
                <div className="table-title">
                  <div>
                    <div className="panel-kicker">
                      <ChartNoAxesCombined size={15} />
                      Market analysis
                    </div>
                    <h2>Crafting opportunities</h2>
                  </div>
                  <button
                    className="columns-button"
                    onClick={() => open('Table columns')}
                  >
                    <Columns3 size={17} />
                    Columns
                  </button>
                </div>
                <div className="table-tools">
                  <label className="search">
                    <Search size={15} />
                    <input
                      ref={searchRef}
                      aria-label="Search recipes"
                      placeholder="Search recipes…"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value)
                        setPage(0)
                      }}
                    />
                    {query ? (
                      <button
                        aria-label="Clear search"
                        onClick={() => {
                          setQuery('')
                          setPage(0)
                        }}
                      >
                        <X size={12} />
                      </button>
                    ) : (
                      <kbd>/</kbd>
                    )}
                  </label>
                  <div className="recipe-filter-controls" role="group" aria-label="Recipe filters">
                    {(Object.keys(quickFilters) as (keyof typeof quickFilters)[]).map(key =>
                      <Toggle key={key} checked={filter[key]} onChange={checked => changeFilter(key, checked)}>
                        {quickFilters[key]}
                      </Toggle>)}
                    <button className={filterCount ? 'on' : ''} onClick={() => open('Recipe filters')}>
                      <SlidersHorizontal size={14} />
                      Filters{filterCount ? ' · ' + filterCount : ''}
                    </button>
                  </div>
                </div>
                <div className="scenario-bar">
                  <div className="segments" role="group" aria-label="Recipe view">
                    {(['Per craft', 'Within budget'] as const).map((label) => {
                      const budget = label === 'Within budget'
                      return <button key={label} className={budget === withinBudget ? 'active' : ''}
                        aria-pressed={budget === withinBudget} onClick={() => changeView(budget)}>{label}</button>
                    })}
                  </div>
                  {maxSkill !== null && <button className="skill-limit" onClick={() => open('Recipe filters')}>Skill ≤ {maxSkill}</button>}
                  {withinBudget ? <button className="budget-amount" onClick={() => open('Settings')}>
                    <Wallet size={13} /> <WalletBalance copper={spendable} /> spendable
                  </button> : <Percentiles p={s.percentile} change={(p) => set((v) => ({ ...v, percentile: p }))} />}
                </div>
                <div className="scroll-x">
                  <table className="recipe-table">
                    <RecipeColumnHeaders order={cols} label={columnLabel} onMove={reorderColumns}
                      sort={sort} descending={desc} onSort={changeSort} />
                    <tbody>
                      {visible.map((row) => (
                        <tr
                          key={row.r.id}
                          data-unlearned={!knownRecipes.has(row.r.id) || undefined}
                          className={selected?.r.id === row.r.id ? 'current' : ''}
                          onClick={() => pick(row.r.id)}
                        >
                          <td>
                            <div className="row-product">
                              <FavoriteStar recipe={row.r} favorites={favorites} />
                              <Tip
                                item={items[row.r.outputId]}
                                recipe={row.r}
                                book={snap ? book : undefined}
                              >
                                <IconTile item={items[row.r.outputId]} />
                              </Tip>
                              <div>
                                <button
                                  className="recipe-select"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    pick(row.r.id)
                                  }}
                                >
                                  {row.r.name}
                                </button>
                                <small>
                                  {row.r.profession}
                                  {row.r.skill !== undefined ? ' · Skill ' + row.r.skill : ''}
                                  {!knownRecipes.has(row.r.id) && ' · ' + unknownLabel}
                                  {row.r.cooldownSeconds ? ' · Cooldown' : ''}
                                  {!row.saleUnits && ' · No planned batch'}
                                </small>
                                <RecipeRequirements recipe={row.r} warningsOnly />
                              </div>
                            </div>
                            {compactSignals.length > 0 && (
                              <div className="row-signals">
                                {compactSignals.map((key) => (
                                  <span key={key}>{columns[key]}{key === 'curve' ? cell(row, key) : <b>{cell(row, key)}</b>}</span>
                                ))}
                              </div>
                            )}
                          </td>
                          {cols.map((key) => (
                            <td key={key} data-column={key}>{cell(row, key)}</td>
                          ))}
                        </tr>
                      ))}
                      {visibleReferences.map(r => <tr key={r.id} data-unlearned={!knownRecipes.has(r.id) || undefined} onClick={() => openBook(r)}>
                        <td><FavoriteStar recipe={r} favorites={favorites} /><button className="recipe-select" onClick={e => { e.stopPropagation(); openBook(r) }}>{r.name}</button>
                          <small className="book-row-meta">{r.skill === undefined ? r.profession : 'Skill ' + r.skill}{!knownRecipes.has(r.id) && ' · ' + unknownLabel}</small>
                          <RecipeRequirements recipe={r} warningsOnly /></td>
                        <td colSpan={cols.length} className="book-row-reason">{r.reason}</td>
                      </tr>)}
                    </tbody>
                  </table>
                </div>
                {!matchCount && (
                  <div className="empty">
                    <Search />
                    <strong>No matching recipes</strong>
                    {filter.favorites && !favorites.ids.size && <span>Star a recipe in the crafting table or recipe book to see it here.</span>}
                    {filterCount > 0 && (
                    <button
                      onClick={() => {
                        setFilter(allFilters)
                        changeSkill(null)
                        setQuery('')
                        set((v) => ({ ...v, minProfit: 0, minRoi: 0 }))
                        setPage(0)
                      }}
                    >
                      Clear filters
                    </button>
                    )}
                    <button onClick={() => openBook()}>Search the full {profession} recipe book</button>
                  </div>
                )}
                <div className="pagination">
                  <span>
                    {matchCount ? pageStart + 1 : 0}–{Math.min(pageStart + 9, matchCount)} of {matchCount} recipes
                  </span>
                  <button aria-label="Previous page" disabled={!curPage} onClick={() => updateLocation({ page: curPage - 1 })}>
                    <ChevronLeft size={15} />
                  </button>
                  <b>
                    {curPage + 1} / {pages}
                  </b>
                  <button
                    aria-label="Next page"
                    disabled={curPage >= pages - 1}
                    onClick={() => updateLocation({ page: curPage + 1 })}
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
                <div className="table-foot">
                  <span>
                    <i className="status-dot" /> {source}
                  </span>
                  <span>AH fee {s.feeBps / 100}%</span>
                </div>
                {withinBudget && <p className="budget-note">
                  Fundable batches appear first. Each can use the full available gold. <button onClick={() => navigate('Planner')}>Plan multiple recipes</button>
                </p>}
              </section>
              <div ref={inspectRef} id="terminal-recipe-details" role="region" tabIndex={-1} aria-label="Recipe details">
                {selected && snap ? (
                  <Inspector
                    tab={inspectTab} selectTab={setInspectTab} history={sync.desktop && liveSnapshot ? historyCapture : undefined}
                    items={items} synced={!!sync.save} cooldownSynced={Object.hasOwn(addonCooldowns, selected.r.cooldownGroup ?? String(selected.r.id))}
                    key={selected.r.id}
                    r={selected.r}
                    compareChain={selected.r.reagents.some(p => p.itemId !== selected.r.outputId && outputs.has(p.itemId)) ?
                      () => updateLocation({ screen: 'Economy', economyView: 'Craft chains', chainRecipe: selected.r.id, chainQuery: '', chainKnown: false }) : undefined}
                    curve={selected.curve}
                    sensitivity={selected.sensitivity}
                    sensitivityLabel={selected.sensitivityLabel}
                    plan={getPlan(selected.r)}
                    book={book}
                    s={s}
                    set={set}
                    snapshot={snap}
                    supply={selected.supply}
                    demandStale={demandStale}
                    withinBudget={withinBudget}
                    report={report}
                  />
                ) : selected && sync.desktop && market.mode==='blizzard' && market.error ? (
                  <aside className="inspector panel"><h2>{selected.r.name}</h2>
                    <ProductMarketLink outputId={selected.r.outputId} name={items[selected.r.outputId]?.name}/>
                    <RecipeHistory market={market.selection}
                    r={selected.r} items={items} s={s} capture={historyCapture}/></aside>
                ) : (
                  <div className="panel empty">
                    <FlaskConical />
                    Select a priced snapshot and recipe to inspect.
                  </div>
                )}
              </div>
            </div>
          </>
        )}
        {screen === 'Inventory' && (
          <section className="page-panel panel">
            <div className="panel-kicker">
              <Package size={15} />
              Character resources
            </div>
            <h2>Materials & finished goods</h2>
            {sync.save && <p className="hint">Character observations are active. <button onClick={() => open('Addon sync')}>Manage addon sync</button></p>}
            <div className="tabs" aria-label="Inventory views">{['Holdings', 'Stock coverage'].map(name =>
              <button key={name} aria-pressed={inventoryView === name} className={inventoryView === name ? 'selected' : ''}
                onClick={() => setInventoryView(name)}>{name}</button>)}</div>
            {showingCoverage ? <StockCoverage recipes={recipes} items={items} s={s} set={set} snap={snap}
              batches={previewRecipe && coverageBatch ? [{ recipe: previewRecipe, count: coverageBatch.crafts }] : portfolio}
              preview={!!previewRecipe} batchLabel={previewRecipe && coverageBatch ? previewRecipe.name + ' × ' + coverageBatch.crafts + ' crafts'
                : optimized ? profession + ' planner batches' : 'No proposed batches'}/>
              : <Inventory items={items} addon={sync.save} s={s} set={set} report={report}
                sort={inventorySort} onSort={setInventorySort} />}
          </section>
        )}
        {screen === 'Planner' && (
          <section className="page-panel panel">
            <div className="panel-kicker">
              <Layers3 size={15} />
              Production
            </div>
            <h2>Shared-resource plan</h2>
            <p className="hint">
              Allocate your available capital in descending profit-per-craft order. Expected sales proceeds
              become available after the batch sells.
            </p>
            <div className="tool-row">
              <button className="gold-button" disabled={!snap} onClick={() => setOptimized(true)}>
                <ClipboardList size={15} />
                {optimized ? 'Recalculate plan' : 'Generate plan'}
              </button>
              {optimized && <button onClick={() => updateLocation({ screen: 'Inventory', inventoryView: 'Stock coverage',
                coverageBatch: null, coveragePage: 0, coverageQuery: '' })}>View stock coverage</button>}
              <button onClick={() => open('Settings')}>
                <Settings2 size={15} />
                Constraints
              </button>
              <button onClick={() => open('Recipe filters')}>
                <SlidersHorizontal size={15} />{maxSkill === null ? 'Skill & filters' : profession + ' skill ≤ ' + maxSkill}
              </button>
            </div>
            {optimized && (
              <>
                <div className="plan-summary">
                  {shoppingPlan.held > 0 && <span>Reserved in Economy <WalletBalance copper={shoppingPlan.held} /></span>}
                  <span>
                    Spendable gold <WalletBalance copper={spendable} />
                  </span>
                  <span>
                    Purchases <Money value={plannedCash} />
                  </span>
                  <span>
                    Unallocated gold <WalletBalance copper={spendable === undefined ? undefined : spendable - plannedCash} />
                  </span>
                  <span>
                    Estimated profit <Money value={portfolio.reduce((v, x) => v + x.profit, 0)} positive />
                  </span>
                </div>
                <table className="inventory-table">
                  <thead>
                    <tr>
                      <th>Recipe</th>
                      <th>Crafts</th>
                      <th>Cash required</th>
                      <th>Est. profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {portfolio.map((x) => (
                      <tr key={x.recipe.id} data-unlearned={!knownRecipes.has(x.recipe.id) || undefined}>
                        <td>
                          <div className="item-name"><Tip item={items[x.recipe.outputId]} recipe={x.recipe} book={book}>
                            <IconTile item={items[x.recipe.outputId]} />
                          </Tip><button
                            className="item-name"
                            onClick={() => { changeView(false); openInTerminal(x.recipe) }}
                          >
                            {x.recipe.name}
                            <ArrowUpRight size={12} />
                          </button></div>
                          {!knownRecipes.has(x.recipe.id) && <small className="book-row-meta">{unknownLabel}</small>}
                        </td>
                        <td>{x.count}</td>
                        <td>
                          <Money value={x.cash} />
                        </td>
                        <td>
                          <Money value={x.profit} positive />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!portfolio.length && (
                  <p className="empty">No feasible profitable batch under these constraints.</p>
                )}
              </>
            )}
          </section>
        )}
        <footer>
          <span>
            <img src="/mark.svg" alt="" />
            Goblin BI
          </span>
          <span>World of Warcraft Forever · {source}</span>
        </footer>
      </main>
      {dialog && (
        <Modal title={dialog === 'Recipe book' ? profession + ' recipe book' : dialog} navigation={historyButtons} close={() => open('')}>
          {dialog === 'Addon sync' && <AddonSync sync={sync} market={addonMarket} live={market.mode === 'blizzard' && !market.imported} />}
          {dialog === 'Recipe book' && <RecipeBook profession={profession} entries={professionBook} known={knownRecipes} favorites={favorites}
            unknownLabel={unknownLabel} book={snap ? book : undefined}
            initialQuery={bookFocus?.name ?? (showMaterials ? '' : query)} focusId={bookFocus?.id} />}
          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
          {dialog === 'Settings' && (
            <>
              {sync.desktop && <DesktopUpdates updates={updates} />}
              <SettingsForm s={walletSettings} set={set} capitalSource={capitalSource} />
              <div className="tool-row settings-export">
                <button onClick={() => download('goblin-settings.json', walletSettings)}>
                  <Download size={14} />
                  Export settings
                </button>
                <label className="button file">
                  <Database size={14} />
                  Import settings
                  <input
                    type="file"
                    accept=".json"
                    onChange={(e) => readJson(e, (v) => set(parseConfig(v)), report)}
                  />
                </label>
              </div>
            </>
          )}
          {dialog === 'Market connection' && (
            <MarketForm
              selection={market.selection}
              source={market.mode}
              snapshot={snap}
              refreshTime={market.refreshed}
              report={report}
              onImport={(v) => {
                const imported = market.importFile(v)
                set((old) => ({ ...old, feeBps: defaultFeeBps(imported.auctionHouseId) }))
                open('')
              }}
              onApply={(sel, mode) => {
                if (sel.auctionHouseId !== market.selection.auctionHouseId)
                  set((old) => ({ ...old, feeBps: defaultFeeBps(sel.auctionHouseId) }))
                market.apply(sel, mode)
                open('')
              }}
            />
          )}
          {dialog === 'Recipe filters' && (
            <div className="form-stack">
              <Numeric label={'Maximum ' + profession + ' skill level'} value={maxSkill} nullable onChange={changeSkill} />
              <p className="hint">A cap includes recipes with a known requirement at or below your skill. Leave blank to include all recipes.</p>
              {(
                Object.entries({
                  priced: 'With complete pricing',
                  profitable: 'Profitable recipes only',
                  ...quickFilters,
                  ready: 'Cooldown available',
                }) as [keyof FilterState, string][]
              ).filter(([k]) => (!withinBudget && screen !== 'Planner') || k in quickFilters || k === 'ready').map(([k, label]) => (
                <Toggle
                  key={k}
                  checked={filter[k]}
                  onChange={checked => changeFilter(k, checked)}
                >
                  {label}
                </Toggle>
              ))}
              <div className="field-grid">
                <Numeric
                  label="Minimum profit (gold / craft)"
                  value={s.minProfit / 10000}
                  step={0.0001}
                  onChange={(v) => set((old) => ({ ...old, minProfit: Math.round(v! * 10000) }))}
                />
                <Numeric
                  label="Minimum ROI (%)"
                  value={s.minRoi}
                  step={0.1}
                  onChange={(v) => set((old) => ({ ...old, minRoi: v ?? 0 }))}
                />
              </div>
              <button className="gold-button" onClick={() => open('')}>
                {screen === 'Planner' ? 'Done' : 'Show ' + matchCount + ' recipes'}
              </button>
            </div>
          )}
          {dialog === 'Table columns' && (
            <div className="form-stack">
              <ColumnPicker order={cols} options={columnOptions} label={columnLabel} onMove={reorderColumns}
                onToggle={(key, checked) => setLayouts((old) => {
                  const current = old[layout]
                  if (!checked && current.length === 1) return old
                  return { ...old, [layout]: checked ? [...current, key] : current.filter((x) => x !== key) }
                })} />
              <label className="field">
                Sort recipes by
                <select
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value as Column)
                    setDesc(true)
                    setPage(0)
                  }}
                >
                  {columnOptions.map((k) => (
                    <option value={k} key={k}>
                      {columnLabel(k)}
                    </option>
                  ))}
                </select>
              </label>
              <button onClick={() => setDesc(!desc)}>
                <ArrowDownUp size={14} />
                {desc ? 'Descending' : 'Ascending'}
              </button>
              <button className="gold-button" onClick={() => open('')}>
                <Check size={15} />
                Done
              </button>
            </div>
          )}
        </Modal>
      )}
      {notice && !dialog && (
        <div role="status" className="toast">
          {notice}
          <button aria-label="Dismiss message" onClick={() => report('')}>
            <X size={14} />
          </button>
        </div>
      )}
    </RecipeCharacter.Provider>
  )
}
export default App
