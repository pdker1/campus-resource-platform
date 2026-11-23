package com.fudan.workflow;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;
import javax.sql.DataSource;
import java.time.Clock;

@Configuration
public class WorkflowConfiguration {
    @Bean public Clock workflowClock() { return Clock.systemUTC(); }
    @Value("${workflow.database-connection-timeout-ms:10000}")
    private long databaseConnectionTimeoutMs = 10000;

    @Bean
    public DataSource dataSource(
            @Value("${workflow.database-host}") String host,
            @Value("${workflow.database-port}") int port,
            @Value("${workflow.database-name}") String name,
            @Value("${workflow.database-username}") String username,
            @Value("${workflow.database-password}") String password) {
        if (!name.matches("fudan_workflow(?:_[A-Za-z0-9]+)*")) {
            throw new IllegalArgumentException("Workflow database name must use the fudan_workflow namespace");
        }
        if (databaseConnectionTimeoutMs < 1000 || databaseConnectionTimeoutMs > 60000) {
            throw new IllegalArgumentException("Workflow database connection timeout must be between 1000 and 60000 milliseconds");
        }
        HikariConfig config = new HikariConfig();
        config.setJdbcUrl("jdbc:mysql://" + host + ":" + port + "/" + name
                + "?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8");
        config.setUsername(username);
        config.setPassword(password);
        config.setMaximumPoolSize(5);
        config.setMinimumIdle(1);
        config.setConnectionTimeout(databaseConnectionTimeoutMs);
        return new HikariDataSource(config);
    }

    @Bean
    public RestTemplate restTemplate() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(2000);
        factory.setReadTimeout(5000);
        return new RestTemplate(factory);
    }
}
