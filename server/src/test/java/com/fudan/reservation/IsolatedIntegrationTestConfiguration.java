package com.fudan.reservation;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.springframework.boot.autoconfigure.data.redis.RedisProperties;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.core.env.Environment;

import javax.sql.DataSource;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.Map;

@TestConfiguration
public class IsolatedIntegrationTestConfiguration implements ApplicationContextInitializer<ConfigurableApplicationContext> {
    static final String LOOPBACK = "127.0.0.1";
    static final String OPTIONS = "?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8";

    @Override public void initialize(ConfigurableApplicationContext context) {
        // Reject alternate Spring endpoints before creating Redis clients, mapper spies or workers.
        checkTarget(context.getEnvironment(), System.getenv());
    }

    static String checkTarget(Environment spring, Map<String, String> input) {
        String db = input.getOrDefault("DB_NAME", "");
        String dbPort = input.getOrDefault("DB_PORT", "");
        String redisPort = input.getOrDefault("REDIS_PORT", input.get("SPRING_REDIS_PORT"));
        String host = input.get("DB_HOST");
        String redisHost = input.getOrDefault("REDIS_HOST", input.get("SPRING_REDIS_HOST"));
        String redisDatabase = input.getOrDefault("REDIS_DATABASE", input.getOrDefault("SPRING_REDIS_DATABASE", "0"));
        boolean email = "email".equals(spring.getProperty("fixture.target"));
        if (email && db.isEmpty()) {
            // The email verification script supplies a complete Spring URL instead of DB_*.
            db = "fudan_reservation_email_it";
            dbPort = "13306";
            host = LOOPBACK;
        }
        boolean local = "13306".equals(dbPort) && "16379".equals(redisPort);
        boolean hasDataDirectory = !input.getOrDefault("DELIVERY_EXPECTED_DATADIR", "").trim().isEmpty();
        boolean regression = db.matches("fudan_reservation_regression_[a-f0-9]+_it") && hasDataDirectory;
        boolean access = db.matches("[A-Za-z0-9_]+_access_it");
        boolean policy = "fudan_reservation_policy_it".equals(db);
        boolean agent = "true".equals(input.get("RUN_AGENT_M1_INTEGRATION"))
                && db.matches("fudan_reservation_[a-z0-9_]+_agent_it")
                && hasDataDirectory
                && (("23406".equals(dbPort) && "23479".equals(redisPort))
                    || ("23306".equals(dbPort) && "26379".equals(redisPort)));
        String expectedUrl = "jdbc:mysql://" + LOOPBACK + ":" + dbPort + "/" + db + OPTIONS;
        RedisProperties redis = Binder.get(spring).bind("spring.redis", RedisProperties.class).orElseGet(RedisProperties::new);
        boolean allowed = (local && (regression || policy || access)) || agent;
        if (email) allowed = local && "fudan_reservation_email_it".equals(db);
        if ("agent".equals(spring.getProperty("fixture.target"))) allowed = agent;
        if (!allowed || !LOOPBACK.equals(host) || !LOOPBACK.equals(redisHost)
                || !expectedUrl.equals(spring.getProperty("spring.datasource.url"))
                || !LOOPBACK.equals(redis.getHost()) || !String.valueOf(redis.getPort()).equals(redisPort)
                || !String.valueOf(redis.getDatabase()).equals(redisDatabase)
                || (redis.getUrl() != null && !redis.getUrl().isEmpty())
                || redis.getCluster() != null || redis.getSentinel() != null
                || input.getOrDefault(email ? "SPRING_DATASOURCE_USERNAME" : "DB_USERNAME", "").isEmpty()
                || input.getOrDefault(email ? "SPRING_DATASOURCE_PASSWORD" : "DB_PASSWORD", "").isEmpty()) {
            throw new IllegalStateException("Reservation fixture requires an explicit dedicated MySQL/Redis target");
        }
        return db;
    }

    @Bean public DataSource dataSource(Environment spring) throws Exception {
        String database = checkTarget(spring, System.getenv());
        HikariConfig config = new HikariConfig();
        config.setJdbcUrl(spring.getRequiredProperty("spring.datasource.url"));
        config.setUsername(spring.getRequiredProperty("spring.datasource.username"));
        config.setPassword(spring.getRequiredProperty("spring.datasource.password"));
        config.setConnectionTimeout(10000);
        config.setInitializationFailTimeout(-1);
        config.setMinimumIdle(0);
        config.setMaximumPoolSize(10);
        HikariDataSource pool = new HikariDataSource(config);
        try (Connection connection = pool.getConnection(); Statement sql = connection.createStatement();
             ResultSet target = sql.executeQuery("SELECT DATABASE(), @@port, @@datadir")) {
            String directory = System.getenv("DELIVERY_EXPECTED_DATADIR");
            if ("email".equals(spring.getProperty("fixture.target"))) {
                directory = Paths.get(System.getProperty("integration.mailbox.directory")).getParent().resolve("mysql-data").toString();
            }
            if (!target.next() || !database.equals(target.getString(1))
                    || !config.getJdbcUrl().startsWith("jdbc:mysql://" + LOOPBACK + ":" + target.getString(2) + "/")
                    || directory != null && !Paths.get(directory).toAbsolutePath().normalize()
                    .equals(Paths.get(target.getString(3)).toAbsolutePath().normalize())) {
                throw new IllegalStateException("Actual MySQL instance does not match the selected reservation test target");
            }
            return pool;
        } catch (Exception failure) {
            pool.close();
            throw failure;
        }
    }
}
