local _, G = ...
G.books = {}
local bookLifetime = 600
local desktopLifetime = 7200
local percentiles = {5, 25, 50, 75, 95}
local regions = {"us", "kr", "eu", "tw"}
local houses = {
    [1]={Alliance=110,Horde=113,Neutral=116}, [2]={Alliance=111,Horde=114,Neutral=117},
    [3]={Alliance=119,Horde=120,Neutral=121}, [15]={Alliance=123,Horde=124,Neutral=125},
}
local desktopBooks = {}

local function matchesDesktop(data)
    if G.db.feeDetected == false or not GetCurrentRegion or regions[GetCurrentRegion()] ~= data.region then return false end
    local rules, active = Enum and Enum.GameRule, C_GameRules and C_GameRules.IsGameRuleActive
    if not active or not rules or not rules.PvPRuleset or not rules.RPRuleset or not rules.HardcoreRuleset
        or active(rules.HardcoreRuleset) then return false end
    local pvp, rp = active(rules.PvPRuleset), active(rules.RPRuleset)
    local ruleset = pvp and (rp and 15 or 1) or (rp and 3 or 2)
    local faction = G.db.fee == 1500 and "Neutral" or UnitFactionGroup("player")
    return ruleset == data.ruleset and houses[ruleset][faction] == data.house
end

local function desktopBook(id, now)
    local data = G.desktopMarket
    if not data then return end
    local matches
    if G.drawPrices then
        if G.drawPrices.desktopMatches == nil then G.drawPrices.desktopMatches = matchesDesktop(data) end
        matches = G.drawPrices.desktopMatches
    else matches = matchesDesktop(data) end
    if not matches then return end
    local item = data.items[id]
    local at = item and item[1] or data.at
    local purchases = G.db.marketPurchases and G.db.marketPurchases[G.db.fee]
    if at > now or now - at > desktopLifetime or (purchases and (purchases[id] or 0) >= at) then return end
    if not desktopBooks[id] then
        local levels = {}
        if item then
            for unit, qty, total in item[2]:gmatch("(%d+):(%d+):(%d+),") do
                levels[#levels+1] = {unit=tonumber(unit), quantity=tonumber(qty), total=total ~= "0" and tonumber(total) or nil}
            end
        end
        desktopBooks[id] = {at=at, levels=levels, full=true, desktop=true}
    end
    return desktopBooks[id]
end

local function effectiveBook(id)
    local native, now = G.books[id], time()
    local desktop = desktopBook(id, now)
    if desktop then
        -- Even after the short native cache expires, a later observation beats this publication.
        if not native then
            local saved = G.db.marketBooks and G.db.marketBooks[id]
            if type(saved) == "table" and saved.fee == G.db.fee and not saved.purchased and type(saved.at) == "number"
                and type(saved.levels) == "table" and saved.at >= desktop.at and saved.at <= now then
                native = {at=saved.at, levels=saved.levels, full=saved.full}
                G.books[id] = native
            end
        end
        if not native or native.at < desktop.at or native.at > now then return desktop end
        return native
    end
    if native and native.at <= now and now - native.at <= bookLifetime then return native end
end

function G.invalidateBook(id, fee)
    if G.db.fee == fee or (G.db.feeDetected == false and not fee) then G.books[id] = nil end
    local saved = G.db.marketBooks and G.db.marketBooks[id]
    if saved and saved.fee == fee then saved.purchased = true end
    if fee then
        G.db.marketPurchases = G.db.marketPurchases or {}
        G.db.marketPurchases[fee] = G.db.marketPurchases[fee] or {}
        G.db.marketPurchases[fee][id] = time()
    end
end

function G.restoreBooks()
    G.books = {}
    local now = time()
    for _, purchases in pairs(G.db.marketPurchases or {}) do
        for id, at in pairs(purchases) do
            if now - at > desktopLifetime then purchases[id] = nil end
        end
    end
    if G.db.feeDetected == false then return end
    for id, book in pairs(G.db.marketBooks or {}) do
        if type(book) == "table" and book.fee == G.db.fee and not book.purchased and type(book.at) == "number" and
            book.at <= now and now - book.at <= bookLifetime and type(book.levels) == "table" then
            G.books[id] = {at = book.at, levels = book.levels, full = book.full}
        end
    end
end

function G.observeVendor()
    if not C_MerchantFrame or not GetMerchantItemID or not GetMerchantNumItems then return end
    for i = 1, GetMerchantNumItems() do
        local offer, id = C_MerchantFrame.GetItemInfo(i), GetMerchantItemID(i)
        if offer and id and offer.isPurchasable and not offer.hasExtendedCost and offer.numAvailable == -1
            and offer.price > 0 and offer.stackCount == 1 then
            G.db.vendors[id] = { copper = offer.price, at = time() }
        end
    end
end

local function reference(id, percentile)
    local book = effectiveBook(id)
    if book then
        if percentile and not book.full then return nil, "partial depth" end
        local value = percentile and G.weightedPrice(book.levels, percentile)
            or (book.levels[1] and book.levels[1].unit)
        return value, (book.desktop and "Desktop AH " or "AH ") .. date("%H:%M", book.at)
    end
    -- These providers expose aggregate references, never a quantity-weighted ladder.
    if percentile or G.db.fee == 1500 then return nil, "search this house" end
    local api = Auctionator and Auctionator.API and Auctionator.API.v1
    if api and api.GetAuctionPriceByItemID and api.GetAuctionAgeByItemID then
        local age = api.GetAuctionAgeByItemID("GoblinBI", id)
        if age and age <= 1 then
            local price = api.GetAuctionPriceByItemID("GoblinBI", id)
            if price and price > 0 then return math.floor(price), "Auctionator " .. age .. "d" end
        end
    end
    if Auctioneer and (Auctioneer.MajorVersion or 0) >= 8 and Auctioneer.Timeslice and Auctioneer.Statistics then
        local stats = Auctioneer:Statistics(id)
        for _, stat in ipairs(stats or {}) do
            local price = stat:Median({ after = Auctioneer:Timeslice() - 24, weighed = false })
            if price and price > 0 then return math.floor(price), "Auctioneer 24h" end
        end
    end
    return nil, "search at AH"
end

function G.price(id, material, percentile)
    local key = tostring(id) .. "/" .. (material and "m" or "s") .. "/" .. (percentile or "")
    if G.drawPrices and G.drawPrices[key] then
        local cached = G.drawPrices[key]
        return cached.value, cached.source
    end
    local copper, source = reference(id, percentile)
    local vendor = material and G.db.vendors[id]
    if vendor and time() - vendor.at < 86400 and (not copper or vendor.copper <= copper) then
        copper, source = vendor.copper, "vendor"
    end
    if G.drawPrices then G.drawPrices[key] = { value = copper, source = source } end
    return copper, source
end

function G.setBook(id, levels, full)
    table.sort(levels, function(a,b)
        if a.unit ~= b.unit then return a.unit < b.unit end
        return (a.auctionID or 0) < (b.auctionID or 0)
    end)
    G.books[id] = { at = time(), levels = levels, full = full }
    if G.db.feeDetected == false then return end
    G.db.marketBooks = G.db.marketBooks or {}
    G.db.marketBooks[id] = { at = time(), levels = levels, full = full, fee = G.db.fee }
end

local function materialCash(id, missing, price)
    if missing == 0 then return 0, 0 end
    local book = effectiveBook(id)
    if not book then
        local estimate = price and price * missing
        return estimate, estimate
    end
    local offer = G.db.vendors[id]
    local vendor = offer and time() - offer.at < 86400 and offer.copper or nil
    if not book.costs or book.vendor ~= vendor then book.costs, book.vendor = {}, vendor end
    local purchase = book.costs[missing]
    if purchase == nil then
        local cash, _, units = G.purchaseCost(book.levels, missing, vendor)
        purchase = cash and {cash = cash, consumed = math.floor(cash * (missing / units) + 0.5)} or false
        book.costs[missing] = purchase
    end
    if purchase then return purchase.cash, purchase.consumed end
end

function G.evaluate(r, quantity, percentile)
    local sale, saleSource = G.price(r.output, false)
    local cost, cash, batchCost, ownedCrafts = 0, 0, 0, math.huge
    local mats = {}
    for _, mat in ipairs(r.reagents) do
        local price, source = G.price(mat.id, true, percentile)
        local stock = G.stock(mat.id)
        local need = mat.quantity * quantity
        local missing = math.max(0, need - stock.owned - stock.transit)
        ownedCrafts = math.min(ownedCrafts, math.floor(stock.owned / mat.quantity))
        cost = cost and price and cost + price * mat.quantity
        local outlay, consumed = materialCash(mat.id, missing, price)
        cash = cash and outlay and cash + outlay
        batchCost = batchCost and price and consumed and batchCost + consumed + (need - missing) * price
        mats[#mats + 1] = { id = mat.id, stock = stock, missing = missing, need = need, price = price, source = source }
    end
    local metrics = G.economics(r.quantity, sale, G.db.fee, cost)
    local batchProfit = quantity == 0 and 0 or (metrics and batchCost and metrics.netRevenue * quantity - batchCost)
    return { recipe = r, mats = mats, sale = sale, saleSource = saleSource, cost = cost,
        cash = cash, batchProfit = batchProfit, owned = ownedCrafts, profit = metrics and metrics.profit,
        roi = metrics and metrics.roi, breakEven = metrics and metrics.breakEven }
end

function G.affordable(row, money, limit)
    local function fits(n)
        local sum = 0
        for i, mat in ipairs(row.mats) do
            local missing = math.max(0, row.recipe.reagents[i].quantity*n - mat.stock.owned - mat.stock.transit)
            local purchase = materialCash(mat.id, missing, mat.price)
            if not purchase or sum + purchase > money then return false end
            sum = sum + purchase
        end
        return true
    end
    local low, high = 0, limit or G.db.maxBatch or 100
    while low < high do
        local mid = math.ceil((low + high)/2)
        if fits(mid) then low = mid else high = mid - 1 end
    end
    return low
end

-- Hold the sale price fixed and vary the cost of one craft.
function G.profitSensitivity(row)
    if row.profit == nil then return nil, "No price" end
    local netSale = row.profit + row.cost
    local values = {}
    for i, percentile in ipairs(percentiles) do
        local cost = 0
        for _, mat in ipairs(row.recipe.reagents) do
            local price = G.price(mat.id, true, percentile)
            if price == nil then
                for j, percent in ipairs({90, 95, 100, 105, 110}) do
                    values[j] = netSale - math.floor(row.cost * percent / 100 + 0.5)
                end
                return values, "±10%"
            end
            cost = cost + price * mat.quantity
        end
        values[i] = netSale - cost
    end
    return values, "P5–95"
end
