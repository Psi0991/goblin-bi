local _, G = ...

local function integer(value)
    return type(value) == "number" and value >= 0 and value == math.floor(value)
end

function G.economics(output, sale, fee, cost)
    if not integer(output) or output < 1 or not integer(sale)
        or not integer(fee) or fee >= 10000 or not integer(cost) then return nil end
    local gross = output * sale
    local net = gross - math.floor(gross * fee / 10000)
    -- net(gross) = ceil(gross * retained). Solve the strict lower bound at cost - 1.
    local breakEven = 0
    if cost > 0 then
        breakEven = math.floor((cost - 1) * 10000 / ((10000 - fee) * output)) + 1
    end
    return {
        netRevenue = net, profit = net - cost, breakEven = breakEven,
        roi = cost > 0 and (net - cost) / cost or nil,
    }
end

function G.weightedPrice(sortedLevels, percentile)
    local units = 0
    for _, level in ipairs(sortedLevels) do units = units + level.quantity end
    if units == 0 then return nil end
    local target = math.max(1, math.ceil(units * percentile / 100))
    for _, level in ipairs(sortedLevels) do
        target = target - level.quantity
        if target <= 0 then return level.unit end
    end
end

-- Return the cheapest outlay, first auction and units bought (including stack surplus).
function G.purchaseCost(levels, needed, vendor)
    local units, lots = {}, {}
    for _, level in ipairs(levels) do
        if vendor and level.unit > vendor then break end
        if level.total and level.quantity > 1 then lots[#lots+1] = level
        else units[#units+1] = level end
    end
    local function fill(n)
        local cash, first = 0, nil
        for _, level in ipairs(units) do
            if n == 0 then break end
            local take = math.min(n, level.quantity)
            first = first or level.auctionID
            cash, n = cash + take * level.unit, n - take
        end
        if n == 0 then return cash, first end
        if vendor then return cash + vendor*n, first end
    end
    local best, first = fill(needed)
    local bestUnits = best and needed
    if #lots == 0 then return best, first, bestUnits end
    -- Keep one cheapest combination per quantity. Descending quantities keep
    -- each indivisible lot available once; surplus units can cover the last lot.
    local costs, firstLot = {[0]=0}, {}
    local reachable = 0
    local coveredByLots = 0
    for _, lot in ipairs(lots) do
        if not best or lot.total <= best then
            for n = math.min(needed-1, reachable), 0, -1 do
                if costs[n] then
                    local nextN, nextCost = math.min(needed, n + lot.quantity), costs[n] + lot.total
                    if not costs[nextN] or nextCost < costs[nextN] then
                        costs[nextN], firstLot[nextN] = nextCost, firstLot[n] or lot.auctionID
                        if nextN == needed then coveredByLots = n + lot.quantity end
                    end
                end
            end
            reachable = math.min(needed, reachable + lot.quantity)
        end
    end
    for n, cost in pairs(costs) do
        if n > 0 and (not best or cost < best) then
            local rest = fill(needed-n)
            if rest and (not best or cost + rest < best) then
                best, first = cost + rest, firstLot[n]
                bestUnits = n == needed and coveredByLots or needed
            end
        end
    end
    return best, first, bestUnits
end

-- Re-check the entire transaction in copper at the hardware click boundary.
function G.acceptQuote(total, units, money)
    if not integer(total) or total < 1 or not integer(units) or units < 1
        or not integer(money) then
        return false, "Invalid auction quote."
    end
    if total > money then
        return false, "This offer costs " .. G.shortMoney(total) .. ". You have " .. G.shortMoney(money) .. "."
    end
    return true
end

function G.shortMoney(value)
    if value == nil then return "—" end
    local v = math.abs(value)
    local gold, silver, copper = math.floor(v / 10000), math.floor(v / 100) % 100, v % 100
    local text
    if gold > 0 then text = string.format("%dg %02ds %02dc", gold, silver, copper)
    elseif silver > 0 then text = string.format("%ds %02dc", silver, copper)
    else text = copper .. "c" end
    return (value < 0 and "-" or "") .. text
end
