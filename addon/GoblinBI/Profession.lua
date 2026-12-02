local _, G = ...

local function learnedRecipe(id, info)
    if not info or not info.learned or info.isDummyRecipe or info.isGatheringRecipe or info.isRecraft then return end
    local spec = C_TradeSkillUI.GetRecipeSchematic(id, false)
    if not spec or not spec.outputItemID or not spec.quantityMin or spec.quantityMin < 1 then return end
    local reagentCounts = {}
    for _, slot in ipairs(spec.reagentSlotSchematics or {}) do
        if slot.reagentType == Enum.CraftingReagentType.Basic then
            -- Choice/currency slots require a player selection. Do not guess which is paid.
            if not slot.reagents or #slot.reagents ~= 1 or not slot.reagents[1].itemID
                or not slot.quantityRequired or slot.quantityRequired < 1 then return end
            local itemID = slot.reagents[1].itemID
            reagentCounts[itemID] = (reagentCounts[itemID] or 0) + slot.quantityRequired
        elseif slot.required then return end
    end
    local reagents = {}
    for itemID, quantity in pairs(reagentCounts) do
        reagents[#reagents + 1] = { id = itemID, quantity = quantity }
    end
    if #reagents == 0 then return end
    table.sort(reagents, function(a, b) return a.id < b.id end)
    local remaining, _, charges, maxCharges
    if C_TradeSkillUI.GetRecipeCooldown then
        remaining, _, charges, maxCharges = C_TradeSkillUI.GetRecipeCooldown(id)
    end
    return { id = id, output = spec.outputItemID, quantity = spec.quantityMin, name = info.name,
        reagents = reagents, observed = time(), cooldownKnown = C_TradeSkillUI.GetRecipeCooldown ~= nil,
        readyAt = remaining and remaining > 0 and time() + math.ceil(remaining) or nil,
        charges = maxCharges and maxCharges > 0 and charges or nil }
end

function G.captureProfession()
    local api = C_TradeSkillUI
    if not G.profOpen or not api or not api.GetAllRecipeIDs or not api.GetRecipeSchematic then return end
    if api.IsTradeSkillReady and not api.IsTradeSkillReady() then return end
    if (api.IsTradeSkillLinked and api.IsTradeSkillLinked())
        or (api.IsTradeSkillGuild and api.IsTradeSkillGuild())
        or (api.IsTradeSkillGuildMember and api.IsTradeSkillGuildMember())
        or (api.IsNPCCrafting and api.IsNPCCrafting()) then return end
    local profession = api.GetBaseProfessionInfo and api.GetBaseProfessionInfo()
    if not profession or not profession.professionID then return end
    local ids = api.GetAllRecipeIDs()
    if not ids or #ids == 0 then return end
    local scanned, known, learnLevels = {}, {}, {}
    for _, id in ipairs(ids) do
        local info = api.GetRecipeInfo(id)
        if not info then return end -- The client has not populated the full list yet.
        if info.learned and not info.isDummyRecipe then known[id] = true end
        if C_Spell and C_Spell.GetSpellLevelLearned and not info.isDummyRecipe then
            local level = C_Spell.GetSpellLevelLearned(id)
            if level and level > 0 then learnLevels[id] = level end
        end
        local r = learnedRecipe(id, info)
        if r then
            r.profession = profession.professionID
            scanned[id] = r
        end
    end
    G.db.professions = G.db.professions or {}
    G.db.professions[profession.professionID] = {name = profession.professionName,
        skill = profession.skillLevel, known = known, learnLevels = learnLevels, at = time()}
    for id, r in pairs(G.db.recipes) do
        if r.profession == profession.professionID and not scanned[id] then G.db.recipes[id] = nil end
    end
    for id, r in pairs(scanned) do G.db.recipes[id] = r end
end
