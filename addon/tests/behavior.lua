local G, folder = ...
local function loadModule(name) assert(loadfile(folder .. name .. ".lua"))("GoblinBI",G) end
local levels = {{unit=9,quantity=99},{unit=30,quantity=1}}
assert(G.weightedPrice(levels,95) == 9)
assert(G.weightedPrice(levels,100) == 30)
assert(G.weightedPrice({},50) == nil)
assert(G.economics(1,nil,500,4) == nil)
assert(G.economics(1,10,500,nil) == nil)
assert(G.acceptQuote(21,2,12,10,5,100))
assert(not G.acceptQuote(22,2,12,10,5,100))
assert(not G.acceptQuote(21,2,10,10,5,100))
assert(not G.acceptQuote(21,2,12,10,5,20))
assert(not G.acceptQuote(1,1,0,nil,0,100))

local clock, gold, bags = 1000, 120, 2
time = function() return clock end
GetTime = time
date = os.date
GetMoney = function() return gold end
C_Item = {GetItemCount = function(_,bank) return bank and bags + 3 or bags end}
C_AuctionHouse = {}
local AH, calls = C_AuctionHouse, {}
AH.MakeItemKey = function(id) return {itemID=id} end
AH.IsThrottledMessageSystemReady = function() return true end
AH.SendSearchQuery = function() calls.search=(calls.search or 0)+1 end
AH.GetNumCommoditySearchResults = function() return 1 end
AH.GetCommoditySearchResultInfo = function() return {quantity=4,numOwnerItems=0,unitPrice=10} end
AH.HasFullCommoditySearchResults = function() return true end
AH.GetNumItemSearchResults = function() return 1 end
local stackPrice = 17
AH.GetItemSearchResultInfo = function() return {quantity=2,buyoutAmount=stackPrice,auctionID=31} end
AH.HasFullItemSearchResults = function() return true end
AH.StartCommoditiesPurchase = function() calls.quote=(calls.quote or 0)+1 end
AH.ConfirmCommoditiesPurchase = function() calls.buy=(calls.buy or 0)+1 end
AH.CancelCommoditiesPurchase = function() calls.cancel=(calls.cancel or 0)+1 end
AH.GetQuoteDurationRemaining = function() return 3 end
AH.PlaceBid = function(id,total) assert(id==31 and total==17) calls.bid=(calls.bid or 0)+1 end
G.db={vendors={},bank={},fee=500,unitCap=11,slippage=10,includeBank=false}
G.itemName=tostring
G.ahOpen=true
loadModule("Inventory")
loadModule("Market")
loadModule("AuctionHouse")
G.bankOpen=true
assert(G.stock(7).owned==2 and G.stock(7).bank==3)
G.bankOpen=false
G.db.includeBank=true
assert(G.stock(7).owned==5 and G.stock(7).bankAt==1000)
G.db.includeBank=false
local r={output=2,quantity=2,reagents={{id=7,quantity=3}}}
assert(G.evaluate(r,1).profit==nil)
G.setBook(2,{{unit=75,quantity=1}},true)
G.setBook(7,{{unit=10,quantity=3}},true)
local estimate=G.evaluate(r,2)
assert(estimate.profit==113 and estimate.cash==40 and estimate.cost==30)
assert(G.affordable(estimate,9)==0 and G.affordable(estimate,10)==1)
G.db.vendors[7]={copper=8,at=clock}
assert(G.evaluate(r,2).cash==32)
G.db.vendors={}
G.searchItem(7,5)
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",7)
assert(G.quoteAction()==nil and not calls.quote)
G.searchItem(7,3)
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",7)
assert(G.quoteAction()=="Request firm quote" and not calls.quote)
G.clickQuote()
assert(calls.quote==1 and not calls.buy)
G.auctionEvent("COMMODITY_PRICE_UPDATED",10,30)
assert(G.quoteAction()=="Confirm purchase")
G.auctionEvent("COMMODITY_PRICE_UPDATED",11,32)
assert(not G.quoteAction() and not calls.buy)
G.searchItem(7,3)
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",7)
G.clickQuote()
G.auctionEvent("COMMODITY_PRICE_UPDATED",10,30)
G.clickQuote()
assert(calls.buy==1 and G.stock(7).transit==0)
G.auctionEvent("COMMODITY_PURCHASED",8,3)
assert(G.stock(7).transit==0)
G.auctionEvent("COMMODITY_PURCHASED",7,3)
assert(G.stock(7).transit==3)
bags=5
G.reconcileBags()
assert(G.stock(7).transit==0)
G.searchItem(8,1)
G.auctionEvent("ITEM_SEARCH_RESULTS_UPDATED",{itemID=8})
assert(G.quoteAction()=="Confirm purchase" and not calls.bid)
stackPrice=18
G.clickQuote()
assert(not calls.bid)
stackPrice=17
G.searchItem(8,1)
G.auctionEvent("ITEM_SEARCH_RESULTS_UPDATED",{itemID=8})
G.clickQuote()
G.auctionEvent("AUCTION_HOUSE_PURCHASE_COMPLETED",99)
assert(G.stock(8).transit==0)
G.auctionEvent("AUCTION_HOUSE_PURCHASE_COMPLETED",31)
assert(calls.bid==1 and G.stock(8).transit==2)
G.searchItem(7,2)
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",7)
G.clickQuote()
G.auctionEvent("COMMODITY_PRICE_UPDATED",10,20)
AH.GetQuoteDurationRemaining = function() return 0 end
G.clickQuote()
assert(calls.buy==1 and not G.quoteAction())
G.searchItem(7,2)
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",7)
gold=1
G.clickQuote()
assert(not G.quoteAction() and calls.buy==1)
clock=1701
assert(G.price(2,false)==nil)

Enum={CraftingReagentType={Basic=1}}
G.db.recipes={}
G.profOpen=true
local linked=false
C_TradeSkillUI={
    GetAllRecipeIDs=function() return {10,11,12} end,
    IsTradeSkillLinked=function() return linked end,
    IsTradeSkillReady=function() return true end,
    GetBaseProfessionInfo=function() return {professionID=171} end,
    GetRecipeInfo=function(id) return {learned=id~=11,name="Test recipe"} end,
    GetRecipeSchematic=function(id)
        local slot={reagentType=1,reagents={{itemID=7}},quantityRequired=3}
        if id==12 then slot.reagents[2]={itemID=8} end
        return {outputItemID=2,quantityMin=2,reagentSlotSchematics={slot}}
    end,
    GetRecipeCooldown=function() return 3600,false,0,1 end,
}
loadModule("Profession")
G.captureProfession()
assert(G.db.recipes[10].quantity==2 and G.db.recipes[10].readyAt==5301)
assert(not G.db.recipes[11] and not G.db.recipes[12])
G.db.includeAlts=false
local exportData=G.planningJSON()
assert(exportData:find('"known":[10]',1,true) and exportData:find('"bankAsOf":null',1,true))
assert(exportData:find('"2":{"bags":5,"bank":0,"alts":0,"auctions":0}',1,true))
G.db.recipes={}
linked=true
G.captureProfession()
assert(not next(G.db.recipes))
