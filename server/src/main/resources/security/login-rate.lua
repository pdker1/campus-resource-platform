local op = ARGV[1]
local now = tonumber(ARGV[2])
if op == 'CLEAR' then redis.call('DEL', KEYS[1], KEYS[2]); return 0 end
local wait = redis.call('PTTL', KEYS[2])
if wait > 0 then return math.ceil(wait / 1000) end
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - 600000)
if op == 'FAIL' then
  redis.call('ZADD', KEYS[1], now, ARGV[3])
  redis.call('PEXPIRE', KEYS[1], 600000)
  if redis.call('ZCARD', KEYS[1]) >= 5 then
    redis.call('SET', KEYS[2], '1', 'PX', 300000)
    redis.call('DEL', KEYS[1])
    return 300
  end
end
return 0
