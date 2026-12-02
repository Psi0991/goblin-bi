local name, G = ...
local dispatcher = CreateFrame("Frame")
local refreshQueued = false
local snapshotQueued = false
function G.syncToDesktop()
    G.captureCharacterLevel()
    G.db.capital = GetMoney()
    G.captureDesktopInventory()
    ReloadUI()
end

local function scheduleSnapshot()
    if snapshotQueued then return end
    snapshotQueued = true
    C_Timer.After(1, function()
        snapshotQueued = false
        G.captureDesktopInventory()
    end)
end

local function scheduleRefresh()
    if refreshQueued then return end
    refreshQueued = true
    C_Timer.After(0, function()
        refreshQueued = false
        G.refresh()
    end)
end

local events = {
    "ADDON_LOADED", "TRADE_SKILL_SHOW", "TRADE_SKILL_LIST_UPDATE", "TRADE_SKILL_CLOSE",
    "PLAYER_LOGIN", "PLAYER_ENTERING_WORLD", "PLAYER_LOGOUT", "PLAYER_LEVEL_UP", "NEW_RECIPE_LEARNED", "SKILL_LINES_CHANGED", "BAG_UPDATE_DELAYED", "PLAYER_MONEY",
    "BANKFRAME_OPENED", "BANKFRAME_CLOSED", "PLAYERBANKSLOTS_CHANGED", "MERCHANT_SHOW",
    "MERCHANT_UPDATE", "AUCTION_HOUSE_SHOW", "AUCTION_HOUSE_CLOSED", "AUCTION_HOUSE_THROTTLED_SYSTEM_READY",
    "AUCTION_HOUSE_BROWSE_RESULTS_UPDATED", "AUCTION_HOUSE_BROWSE_RESULTS_ADDED", "AUCTION_HOUSE_BROWSE_FAILURE",
    "COMMODITY_SEARCH_RESULTS_UPDATED", "ITEM_SEARCH_RESULTS_UPDATED", "COMMODITY_SEARCH_RESULTS_ADDED", "ITEM_SEARCH_RESULTS_ADDED",
    "COMMODITY_PRICE_UPDATED", "COMMODITY_PRICE_UNAVAILABLE", "COMMODITY_PURCHASE_FAILED",
    "COMMODITY_PURCHASED", "COMMODITY_PURCHASE_SUCCEEDED", "AUCTION_HOUSE_PURCHASE_COMPLETED", "AUCTION_HOUSE_SHOW_ERROR",
    "GET_ITEM_INFO_RECEIVED", "OWNED_AUCTIONS_UPDATED",
}

for _, event in ipairs(events) do
    if not C_EventUtils or not C_EventUtils.IsEventValid or C_EventUtils.IsEventValid(event) then
        dispatcher:RegisterEvent(event)
    end
end

dispatcher:SetScript("OnEvent", function(_, event, first, second)
    if event == "ADDON_LOADED" then
        if first ~= name then return end
        GoblinBICharacter = GoblinBICharacter or {}
        G.db = GoblinBICharacter
        for key, value in pairs({recipes={}, vendors={}, bank={}, includeBank=false,
            includeAlts=false, fee=500, autoBatch=true, maxBatch=100}) do
            if type(G.db[key]) ~= type(value) then G.db[key] = value end
        end
        G.db.maxBatch = math.max(1, math.min(500, math.floor(G.db.maxBatch)))
        G.restoreBooks()
        G.watchAuctionPurchases()
        SLASH_GOBLINBI1 = "/goblinbi"
        SlashCmdList.GOBLINBI = function(args)
            local action = strtrim(args or "")
            if action == "export" then G.showExport()
            elseif action == "sync" then G.syncToDesktop()
            else G.toggle() end
        end
        return
    end
    if not G.db then return end
    if event == "PLAYER_LOGOUT" then
        G.captureDesktopInventory()
        return
    elseif event == "PLAYER_LEVEL_UP" then
        G.captureCharacterLevel(first)
    elseif event == "PLAYER_LOGIN" or event == "PLAYER_ENTERING_WORLD" or event == "PLAYER_MONEY" then
        if event ~= "PLAYER_MONEY" then G.captureCharacterLevel() end
        -- Capture the wallet while the character is active. During logout GetMoney() can return zero.
        G.db.capital = GetMoney()
    elseif event == "TRADE_SKILL_SHOW" then
        G.profOpen = true
        G.captureProfession()
        G.show(ProfessionsFrame)
    elseif event == "TRADE_SKILL_LIST_UPDATE" or event == "NEW_RECIPE_LEARNED" or event == "SKILL_LINES_CHANGED" then
        G.captureProfession()
    elseif event == "TRADE_SKILL_CLOSE" then
        G.profOpen = false
        if not G.ahOpen then G.hide() end
    elseif event == "BANKFRAME_OPENED" then
        G.bankOpen = true
        G.captureBank()
    elseif event == "BANKFRAME_CLOSED" then G.bankOpen = false
    elseif event == "BAG_UPDATE_DELAYED" or event == "PLAYERBANKSLOTS_CHANGED" then
        G.reconcileBags()
        G.captureBank()
    elseif event == "MERCHANT_SHOW" or event == "MERCHANT_UPDATE" then G.observeVendor()
    elseif event == "AUCTION_HOUSE_SHOW" then
        if G.ahOpen then return end
        G.ahOpen = true
        G.db.fee, G.db.feeDetected = G.detectAuctionFee()
        G.ownedAuctions = nil
        G.restoreBooks()
        local selected = G.show(AuctionHouseFrame)
        G.refreshObservations(selected)
    elseif event == "OWNED_AUCTIONS_UPDATED" then G.captureOwnedAuctions()
    elseif event == "AUCTION_HOUSE_THROTTLED_SYSTEM_READY" then return G.auctionEvent(event)
    elseif event == "AUCTION_HOUSE_CLOSED" then
        G.ahOpen = false
        G.auctionEvent(event)
        if not G.profOpen then G.hide() end
    else G.auctionEvent(event, first, second) end
    if event == "PLAYER_ENTERING_WORLD" or event == "BAG_UPDATE_DELAYED" or event == "OWNED_AUCTIONS_UPDATED"
        or event == "TRADE_SKILL_SHOW" or event == "TRADE_SKILL_LIST_UPDATE" or event == "BANKFRAME_OPENED"
        or event == "PLAYERBANKSLOTS_CHANGED" then scheduleSnapshot() end
    scheduleRefresh()
end)
