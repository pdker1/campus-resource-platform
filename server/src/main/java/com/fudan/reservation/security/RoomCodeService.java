package com.fudan.reservation.security;

import com.fudan.reservation.config.ReservationProperties;
import com.fudan.reservation.exception.*;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;
import java.security.SecureRandom;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Component
public class RoomCodeService {
    private final StringRedisTemplate redis;
    private final String prefix;
    private final SecureRandom random=new SecureRandom();
    private final DefaultRedisScript<Long> attempts=new DefaultRedisScript<>(
        "local t=redis.call('PTTL',KEYS[2]); if t>0 then return math.ceil(t/1000) end; "
        +"if ARGV[1]=='CLEAR' then redis.call('DEL',KEYS[1],KEYS[2]);return 0 end; "
        +"if ARGV[1]=='FAIL' then local n=redis.call('INCR',KEYS[1]);if n>=5 then redis.call('DEL',KEYS[1]);redis.call('SET',KEYS[2],'1','PX',60000);return 60 end end;return 0",Long.class);
    public RoomCodeService(StringRedisTemplate redis,ReservationProperties properties) { this.redis=redis;this.prefix=properties.getRedisKeyPrefix()+"signin:"; }
    public String code(long room,Instant now) {
        Instant hour=now.truncatedTo(ChronoUnit.HOURS);
        String key=prefix+"room:"+room+":"+hour.getEpochSecond();
        String candidate=String.format(Locale.ROOT,"%06d",random.nextInt(1000000));
        String previous=prefix+"room:"+room+":"+hour.minus(1,ChronoUnit.HOURS).getEpochSecond();
        DefaultRedisScript<String> generate=new DefaultRedisScript<>(
            "local c=redis.call('GET',KEYS[1]);if c then return c end;local n=ARGV[1];if redis.call('GET',KEYS[2])==n then n=string.format('%06d',(tonumber(n)+1)%1000000) end;redis.call('SET',KEYS[1],n,'EX',7200);return n",String.class);
        String value=redis.execute(generate,Arrays.asList(key,previous),candidate);
        if(value==null) throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE);
        return value;
    }
    public long attempt(long student,long reservation,String action) {
        String key=prefix+"attempt:"+student+":"+reservation;
        Long value=redis.execute(attempts,Arrays.asList(key+":failures",key+":cooldown"),action);
        if(value==null) throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE);
        return value;
    }
}
