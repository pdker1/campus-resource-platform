package com.fudan.reservation.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;
import javax.validation.constraints.*;

@Validated
@ConfigurationProperties(prefix = "booking-email")
public class BookingEmailProperties {
    private boolean enabled;
    private boolean dispatchEnabled = true;
    @NotBlank private String host = "127.0.0.1";
    @Min(1) @Max(65535) private int port = 12525;
    @NotBlank private String from = "reservation@example.invalid";
    private String username = "";
    private String password = "";
    private boolean startTlsRequired = true;
    @Min(1) @Max(10) private int maxAttempts = 5;
    @Min(1) @Max(50) private int batchSize = 10;
    @Min(100) @Max(60000) private long scanDelayMs = 5000;
    @Min(1) @Max(3600) private int retryDelaySeconds = 15;

    @AssertTrue(message = "SMTP outside loopback requires STARTTLS")
    public boolean isTransportConfigurationSafe() {
        return !enabled || startTlsRequired || "127.0.0.1".equals(host) || "::1".equals(host) || "localhost".equalsIgnoreCase(host);
    }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean value) { enabled = value; }
    public boolean isDispatchEnabled() { return dispatchEnabled; }
    public void setDispatchEnabled(boolean value) { dispatchEnabled = value; }
    public String getHost() { return host; }
    public void setHost(String value) { host = value; }
    public int getPort() { return port; }
    public void setPort(int value) { port = value; }
    public String getFrom() { return from; }
    public void setFrom(String value) { from = value; }
    public String getUsername() { return username; }
    public void setUsername(String value) { username = value; }
    public String getPassword() { return password; }
    public void setPassword(String value) { password = value; }
    public boolean isStartTlsRequired() { return startTlsRequired; }
    public void setStartTlsRequired(boolean value) { startTlsRequired = value; }
    public int getMaxAttempts() { return maxAttempts; }
    public void setMaxAttempts(int value) { maxAttempts = value; }
    public int getBatchSize() { return batchSize; }
    public void setBatchSize(int value) { batchSize = value; }
    public long getScanDelayMs() { return scanDelayMs; }
    public void setScanDelayMs(long value) { scanDelayMs = value; }
    public int getRetryDelaySeconds() { return retryDelaySeconds; }
    public void setRetryDelaySeconds(int value) { retryDelaySeconds = value; }
}
