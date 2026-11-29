local _, G = ...
local frame, rows, reagents, page, matPage, selected, quantity = nil, {}, {}, 1, 1, nil, 1
local sortKeys = { {"profit","Profit"}, {"roi","ROI"}, {"affordable","Affordable"}, {"owned","Owned crafts"}, {"cash","Cash required"} }
local sortIndex = 1
local PAGE, MATS = 5, 4

function G.itemName(id)
    return C_Item.GetItemNameByID(id) or ("Item #" .. id)
end

local function label(parent, x, y, width, template)
    local l = parent:CreateFontString(nil, "OVERLAY", template or "GameFontHighlightSmall")
    l:SetPoint("TOPLEFT", x, -y)
    l:SetWidth(width)
    l:SetJustifyH("LEFT")
    l:SetWordWrap(false)
    return l
end

local function button(parent, x, y, width, caption, callback)
    local b = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
    b:SetPoint("TOPLEFT", x, -y)
    b:SetSize(width, 23)
    b:SetText(caption)
    b:SetScript("OnClick", callback)
    return b
end

local function edit(parent, x, y, width, maxLetters, getter, setter)
    local box = CreateFrame("EditBox", nil, parent, "InputBoxTemplate")
    box:SetPoint("TOPLEFT", x, -y)
    box:SetSize(width, 23)
    box:SetAutoFocus(false)
    box:SetNumeric(true)
    box:SetMaxLetters(maxLetters)
    box:SetNumber(getter())
    box:SetScript("OnEscapePressed", function(self)
        self:SetNumber(getter())
        self:ClearFocus()
    end)
    box:SetScript("OnEnterPressed", function(self) self:ClearFocus() end)
    box:SetScript("OnEditFocusLost", function(self)
        setter(self:GetNumber())
        self:SetNumber(getter())
        G.stopQuote()
        G.refresh()
    end)
    return box
end

local function tooltip(buttonFrame)
    buttonFrame:EnableMouse(true)
    buttonFrame:SetScript("OnEnter", function(self)
        if self.itemID then
            GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
            GameTooltip:SetItemByID(self.itemID)
            GameTooltip:Show()
        end
    end)
    buttonFrame:SetScript("OnLeave", function() GameTooltip:Hide() end)
end

local function icon(row)
    local texture = row:CreateTexture(nil, "ARTWORK")
    texture:SetPoint("LEFT", 2, 0)
    texture:SetSize(20, 20)
    texture:SetTexCoord(.08,.92,.08,.92)
    return texture
end

local function go(pageDelta)
    page = math.max(1, math.min(frame.pageCount, page + pageDelta))
    G.refresh()
end

local function clearSelected()
    G.stopQuote()
    matPage = 1
end

local function build()
    frame = CreateFrame("Frame", "GoblinBIWindow", UIParent, "BasicFrameTemplateWithInset")
    frame:SetSize(468, 582)
    frame:SetFrameStrata("DIALOG")
    frame:SetClampedToScreen(true)
    frame:SetMovable(true)
    frame:EnableMouse(true)
    frame:RegisterForDrag("LeftButton")
    frame:SetScript("OnDragStart", frame.StartMoving)
    frame:SetScript("OnDragStop", frame.StopMovingOrSizing)
    frame:SetScript("OnHide", function() G.stopQuote() end)
    frame.TitleText:SetText("Goblin BI  •  Crafting opportunities")
    frame:SetPoint("CENTER")
    frame:Hide()
    frame.sort = button(frame, 12, 30, 107, "Sort", function()
        sortIndex = sortIndex % #sortKeys + 1
        page = 1
        G.refresh()
    end)
    frame.fee = button(frame, 123, 30, 106, "", function()
        clearSelected()
        G.db.fee = G.db.fee == 500 and 1500 or 500
        G.books = {}
        G.refresh()
    end)
    frame.bank = button(frame, 234, 30, 102, "", function()
        clearSelected()
        G.db.includeBank = not G.db.includeBank
        G.refresh()
    end)
    frame.alts = button(frame, 340, 30, 112, "", function()
        clearSelected()
        G.db.includeAlts = not G.db.includeAlts
        G.refresh()
    end)
    frame.wallet = label(frame, 14, 60, 440)
    label(frame, 15, 83, 190):SetText("Learned recipe")
    label(frame, 234, 83, 115):SetText("Est. profit / craft")
    label(frame, 346, 83, 110):SetText("ROI   /   P5–95")
    for i=1,PAGE do
        local row = CreateFrame("Button", nil, frame)
        row:SetPoint("TOPLEFT", 12, -98-(i-1)*25)
        row:SetSize(440, 24)
        row:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
        row.icon = icon(row)
        row.name = label(row, 26, 5, 187)
        row.profit = label(row, 222, 5, 100)
        row.roi = label(row, 334, 5, 46)
        row.lines = {}
        for j=1,4 do
            local line = row:CreateLine(nil, "ARTWORK")
            line:SetThickness(1.5)
            row.lines[j] = line
        end
        tooltip(row)
        row:SetScript("OnClick", function(self)
            clearSelected()
            selected = self.recipeID
            G.refresh()
        end)
        rows[i] = row
    end
    button(frame, 12, 226, 54, "Prev", function() go(-1) end)
    button(frame, 69, 226, 54, "Next", function() go(1) end)
    frame.pages = label(frame, 130, 232, 126)
    frame.output = button(frame, 306, 226, 146, "Search product", function()
        if selected and G.db.recipes[selected] then G.searchItem(G.db.recipes[selected].output, 0) end
    end)
    frame.detail = label(frame, 15, 260, 434, "GameFontNormal")
    frame.detailInfo = CreateFrame("Frame", nil, frame)
    frame.detailInfo:SetPoint("TOPLEFT", frame, "TOPLEFT", 13, -257)
    frame.detailInfo:SetSize(437, 20)
    frame.detailInfo:EnableMouse(true)
    frame.detailInfo:SetScript("OnEnter", function(self)
        local d = frame.selectedDetail
        if not d then return end
        GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
        GameTooltip:SetItemByID(d.recipe.output)
        local stock = G.stock(d.recipe.output)
        GameTooltip:AddLine("Batch of " .. quantity .. " crafts • " .. quantity*d.recipe.quantity .. " output", 1,.8,.32)
        GameTooltip:AddLine("Estimated economic profit: " .. G.shortMoney(d.profit and d.profit*quantity),1,1,1)
        GameTooltip:AddLine("Break-even unit sale: " .. G.shortMoney(d.breakEven),1,1,1)
        GameTooltip:AddLine("Owned finished units: " .. stock.owned .. "   On auction: " .. (stock.auctions or "unknown"),1,1,1)
        for _, mat in ipairs(d.mats) do
            GameTooltip:AddLine(G.itemName(mat.id) .. " • " .. mat.source .. " • " .. G.shortMoney(mat.price),.8,.8,.8)
        end
        GameTooltip:Show()
    end)
    frame.detailInfo:SetScript("OnLeave", function() GameTooltip:Hide() end)
    frame.metrics = label(frame, 15, 281, 440)
    frame.limits = label(frame, 15, 301, 440)
    label(frame, 15, 326, 46):SetText("Crafts")
    edit(frame, 66, 321, 47, 5, function() return quantity end, function(v) quantity = math.max(1, math.min(10000,v)) end)
    label(frame, 128, 326, 67):SetText("Unit cap (c)")
    edit(frame, 201, 321, 78, 10, function() return G.db.unitCap end, function(v) G.db.unitCap = v end)
    label(frame, 298, 326, 82):SetText("Slippage (%)")
    edit(frame, 384, 321, 52, 3, function() return G.db.slippage end, function(v) G.db.slippage = math.min(100,v) end)
    label(frame, 15, 354, 430):SetText("Reagent / estimated unit cost                Bag • Bank • Alt • Mail     Need / Buy")
    for i=1,MATS do
        local row = CreateFrame("Button", nil, frame)
        row:SetPoint("TOPLEFT", 12, -370-(i-1)*25)
        row:SetSize(440, 24)
        row.icon = icon(row)
        row.name = label(row, 25, 4, 168)
        row.counts = label(row, 197, 4, 108)
        row.missing = label(row, 305, 4, 56)
        row.buy = button(row, 365, 0, 73, "Search", function()
            if row.mat then G.searchItem(row.mat.id, row.mat.missing) end
        end)
        tooltip(row)
        reagents[i] = row
    end
    frame.more = button(frame, 12, 471, 122, "More reagents", function() matPage = matPage % frame.matPages + 1 G.refresh() end)
    frame.sources = label(frame, 141, 478, 312)
    frame.confirm = button(frame, 12, 499, 158, "", function() G.clickQuote() end)
    frame.cancel = button(frame, 174, 499, 76, "Cancel", function() G.stopQuote("Quote cancelled.") end)
    frame.offer = label(frame, 260, 505, 190)
    frame.note = label(frame, 15, 535, 438)
    frame.note:SetWordWrap(true)
    frame.note:SetHeight(36)
    frame.note:SetJustifyV("TOP")
end

local function drawSpark(row, values)
    local min, max = 0, 0
    for i=1,5 do
        if values[i] == nil then
            for _, line in ipairs(row.lines) do line:Hide() end
            return
        end
        min, max = math.min(min, values[i]), math.max(max, values[i])
    end
    local function y(i) return 4 + (values[i] - min) / math.max(1,max-min) * 14 end
    for i, line in ipairs(row.lines) do
        local positive = values[i+1] >= 0
        line:SetColorTexture(positive and .35 or 1, positive and .86 or .38, .45, 1)
        line:SetStartPoint("BOTTOMLEFT", row, 385 + (i-1)*11, y(i))
        line:SetEndPoint("BOTTOMLEFT", row, 385 + i*11, y(i+1))
        line:Show()
    end
end

local function showDetail(r)
    frame.output:SetEnabled(r ~= nil and G.ahOpen)
    frame.detail:SetText(r and r.name or "Open your profession to learn its recipes.")
    local detail = r and G.evaluate(r, quantity)
    frame.selectedDetail = detail
    local m = G.shortMoney
    if detail then
        local cd
        if r.readyAt and r.readyAt > time() then cd = math.ceil((r.readyAt - time()) / 60) .. "m cooldown"
        elseif r.cooldownKnown then cd = "no recorded cooldown" else cd = "cooldown unknown" end
        frame.metrics:SetText("Cost " .. m(detail.cost) .. "   Sell " .. m(detail.sale) .. "   Buy " .. m(detail.cash) .. " for batch")
        frame.limits:SetText("Owned " .. detail.owned .. "   Affordable ≈" .. G.affordable(detail,GetMoney()) .. "   " .. cd .. "   Demand unknown")
    else frame.metrics:SetText("") frame.limits:SetText("") end
    frame.matPages = math.max(1, math.ceil((detail and #detail.mats or 0) / MATS))
    matPage = math.min(matPage, frame.matPages)
    frame.more:SetEnabled(frame.matPages > 1)
    local oldestBank
    for i, row in ipairs(reagents) do
        local mat = detail and detail.mats[(matPage-1)*MATS+i]
        row:SetShown(mat ~= nil)
        if mat then
            row.mat, row.itemID = mat, mat.id
            row.icon:SetTexture(C_Item.GetItemIconByID(mat.id))
            row.name:SetText(G.itemName(mat.id) .. "  " .. m(mat.price))
            local stock = mat.stock
            row.counts:SetText(string.format("%d • %s • %d • %d", stock.bags, stock.bankAt and stock.bank or "?", stock.alts, stock.transit))
            row.missing:SetText(mat.need .. "/" .. mat.missing)
            row.buy:SetEnabled(G.ahOpen == true)
            row.buy:SetText(mat.missing > 0 and "Quote" or "Search")
            if stock.bankAt then oldestBank = math.min(oldestBank or stock.bankAt, stock.bankAt) end
        end
    end
    local bankText = G.bankOpen and "Bank open" or (oldestBank and "Bank cached " .. date("%m/%d %H:%M",oldestBank) or "Bank unobserved")
    frame.sources:SetText((detail and detail.saleSource or "") .. "   " .. bankText)
end

function G.currentMissing(id)
    local r = selected and G.db.recipes[selected]
    if r then
        for _, mat in ipairs(r.reagents) do
            if mat.id == id then
                local stock = G.stock(id)
                return math.max(0, quantity * mat.quantity - stock.owned - stock.transit)
            end
        end
    end
end

function G.refresh()
    if not frame or not frame:IsShown() or not G.db then return end
    local values, sortKey = {}, sortKeys[sortIndex][1]
    G.drawStock, G.drawPrices = {}, {}
    for _, recipe in pairs(G.db.recipes) do
        local r = G.evaluate(recipe, 1)
        if sortKey == "affordable" then r.affordable = G.affordable(r, GetMoney()) end
        values[#values+1] = r
    end
    table.sort(values, function(a,b)
        if a[sortKey] == b[sortKey] then return a.recipe.id < b.recipe.id end
        if a[sortKey] == nil then return false elseif b[sortKey] == nil then return true end
        if sortKey == "cash" then return a[sortKey] < b[sortKey] end
        return a[sortKey] > b[sortKey]
    end)
    frame.pageCount = math.max(1,math.ceil(#values/PAGE))
    page = math.min(page,frame.pageCount)
    if not selected or not G.db.recipes[selected] then selected = values[1] and values[1].recipe.id end
    frame.sort:SetText("Sort: " .. sortKeys[sortIndex][2])
    frame.pages:SetText(page .. "/" .. frame.pageCount .. "   •   " .. #values .. " recipes")
    frame.fee:SetText(G.db.fee == 500 and "Faction • 5%" or "Neutral • 15%")
    frame.bank:SetText("Bank " .. (G.db.includeBank and "on" or "off"))
    frame.alts:SetText("Cached alts " .. (G.db.includeAlts and "on" or "off"))
    frame.alts:SetEnabled(Syndicator and Syndicator.API and Syndicator.API.IsReady() or false)
    frame.wallet:SetText("Gold  " .. G.shortMoney(GetMoney()) .. "    •    Replacement-cost estimates")
    for i, row in ipairs(rows) do
        local r = values[(page-1)*PAGE+i]
        row:SetShown(r ~= nil)
        if r then
            row.itemID, row.recipeID = r.recipe.output, r.recipe.id
            row.icon:SetTexture(C_Item.GetItemIconByID(row.itemID))
            row.name:SetText((r.recipe.id == selected and "|cffffcc66" or "") .. r.recipe.name .. "|r")
            row.profit:SetText((r.profit and (r.profit >= 0 and "|cff70df89" or "|cffff7777") or "") .. G.shortMoney(r.profit) .. "|r")
            row.roi:SetText(r.roi and string.format("%.0f%%",r.roi*100) or "—")
            local valuesAt = {}
            for j, p in ipairs({5,25,50,75,95}) do valuesAt[j] = G.evaluate(r.recipe,1,p).profit end
            drawSpark(row,valuesAt)
        end
    end
    showDetail(selected and G.db.recipes[selected])
    local action, op = G.quoteAction()
    frame.confirm:SetEnabled(action ~= nil)
    frame.confirm:SetText(action or "Awaiting quote")
    frame.cancel:SetEnabled(action ~= nil)
    frame.offer:SetText(op and (op.units .. " ×   " .. G.shortMoney(op.total) .. " total") or "")
    frame.note:SetText(G.status or "Open your profession to record recipes. At the auction house, select a market and search a product or reagent.")
    G.drawStock, G.drawPrices = nil, nil
end

function G.show(anchor)
    if not frame then build() end
    frame:ClearAllPoints()
    if anchor and anchor:IsShown() then
        frame:SetPoint("TOPLEFT", anchor, "TOPRIGHT", 2, 0)
    else frame:SetPoint("CENTER") end
    frame:Show()
    G.refresh()
end

function G.hide() if frame then frame:Hide() end end
function G.toggle() if frame and frame:IsShown() then G.hide() else G.show() end end

local exportFrame
function G.showExport()
    if not exportFrame then
        exportFrame = CreateFrame("Frame", nil, UIParent, "BasicFrameTemplateWithInset")
        exportFrame:SetSize(444, 121)
        exportFrame:SetPoint("CENTER")
        exportFrame:SetFrameStrata("FULLSCREEN_DIALOG")
        exportFrame:EnableMouse(true)
        exportFrame.TitleText:SetText("Goblin BI • Export planning data")
        local help = label(exportFrame, 14, 34, 415)
        help:SetText("Copy the selected JSON, save it as a .json file and import it in Goblin BI.")
        local box = CreateFrame("EditBox", nil, exportFrame, "InputBoxTemplate")
        box:SetPoint("TOPLEFT", 20, -59)
        box:SetPoint("RIGHT", -18, 0)
        box:SetHeight(28)
        box:SetAutoFocus(false)
        box:SetScript("OnEscapePressed", function() exportFrame:Hide() end)
        exportFrame.box = box
    end
    exportFrame:Show()
    exportFrame.box:SetText(G.planningJSON())
    exportFrame.box:SetFocus()
    exportFrame.box:HighlightText()
end
