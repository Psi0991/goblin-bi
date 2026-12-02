local _, G = ...
local AH = C_AuctionHouse
local operation, calling = nil, false
local refreshRun
local pendingPurchase
local purchaseOrders = {}
local receiptWait = 15
local lateReceiptWindow = 120

local function pruneOrders()
    local now = GetTime()
    for i = #purchaseOrders, 1, -1 do
        local expires = purchaseOrders[i].expires
        if expires and now >= expires then table.remove(purchaseOrders, i) end
    end
end

local function rememberPurchase(order)
    pruneOrders()
    order.houseFee = G.db.feeDetected ~= false and G.db.fee or nil
    order.sent = GetTime()
    G.reconcileBags()
    local stock = G.stock(order.id)
    order.delivery = { expected = stock.bags + stock.transit }
    for _, earlier in ipairs(purchaseOrders) do
        if order.auctionID and earlier.auctionID == order.auctionID then return earlier end
        if order.commodity and earlier.commodity and order.sent - earlier.sent >= lateReceiptWindow then
            -- A later itemized receipt can still settle this order without blocking new anonymous receipts.
            earlier.needsItemReceipt = true
        end
        if not earlier.creditedBy and earlier.id == order.id then
            order.delivery = earlier.delivery
        end
    end
    purchaseOrders[#purchaseOrders + 1] = order
    return order
end

-- Blackwater auctioneers in Gadgetzan, Everlook and Booty Bay.
local blackwaterNPCs = {[8661]=true, [9857]=true, [9858]=true, [15677]=true, [15681]=true}
local auctionTownFees = {
    [35]=1500, [976]=1500, [2255]=1500,
    [1519]=500, [1537]=500, [1657]=500, [1637]=500, [1497]=500, [1638]=500,
}

function G.detectAuctionFee()
    local guid = UnitGUID("npc")
    local npc = guid and guid:match("^Creature%-%d+%-%d+%-%d+%-%d+%-(%d+)%-")
    if npc and blackwaterNPCs[tonumber(npc)] then return 1500, true end
    local subzone, minimap, zone = GetSubZoneText(), GetMinimapZoneText(), GetRealZoneText()
    local zoneFee
    for areaID, fee in pairs(auctionTownFees) do
        local town = C_Map.GetAreaInfo(areaID)
        if town and town ~= "" then
            if town == subzone or town == minimap then return fee, true end
            if town == zone then zoneFee = fee end
        end
    end
    if zoneFee then return zoneFee, true end
    local faction = UnitExists("npc") and UnitFactionGroup("npc")
    if faction == "Horde" or faction == "Alliance" then return 500, true end
    if faction == "Neutral" then return 1500, true end
    return 500, false
end

function G.captureOwnedAuctions()
    if not G.ahOpen or not AH.GetOwnedAuctions then return end
    if AH.HasFullOwnedAuctionResults and not AH.HasFullOwnedAuctionResults() then return end
    local rows = AH.GetOwnedAuctions()
    if not rows then return end
    local owned = {}
    for _, row in ipairs(rows) do
        if row.status == Enum.AuctionStatus.Active and row.itemKey then
            local id = row.itemKey.itemID
            owned[id] = (owned[id] or 0) + row.quantity
        end
    end
    G.ownedAuctions = owned
    G.db.ownedAuctions = owned
    G.db.auctionsAt = time()
end

local function status(message)
    G.status = message
    if G.refresh then G.refresh() end
end

function G.stopQuote(message)
    if operation or refreshRun then G.status = nil end
    refreshRun = nil
    local hadQuote = operation and operation.commodity and
        (operation.phase == "quoting" or operation.phase == "confirm")
    operation = nil
    if hadQuote and G.ahOpen then AH.CancelCommoditiesPurchase() end
    if message then status(message) end
end

local function observeBuyout(auctionID, amount)
    local buy = AuctionHouseFrame and AuctionHouseFrame.ItemBuyFrame
    local row = buy and buy.ItemList and buy.ItemList:GetSelectedEntry()
    if not row or row.auctionID ~= auctionID then
        local info = AH.GetAuctionInfoByID(auctionID)
        if not info or not info.itemKey or info.buyoutAmount ~= amount then return end
        -- AuctionInfo identifies the item, but the search row carries the whole lot's quantity.
        row = nil
        for i = 1, AH.GetNumItemSearchResults(info.itemKey) do
            local entry = AH.GetItemSearchResultInfo(info.itemKey, i)
            if entry and entry.auctionID == auctionID then row = entry; break end
        end
    end
    if row and row.itemKey and row.buyoutAmount == amount and amount > 0 and row.quantity and row.quantity > 0 then
        rememberPurchase({id=row.itemKey.itemID, units=row.quantity, auctionID=auctionID})
    end
end

function G.watchAuctionPurchases()
    if not AH or not hooksecurefunc then return end
    for _, name in ipairs({"StartCommoditiesPurchase", "CancelCommoditiesPurchase", "ConfirmCommoditiesPurchase"}) do
        if AH[name] then
            hooksecurefunc(AH, name, function(id, units)
                if calling then return end
                if name == "ConfirmCommoditiesPurchase" and G.ahOpen and id and units and units > 0 then
                    rememberPurchase({id=id, units=units, commodity=true})
                end
                if operation and operation.commodity
                    and (operation.phase == "quoting" or operation.phase == "confirm") then
                    operation = nil
                    status("Another auction window changed the quote. Search again.")
                end
            end)
        end
    end
    if AH.PlaceBid then
        hooksecurefunc(AH, "PlaceBid", function(auctionID, amount)
            if G.ahOpen and not calling then observeBuyout(auctionID, amount) end
        end)
    end
end

local receiveSearch
local function browseInAuctionWindow(op)
    local frame = AuctionHouseFrame
    if not G.ahOpen or not frame or not frame:IsShown() then
        return G.stopQuote("Open the auction house to browse listings.")
    end
    local name = C_Item.GetItemNameByID(op.id)
    if not name or name == "" then
        if not op.requestedName then
            op.requestedName = true
            C_Item.RequestLoadItemDataByID(op.id)
        end
        return
    end
    local categories = frame:GetCategoriesList()
    if categories:GetSelectedCategory() then categories:SetSelectedCategory(nil) end
    -- Buy's OnShow clears the box. Fill it afterwards and run the native Search button's handler.
    frame:SetDisplayMode(AuctionHouseFrameDisplayMode.Buy)
    frame:SetSearchText(name)
    op.phase, op.name, op.deadline = "search", name, GetTime() + 30
    status("Finding listings for " .. name .. "…")
    frame.SearchBar:StartSearch()
end

local function openMatchingListings(op)
    local frame = AuctionHouseFrame
    if not G.ahOpen or not frame or not frame:IsShown()
        or frame:GetDisplayMode() ~= AuctionHouseFrameDisplayMode.Buy
        or frame.SearchBar.SearchBox:GetSearchString() ~= op.name then
        return G.stopQuote()
    end
    if not op.resultsReady or not AH.IsThrottledMessageSystemReady() then return end
    local results = AH.GetBrowseResults()
    for _, result in ipairs(results) do
        if result.itemKey.itemID == op.id then
            -- SelectBrowseResult requires loaded key info and uses the row's live price and variant.
            op.fullBrowseMiss = false
            local info = AH.GetItemKeyInfo(result.itemKey)
            if not info then return end
            op.phase = "opening"
            frame:SelectBrowseResult(result)
            if operation ~= op then return end
            if op.getQuantity and info.isCommodity then
                op.phase, op.deadline = "quantity", GetTime() + 30
                op.initialQuantity = frame.CommoditiesBuyFrame.BuyDisplay:GetQuantitySelected()
                return status("Loading " .. op.name .. " prices for the batch quantity…")
            end
            operation = nil
            return status("Opened listings for " .. op.name .. ".")
        end
    end
    op.resultsReady = false
    -- Browse events have no request ID. A newer click's response may still be on its way.
    local previousMiss = op.fullBrowseMiss
    op.fullBrowseMiss = AH.HasFullBrowseResults()
    if op.fullBrowseMiss and not previousMiss then
        status("No matching listings in the current results for " .. op.name .. ".")
    elseif not op.fullBrowseMiss and op.previousCount ~= #results then
        op.previousCount = #results
        AH.RequestMoreBrowseResults()
    end
end

local function fillReagentQuantity(op)
    local frame = AuctionHouseFrame
    local buy = frame and frame.CommoditiesBuyFrame
    if not G.ahOpen or not buy or not frame:IsShown() or frame:GetDisplayMode() ~= AuctionHouseFrameDisplayMode.CommoditiesBuy
        or buy:GetItemID() ~= op.id or frame.BuyDialog:IsShown() then return G.stopQuote("Batch quantity entry cancelled.") end
    local display = buy.BuyDisplay
    if not display.resultsLoaded or not AH.HasSearchResults(AH.MakeItemKey(op.id)) then return end
    local current = display:GetQuantitySelected()
    -- Blizzard can restore its default of one when the first listings arrive.
    if current ~= op.initialQuantity and not (op.initialQuantity == 0 and current == 1) then
        return G.stopQuote("Using your auction quantity for " .. op.name .. ".")
    end
    pruneOrders()
    for _, order in ipairs(purchaseOrders) do
        if order.id == op.id and not order.creditedBy and op.browseAt < order.sent + receiptWait then
            if GetTime() - order.sent >= receiptWait then
                return G.stopQuote("Still waiting for the " .. op.name .. " purchase receipt. Check your mail before buying more.")
            end
            if not op.waitingForReceipt then
                op.waitingForReceipt = true
                status("Waiting for the " .. op.name .. " purchase receipt before filling the quantity.")
            end
            return
        end
    end
    local missing = op.getQuantity(op.id)
    if missing == nil then return G.stopQuote("The selected batch changed.") end
    local quantity = AuctionHouseUtil.AggregateSearchResultsByQuantity(op.id, missing)
    if quantity < missing and not AH.HasFullCommoditySearchResults(op.id) then
        local count = AH.GetNumCommoditySearchResults(op.id)
        if count ~= op.quantityPageCount and AH.IsThrottledMessageSystemReady() then
            op.quantityPageCount = count
            AH.RequestMoreCommoditySearchResults(op.id)
        end
        return
    end
    operation = nil
    -- The native event updates the input, the highlighted price tiers, and their combined price.
    frame:TriggerEvent(AuctionHouseFrameMixin.Event.CommoditiesQuantitySelectionChanged, quantity)
    if quantity < missing then return status(op.name .. " • Batch needs " .. missing .. ". Only " .. quantity .. " available.") end
    status("Batch quantity set to " .. quantity .. " for " .. op.name .. ".")
end

local function advanceSearch(op)
    local now = GetTime()
    if now >= op.deadline then
        if op.phase == "quantity" then return G.stopQuote("Could not load the batch quantity. Enter it in the auction window.") end
        if op.browse then
            if op.fullBrowseMiss then return G.stopQuote("No listings found for " .. op.name .. " with the current auction filters.") end
            return G.stopQuote("Auction search timed out. Click the item to retry.")
        end
        local reason = op.phase == "waiting" and "Auction house stayed busy" or "No search results arrived"
        local retry = refreshRun and "Click Refresh to retry." or (op.wanted > 0 and "Click Quote to retry." or "Try the price lookup again.")
        return G.stopQuote(reason .. " for " .. G.itemName(op.id) .. ". " .. retry)
    end
    if op.phase == "quantity" then return fillReagentQuantity(op) end
    if op.browse and op.phase == "search" then return openMatchingListings(op) end
    if op.phase ~= "waiting" or not AH.IsThrottledMessageSystemReady() then return end
    if op.browse then return browseInAuctionWindow(op) end
    op.phase, op.started, op.deadline = "search", now, now + 30
    op.key = AH.MakeItemKey(op.id)
    if op.more then
        status("Loading more listings for " .. G.itemName(op.id) .. "…")
        local complete
        if op.more == "item" then complete = AH.RequestMoreItemSearchResults(op.key)
        else complete = AH.RequestMoreCommoditySearchResults(op.id) end
        if complete and operation == op and op.phase == "search" then
            receiveSearch(op.more == "commodity", op.more == "item" and op.key or op.id)
        end
        return
    end
    local progress = refreshRun and ("Refreshing " .. refreshRun.index .. "/" .. #refreshRun.ids .. " • ") or "Searching "
    status(progress .. G.itemName(op.id) .. "…")
    AH.SendSearchQuery(op.key, {{sortOrder = Enum.AuctionHouseSortOrder.Price, reverseSort = false}}, false)
end

-- The ready event can arrive between timer ticks. Only the current waiting request can send.
local function pollSearch(op)
    if operation ~= op or (not op.browse and op.phase ~= "waiting" and op.phase ~= "search") then return end
    advanceSearch(op)
    if operation == op and (op.browse or op.phase == "waiting" or op.phase == "search") then
        local delay = (op.phase == "waiting" or op.browse) and 0.5 or math.max(0, op.deadline - GetTime())
        C_Timer.After(delay, function() pollSearch(op) end)
    end
end

local function queueSearch(op)
    op.phase = "waiting"
    op.deadline = GetTime() + (refreshRun and 30 or 90)
    operation = op
    pollSearch(op)
    if operation == op and op.phase == "waiting" then
        status("Queued " .. G.itemName(op.id) .. ". Waiting for " .. (op.requestedName and "item information." or "the auction house."))
    end
end

function G.browseItem(id, getQuantity)
    if not id or not G.ahOpen then return end
    G.stopQuote()
    queueSearch({id=id, wanted=0, browse=true, getQuantity=getQuantity, browseAt=GetTime()})
end

function G.searchItem(id, missing)
    if not G.ahOpen then return status("Open the auction house to search.") end
    missing = missing or 0
    if operation and not operation.browse and not refreshRun and operation.id == id and operation.wanted == missing
        and (operation.phase == "waiting" or operation.phase == "search") then return end
    G.stopQuote()
    queueSearch({id=id, wanted=missing})
end

function G.refreshingPrices() return refreshRun ~= nil end

function G.refreshObservations(recipeID)
    if refreshRun then return G.stopQuote("Price refresh stopped.") end
    G.stopQuote()
    G.db.capital = GetMoney()
    G.captureProfession()
    G.reconcileBags()
    G.captureBank()
    G.captureOwnedAuctions()
    if MerchantFrame and MerchantFrame:IsShown() then G.observeVendor() end
    G.captureDesktopInventory()
    local recipe = G.db.recipes[recipeID]
    if not G.ahOpen then return status("Character refreshed. Open the auction house to refresh recipe prices.") end
    if not recipe then return status("Character refreshed. Open your profession to record learned recipes.") end
    local ids, seen = {recipe.output}, {[recipe.output]=true}
    for _, mat in ipairs(recipe.reagents) do
        if not seen[mat.id] then
            ids[#ids+1], seen[mat.id] = mat.id, true
        end
    end
    refreshRun = { ids=ids, index=1 }
    queueSearch({id=ids[1], wanted=0})
end

local function commodityLevels(id)
    local levels = {}
    local count = AH.GetNumCommoditySearchResults(id)
    for i = 1, count do
        local row = AH.GetCommoditySearchResultInfo(id, i)
        if row and row.unitPrice > 0 then
            local available = row.quantity - (row.numOwnerItems or 0)
            if available > 0 then
                levels[#levels + 1] = { unit = row.unitPrice, quantity = available }
            end
        end
    end
    return levels, AH.HasFullCommoditySearchResults(id), count
end

local function itemLevels(key)
    local levels = {}
    local count = AH.GetNumItemSearchResults(key)
    for i = 1, count do
        local row = AH.GetItemSearchResultInfo(key, i)
        if row and row.buyoutAmount and row.buyoutAmount > 0 and row.quantity > 0
            and not row.containsOwnerItem and not row.containsAccountItem then
            levels[#levels + 1] = { auctionID = row.auctionID, total = row.buyoutAmount,
                quantity = row.quantity, unit = math.ceil(row.buyoutAmount / row.quantity) }
        end
    end
    return levels, AH.HasFullItemSearchResults(key), count
end

local function cheapestLot(levels, wanted)
    local _, firstAuction = G.purchaseCost(levels, wanted)
    for _, level in ipairs(levels) do
        if level.auctionID == firstAuction then return level end
    end
    return levels[1]
end

receiveSearch = function(commodity, arg)
    local op = operation
    local id = commodity and arg or arg.itemID
    if not op or op.browse or op.phase ~= "search" or op.id ~= id then return end
    if not commodity and (arg.itemLevel ~= op.key.itemLevel or arg.itemSuffix ~= op.key.itemSuffix
        or arg.battlePetSpeciesID ~= op.key.battlePetSpeciesID) then return end
    if op.more and commodity ~= (op.more == "commodity") then return end
    local levels, full, count
    if commodity then levels, full, count = commodityLevels(id) else levels, full, count = itemLevels(op.key) end
    if not full and (refreshRun or op.wanted > 0) then
        local available = 0
        for _, level in ipairs(levels) do available = available + level.quantity end
        -- Later indivisible lots can lower the total even after the first page covers the shortage.
        if refreshRun or not commodity or available < op.wanted then
            if count ~= op.previousCount then
                queueSearch({id=id, wanted=op.wanted, more=commodity and "commodity" or "item", previousCount=count})
            end
            return
        end
    end
    G.setBook(id, levels, full)
    if refreshRun then
        operation = nil
        refreshRun.index = refreshRun.index + 1
        if refreshRun.index > #refreshRun.ids then
            refreshRun = nil
            return status("Refreshed the product and reagent prices.")
        end
        return queueSearch({id=refreshRun.ids[refreshRun.index], wanted=0})
    end
    op.commodity = commodity
    if #levels == 0 or op.wanted == 0 then
        operation = nil
        return status(#levels > 0 and "Listing prices refreshed." or "No buyable listings returned.")
    end
    if G.db.autoBatch and G.currentMissing then
        local current = G.currentMissing(id)
        if current and current > 0 then op.wanted = math.min(op.wanted, current) end
    end
    if commodity then
        local remaining, total = op.wanted, 0
        for _, level in ipairs(levels) do
            local n = math.min(level.quantity, remaining)
            total, remaining = total + n * level.unit, remaining - n
        end
        if remaining > 0 then
            operation = nil
            return status("Available results do not cover the required quantity.")
        end
        op.units, op.total, op.phase = op.wanted, total, "start"
    else
        -- Present one exact whole auction, including excess units, per confirmation.
        local chosen = cheapestLot(levels, op.wanted)
        op.auctionID, op.units, op.total = chosen.auctionID, chosen.quantity, chosen.total
        op.phase = "confirm"
    end
    status("Current offer for " .. G.itemName(id) .. ".")
end

function G.quoteAction()
    local op = operation
    if not op then
        if pendingPurchase then return nil, pendingPurchase end
        return nil
    end
    if op.phase ~= "start" and op.phase ~= "confirm" then return nil, op end
    if pendingPurchase then
        return nil, op, "Waiting for the " .. G.itemName(pendingPurchase.id) .. " purchase receipt before buying again."
    end
    if GetTime() - op.started > 45 or (op.phase == "confirm" and op.commodity
        and (AH.GetQuoteDurationRemaining() or 0) <= 0) then
        return nil, op, "Quote expired. Click Quote for a fresh price."
    end
    local payable, reason = G.acceptQuote(op.total, op.units, GetMoney())
    if not payable then return nil, op, reason end
    return op.phase == "start" and "Request firm quote" or "Confirm purchase", op
end

local function updateAfterPurchase(order, message)
    -- A quote for this same shortage may have been prepared while the receipt was in flight.
    if operation and operation.id == order.id and operation.wanted > 0 then G.stopQuote() end
    if not operation and not pendingPurchase then status(message)
    elseif G.refresh then G.refresh() end
end

local function submitPurchase(op)
    local order = rememberPurchase(op)
    order.phase = "submitted"
    pendingPurchase, operation = order, nil
    C_Timer.After(receiptWait, function()
        if pendingPurchase ~= order then return end
        pendingPurchase = nil
        updateAfterPurchase(op, "No receipt for " .. G.itemName(op.id) .. ". Check your mail before buying it again.")
    end)
    calling = true
    if op.commodity then
        AH.ConfirmCommoditiesPurchase(op.id, op.units)
    else AH.PlaceBid(op.auctionID, op.total) end
    calling = false
    if pendingPurchase == order then
        status("Submitted " .. op.units .. " × " .. G.itemName(op.id) .. ". You can search for the next reagent.")
    end
end

-- Called only by the confirmation button OnClick handler.
function G.clickQuote()
    local action, op = G.quoteAction()
    if not G.ahOpen or not action then
        if G.refresh then G.refresh() end
        return
    end
    if G.currentMissing then
        local missing = G.currentMissing(op.id)
        if not missing or missing < op.wanted then
            return G.stopQuote("The required quantity changed. Click Quote for the new quantity.")
        end
    end
    if op.phase == "start" then
        op.phase, calling = "quoting", true
        AH.StartCommoditiesPurchase(op.id, op.units)
        calling = false
        return status("Waiting for the auction house quote.")
    end
    if not op.commodity then
        local levels, full = itemLevels(op.key)
        G.setBook(op.id, levels, full)
        local chosen = full and cheapestLot(levels, op.wanted)
        if not chosen or chosen.auctionID ~= op.auctionID or chosen.total ~= op.total or chosen.quantity ~= op.units then
            return G.stopQuote("The cheapest available lot changed. Click Quote to review it.")
        end
    end
    submitPurchase(op)
end

local function takeReceipt(event, first, second)
    local failed = event == "COMMODITY_PURCHASE_FAILED"
    local anonymous = event == "COMMODITY_PURCHASE_SUCCEEDED" or failed
    if not anonymous and event ~= "COMMODITY_PURCHASED" and event ~= "AUCTION_HOUSE_PURCHASE_COMPLETED" then return end
    pruneOrders()
    local index, ambiguous
    for i, order in ipairs(purchaseOrders) do
        if (anonymous and order.commodity and not order.needsItemReceipt)
            or (event == "COMMODITY_PURCHASED" and order.commodity and first == order.id and second == order.units)
            or (event == "AUCTION_HOUSE_PURCHASE_COMPLETED" and not order.commodity and first == order.auctionID) then
            if order.creditedBy then
                -- Both forms of commodity success can arrive, even after the next purchase was submitted.
                if not failed and event ~= order.creditedBy then table.remove(purchaseOrders, i); return end
            elseif not index then index = i
            elseif anonymous then ambiguous = true end
        end
    end
    if not index or ambiguous then return end
    local order = purchaseOrders[index]
    if order.commodity and not failed then
        order.creditedBy, order.expires = event, GetTime() + receiptWait
    else table.remove(purchaseOrders, index) end
    if pendingPurchase == order then pendingPurchase = nil end
    return order
end

function G.auctionEvent(event, first, second)
    local op = operation
    local order = takeReceipt(event, first, second)
    if order then
        if event == "COMMODITY_PURCHASE_FAILED" then
            return updateAfterPurchase(order, "The auction house declined the " .. G.itemName(order.id) .. " purchase.")
        end
        G.receivedPurchase(order.id, order.units, order.delivery.expected)
        order.delivery.expected = order.delivery.expected + order.units
        if G.db.fee == order.houseFee or (G.db.feeDetected == false and not order.houseFee) then G.books[order.id] = nil end
        local saved = G.db.marketBooks and G.db.marketBooks[order.id]
        if saved and saved.fee == order.houseFee then saved.purchased = true end
        return updateAfterPurchase(order, "Purchased " .. order.units .. " × " .. G.itemName(order.id) .. ".")
    elseif event == "AUCTION_HOUSE_SHOW_ERROR" and not op and pendingPurchase then
        local unconfirmed = pendingPurchase
        pendingPurchase = nil
        return updateAfterPurchase(unconfirmed, "Auction house error. Check your mail before buying " .. G.itemName(unconfirmed.id) .. " again.")
    end
    if event == "AUCTION_HOUSE_CLOSED" then
        if op then
            operation, refreshRun, G.status = nil, nil, nil
        end
        return
    elseif event == "AUCTION_HOUSE_THROTTLED_SYSTEM_READY" then
        if op and (op.phase == "waiting" or op.browse) then advanceSearch(op) end
        return
    elseif event == "AUCTION_HOUSE_BROWSE_RESULTS_UPDATED" or event == "AUCTION_HOUSE_BROWSE_RESULTS_ADDED" then
        if op and op.browse and op.phase == "search" then
            op.resultsReady = true
            advanceSearch(op)
        end
        return
    elseif event == "AUCTION_HOUSE_BROWSE_FAILURE" then
        if op and op.browse and op.phase == "search" then
            return G.stopQuote("Auction search failed for " .. op.name .. ". Click the item to retry.")
        end
        return
    elseif event == "COMMODITY_SEARCH_RESULTS_UPDATED" or event == "COMMODITY_SEARCH_RESULTS_ADDED" then return receiveSearch(true, first)
    elseif event == "ITEM_SEARCH_RESULTS_UPDATED" or event == "ITEM_SEARCH_RESULTS_ADDED" then return receiveSearch(false, first) end
    if not op or op.phase == "waiting" then return end
    if refreshRun and event == "AUCTION_HOUSE_SHOW_ERROR" then return G.stopQuote("Price refresh interrupted by the auction house. Click Refresh to retry.") end
    if event == "COMMODITY_PRICE_UPDATED" and op.commodity
        and (op.phase == "quoting" or op.phase == "confirm") then
        if not first or not second or second <= 0 then return G.stopQuote("Invalid firm quote. Click Quote again.") end
        local previousTotal = op.total
        local rose = op.phase == "confirm" and second > previousTotal
        op.total = second
        if rose then
            op.phase = "review"
            AH.CancelCommoditiesPurchase()
            return status("Firm price rose from " .. G.shortMoney(previousTotal) .. " to " .. G.shortMoney(second) .. ". Click Quote again.")
        end
        op.phase = "confirm"
        status("Firm quote ready. Review the full amount.")
    elseif (event == "COMMODITY_PRICE_UNAVAILABLE" and op.commodity and (op.phase == "quoting" or op.phase == "confirm"))
        or event == "AUCTION_HOUSE_SHOW_ERROR" then
        operation = nil
        status("The auction house rejected the request. Review the native message before retrying.")
    end
end
