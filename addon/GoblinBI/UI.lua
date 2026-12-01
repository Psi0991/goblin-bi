local _, G = ...
local frame, rows, reagents, page, matPage, selected, quantity = nil, {}, {}, 1, 1, nil, 1
local manualQuantity = 1
local sortKeys = { {"profit","Profit"}, {"roi","ROI"}, {"affordable","Affordable"}, {"owned","Owned crafts"}, {"cash","Cash required"} }
local sortIndex = 1
local PAGE, MATS = 5, 4
local TABLE_LEFT, TABLE_WIDTH = 12, 508
-- Column offsets are relative to the same inset for headers and every data row.
local recipeCols = {
    name = {title="Learned recipe", x=26, width=187, align="LEFT"},
    profit = {title="Profit / craft", x=217, width=87},
    roi = {title="ROI", x=311, width=46},
    chart = {title="Profit sensitivity", x=370, width=138, align="CENTER"},
}
local reagentCols = {
    name = {title="Reagent", x=26, width=125, align="LEFT"},
    price = {title="Unit cost", x=154, width=71},
    bags = {title="Bag", x=230, width=27}, bank = {title="Bank", x=262, width=29},
    alts = {title="Alt", x=296, width=27}, transit = {title="Mail", x=328, width=29},
    need = {title="Need", x=362, width=36}, missing = {title="Buy", x=403, width=36},
}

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

local function cell(parent, col, y)
    local text = label(parent, col.x, y, col.width)
    text:SetJustifyH(col.align or "RIGHT")
    return text
end

local function tableHeader(y, columns)
    local header = CreateFrame("Frame", nil, frame)
    header:SetPoint("TOPLEFT", TABLE_LEFT, -y)
    header:SetSize(TABLE_WIDTH, 16)
    for _, col in pairs(columns) do cell(header, col, 0):SetText(col.title) end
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
        local previous = getter()
        setter(self:GetNumber())
        self:SetNumber(getter())
        if previous ~= getter() then G.stopQuote() end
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
            if G.ahOpen then GameTooltip:AddLine("Click to browse this item at the auction house.", 1, .82, .4) end
            if self.recipeID then
                local mode = self.chartMode
                if self.chartValues then
                    local basis = mode == "P5–95" and "Reagent price percentiles" or "Estimated reagent cost changes"
                    GameTooltip:AddLine("Profit per craft • " .. basis, 1, .82, .4)
                    local labels = mode == "P5–95" and {"P5","P25","P50","P75","P95"} or {"−10%","−5%","Current","+5%","+10%"}
                    for i, value in ipairs(self.chartValues) do
                        GameTooltip:AddDoubleLine(labels[i], G.shortMoney(value), .9,.9,.9, 1,1,1)
                    end
                end
                if mode ~= "P5–95" then
                    GameTooltip:AddLine("Select this recipe and click Refresh at the auction house for listing prices.", 1,1,1,true)
                end
            end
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
    frame:SetSize(TABLE_WIDTH + 2 * TABLE_LEFT, 597)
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
    frame.sort = button(frame, 12, 30, 125, "Sort", function()
        sortIndex = sortIndex % #sortKeys + 1
        page = 1
        G.refresh()
    end)
    frame.fee = label(frame, 141, 36, 124)
    frame.fee:SetJustifyH("CENTER")
    frame.bank = button(frame, 269, 30, 120, "", function()
        clearSelected()
        G.db.includeBank = not G.db.includeBank
        G.refresh()
    end)
    frame.alts = button(frame, 393, 30, 127, "", function()
        clearSelected()
        G.db.includeAlts = not G.db.includeAlts
        G.refresh()
    end)
    frame.wallet = label(frame, 14, 60, 218)
    button(frame, 269, 55, 120, "Sync /reload", G.syncToDesktop)
    frame.refresh = button(frame, 393, 55, 127, "Refresh", function()
        G.refreshObservations(selected)
    end)
    tableHeader(83, recipeCols)
    for i=1,PAGE do
        local row = CreateFrame("Button", nil, frame)
        row:SetPoint("TOPLEFT", TABLE_LEFT, -98-(i-1)*25)
        row:SetSize(TABLE_WIDTH, 24)
        row:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
        row.icon = icon(row)
        row.name = cell(row, recipeCols.name, 5)
        row.profit = cell(row, recipeCols.profit, 5)
        row.roi = cell(row, recipeCols.roi, 5)
        row.chartLabel = label(row, recipeCols.chart.x, 5, 48)
        row.chartLabel:SetJustifyH("RIGHT")
        row.lines = {}
        for j=1,4 do
            local line = row:CreateLine(nil, "OVERLAY")
            line:SetThickness(2)
            row.lines[j] = line
        end
        tooltip(row)
        row:SetScript("OnClick", function(self)
            selected, matPage = self.recipeID, 1
            if G.ahOpen then G.browseItem(self.itemID) else G.stopQuote() end
            G.refresh()
        end)
        rows[i] = row
    end
    button(frame, 12, 226, 54, "Prev", function() go(-1) end)
    button(frame, 69, 226, 54, "Next", function() go(1) end)
    frame.pages = label(frame, 130, 232, 126)
    frame.output = button(frame, 374, 226, 146, "Refresh sale price", function()
        if selected and G.db.recipes[selected] then G.searchItem(G.db.recipes[selected].output, 0) end
    end)
    frame.detail = label(frame, 15, 260, 434, "GameFontNormal")
    frame.detailInfo = CreateFrame("Button", nil, frame)
    frame.detailInfo:SetPoint("TOPLEFT", frame, "TOPLEFT", 13, -257)
    frame.detailInfo:SetSize(437, 20)
    frame.detailInfo:EnableMouse(true)
    frame.detailInfo:SetScript("OnClick", function()
        if frame.selectedDetail then G.browseItem(frame.selectedDetail.recipe.output) end
    end)
    frame.detailInfo:SetScript("OnEnter", function(self)
        local d = frame.selectedDetail
        if not d then return end
        GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
        GameTooltip:SetItemByID(d.recipe.output)
        if G.ahOpen then GameTooltip:AddLine("Click to browse this item at the auction house.", 1, .82, .4) end
        local stock = G.stock(d.recipe.output)
        GameTooltip:AddLine("Batch of " .. quantity .. " crafts • " .. quantity*d.recipe.quantity .. " output", 1,.8,.32)
        GameTooltip:AddLine("Estimated batch profit: " .. G.shortMoney(d.batchProfit),1,1,1)
        GameTooltip:AddLine("Break-even unit sale: " .. G.shortMoney(d.breakEven),1,1,1)
        GameTooltip:AddLine("Owned finished units: " .. stock.owned .. "   On auction: " .. (stock.auctions or "unknown"),1,1,1)
        for _, mat in ipairs(d.mats) do
            GameTooltip:AddLine(G.itemName(mat.id) .. " • " .. mat.source .. " • " .. G.shortMoney(mat.price),.8,.8,.8)
        end
        GameTooltip:Show()
    end)
    frame.detailInfo:SetScript("OnLeave", function() GameTooltip:Hide() end)
    frame.batchBuy = label(frame, 15, 281, 244)
    frame.batchProfit = label(frame, 269, 281, 251)
    frame.metrics = label(frame, 234, 326, 286)
    frame.limits = label(frame, 15, 301, 440)
    frame.batchMode = button(frame, 12, 321, 96, "", function()
        G.stopQuote()
        frame.batchInput:ClearFocus()
        G.db.autoBatch = not G.db.autoBatch
        frame.batchInput:SetNumber(G.db.autoBatch and G.db.maxBatch or manualQuantity)
        G.refresh()
    end)
    frame.batchLabel = label(frame, 115, 326, 63)
    frame.batchInput = edit(frame, 179, 321, 42, 5,
        function() return G.db.autoBatch and G.db.maxBatch or manualQuantity end,
        function(v)
            if G.db.autoBatch then G.db.maxBatch = math.max(1, math.min(500, v))
            else manualQuantity = math.max(1, math.min(10000, v)) end
        end)
    tableHeader(354, reagentCols)
    for i=1,MATS do
        local row = CreateFrame("Button", nil, frame)
        row:SetPoint("TOPLEFT", TABLE_LEFT, -370-(i-1)*25)
        row:SetSize(TABLE_WIDTH, 24)
        row:SetHighlightTexture("Interface\\QuestFrame\\UI-QuestTitleHighlight", "ADD")
        row:SetScript("OnClick", function(self) G.browseItem(self.itemID, G.currentMissing) end)
        row.icon = icon(row)
        for key, col in pairs(reagentCols) do row[key] = cell(row, col, 5) end
        row.buy = button(row, 446, 0, 62, "Search", function()
            if row.mat then G.searchItem(row.mat.id, row.mat.missing) end
        end)
        tooltip(row)
        reagents[i] = row
    end
    frame.more = button(frame, 12, 471, 122, "More reagents", function() matPage = matPage % frame.matPages + 1 G.refresh() end)
    frame.sources = label(frame, 141, 478, 312)
    frame.confirm = button(frame, 12, 499, 158, "", function() G.clickQuote() end)
    frame.cancel = button(frame, 174, 499, 76, "Cancel", function() G.stopQuote("Quote cancelled.") end)
    frame.offer = label(frame, 15, 530, 438)
    frame.note = label(frame, 15, 550, 438)
    frame.note:SetWordWrap(true)
    frame.note:SetHeight(36)
    frame.note:SetJustifyV("TOP")
end

local function drawSpark(row, values, mode)
    row.chartValues, row.chartMode = values, mode
    row.chartLabel:SetText(mode)
    if not values then
        for _, line in ipairs(row.lines) do line:Hide() end
        return
    end
    local low, high = math.min(0, unpack(values)), math.max(0, unpack(values))
    local function y(i)
        if low == high then return 12 end
        return 5 + (values[i] - low) / (high - low) * 14
    end
    local left = recipeCols.chart.x + 56
    local step = (recipeCols.chart.width - 60) / 4
    for i, line in ipairs(row.lines) do
        local positive = values[i+1] >= 0
        line:SetColorTexture(positive and .35 or 1, positive and .86 or .38, .45, 1)
        line:SetStartPoint("BOTTOMLEFT", row, left + (i-1)*step, y(i))
        line:SetEndPoint("BOTTOMLEFT", row, left + i*step, y(i+1))
        line:Show()
    end
end

local function showDetail(one, money)
    local r = one and one.recipe
    frame.output:SetEnabled(r ~= nil and G.ahOpen)
    frame.detail:SetText(r and r.name or "Open your profession to learn its recipes.")
    quantity = manualQuantity
    if G.db.autoBatch then quantity = one and (one.affordable or G.affordable(one, money)) or 0 end
    local detail = r and (quantity == 1 and one or G.evaluate(r, quantity))
    frame.selectedDetail = detail
    local m = G.shortMoney
    if detail then
        local cd
        if r.readyAt and r.readyAt > time() then cd = math.ceil((r.readyAt - time()) / 60) .. "m cooldown"
        elseif r.cooldownKnown then cd = "no recorded cooldown" else cd = "cooldown unknown" end
        frame.batchBuy:SetText("Est. batch buy  " .. m(detail.cash))
        frame.batchProfit:SetText("Est. batch profit  " .. m(detail.batchProfit))
        frame.metrics:SetText("Cost / craft " .. m(detail.cost) .. "   Sell / unit " .. m(detail.sale))
        local limit = cd
        if quantity == 0 then limit = one.cash and "Insufficient gold" or "Missing reagent prices or supply" end
        frame.limits:SetText("Batch: " .. quantity .. (quantity == 1 and " craft" or " crafts") .. "   •   Owned: " .. detail.owned .. "   •   " .. limit)
    else
        frame.batchBuy:SetText("")
        frame.batchProfit:SetText("")
        frame.metrics:SetText("")
        frame.limits:SetText("")
    end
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
            row.name:SetText(G.itemName(mat.id))
            row.price:SetText(m(mat.price))
            local stock = mat.stock
            row.bags:SetText(stock.bags)
            row.bank:SetText(stock.bankAt and stock.bank or "?")
            row.alts:SetText(stock.alts)
            row.transit:SetText(stock.transit)
            row.need:SetText(mat.need)
            row.missing:SetText(mat.missing)
            row.buy:SetEnabled(G.ahOpen == true)
            row.buy:SetText(mat.missing > 0 and "Quote" or "Price")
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
                local count = G.db.autoBatch and G.affordable(G.evaluate(r, 1), GetMoney()) or manualQuantity
                return math.max(0, count * mat.quantity - stock.owned - stock.transit)
            end
        end
    end
end

function G.refresh()
    if not frame or not frame:IsShown() or not G.db then return end
    local values, sortKey, money = {}, sortKeys[sortIndex][1], GetMoney()
    local selectedRow
    G.drawStock, G.drawPrices = {}, {}
    for _, recipe in pairs(G.db.recipes) do
        local r = G.evaluate(recipe, 1)
        if recipe.id == selected then selectedRow = r end
        if sortKey == "affordable" then r.affordable = G.affordable(r, money) end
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
    selectedRow = selectedRow or values[1]
    selected = selectedRow and selectedRow.recipe.id
    frame.sort:SetText("Sort: " .. sortKeys[sortIndex][2])
    frame.pages:SetText(page .. "/" .. frame.pageCount .. "   •   " .. #values .. " recipes")
    local house = G.db.feeDetected and (G.db.fee == 1500 and "Neutral" or "Faction") or "Est. fee"
    frame.fee:SetText(house .. " • " .. (G.db.fee / 100) .. "%")
    frame.bank:SetText("Bank " .. (G.db.includeBank and "on" or "off"))
    frame.alts:SetText("Cached alts " .. (G.db.includeAlts and "on" or "off"))
    frame.alts:SetEnabled(Syndicator and Syndicator.API and Syndicator.API.IsReady() or false)
    frame.wallet:SetText("Gold  " .. G.shortMoney(money))
    frame.refresh:SetText(G.refreshingPrices() and "Stop refresh" or "Refresh")
    frame.batchMode:SetText(G.db.autoBatch and "Auto batch" or "Manual batch")
    frame.batchLabel:SetText(G.db.autoBatch and "Max crafts" or "Crafts")
    for i, row in ipairs(rows) do
        local r = values[(page-1)*PAGE+i]
        row:SetShown(r ~= nil)
        if r then
            row.itemID, row.recipeID = r.recipe.output, r.recipe.id
            row.icon:SetTexture(C_Item.GetItemIconByID(row.itemID))
            row.name:SetText((r.recipe.id == selected and "|cffffcc66" or "") .. r.recipe.name .. "|r")
            row.profit:SetText((r.profit and (r.profit >= 0 and "|cff70df89" or "|cffff7777") or "") .. G.shortMoney(r.profit) .. "|r")
            row.roi:SetText(r.roi and string.format("%.0f%%",r.roi*100) or "—")
            drawSpark(row, G.profitSensitivity(r))
        end
    end
    showDetail(selectedRow, money)
    local action, op, reason = G.quoteAction()
    frame.confirm:SetEnabled(action ~= nil)
    local idleCaption = op and op.phase == "submitted" and "Purchase submitted" or "Awaiting quote"
    frame.confirm:SetText(action or (reason and "Purchase unavailable" or idleCaption))
    frame.cancel:SetEnabled(op ~= nil and op.phase ~= "submitted" and not G.refreshingPrices())
    if op and op.units then
        local unit = (op.total % op.units ~= 0 and "~" or "") .. G.shortMoney(math.ceil(op.total / op.units))
        frame.offer:SetText(string.format("%d × %s   •   %s total   •   %s each", op.units, G.itemName(op.id), G.shortMoney(op.total), unit))
    else frame.offer:SetText("") end
    frame.note:SetText(reason or G.status or "Open your profession to record recipes. At the auction house, click a recipe or reagent to browse its listings.")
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
    return selected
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
