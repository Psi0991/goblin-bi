-- Exercise the actual button callbacks and fields without a running WoW client.
local G, folder = ...
local onEvent
local widgets, buttons, regions = {}, {}, {}
widgets.__index = function(_, key) return widgets[key] or function() end end
local function createWidget(parent)
    local widget=setmetatable({scripts={}, shown=true, parent=parent}, widgets)
    regions[#regions+1]=widget
    return widget
end
function widgets:SetPoint(point,x,y) self.x,self.y=x,y end
function widgets:SetWidth(width) self.width=width end
function widgets:SetSize(width,height) self.width,self.height=width,height end
function widgets:SetJustifyH(align) self.align=align end
function widgets:SetStartPoint(_,parent,x,y) self.x1,self.y1=x,y end
function widgets:SetEndPoint(_,parent,x,y) self.x2,self.y2=x,y end
function widgets:SetScript(key, fn)
    self.scripts[key]=fn
    if key=="OnEvent" then onEvent=fn end
end
function widgets:SetText(value)
    self.text=value
    if self.kind=="Button" then buttons[value]=self end
end
function widgets:SetNumber(value) self.number=value end
function widgets:SetEnabled(value) self.enabled=value end
function widgets:GetNumber() return self.number end
function widgets:IsShown() return self.shown end
function widgets:Show() self.shown=true end
function widgets:Hide() self.shown=false end
widgets.CreateFontString, widgets.CreateTexture, widgets.CreateLine = createWidget, createWidget, createWidget

CreateFrame = function(kind, name, parent)
    local widget=createWidget(parent)
    widget.kind=kind
    widget.TitleText=createWidget()
    if name then _G[name]=widget end
    return widget
end
local deferred
C_Timer.After=function(_, callback) deferred=callback end
SlashCmdList={}
GoblinBICharacter={recipes={},vendors={},bank={},unitCap=0,slippage=0}
-- Fresh client session with the same secure post-hooks the native AH invokes.
local postHooks={}
hooksecurefunc=function(api, name, callback)
    assert(api==C_AuctionHouse and not postHooks[name])
    postHooks[name]=callback
end
local function auctionStub(name, body)
    C_AuctionHouse[name]=function(...)
        body(...)
        postHooks[name](...)
    end
end
assert(loadfile(folder.."AuctionHouse.lua"))("GoblinBI",G)
assert(loadfile(folder.."Core.lua"))("GoblinBI",G)
onEvent(nil,"ADDON_LOADED","GoblinBI")
assert(G.db.autoBatch and G.db.maxBatch==100)
local gold=35
GetMoney=function() return gold end
C_Item.GetItemCount=function() return 0 end
C_Item.GetItemIconByID=function() return 1 end
G.ahOpen, G.profOpen, G.bankOpen=false, false, false
G.db.recipes[81]={id=81,output=82,name="Test craft",quantity=1,reagents={{id=83,quantity=1}}}
G.db.vendors[83]={at=time(),copper=7}
assert(loadfile(folder.."UI.lua"))("GoblinBI",G)
G.show()
local panel=GoblinBIWindow
local function edit(value)
    panel.batchInput:SetNumber(value)
    panel.batchInput.scripts.OnEditFocusLost(panel.batchInput)
end
assert(panel.batchMode.text=="Auto batch" and panel.batchInput.number==100)
assert(panel.selectedDetail.cash==35 and panel.selectedDetail.mats[1].need==5)
edit(3)
assert(G.db.maxBatch==3 and panel.selectedDetail.cash==21 and G.currentMissing(83)==3)
gold=6
onEvent(nil,"PLAYER_MONEY")
deferred()
assert(panel.selectedDetail.cash==0 and panel.limits.text:find("Insufficient gold",1,true))
assert(panel.batchProfit.text=="Est. batch profit  0c")
gold=28
panel.refresh.scripts.OnClick()
assert(G.db.capital==28 and panel.selectedDetail.mats[1].need==3)
panel.batchMode.scripts.OnClick()
assert(panel.batchMode.text=="Manual batch" and panel.batchInput.number==1)
edit(7)
assert(panel.selectedDetail.mats[1].need==7 and G.currentMissing(83)==7)
G.setBook(82,{{unit=6,quantity=20}},true)
G.refresh()
assert(panel.batchBuy.text=="Est. batch buy  49c" and panel.batchProfit.text=="Est. batch profit  -7c")
panel.batchMode.scripts.OnClick()
assert(panel.selectedDetail.mats[1].need==3 and panel.batchInput.number==3)
edit(999)
assert(G.db.maxBatch==500 and panel.selectedDetail.mats[1].need==4)
edit(0)
assert(G.db.maxBatch==1 and panel.selectedDetail.mats[1].need==1)
G.ahOpen=true
C_AuctionHouse.IsThrottledMessageSystemReady=function() return false end
G.refresh()
buttons["Quote"].scripts.OnClick()
assert(panel.note.text:find("Queued",1,true) and panel.cancel.enabled and not panel.confirm.enabled)
assert(panel.offer.text=="")
panel.cancel.scripts.OnClick()
deferred()
assert(panel.note.text=="Quote cancelled." and not panel.cancel.enabled)

-- Replay the character's zero-cap settings and a 100-Silverleaf batch through the panel.
gold=53343
G.db.recipes[81].reagents={{id=765,quantity=1}}
G.db.vendors[765]={at=time(),copper=18}
C_Item.GetItemNameByID=function(id) return id==765 and "Silverleaf" or tostring(id) end
C_AuctionHouse.IsThrottledMessageSystemReady=function() return true end
local searches, firmRequests=0,0
C_AuctionHouse.SendSearchQuery=function(key,sorts)
    assert((key.itemID==765 or key.itemID==82) and sorts[1].sortOrder==Enum.AuctionHouseSortOrder.Price and not sorts[1].reverseSort)
    searches=searches+1
end
local resultCount, moreRequests = 1, 0
C_AuctionHouse.GetNumCommoditySearchResults=function() return resultCount end
C_AuctionHouse.HasFullCommoditySearchResults=function() return resultCount==3 end
C_AuctionHouse.RequestMoreCommoditySearchResults=function(id) assert(id==765) moreRequests=moreRequests+1 end
C_AuctionHouse.GetCommoditySearchResultInfo=function(_,i)
    return {quantity=50,unitPrice=({18,90,20})[i]}
end
C_AuctionHouse.StartCommoditiesPurchase=function(id, units) assert(id==765 and units==100) firmRequests=firmRequests+1 end
C_AuctionHouse.ConfirmCommoditiesPurchase=function() error("A blocked offer must never spend gold") end
C_AuctionHouse.GetQuoteDurationRemaining=function() return 8 end
edit(100)
buttons["Quote"].scripts.OnClick()
onEvent(nil,"COMMODITY_SEARCH_RESULTS_UPDATED",765)
onEvent(nil,"COMMODITY_SEARCH_RESULTS_UPDATED",765)
assert(moreRequests==1 and not panel.confirm.enabled)
resultCount=3
onEvent(nil,"COMMODITY_SEARCH_RESULTS_ADDED",765)
assert(panel.offer.text:find("100 × Silverleaf",1,true) and panel.offer.text:find("19s 00c total",1,true))
assert(panel.offer.text:find("19c each",1,true))
assert(panel.confirm.enabled and panel.confirm.text=="Request firm quote")
gold=1000
G.refresh()
assert(not panel.confirm.enabled and panel.note.text:find("You have 10s 00c",1,true))
panel.confirm.scripts.OnClick()
assert(firmRequests==0)
gold=53343
G.refresh()
panel.confirm.scripts.OnClick()
onEvent(nil,"COMMODITY_PRICE_UPDATED",20,1900)
assert(panel.confirm.enabled and panel.confirm.text=="Confirm purchase" and firmRequests==1 and searches==1)
gold=1800
panel.confirm.scripts.OnClick()
assert(not panel.confirm.enabled and panel.offer.text:find("19s 00c total",1,true))

-- The Forever success notification can arrive while the next search is in flight.
gold=53343
local purchases=0
auctionStub("ConfirmCommoditiesPurchase",function(id, units)
    assert(id==765 and units==100)
    purchases=purchases+1
end)
G.refresh()
panel.confirm.scripts.OnClick()
assert(purchases==1 and panel.confirm.text=="Purchase submitted" and not panel.confirm.enabled)
onEvent(nil,"PLAYER_MONEY")
assert(G.stock(765).transit==0)
panel.output.scripts.OnClick()
assert(searches==2 and panel.note.text:find("Searching",1,true))
onEvent(nil,"COMMODITY_PURCHASE_SUCCEEDED")
assert(G.stock(765).transit==100 and panel.note.text:find("Searching",1,true))
onEvent(nil,"COMMODITY_PURCHASED",765,100)
onEvent(nil,"ITEM_SEARCH_RESULTS_UPDATED",{itemID=82})
assert(G.stock(765).transit==100 and purchases==1 and panel.note.text=="Listing prices refreshed.")
assert(panel.selectedDetail.mats[1].missing==0)
G.ahOpen=false
local reloads=0
ReloadUI=function() reloads=reloads+1 end
gold=33
buttons["Sync /reload"].scripts.OnClick()
assert(reloads==1 and G.db.capital==33 and G.db.syncVersion==1)

-- Match each visible column to its header, including the individual stock and shortage counts.
local headers, recipeRow, reagentRow = {}
for _, region in ipairs(regions) do
    if rawget(region,"recipeID")==81 then recipeRow=region end
    if rawget(region,"mat") and region.mat.id==765 then reagentRow=region end
    if rawget(region,"text") then headers[region.text]=region end
end
local function aligned(title, field)
    local heading=headers[title]
    assert(heading.parent.x+heading.x==field.parent.x+field.x and heading.width==field.width, title)
    assert(heading.align==field.align, title)
end
aligned("Learned recipe",recipeRow.name)
aligned("Profit / craft",recipeRow.profit)
aligned("ROI",recipeRow.roi)
for title,key in pairs({Reagent="name",["Unit cost"]="price",Bag="bags",Bank="bank",Alt="alts",
    Mail="transit",Need="need",Buy="missing"}) do aligned(title,reagentRow[key]) end
assert(reagentRow.missing.x+reagentRow.missing.width<reagentRow.buy.x)

-- A reused row switches among observed, flat, modeled and unpriced states.
G.db.vendors[765]=nil
G.setBook(82,{{unit=100,quantity=10}},true)
G.setBook(765,{{unit=10,quantity=10},{unit=40,quantity=10}},true)
G.restoreBooks()
G.refresh()
assert(recipeRow.chartLabel.text=="P5–95" and recipeRow.chartValues[1]==85 and recipeRow.chartValues[5]==55)
local chart=headers["Profit sensitivity"]
for _,line in ipairs(recipeRow.lines) do
    assert(line.shown and line.x1>=chart.x and line.x2<=chart.x+chart.width and line.x1<line.x2)
end
G.setBook(765,{{unit=10,quantity=20}},true)
G.refresh()
assert(recipeRow.chartMode=="P5–95" and recipeRow.lines[1].y1==recipeRow.lines[4].y2)
G.setBook(765,{{unit=10,quantity=20}},false)
G.refresh()
assert(recipeRow.chartMode=="±10%" and recipeRow.chartValues[1]==86 and recipeRow.chartValues[3]==85 and recipeRow.chartValues[5]==84)
G.setBook(82,{},true)
G.refresh()
assert(recipeRow.chartLabel.text=="No price" and rawget(recipeRow,"chartValues")==nil)
for _, line in ipairs(recipeRow.lines) do assert(not line.shown) end
G.setBook(82,{{unit=100,quantity=10}},true)
G.refresh()
for _, line in ipairs(recipeRow.lines) do assert(line.shown) end

-- Opening either house refreshes the selected recipe once, including when the AH is throttled.
local guid, faction, town, zone, ready = nil, "Horde", "", "", false
UnitGUID=function(unit) assert(unit=="npc") return guid end
UnitExists=function(unit) return unit=="npc" and faction~=nil end
UnitFactionGroup=function(unit) return unit=="npc" and faction or "Horde" end
GetSubZoneText=function() return town end
GetMinimapZoneText=GetSubZoneText
GetRealZoneText=function() return zone end
C_Map={GetAreaInfo=function(id) return ({[35]="Baie-du-Butin",[1637]="Orgrimmar"})[id] end}
local queries={}
C_AuctionHouse.IsThrottledMessageSystemReady=function() return ready end
C_AuctionHouse.SendSearchQuery=function(key) queries[#queries+1]=key.itemID end
C_AuctionHouse.HasFullOwnedAuctionResults=function() return false end
C_AuctionHouse.GetOwnedAuctions=function() error("owned auctions have not loaded") end
G.db.fee=1500 -- an old manual setting
onEvent(nil,"AUCTION_HOUSE_SHOW")
assert(panel.fee.text=="Faction • 5%" and G.refreshingPrices() and #queries==0)
ready=true
onEvent(nil,"AUCTION_HOUSE_THROTTLED_SYSTEM_READY")
onEvent(nil,"AUCTION_HOUSE_SHOW")
assert(#queries==1 and queries[1]==82 and panel.refresh.text=="Stop refresh")
onEvent(nil,"ITEM_SEARCH_RESULTS_UPDATED",{itemID=82})
assert(#queries==2 and queries[2]==765)
onEvent(nil,"COMMODITY_SEARCH_RESULTS_UPDATED",765)
assert(not G.refreshingPrices() and panel.refresh.text=="Refresh")
assert(panel.batchProfit.text=="Est. batch profit  "..G.shortMoney(panel.selectedDetail.batchProfit))
onEvent(nil,"AUCTION_HOUSE_CLOSED")
guid="Creature-0-1-2-3-9858-00001"
onEvent(nil,"AUCTION_HOUSE_SHOW")
assert(panel.fee.text=="Neutral • 15%" and #queries==3 and G.books[82]==nil)
onEvent(nil,"AUCTION_HOUSE_CLOSED")
assert(not G.refreshingPrices())
guid,faction,town=nil,nil,"Baie-du-Butin"
onEvent(nil,"AUCTION_HOUSE_SHOW")
assert(panel.fee.text=="Neutral • 15%" and #queries==4)
onEvent(nil,"AUCTION_HOUSE_CLOSED")
town,zone="","Orgrimmar"
onEvent(nil,"AUCTION_HOUSE_SHOW")
assert(panel.fee.text=="Faction • 5%" and #queries==5)
onEvent(nil,"AUCTION_HOUSE_CLOSED")
zone=""
onEvent(nil,"AUCTION_HOUSE_SHOW")
assert(panel.fee.text=="Est. fee • 5%" and #queries==6)
local saved=G.db.marketBooks[82]
onEvent(nil,"ITEM_SEARCH_RESULTS_UPDATED",{itemID=82})
assert(G.books[82] and G.db.marketBooks[82]==saved)
onEvent(nil,"AUCTION_HOUSE_CLOSED")
G.db.recipes={}
onEvent(nil,"AUCTION_HOUSE_SHOW")
assert(not G.refreshingPrices() and #queries==7 and panel.batchProfit.text=="")

-- Drive the row callbacks through Blizzard's foreground search, including reused reagent rows.
local itemNames = {[82]="Cerulean Dye", [765]="Silverleaf", [2449]="Earthroot"}
local browsed, searchText, category, shown = {}, "Previous search", nil, true
AuctionHouseFrameDisplayMode = {Buy="Buy", Sell="Sell"}
local displayMode = AuctionHouseFrameDisplayMode.Buy
C_Item.GetItemNameByID = function(id) return itemNames[id] end
local nameRequested
C_Item.RequestLoadItemDataByID = function(id) nameRequested=id end
local categories = {
    GetSelectedCategory=function() return category end,
    SetSelectedCategory=function(_, value) category=value end,
}
AuctionHouseFrame = {
    IsShown=function() return shown end,
    GetCategoriesList=function() return categories end,
    GetDisplayMode=function() return displayMode end,
    SetDisplayMode=function(_, mode)
        if mode~=displayMode then searchText="" end -- SearchBar:OnShow resets the box
        displayMode=mode
    end,
    SetSearchText=function(_, name)
        assert(displayMode==AuctionHouseFrameDisplayMode.Buy)
        searchText=name
    end,
    SearchBar={SearchBox={GetSearchString=function() return searchText end}, StartSearch=function()
        assert(displayMode==AuctionHouseFrameDisplayMode.Buy and not category)
        browsed[#browsed+1]=searchText -- same entry point as pressing Blizzard's Search button
    end},
}
local opened, results, full, keyLoaded, requestedPages = {}, {}, true, true, 0
C_AuctionHouse.GetBrowseResults=function() return results end
C_AuctionHouse.HasFullBrowseResults=function() return full end
C_AuctionHouse.GetItemKeyInfo=function(key) return keyLoaded and {itemName=itemNames[key.itemID]} or nil end
C_AuctionHouse.RequestMoreBrowseResults=function() requestedPages=requestedPages+1 end
AuctionHouseFrame.SelectBrowseResult=function(_, result)
    assert(displayMode==AuctionHouseFrameDisplayMode.Buy and keyLoaded)
    opened[#opened+1]=result
    displayMode="Listings"
end
G.db.recipes[81]={id=81,output=82,name="Brew potion",quantity=1,
    reagents={{id=765,quantity=1},{id=1,quantity=1},{id=2,quantity=1},{id=3,quantity=1},{id=2449,quantity=1}}}
G.refresh()
assert(#browsed==0)
recipeRow.scripts.OnClick(recipeRow)
assert(#browsed==1 and browsed[1]=="Cerulean Dye" and searchText==browsed[1] and panel.selectedDetail.recipe.id==81)
local dye={itemKey={itemID=82},minPrice=9600}
results={dye}
onEvent(nil,"AUCTION_HOUSE_BROWSE_RESULTS_UPDATED")
assert(#opened==1 and opened[1]==dye)
displayMode,category=AuctionHouseFrameDisplayMode.Sell,"Armor"
reagentRow.scripts.OnClick(reagentRow)
assert(#browsed==2 and browsed[2]=="Silverleaf" and searchText==browsed[2] and panel.selectedDetail.recipe.id==81)
-- An older response and an incomplete page must not select another item.
onEvent(nil,"AUCTION_HOUSE_BROWSE_RESULTS_UPDATED")
local herb={itemKey={itemID=765},minPrice=20}
full=false
onEvent(nil,"AUCTION_HOUSE_BROWSE_RESULTS_UPDATED")
onEvent(nil,"AUCTION_HOUSE_BROWSE_RESULTS_UPDATED")
assert(#opened==1 and requestedPages==1)
results,full,keyLoaded={dye,herb},true,false
onEvent(nil,"AUCTION_HOUSE_BROWSE_RESULTS_ADDED",{herb})
assert(#opened==1)
keyLoaded=true
onEvent(nil,"AUCTION_HOUSE_THROTTLED_SYSTEM_READY")
assert(#opened==2 and opened[2]==herb)
panel.more.scripts.OnClick()
assert(reagentRow.itemID==2449 and #browsed==2)
ready=false
panel.detailInfo.scripts.OnClick()
local oldRetry=deferred
reagentRow.scripts.OnClick(reagentRow)
ready=true
oldRetry()
assert(#browsed==2)
onEvent(nil,"AUCTION_HOUSE_THROTTLED_SYSTEM_READY")
assert(#browsed==3 and browsed[3]=="Earthroot" and searchText==browsed[3])
-- Editing the native search before the response arrives gives the player control.
searchText="Pea"
results={{itemKey={itemID=2449},minPrice=24}}
onEvent(nil,"AUCTION_HOUSE_BROWSE_RESULTS_UPDATED")
assert(#opened==2)
itemNames[2449]=nil
reagentRow.scripts.OnClick(reagentRow)
assert(#browsed==3 and nameRequested==2449)
itemNames[2449]="Terrestrine"
deferred()
assert(#browsed==4 and browsed[4]=="Terrestrine" and searchText==browsed[4])
-- Potion and scroll both match the name search. Open the potion with the server's real item key.
itemNames[250938]="Minor Frenzy Potion"
G.db.recipes[1251735]={id=1251735,name="Minor Frenzy Potion",output=250938,quantity=1,reagents={{id=2449,quantity=1}}}
G.refresh()
local potionRow
for _,region in ipairs(regions) do
    if rawget(region,"recipeID")==1251735 then potionRow=region end
end
potionRow.scripts.OnClick(potionRow)
local potion={itemKey={itemID=250938,itemLevel=0},minPrice=250}
local scroll={itemKey={itemID=250982},minPrice=50}
results={scroll,potion}
onEvent(nil,"ITEM_SEARCH_RESULTS_UPDATED",potion.itemKey)
ready=false
onEvent(nil,"AUCTION_HOUSE_BROWSE_RESULTS_UPDATED")
assert(#opened==2)
ready=true
onEvent(nil,"AUCTION_HOUSE_THROTTLED_SYSTEM_READY")
assert(#opened==3 and opened[3]==potion and #browsed==5)
assert(#queries==7 and purchases==1 and firmRequests==1)
panel.detailInfo.scripts.OnClick()
results={scroll}
onEvent(nil,"AUCTION_HOUSE_BROWSE_RESULTS_UPDATED")
assert(#opened==3 and panel.note.text:find("No matching listings",1,true))
onEvent(nil,"AUCTION_HOUSE_BROWSE_FAILURE")
assert(#opened==3 and panel.note.text:find("Click the item to retry",1,true))
ready=false
reagentRow.scripts.OnClick(reagentRow)
local beforeClose=deferred
onEvent(nil,"AUCTION_HOUSE_CLOSED")
ready,shown=true,false
beforeClose()
recipeRow.scripts.OnClick(recipeRow)
reagentRow.scripts.OnClick(reagentRow)
assert(#browsed==6 and #opened==3 and #queries==7)

-- The native commodity quantity uses the current batch shortage, including bank and mail.
shown,G.ahOpen=true,true
AuctionHouseFrameDisplayMode.CommoditiesBuy="CommoditiesBuy"
AuctionHouseFrameMixin={Event={CommoditiesQuantitySelectionChanged="QuantityChanged"}}
local listingID, nativeQuantity, available, pagesLoaded, pageRequests, fills = nil,1,20,true,0,{}
local display={GetQuantitySelected=function() return nativeQuantity end}
AuctionHouseFrame.CommoditiesBuyFrame={BuyDisplay=display,GetItemID=function() return listingID end}
AuctionHouseFrame.BuyDialog={IsShown=function() return false end}
C_AuctionHouse.GetItemKeyInfo=function(key) return {isCommodity=key.itemID~=83} end
C_AuctionHouse.HasSearchResults=function(key) return key.itemID==listingID end
C_AuctionHouse.HasFullCommoditySearchResults=function() return pagesLoaded end
C_AuctionHouse.RequestMoreCommoditySearchResults=function(id) assert(id==2449) pageRequests=pageRequests+1 end
AuctionHouseUtil={AggregateSearchResultsByQuantity=function(id, count)
    assert(id==listingID and display.resultsLoaded)
    return math.min(available,count)
end}
AuctionHouseFrame.SelectBrowseResult=function(_, result)
    listingID=result.itemKey.itemID
    displayMode=listingID==83 and "ItemBuy" or AuctionHouseFrameDisplayMode.CommoditiesBuy
    nativeQuantity,display.resultsLoaded=1,false
end
AuctionHouseFrame.TriggerEvent=function(_,event,count)
    assert(event=="QuantityChanged" and displayMode=="CommoditiesBuy" and display.resultsLoaded)
    nativeQuantity=count
    fills[#fills+1]=count
end
G.db.recipes={[81]={id=81,name="Test batch",output=82,quantity=1,reagents={{id=2449,quantity=2}}}}
G.db.autoBatch,G.db.includeBank=false,true
local bagCount=3
C_Item.GetItemCount=function(id) return id==2449 and bagCount or 0 end
G.db.bank[2449]={count=2,at=time()}
G.db.vendors[2449]={at=time(),copper=10}
G.receivedPurchase(2449,2)
G.show(AuctionHouseFrame)
edit(8)
assert(reagentRow.mat.id==2449 and reagentRow.mat.missing==9)
local function openAndLoad(row)
    row.scripts.OnClick(row)
    local poll=deferred
    results={{itemKey={itemID=row.itemID},minPrice=10}}
    onEvent(nil,"AUCTION_HOUSE_BROWSE_RESULTS_UPDATED")
    poll() -- the panel opens before the server supplies prices
    display.resultsLoaded=true
    return poll
end
local retry=openAndLoad(reagentRow)
assert(#fills==0)
auctionStub("StartCommoditiesPurchase",function() end)
auctionStub("CancelCommoditiesPurchase",function() end)
auctionStub("ConfirmCommoditiesPurchase",function() end)
C_AuctionHouse.StartCommoditiesPurchase(2449,9)
C_AuctionHouse.CancelCommoditiesPurchase()
assert(G.stock(2449).transit==2)
retry()
assert(nativeQuantity==9 and #fills==1)
C_AuctionHouse.StartCommoditiesPurchase(2449,1)
C_AuctionHouse.ConfirmCommoditiesPurchase(2449,1) -- the player changed the prefilled amount
retry=openAndLoad(reagentRow) -- reopen the reagent before its purchase has been acknowledged
retry()
assert(#fills==1 and G.stock(2449).transit==2)
onEvent(nil,"COMMODITY_PURCHASE_SUCCEEDED")
onEvent(nil,"COMMODITY_PURCHASED",2449,1)
retry()
assert(G.stock(2449).transit==3 and nativeQuantity==8 and nativeQuantity==reagentRow.mat.missing)
nativeQuantity=4
retry()
assert(nativeQuantity==4 and #fills==2)

G.db.autoBatch,G.db.maxBatch=true,5
gold=100
G.refresh()
assert(reagentRow.mat.need==10 and reagentRow.mat.missing==2)
available,pagesLoaded=1,false
retry=openAndLoad(reagentRow)
retry()
retry()
assert(pageRequests==1 and #fills==2)
pagesLoaded=true
retry()
assert(nativeQuantity==1 and fills[3]==1 and panel.note.text:find("Only 1 available",1,true))
bagCount=20
G.refresh()
assert(reagentRow.mat.missing==0)
retry=openAndLoad(reagentRow)
retry()
assert(nativeQuantity==0 and fills[4]==0)

retry=openAndLoad(reagentRow)
nativeQuantity=7 -- the player edits the quantity before the delayed prefill
retry()
assert(nativeQuantity==7 and #fills==4)
retry=openAndLoad(reagentRow)
openAndLoad(recipeRow)() -- a product click takes precedence; products keep the native default
retry()
assert(listingID==82 and nativeQuantity==1 and #fills==4)
G.db.recipes[81].reagents={{id=83,quantity=1}}
itemNames[83]="Whole lot"
G.refresh()
openAndLoad(reagentRow)()
assert(displayMode=="ItemBuy" and #fills==4 and purchases==1 and firmRequests==1)

-- The native Buyout and Bid buttons share PlaceBid. Only the confirmed full-price lot goes in Mail.
local lot={auctionID=187,itemKey={itemID=83},buyoutAmount=100,quantity=7}
AuctionHouseFrame.ItemBuyFrame={ItemList={GetSelectedEntry=function() return lot end}}
C_AuctionHouse.GetAuctionInfoByID=function() return nil end
auctionStub("PlaceBid",function() end)
C_AuctionHouse.PlaceBid(187,50)
onEvent(nil,"AUCTION_HOUSE_PURCHASE_COMPLETED",187)
assert(G.stock(83).transit==0)
C_AuctionHouse.PlaceBid(187,100)
C_AuctionHouse.PlaceBid(187,100) -- one auction ID can be won only once
lot=nil -- the listing can disappear before its receipt, or the player can select another item
onEvent(nil,"AUCTION_HOUSE_PURCHASE_COMPLETED",186)
assert(G.stock(83).transit==0)
onEvent(nil,"AUCTION_HOUSE_PURCHASE_COMPLETED",187)
onEvent(nil,"AUCTION_HOUSE_PURCHASE_COMPLETED",187)
assert(G.stock(83).transit==7)
-- The cached search row also supplies an exact lot size if the selection changed at confirmation.
C_AuctionHouse.GetAuctionInfoByID=function() return {itemKey={itemID=83},buyoutAmount=60} end
C_AuctionHouse.GetNumItemSearchResults=function() return 1 end
C_AuctionHouse.GetItemSearchResultInfo=function() return {auctionID=188,itemKey={itemID=83},buyoutAmount=60,quantity=3} end
C_AuctionHouse.PlaceBid(188,60)
onEvent(nil,"AUCTION_HOUSE_PURCHASE_COMPLETED",188)
assert(G.stock(83).transit==10)

-- A late second notification for the previous purchase must not settle a new identical submission.
C_AuctionHouse.ConfirmCommoditiesPurchase(701,4)
onEvent(nil,"COMMODITY_PURCHASED",701,4)
C_AuctionHouse.ConfirmCommoditiesPurchase(701,4)
onEvent(nil,"COMMODITY_PURCHASE_SUCCEEDED")
assert(G.stock(701).transit==4)
onEvent(nil,"COMMODITY_PURCHASE_FAILED")
assert(G.stock(701).transit==4)
C_AuctionHouse.ConfirmCommoditiesPurchase(701,4)
onEvent(nil,"COMMODITY_PURCHASE_SUCCEEDED")
C_AuctionHouse.ConfirmCommoditiesPurchase(701,4)
onEvent(nil,"COMMODITY_PURCHASED",701,4)
assert(G.stock(701).transit==8)
onEvent(nil,"COMMODITY_PURCHASED",701,4)
assert(G.stock(701).transit==12)
G.captureDesktopInventory()
assert(G.db.inventory[701].transit==12)
C_Item.GetItemCount=function(id) return id==701 and 12 or 0 end
onEvent(nil,"BAG_UPDATE_DELAYED")
assert(G.stock(701).bags==12 and G.stock(701).transit==0)
