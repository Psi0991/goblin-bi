local _, G = ...
local AH = C_AuctionHouse
local operation, calling = nil, false

function G.captureOwnedAuctions()
    if not G.ahOpen or not AH.GetOwnedAuctions then return end
    local owned = {}
    for _, row in ipairs(AH.GetOwnedAuctions() or {}) do
        if row.status == Enum.AuctionStatus.Active and row.itemKey then
            local id = row.itemKey.itemID
            owned[id] = (owned[id] or 0) + row.quantity
        end
    end
    G.ownedAuctions = owned
end

local function status(message)
    G.status = message
    if G.refresh then G.refresh() end
end

function G.stopQuote(message)
    if operation and operation.phase == "submitted" then return end
    local hadQuote = operation and operation.commodity and
        (operation.phase == "quoting" or operation.phase == "confirm")
    operation = nil
    if hadQuote and G.ahOpen then AH.CancelCommoditiesPurchase() end
    if message then status(message) end
end

-- An outside request takes ownership of the client's one shared commodity quote.
function G.watchExternalQuotes()
    if not AH or not hooksecurefunc then return end
    for _, name in ipairs({"StartCommoditiesPurchase", "CancelCommoditiesPurchase", "ConfirmCommoditiesPurchase"}) do
        if AH[name] then
            hooksecurefunc(AH, name, function()
                if not calling and operation and operation.commodity and operation.phase ~= "submitted" then
                    operation = nil
                    status("Another auction window changed the quote. Search again.")
                end
            end)
        end
    end
end

function G.searchItem(id, missing)
    if not G.ahOpen then return status("Open the auction house to search.") end
    if operation and operation.phase == "submitted" then return status("Waiting for purchase confirmation.") end
    G.stopQuote()
    if not AH.IsThrottledMessageSystemReady() then return status("Auction house busy. Click Search again.") end
    local key = AH.MakeItemKey(id)
    local reference = G.price(id, true)
    operation = { id = id, key = key, wanted = missing or 0, reference = reference,
        phase = "search", started = GetTime() }
    AH.SendSearchQuery(key, {}, false)
    status("Searching current listings for " .. G.itemName(id) .. "…")
end

local function commodityLevels(id)
    local levels = {}
    for i = 1, AH.GetNumCommoditySearchResults(id) do
        local row = AH.GetCommoditySearchResultInfo(id, i)
        if row and row.unitPrice > 0 then
            local available = row.quantity - (row.numOwnerItems or 0)
            if available > 0 then
                levels[#levels + 1] = { unit = row.unitPrice, quantity = available }
            end
        end
    end
    return levels, AH.HasFullCommoditySearchResults(id)
end

local function itemLevels(key)
    local levels = {}
    for i = 1, AH.GetNumItemSearchResults(key) do
        local row = AH.GetItemSearchResultInfo(key, i)
        if row and row.buyoutAmount and row.buyoutAmount > 0 and row.quantity > 0
            and not row.containsOwnerItem and not row.containsAccountItem then
            levels[#levels + 1] = { auctionID = row.auctionID, total = row.buyoutAmount,
                quantity = row.quantity, unit = math.ceil(row.buyoutAmount / row.quantity) }
        end
    end
    return levels, AH.HasFullItemSearchResults(key)
end

local function canPay(op, total, units)
    return G.acceptQuote(total, units, G.db.unitCap, op.reference, G.db.slippage, GetMoney())
end

local function receiveSearch(commodity, arg)
    local op = operation
    local id = commodity and arg or arg.itemID
    if not op or op.phase ~= "search" or op.id ~= id then return end
    if not commodity and (arg.itemLevel ~= op.key.itemLevel or arg.itemSuffix ~= op.key.itemSuffix
        or arg.battlePetSpeciesID ~= op.key.battlePetSpeciesID) then return end
    local levels, full
    if commodity then levels, full = commodityLevels(id) else levels, full = itemLevels(op.key) end
    G.setBook(id, levels, full)
    op.commodity = commodity
    if #levels == 0 or op.wanted == 0 then
        operation = nil
        return status(#levels > 0 and "Listing prices refreshed." or "No buyable listings returned.")
    end
    op.reference = op.reference or levels[1].unit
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
        local chosen = levels[1]
        op.auctionID, op.units, op.total = chosen.auctionID, chosen.quantity, chosen.total
        op.phase = "confirm"
    end
    if not canPay(op, op.total, op.units) then
        operation = nil
        return status("Quote exceeds your unit limit, slippage limit or gold.")
    end
    status("Current offer for " .. G.itemName(id) .. ".")
end

function G.quoteAction()
    local op = operation
    if not op or not op.units then return nil end
    if op.phase == "start" then return "Request firm quote", op end
    if op.phase == "confirm" then return "Confirm purchase", op end
    return nil, op
end

-- Called only by the confirmation button OnClick handler.
function G.clickQuote()
    local op = operation
    if not op or not G.ahOpen or (op.phase ~= "start" and op.phase ~= "confirm") then return end
    if not canPay(op, op.total, op.units) or GetTime() - op.started > 45
        or (G.currentMissing and G.currentMissing(op.id) ~= op.wanted) then
        return G.stopQuote("Requirements, funds or quote age changed. Search again.")
    end
    if op.phase == "start" then
        op.phase, calling = "quoting", true
        AH.StartCommoditiesPurchase(op.id, op.units)
        calling = false
        return status("Waiting for the auction house quote.")
    end
    if op.commodity then
        if (AH.GetQuoteDurationRemaining() or 0) <= 0 then return G.stopQuote("Quote expired. Search again.") end
        op.phase, calling = "submitted", true
        AH.ConfirmCommoditiesPurchase(op.id, op.units)
        calling = false
    else
        local levels = itemLevels(op.key)
        local same = false
        for _, level in ipairs(levels) do
            if level.auctionID == op.auctionID and level.total == op.total and level.quantity == op.units then
                same = true
                break
            end
        end
        if not same then return G.stopQuote("Auction changed or disappeared. Search again.") end
        op.phase = "submitted"
        AH.PlaceBid(op.auctionID, op.total)
    end
    status("Submitted. Waiting for the server.")
end

function G.auctionEvent(event, first, second)
    local op = operation
    if event == "AUCTION_HOUSE_CLOSED" then
        if not op or op.phase ~= "submitted" then operation = nil end
        return
    elseif event == "COMMODITY_SEARCH_RESULTS_UPDATED" then return receiveSearch(true, first)
    elseif event == "ITEM_SEARCH_RESULTS_UPDATED" then return receiveSearch(false, first) end
    if not op then return end
    if event == "COMMODITY_PRICE_UPDATED" and op.commodity
        and (op.phase == "quoting" or op.phase == "confirm") then
        if not first or not second or not canPay(op, second, op.units)
            or first > G.db.unitCap or (op.phase == "confirm" and second > op.total) then
            return G.stopQuote("Price rose or exceeded your limit. Search again.")
        end
        op.phase, op.total = "confirm", second
        status("Firm quote ready. Review the full amount.")
    elseif (event == "COMMODITY_PURCHASED" and op.commodity and first == op.id and second == op.units)
        or (event == "AUCTION_HOUSE_PURCHASE_COMPLETED" and not op.commodity and first == op.auctionID) then
        if op.phase ~= "submitted" then return end
        G.receivedPurchase(op.id, op.units)
        G.books[op.id] = nil
        operation = nil
        status("Purchase confirmed. Collect the materials from your mailbox.")
    elseif event == "COMMODITY_PRICE_UNAVAILABLE" or event == "COMMODITY_PURCHASE_FAILED"
        or event == "AUCTION_HOUSE_SHOW_ERROR" then
        operation = nil
        status("The auction house rejected the request. Review the native message before retrying.")
    end
end
