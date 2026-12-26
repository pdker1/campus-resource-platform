package com.fudan.reservation;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import java.util.HashMap;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class ReservationFixtureTargetTest {
    private static final String REGRESSION = "fudan_reservation_regression_aba123_it";

    private Map<String, String> storage(String database, String mysqlPort, String redisPort) {
        Map<String, String> env = new HashMap<>();
        env.put("DB_HOST", "127.0.0.1");
        env.put("DB_PORT", mysqlPort);
        env.put("DB_NAME", database);
        env.put("DB_USERNAME", "fixture");
        env.put("DB_PASSWORD", "fixture");
        if (REGRESSION.equals(database)) env.put("DELIVERY_EXPECTED_DATADIR", "owned-mysql-data");
        env.put("REDIS_HOST", "127.0.0.1");
        env.put("REDIS_PORT", redisPort);
        return env;
    }

    private MockEnvironment spring(String database, String mysqlPort, String redisPort) {
        return new MockEnvironment()
                .withProperty("spring.datasource.url", "jdbc:mysql://127.0.0.1:" + mysqlPort + "/" + database
                        + IsolatedIntegrationTestConfiguration.OPTIONS)
                .withProperty("spring.redis.host", "127.0.0.1").withProperty("spring.redis.port", redisPort);
    }

    @Test void rejectsPasswordAndFlagWithoutAStorageTarget() {
        Map<String, String> env = new HashMap<>();
        env.put("RUN_RESERVATION_INTEGRATION", "true");
        env.put("DB_PASSWORD", "fixture");
        assertThrows(IllegalStateException.class, () -> IsolatedIntegrationTestConfiguration.checkTarget(
                spring("fudan_reservation", "3306", "6379"), env));
        Map<String, String> incomplete = storage(REGRESSION, "13306", "16379");
        incomplete.remove("DELIVERY_EXPECTED_DATADIR");
        assertThrows(IllegalStateException.class, () -> IsolatedIntegrationTestConfiguration.checkTarget(
                spring(REGRESSION, "13306", "16379"), incomplete));
    }

    @Test void rejectsActualSpringRedirectsEvenWithValidIsolatedDeclarations() {
        Map<String, String> input = storage(REGRESSION, "13306", "16379");
        for (String[] redirect : new String[][] {
                {"spring.datasource.url", "jdbc:mysql://127.0.0.1:3306/fudan_reservation"},
                {"spring.redis.url", "redis://127.0.0.1:6379"}, {"spring.redis.host", "localhost"},
                {"spring.redis.port", "6379"}, {"spring.redis.database", "8"}, {"spring.redis.cluster.nodes[0]", "127.0.0.1:6379"},
                {"spring.redis.sentinel.master", "mymaster"}}) {
            MockEnvironment settings = spring(REGRESSION, "13306", "16379").withProperty(redirect[0], redirect[1]);
            assertThrows(IllegalStateException.class, () -> IsolatedIntegrationTestConfiguration.checkTarget(settings, input), redirect[0]);
        }
    }

    @Test void acceptsNamedLocalSpecialistsAndTheTwoAgentPortPairs() {
        for (String name : new String[]{REGRESSION, "fudan_reservation_policy_it", "fudan_reservation_access_it",
                "fudan_reservation_m2_access_it", "fudan_reservation_repair_access_it"}) {
            assertEquals(name, IsolatedIntegrationTestConfiguration.checkTarget(spring(name, "13306", "16379"), storage(name, "13306", "16379")));
        }
        String name = "fudan_reservation_ci_x_agent_it";
        for (String[] ports : new String[][]{{"23406", "23479"}, {"23306", "26379"}}) {
            Map<String, String> input = storage(name, ports[0], ports[1]);
            input.put("RUN_AGENT_M1_INTEGRATION", "true");
            input.put("DELIVERY_EXPECTED_DATADIR", "owned-mysql-data");
            assertEquals(name, IsolatedIntegrationTestConfiguration.checkTarget(
                    spring(name, ports[0], ports[1]).withProperty("fixture.target", "agent"), input));
        }
    }

    @Test void acceptsEmailScriptUsingOnlyItsSpringConnectionVariables() {
        String name = "fudan_reservation_email_it";
        Map<String, String> input = new HashMap<>();
        input.put("SPRING_REDIS_HOST", "127.0.0.1");
        input.put("SPRING_REDIS_PORT", "16379");
        input.put("SPRING_DATASOURCE_USERNAME", "fixture");
        input.put("SPRING_DATASOURCE_PASSWORD", "fixture");
        assertEquals(name, IsolatedIntegrationTestConfiguration.checkTarget(
                spring(name, "13306", "16379").withProperty("fixture.target", "email"), input));
    }
}
