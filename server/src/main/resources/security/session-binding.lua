local op = ARGV[1]
if op == 'CREATE' then
  if redis.call('EXISTS', KEYS[2]) == 0 then return 0 end
  redis.call('HSET', KEYS[1], 'accountId', ARGV[2], 'version', ARGV[3])
  redis.call('PEXPIREAT', KEYS[1], ARGV[4])
  return 1
end
if op == 'ADVANCE' then
  if redis.call('EXISTS', KEYS[2]) == 0 or redis.call('PTTL', KEYS[1]) <= 0 then return 0 end
  if redis.call('HGET', KEYS[1], 'accountId') ~= ARGV[2] or redis.call('HGET', KEYS[1], 'version') ~= ARGV[3] then return 0 end
  redis.call('HSET', KEYS[1], 'version', ARGV[4])
  return 1
end
return 0
