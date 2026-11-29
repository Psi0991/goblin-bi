local name, G = ...
local dispatcher = CreateFrame("Frame")
local refreshQueued = false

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
    "NEW_RECIPE_LEARNED", "SKILL_LINES_CHANGED", "BAG_UPDATE_DELAYED", "PLAYER_MONEY",
    "BANKFRAME_OPENED", "BANKFRAME_CLOSED", "PLAYERBANKSLOTS_CHANGED", "MERCHANT_SHOW",
    "MERCHANT_UPDATE", "AUCTION_HOUSE_SHOW", "AUCTION_HOUSE_CLOSED",
    "COMMODITY_SEARCH_RESULTS_UPDATED", "ITEM_SEARCH_RESULTS_UPDATED",
    "COMMODITY_PRICE_UPDATED", "COMMODITY_PRICE_UNAVAILABLE", "COMMODITY_PURCHASE_FAILED",
    "COMMODITY_PURCHASED", "AUCTION_HOUSE_PURCHASE_COMPLETED", "AUCTION_HOUSE_SHOW_ERROR",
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
            includeAlts=false, fee=500, unitCap=0, slippage=0}) do
            if type(G.db[key]) ~= type(value) then G.db[key] = value end
        end
        G.watchExternalQuotes()
        SLASH_GOBLINBI1 = "/goblinbi"
        SlashCmdList.GOBLINBI = function(args)
            if strtrim(args or "") == "export" then G.showExport() else G.toggle() end
        end
        return
    end
    if not G.db then return end
    if event == "TRADE_SKILL_SHOW" then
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
        G.ahOpen = true
        G.ownedAuctions = nil
        G.books = {}
        G.status = "Check the house fee. Set the maximum copper per unit before requesting a purchase."
        G.show(AuctionHouseFrame)
    elseif event == "OWNED_AUCTIONS_UPDATED" then G.captureOwnedAuctions()
    elseif event == "AUCTION_HOUSE_CLOSED" then
        G.ahOpen = false
        G.auctionEvent(event)
        if not G.profOpen then G.hide() end
    else G.auctionEvent(event, first, second) end
    scheduleRefresh()
end)
