local op = ARGV[1]
local now = tonumber(ARGV[2])
if op == 'PREPARE' then
  if redis.call('EXISTS', KEYS[2]) == 1 then return -1 end
  local wait = redis.call('PTTL', KEYS[3])
  if wait > 0 then return math.ceil(wait / 1000) end
  redis.call('HSET', KEYS[2], 'instance', ARGV[3], 'digest', ARGV[4])
  return 0
end
if op == 'ACTIVATE' then
  if redis.call('HGET', KEYS[1], 'instance') == ARGV[3] then return 1 end
  if redis.call('HGET', KEYS[2], 'instance') ~= ARGV[3] then return 0 end
  redis.call('DEL', KEYS[1])
  redis.call('HSET', KEYS[1], 'instance', ARGV[3], 'digest', redis.call('HGET', KEYS[2], 'digest'), 'failures', '0', 'state', 'ACTIVE')
  redis.call('PEXPIRE', KEYS[1], 300000)
  redis.call('SET', KEYS[3], '1', 'PX', 60000)
  redis.call('DEL', KEYS[2])
  return 1
end
if op == 'ABORT' then
  if redis.call('HGET', KEYS[2], 'instance') == ARGV[3] then redis.call('DEL', KEYS[2]) end
  return 1
end
if op == 'CONSUME' then
  if redis.call('HGET', KEYS[1], 'state') ~= 'ACTIVE' or redis.call('PTTL', KEYS[1]) <= 0 then return 0 end
  if redis.call('HGET', KEYS[1], 'digest') ~= ARGV[3] then
    local count = redis.call('HINCRBY', KEYS[1], 'failures', 1)
    if count >= 5 then redis.call('HSET', KEYS[1], 'state', 'INVALID') end
    return 0
  end
  redis.call('HSET', KEYS[1], 'state', 'CONSUMED')
  return 1
end
return 0
