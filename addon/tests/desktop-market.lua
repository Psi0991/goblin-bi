local _, folder = ...
local G = {db={fee=500,vendors={}}}
local now, region, faction, rules = 10000, 1, "Horde", {}
time = function() return now end
GetCurrentRegion = function() return region end
UnitFactionGroup = function() return faction end
Enum.GameRule = {PvPRuleset=1,RPRuleset=2,HardcoreRuleset=3}
C_GameRules = {IsGameRuleActive=function(rule) return rules[rule] or false end}
Auctionator, Auctioneer = nil, nil
G.stock = function() return {owned=0,transit=0} end
assert(loadfile(folder .. "Economics.lua"))("GoblinBI",G)
assert(loadfile(folder .. "Market.lua"))("GoblinBI",G)
G.desktopMarket = {region="us",ruleset=2,house=114,at=9000,items={
    [5]={9000,"10:1:0,12:5:57,"}, [7]={9100,"10:5:0,12:1:0,"},
}}
local row = G.evaluate({output=7,quantity=1,reagents={{id=5,quantity=3}}},1)
assert(row.sale==10 and row.saleSource:find("Desktop AH",1,true))
assert(row.cash==57 and G.affordable(row,56,5)==0 and G.affordable(row,57,5)==1)
assert(G.price(7,true,95)==12 and G.price(77,false)==nil)
G.db.vendors[5]={copper=9,at=now}
assert(G.evaluate(row.recipe,1).cash==27)
G.db.vendors={}
-- A newer observation, including a known empty or partial search, survives a reload.
now=9100
G.setBook(7,{},true)
now=10000
G.restoreBooks()
local price, source = G.price(7,false)
assert(not price and source:sub(1,3)=="AH ")
G.setBook(7,{{unit=20,quantity=1}},false)
assert(G.price(7,false)==20 and G.price(7,true,95)==nil)
G.invalidateBook(7,500)
assert(not G.price(7,false))
-- A later Blizzard publication wins over an older native search.
now=8999
G.setBook(5,{{unit=1,quantity=1}},true)
now=10000
assert(G.price(5,false)==10)
for _, mismatch in ipairs({"faction","neutral","region","pvp","rp","hardcore","unknown"}) do
    faction = mismatch=="faction" and "Alliance" or "Horde"
    G.db.fee = mismatch=="neutral" and 1500 or 500
    region = mismatch=="region" and 3 or 1
    rules = {[1]=mismatch=="pvp", [2]=mismatch=="rp", [3]=mismatch=="hardcore"}
    G.db.feeDetected = mismatch~="unknown"
    assert(not G.price(5,false), mismatch)
end
G.db.feeDetected=true
now=16201
assert(not G.price(5,false))
-- Once the publication expires, the original aggregate fallback is available again.
Auctionator={API={v1={GetAuctionAgeByItemID=function() return 0 end, GetAuctionPriceByItemID=function() return 42 end}}}
assert(G.price(5,false)==42)
