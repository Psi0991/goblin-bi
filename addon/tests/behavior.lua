local G, folder = ...
local function loadModule(name) assert(loadfile(folder .. name .. ".lua"))("GoblinBI",G) end
local levels = {{unit=9,quantity=99},{unit=30,quantity=1}}
assert(G.weightedPrice(levels,95) == 9)
assert(G.weightedPrice(levels,100) == 30)
assert(G.weightedPrice({},50) == nil)
assert(G.economics(1,nil,500,4) == nil)
assert(G.economics(1,10,500,nil) == nil)
assert(G.acceptQuote(21,2,21))
assert(not G.acceptQuote(21,2,20))
assert(not G.acceptQuote(1,0,100))
assert(not G.acceptQuote(0,1,100))

local clock, gold, bags = 1000, 120, 2
time = function() return clock end
GetTime = time
C_Timer = { After=function() end }
date = os.date
GetMoney = function() return gold end
C_Item = {GetItemCount = function(_,bank) return bank and bags + 3 or bags end}
C_AuctionHouse = {}
Enum={AuctionHouseSortOrder={Price=0}}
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
assert(estimate.profit==113 and estimate.cash==nil and estimate.cost==30) -- only three of four missing units listed
assert(estimate.batchProfit==nil)
assert(G.affordable(estimate,9)==0 and G.affordable(estimate,10)==1)
assert(G.affordable(estimate,1000)==1)
G.db.vendors[7]={copper=8,at=clock}
assert(G.evaluate(r,2).cash==32)
assert(G.evaluate(r,2).batchProfit==238)
G.db.vendors={}
G.setBook(7,{{unit=10,quantity=2},{unit=15,quantity=2}},true)
assert(G.evaluate(r,2).cash==50 and G.evaluate(r,2).batchProfit==216)
G.setBook(7,{{unit=9,total=54,quantity=6,auctionID=90}},true)
assert(G.evaluate(r,2).cash==54 and G.evaluate(r,2).batchProfit==232)
G.db.fee=1500
assert(G.evaluate(r,2).batchProfit==202)
G.db.fee=500
G.setBook(7,{{unit=10,quantity=3}},true)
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

Enum.CraftingReagentType={Basic=1}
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
C_Spell = {GetSpellLevelLearned=function(id) return id==11 and 24 or 0 end}
UnitLevel = function(unit) assert(unit=="player"); return 18 end
G.captureProfession()
assert(G.db.professions[171].learnLevels[11]==24 and not G.db.professions[171].learnLevels[10])
assert(G.db.recipes[10].quantity==2 and G.db.recipes[10].readyAt==5301)
assert(not G.db.recipes[11] and not G.db.recipes[12])
G.db.includeAlts=false
local exportData=G.planningJSON()
assert(exportData:find('"characterLevel":18',1,true))
assert(exportData:find('"known":[10]',1,true) and exportData:find('"bankAsOf":null',1,true))
assert(exportData:find('"2":{"bags":5,"bank":0,"alts":0,"auctions":0}',1,true))
G.db.recipes={}
linked=true
G.captureProfession()
assert(not next(G.db.recipes))

linked=false
G.captureProfession()
assert(G.db.professions[171].known[10] and G.db.professions[171].known[12])
assert(not G.db.professions[171].known[11])
C_Container = { GetContainerNumSlots=function(bag) return bag==0 and 1 or 0 end,
    GetContainerItemID=function() return 99 end }
C_Item.GetItemNameByID=function(id) return "Item " .. id end
AH.GetOwnedAuctions=function() return {{status=1, itemKey={itemID=88}, quantity=7}} end
Enum.AuctionStatus={Active=1}
G.captureOwnedAuctions()
G.ahOpen=false
local onEvent, registered = nil, {}
CreateFrame = function()
    return { RegisterEvent=function(_, event) registered[event]=true end, SetScript=function(_, _, handler) onEvent=handler end }
end
loadModule("Core")
gold=0
onEvent(nil, "PLAYER_LOGIN")
gold=49961
onEvent(nil, "PLAYER_ENTERING_WORLD")
assert(G.db.characterLevel==18 and registered.PLAYER_LEVEL_UP)
onEvent(nil, "PLAYER_LEVEL_UP",19)
assert(G.db.characterLevel==19)
G.captureDesktopInventory()
assert(G.db.syncVersion==1 and G.db.savedAt==clock and G.db.capital==gold)
assert(G.db.inventory[99].bags==bags and G.db.itemNames[99]=="Item 99")
assert(G.db.inventory[88].auctions==7 and G.db.inventory[7].bank==3)
assert(G.db.marketBooks[8].levels[1].total==17 and G.db.marketBooks[8].fee==500)
gold=40123
onEvent(nil, "PLAYER_MONEY")
gold=0
onEvent(nil, "PLAYER_LOGOUT")
assert(G.db.characterLevel==19)
assert(G.db.capital==40123, "logout must preserve the last observed wallet")
onEvent(nil, "PLAYER_LOGIN")
assert(G.db.capital==0, "a character can log in with an empty wallet")
gold=61
onEvent(nil, "PLAYER_MONEY")
gold=0
onEvent(nil, "PLAYER_MONEY")
onEvent(nil, "PLAYER_LOGOUT")
assert(G.db.capital==0, "spending the last copper must survive logout")

-- The wallet covers the combined shortages after owned and already-paid stock.
G.db.vendors={}
G.db.maxBatch=100
G.setBook(17,{{unit=10,quantity=1},{unit=15,quantity=3}},true)
G.setBook(18,{{unit=7,quantity=9}},true)
local batchRecipe={output=2,quantity=1,reagents={{id=17,quantity=2},{id=18,quantity=1}}}
local function batchAt(money)
    return G.affordable(G.evaluate(batchRecipe,1),money)
end
bags=2
assert(batchAt(0)==1 and batchAt(24)==1 and batchAt(25)==2 and batchAt(61)==2 and batchAt(62)==3)
assert(batchAt(9999)==3)
G.db.maxBatch=2
assert(batchAt(9999)==2)
G.db.maxBatch=100
G.setBook(17,{},true)
assert(batchAt(9999)==1)
G.receivedPurchase(17,2)
assert(batchAt(0)==2)
G.db.vendors[17]={copper=5,at=clock}
assert(batchAt(16)==2 and batchAt(17)==3)
-- Whole stacks cost their full buyout; two small lots can beat the cheapest unit price.
local lots={{unit=2,total=20,auctionID=1,quantity=10},{unit=3,total=6,auctionID=2,quantity=2},
    {unit=4,total=4,auctionID=3,quantity=1}}
assert(G.purchaseCost(lots,1)==4 and G.purchaseCost(lots,3)==10 and G.purchaseCost(lots,4)==20)
assert(G.purchaseCost(lots,15)==nil and G.purchaseCost(lots,4,3)==12)

-- A refresh waits for throttle readiness, deduplicates item IDs and never arms a purchase.
G.ahOpen=true
G.db.recipes={[10]={id=10,name="Test recipe",output=2,reagents={{id=7,quantity=1},{id=7,quantity=1}}}}
G.profOpen=false
local timer,ready,lastSearch
C_Timer.After=function(_, callback) timer=callback end
AH.IsThrottledMessageSystemReady=function() return ready end
AH.SendSearchQuery=function(key) lastSearch=key.itemID end
local quoted,bought,bid=calls.quote,calls.buy,calls.bid
G.refreshObservations(10)
assert(G.refreshingPrices() and not lastSearch and G.db.capital==GetMoney())
ready=true
timer()
assert(lastSearch==2)
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",7) -- unrelated result
timer()
assert(lastSearch==2)
G.auctionEvent("ITEM_SEARCH_RESULTS_UPDATED",{itemID=2})
timer()
assert(lastSearch==7)
local depthPages=0
AH.HasFullCommoditySearchResults=function() return false end
AH.RequestMoreCommoditySearchResults=function(id) assert(id==7) depthPages=depthPages+1 end
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",7)
assert(G.refreshingPrices() and depthPages==1)
AH.HasFullCommoditySearchResults=function() return true end
G.auctionEvent("COMMODITY_SEARCH_RESULTS_ADDED",7)
assert(not G.refreshingPrices() and G.quoteAction()==nil and G.books[7].levels[1].unit==10)
assert(calls.quote==quoted and calls.buy==bought and calls.bid==bid)
G.refreshObservations(10)
local stoppedTimer=timer
G.refreshObservations(10)
assert(not G.refreshingPrices())
G.refreshObservations(10)
stoppedTimer()
assert(G.refreshingPrices())
clock=clock+31
timer()
assert(not G.refreshingPrices())
G.refreshObservations(10)
G.ahOpen=false
G.auctionEvent("AUCTION_HOUSE_CLOSED")
timer()
assert(not G.refreshingPrices())
G.refreshObservations(10)
assert(G.status:find("Character refreshed",1,true))

-- One Quote click survives a busy house, even if another addon's results arrive first.
G.ahOpen, gold, ready = true, 120, false
local searches = {}
AH.SendSearchQuery=function(key) searches[#searches+1]=key.itemID end
local readyEvent = "AUCTION_HOUSE_THROTTLED_SYSTEM_READY"
assert(registered[readyEvent])
G.searchItem(7,3)
local waitingTimer = timer
G.searchItem(7,3)
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",7)
G.auctionEvent("AUCTION_HOUSE_SHOW_ERROR")
onEvent(nil,readyEvent)
assert(#searches==0 and G.status:find("Queued",1,true) and not G.quoteAction())
clock, ready = clock+60, true
onEvent(nil,readyEvent)
onEvent(nil,readyEvent)
waitingTimer()
G.searchItem(7,3)
assert(#searches==1 and searches[1]==7)
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",7)
local action, offer = G.quoteAction()
assert(action=="Request firm quote" and offer.units==3 and offer.total==30)
assert(calls.quote==quoted and calls.buy==bought and calls.bid==bid)
G.clickQuote()
assert(calls.quote==quoted+1 and calls.buy==bought)
G.stopQuote()

-- A new selection replaces the queued item. Polling works if no ready event arrives.
ready=false
G.searchItem(7,1)
local oldTimer=timer
G.searchItem(8,0)
ready=true
oldTimer()
assert(#searches==1)
timer()
assert(#searches==2 and searches[2]==8)
G.auctionEvent("ITEM_SEARCH_RESULTS_UPDATED",{itemID=8})
assert(not G.quoteAction() and G.status=="Listing prices refreshed.")

-- Cancellation, timeouts and closing the house all invalidate pending callbacks.
ready=false
G.searchItem(7,1)
G.stopQuote("Quote cancelled.")
ready=true
timer()
onEvent(nil,readyEvent)
assert(G.status=="Quote cancelled." and #searches==2)
ready=false
G.searchItem(7,1)
clock=clock+91
ready=true
onEvent(nil,readyEvent)
timer()
assert(G.status:find("Click Quote to retry",1,true) and #searches==2)
G.searchItem(7,1)
clock=clock+31
timer()
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",7)
assert(G.status:find("No search results arrived",1,true) and not G.quoteAction() and #searches==3)
ready=false
G.searchItem(7,1)
G.ahOpen=false
G.auctionEvent("AUCTION_HOUSE_CLOSED")
ready=true
timer()
onEvent(nil,readyEvent)
assert(#searches==3 and calls.buy==bought and calls.bid==bid)

-- A later whole lot can cost less to fill the batch despite a higher per-unit price.
G.ahOpen=true
local rows = {{auctionID=91,quantity=20,buyoutAmount=100}}
local full, pages = false, 0
AH.GetNumItemSearchResults=function() return #rows end
AH.GetItemSearchResultInfo=function(_,i) return rows[i] end
AH.HasFullItemSearchResults=function() return full end
AH.RequestMoreItemSearchResults=function(key) assert(key.itemID==8) pages=pages+1 end
G.searchItem(8,2)
G.auctionEvent("ITEM_SEARCH_RESULTS_UPDATED",{itemID=8})
assert(not G.quoteAction() and pages==1)
rows[2]={auctionID=92,quantity=2,buyoutAmount=18}
full=true
G.auctionEvent("ITEM_SEARCH_RESULTS_ADDED",{itemID=8})
local buy, lot = G.quoteAction()
assert(buy=="Confirm purchase" and lot.auctionID==92 and lot.total==18)
rows[3]={auctionID=93,quantity=2,buyoutAmount=15}
G.clickQuote()
assert(not G.quoteAction() and calls.bid==bid and G.status:find("cheapest available lot changed",1,true))

assert(registered.COMMODITY_PURCHASE_SUCCEEDED)
AH.GetQuoteDurationRemaining=function() return 8 end
local function submitCommodity(id, units)
    G.searchItem(id,units)
    G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",id)
    assert(G.quoteAction()=="Request firm quote")
    G.clickQuote()
    G.auctionEvent("COMMODITY_PRICE_UPDATED",10,units*10)
    assert(G.quoteAction()=="Confirm purchase")
    G.clickQuote()
end

-- A missing receipt may hold another purchase briefly, but never a search.
submitCommodity(112,3)
local receiptTimeout, submitted = timer, calls.buy
G.searchItem(113,2)
G.auctionEvent("COMMODITY_SEARCH_RESULTS_UPDATED",113)
assert(searches[#searches]==113 and not G.quoteAction())
G.clickQuote()
assert(calls.buy==submitted and G.stock(112).transit==0)
clock=clock+15
receiptTimeout()
assert(G.quoteAction()=="Request firm quote" and G.stock(112).transit==0 and calls.buy==submitted)
-- The player collected two before the delayed itemized receipt. Only one is still in the mail.
bags=bags+2
onEvent(nil,"COMMODITY_PURCHASED",112,3)
onEvent(nil,"COMMODITY_PURCHASE_SUCCEEDED")
receiptTimeout()
assert(G.stock(112).transit==1 and G.quoteAction()=="Request firm quote")

-- A failed or foreign purchase supplies no inventory. Synchronous success survives the API return.
submitCommodity(113,2)
onEvent(nil,"COMMODITY_PURCHASE_FAILED")
onEvent(nil,"COMMODITY_PURCHASE_SUCCEEDED")
assert(G.stock(113).transit==0)
AH.ConfirmCommoditiesPurchase=function()
    G.auctionEvent("COMMODITY_PURCHASE_SUCCEEDED")
end
submitCommodity(113,2)
assert(G.stock(113).transit==2 and G.status:find("Purchased",1,true))
G.auctionEvent("COMMODITY_PURCHASED",113,2)
assert(G.stock(113).transit==2)

-- A late receipt can arrive after a second submission. An unlabelled success alone is ambiguous.
AH.ConfirmCommoditiesPurchase=function() end
submitCommodity(114,3)
timer()
submitCommodity(114,2)
bags=bags+2
G.reconcileBags()
G.auctionEvent("COMMODITY_PURCHASE_SUCCEEDED")
assert(G.stock(114).transit==0)
G.auctionEvent("COMMODITY_PURCHASED",114,2)
G.auctionEvent("COMMODITY_PURCHASED",114,3)
assert(G.stock(114).transit==3)

-- Restore only recent listings for the selected house which haven't been consumed by a purchase.
G.db.marketBooks={
    [201]={fee=500,at=clock-600,levels={{unit=20,quantity=2}},full=true},
    [202]={fee=500,at=clock-601,levels={},full=true},
    [203]={fee=1500,at=clock,levels={},full=true},
    [204]={fee=500,at=clock,levels={},full=true,purchased=true}}
G.restoreBooks()
assert(G.price(201,true,95)==20 and not G.books[202] and not G.books[203] and not G.books[204])
G.db.fee=1500
G.restoreBooks()
assert(G.books[203] and not G.books[201])
