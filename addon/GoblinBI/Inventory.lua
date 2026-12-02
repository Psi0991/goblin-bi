local _, G = ...
local transit = {}

local function bagCount(id)
    return C_Item.GetItemCount(id, false, false, false, false) or 0
end

-- Keep confirmed purchases out of bag counts until the player collects the mail.
function G.receivedPurchase(id, quantity, expectedHoldings)
    G.reconcileBags()
    local existing = transit[id]
    local now = bagCount(id)
    local inMail = existing and existing.count or 0
    if expectedHoldings then
        -- The player may collect the delivery before a delayed receipt reaches us.
        quantity = math.max(0, quantity - math.max(0, now + inMail - expectedHoldings))
    end
    if quantity > 0 then transit[id] = { count = inMail + quantity, last = now } end
end

function G.reconcileBags()
    for id, state in pairs(transit) do
        local now = bagCount(id)
        state.count = math.max(0, state.count - math.max(0, now - state.last))
        state.last = now
        if state.count == 0 then transit[id] = nil end
    end
end

function G.stock(id)
    if G.drawStock and G.drawStock[id] then return G.drawStock[id] end
    local bags = bagCount(id)
    local entry = G.db.bank[id]
    local bank = entry and entry.count or 0
    if G.bankOpen then
        bank = math.max(0, C_Item.GetItemCount(id, true, false, true, false) - bags)
        G.db.bank[id] = { count = bank, at = time() }
    end
    local altBags, altBank, auctions = 0, 0, nil
    local api = Syndicator and Syndicator.API
    if api and api.IsReady() then
        local data = api.GetInventoryInfoByItemID(id, true, true)
        local current = api.GetCurrentCharacter()
        for _, row in ipairs(data and data.characters or {}) do
            local key = row.character .. ((row.realmNormalized or "") ~= "" and "-" .. row.realmNormalized or "")
            if key == current then auctions = row.auctions
            elseif current then
                altBags = altBags + (row.bags or 0)
                altBank = altBank + (row.bank or 0)
            end
        end
    end
    if G.ahOpen and G.ownedAuctions then auctions = G.ownedAuctions[id] or 0
    elseif auctions == nil and G.db.ownedAuctions then auctions = G.db.ownedAuctions[id] or 0 end
    local alts = altBags + (G.db.includeBank and altBank or 0)
    local owned = bags + (G.db.includeBank and bank or 0) + (G.db.includeAlts and alts or 0)
    local result = { bags = bags, bank = bank, alts = alts, altBags = altBags, altBank = altBank, owned = owned,
        bankAt = G.db.bank[id] and G.db.bank[id].at, auctions = auctions,
        transit = transit[id] and transit[id].count or 0 }
    if G.drawStock then G.drawStock[id] = result end
    return result
end

local function contents(tracked, bag)
    if not C_Container or not C_Container.GetContainerNumSlots or not C_Container.GetContainerItemID then return end
    for slot = 1, C_Container.GetContainerNumSlots(bag) or 0 do
        local id = C_Container.GetContainerItemID(bag, slot)
        if id then tracked[id] = true end
    end
end

local function trackedItems()
    local tracked = {}
    for _, r in pairs(G.db.recipes) do
        tracked[r.output] = true
        for _, mat in ipairs(r.reagents) do tracked[mat.id] = true end
    end
    for id in pairs(G.db.bank) do tracked[id] = true end
    for id in pairs(transit) do tracked[id] = true end
    for id in pairs(G.db.ownedAuctions or {}) do tracked[id] = true end
    for bag = 0, NUM_TOTAL_EQUIPPED_BAG_SLOTS or NUM_BAG_SLOTS or 4 do contents(tracked, bag) end
    return tracked
end

function G.captureBank()
    if not G.bankOpen then return end
    local tracked = trackedItems()
    contents(tracked, BANK_CONTAINER or -1)
    for key, bag in pairs(Enum and Enum.BagIndex or {}) do
        if key:match("^Bank[Bb]ag") or key:match("^CharacterBankTab") or key:lower() == "reagentbank" then
            contents(tracked, bag)
        end
    end
    for id in pairs(tracked) do G.stock(id) end
end

function G.captureCharacterLevel(level)
    level = level or (UnitLevel and UnitLevel("player"))
    if type(level) == "number" and level >= 1 then G.db.characterLevel = level end
end

function G.captureDesktopInventory()
    if not G.db then return end
    local inventory = {}
    local names = {}
    for id in pairs(trackedItems()) do
        local stock = G.stock(id)
        inventory[id] = { bags = stock.bags, bank = stock.bank, altBags = stock.altBags, altBank = stock.altBank,
            auctions = stock.auctions, transit = stock.transit > 0 and stock.transit or nil }
        names[id] = C_Item.GetItemNameByID and C_Item.GetItemNameByID(id)
    end
    G.db.inventory = inventory
    G.db.itemNames = names
    G.db.savedAt = time()
    G.db.syncVersion = 1
    G.db.faction = UnitFactionGroup and UnitFactionGroup("player")
    G.db.region = GetCurrentRegion and GetCurrentRegion()
end

-- All exported keys and quantities are native numeric IDs or counts; no player
-- or realm names, chat text, links, or addon-specific user identifiers go in JSON.
function G.planningJSON()
    G.captureCharacterLevel()
    local known, tracked, itemIDs, inventory = {}, {}, {}, {}
    for id, recipe in pairs(G.db.recipes) do
        known[#known+1] = id
        tracked[recipe.output] = true
        for _, mat in ipairs(recipe.reagents) do tracked[mat.id] = true end
    end
    for id in pairs(tracked) do itemIDs[#itemIDs+1] = id end
    table.sort(known)
    table.sort(itemIDs)
    local bankAt, hasUnknownBank = nil, false
    for _, id in ipairs(itemIDs) do
        local s = G.stock(id)
        if s.bankAt then bankAt = math.min(bankAt or s.bankAt, s.bankAt)
        else hasUnknownBank = true end
        inventory[#inventory+1] = string.format('"%d":{"bags":%d,"bank":%d,"alts":%d,"auctions":%d}',
            id, s.bags, s.bank, s.alts, s.auctions or 0)
    end
    local stamp = (bankAt and not hasUnknownBank) and ('"' .. date("!%Y-%m-%dT%H:%M:%SZ",bankAt) .. '"') or "null"
    return string.format('{"characterLevel":%s,"capital":%.0f,"feeBps":%d,"known":[%s],"useBank":%s,"useAlts":%s,"bankAsOf":%s,"inventory":{%s}}',
        tostring(G.db.characterLevel or "null"), GetMoney(), G.db.fee, table.concat(known, ","), tostring(G.db.includeBank),
        tostring(G.db.includeAlts), stamp, table.concat(inventory, ","))
end
