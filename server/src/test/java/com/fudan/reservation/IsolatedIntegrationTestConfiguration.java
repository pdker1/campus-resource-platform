package com.fudan.reservation;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import javax.sql.DataSource;

/** Opt-in shared test infrastructure, never discovered as production configuration.
 * Configure Hikari before test mapper spies can request connection metadata. */
@TestConfiguration
public class IsolatedIntegrationTestConfiguration {
    @Bean public DataSource dataSource() {
        String database=System.getenv("DB_NAME");
        if(database==null || !database.matches("[A-Za-z0-9_]+_access_it")
                || !"127.0.0.1".equals(System.getenv("DB_HOST")) || !"13306".equals(System.getenv("DB_PORT"))
                || !"16379".equals(System.getenv("REDIS_PORT")) || System.getenv("DB_USERNAME")==null || System.getenv("DB_PASSWORD")==null) {
            throw new IllegalStateException("This fixture requires its dedicated *_access_it database at 127.0.0.1:13306 and Redis 16379");
        }
        HikariConfig config=new HikariConfig();
        config.setJdbcUrl("jdbc:mysql://127.0.0.1:13306/"+database+"?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8");
        config.setUsername(System.getenv("DB_USERNAME"));config.setPassword(System.getenv("DB_PASSWORD"));
        config.setConnectionTimeout(10000);config.setInitializationFailTimeout(-1);config.setMinimumIdle(0);config.setMaximumPoolSize(10);
        return new HikariDataSource(config);
    }
}
