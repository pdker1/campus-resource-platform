package com.fudan.reservation.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import java.time.Duration;

@ConfigurationProperties(prefix = "reservation")
public class ReservationProperties {
    private String redisKeyPrefix = "fudan:reservation:";
    private Duration dueScanDelay = Duration.ofSeconds(5);
    private Duration businessPollInterval = Duration.ofSeconds(15);
    private Duration displayPollInterval = Duration.ofSeconds(30);

    public String getRedisKeyPrefix() { return redisKeyPrefix; }
    public void setRedisKeyPrefix(String value) { this.redisKeyPrefix = value; }
    public Duration getDueScanDelay() { return dueScanDelay; }
    public void setDueScanDelay(Duration value) { this.dueScanDelay = value; }
    public Duration getBusinessPollInterval() { return businessPollInterval; }
    public void setBusinessPollInterval(Duration value) { this.businessPollInterval = value; }
    public Duration getDisplayPollInterval() { return displayPollInterval; }
    public void setDisplayPollInterval(Duration value) { this.displayPollInterval = value; }
}
