package com.fudan.reservation.config;
import java.time.Clock;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
@Configuration
public class BusinessClockConfiguration {
    @Bean public Clock businessClock() { return Clock.systemUTC(); }
}
