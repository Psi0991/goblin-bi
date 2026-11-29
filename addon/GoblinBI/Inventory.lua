local _, G = ...
local transit = {}

local function bagCount(id)
    return C_Item.GetItemCount(id, false, false, false, false) or 0
end

-- Keep confirmed purchases out of bag counts until the player collects the mail.
function G.receivedPurchase(id, quantity)
    local existing = transit[id]
    local now = bagCount(id)
    transit[id] = { count = (existing and existing.count or 0) + quantity, last = now }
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
    local alts, auctions = 0, nil
    local api = Syndicator and Syndicator.API
    if api and api.IsReady() then
        local data = api.GetInventoryInfoByItemID(id, true, true)
        local current = api.GetCurrentCharacter()
        for _, row in ipairs(data and data.characters or {}) do
            local key = row.character .. ((row.realmNormalized or "") ~= "" and "-" .. row.realmNormalized or "")
            if key == current then auctions = row.auctions
            elseif current then alts = alts + row.bags + (G.db.includeBank and row.bank or 0) end
        end
    end
    if G.ahOpen and G.ownedAuctions then auctions = G.ownedAuctions[id] or 0 end
    local owned = bags + (G.db.includeBank and bank or 0) + (G.db.includeAlts and alts or 0)
    local result = { bags = bags, bank = bank, alts = alts, owned = owned,
        bankAt = G.db.bank[id] and G.db.bank[id].at, auctions = auctions,
        transit = transit[id] and transit[id].count or 0 }
    if G.drawStock then G.drawStock[id] = result end
    return result
end

function G.captureBank()
    if not G.bankOpen then return end
    for _, r in pairs(G.db.recipes) do
        G.stock(r.output)
        for _, mat in ipairs(r.reagents) do G.stock(mat.id) end
    end
end

-- All exported keys and quantities are native numeric IDs or counts; no player
-- or realm names, chat text, links, or addon-specific user identifiers go in JSON.
function G.planningJSON()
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
    return string.format('{"capital":%.0f,"feeBps":%d,"known":[%s],"useBank":%s,"useAlts":%s,"bankAsOf":%s,"inventory":{%s}}',
        GetMoney(), G.db.fee, table.concat(known, ","), tostring(G.db.includeBank),
        tostring(G.db.includeAlts), stamp, table.concat(inventory, ","))
end
