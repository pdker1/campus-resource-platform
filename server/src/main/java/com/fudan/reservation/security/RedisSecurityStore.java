package com.fudan.reservation.security;

import com.fudan.reservation.config.ReservationProperties;
import com.fudan.reservation.exception.BusinessException;
import com.fudan.reservation.exception.ErrorCode;
import com.fudan.reservation.util.Digests;
import org.springframework.core.io.ClassPathResource;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;
import java.util.*;

@Component
public class RedisSecurityStore {
    private final StringRedisTemplate redis;
    private final String prefix;
    private final DefaultRedisScript<Long> rate = script("login-rate");
    private final DefaultRedisScript<Long> binding = script("session-binding");
    private final DefaultRedisScript<Long> recovery = script("recovery-code");

    public RedisSecurityStore(StringRedisTemplate redis, ReservationProperties properties) {
        this.redis = redis; this.prefix = properties.getRedisKeyPrefix() + "security:";
    }
    private static DefaultRedisScript<Long> script(String name) {
        DefaultRedisScript<Long> result = new DefaultRedisScript<>();
        result.setLocation(new ClassPathResource("security/" + name + ".lua"));
        result.setResultType(Long.class); return result;
    }
    private long execute(DefaultRedisScript<Long> script, List<String> keys, String... args) {
        Long result = redis.execute(script, keys, (Object[]) args);
        if (result == null) throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE);
        return result;
    }
    public long rate(String type, String name, String action) {
        String key = prefix + "login:" + Digests.hex(type + ":" + name);
        return execute(rate, Arrays.asList(key + ":failures", key + ":cooldown"), action,
                Long.toString(System.currentTimeMillis()), UUID.randomUUID().toString());
    }
    private String bindingKey(String token) { return prefix + "session:" + Digests.hex(token); }
    public void bind(String token, long accountId, long version, long expiresAt) {
        if (execute(binding, Arrays.asList(bindingKey(token), nativeKey(token)), "CREATE",
                Long.toString(accountId), Long.toString(version), Long.toString(expiresAt)) != 1) {
            throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE);
        }
    }
    public Map<Object, Object> binding(String token) { return redis.opsForHash().entries(bindingKey(token)); }
    public boolean advance(String token, long accountId, long oldVersion, long newVersion) {
        return execute(binding, Arrays.asList(bindingKey(token), nativeKey(token)), "ADVANCE",
                Long.toString(accountId), Long.toString(oldVersion), Long.toString(newVersion)) == 1;
    }
    public void removeBinding(String token) { redis.delete(bindingKey(token)); }
    private String nativeKey(String token) { return cn.dev33.satoken.stp.StpUtil.getStpLogic().splicingKeyTokenValue(token); }
    private List<String> recoveryKeys(long id) {
        String key = prefix + "recovery:" + id;
        return Arrays.asList(key + ":current", key + ":pending", key + ":interval");
    }
    public String pending(long id) {
        Object value = redis.opsForHash().get(recoveryKeys(id).get(1), "instance");
        return value == null ? null : value.toString();
    }
    public long recovery(long id, String action, String instanceOrDigest, String digest) {
        return execute(recovery, recoveryKeys(id), action, Long.toString(System.currentTimeMillis()), instanceOrDigest, digest);
    }
}
