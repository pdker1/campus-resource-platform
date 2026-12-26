package com.fudan.reservation;

import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;

/** Reuses the established rule assertions with the guarded, preconfigured test pool. */
@Import(IsolatedIntegrationTestConfiguration.class)
@TestPropertySource(properties="fixture.target=agent")
@EnabledIfEnvironmentVariable(named="RUN_AGENT_M1_INTEGRATION",matches="true")
class AgentExistingRulesIntegrationTest extends ReservationIntegrationTest {}
