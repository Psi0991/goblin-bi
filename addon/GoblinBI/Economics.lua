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

-- Re-check the entire transaction in copper at the hardware click boundary.
function G.acceptQuote(total, units, limit, reference, slippage, money)
    if not integer(total) or total < 1 or not integer(units) or units < 1
        or not integer(limit) or limit < 1 or not integer(slippage) or slippage > 100
        or not integer(money) or total > money or total > units * limit then return false end
    return reference == nil or (integer(reference)
        and total <= math.floor(reference * units * (100 + slippage) / 100))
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
