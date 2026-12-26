package com.fudan.reservation;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.reservation.common.ApiResponse;
import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.common.PageQuery;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import javax.validation.Valid;
import java.time.Instant;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "spring.datasource.hikari.minimum-idle=0")
@AutoConfigureMockMvc
@Import(FoundationIntegrationTest.TestEndpoints.class)
class FoundationIntegrationTest {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;

    @Test
    void livenessDoesNotPretendBusinessIsReady() throws Exception {
        mvc.perform(get("/actuator/health")).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.components").doesNotExist());
    }

    @Test
    void unknownApiReturnsJson404() throws Exception {
        mvc.perform(get("/api/v1/does-not-exist"))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value(10004))
                .andExpect(jsonPath("$.message").value("请求的资源不存在"));
    }

    @Test
    void paginationRejectsOutOfRangeInsteadOfClipping() throws Exception {
        mvc.perform(post("/foundation-test/page").contentType(MediaType.APPLICATION_JSON)
                .content("{\"pageNo\":1,\"pageSize\":101}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value(10001))
                .andExpect(jsonPath("$.data.fieldErrors[0].field").value("pageSize"));
    }

    @Test
    void unknownWritePropertiesAreRejected() throws Exception {
        mvc.perform(post("/foundation-test/page").contentType(MediaType.APPLICATION_JSON)
                .content("{\"pageNo\":1,\"pageSize\":20,\"role\":\"ADMIN\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value(10001));
    }

    @Test
    void credentialsAreNotAnOptionalNavigationCheck() throws Exception {
        mvc.perform(get("/api/v1/student/foundation-test"))
                .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value(10002));
        mvc.perform(get("/api/v1/dictionaries/foundation-test"))
                .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value(10002));
    }

    @Test
    void unexpectedWriteFailureDoesNotClaimRollbackOrLeakDetails() throws Exception {
        mvc.perform(post("/foundation-test/failure"))
                .andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value(10007))
                .andExpect(jsonPath("$.data.resultUncertain").value(true))
                .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("private-secret"))));
    }

    @Test
    void utcMillisecondsDoNotConvertNumericCountersToStrings() throws Exception {
        assertEquals("\"2026-11-04T01:02:03.000Z\"", mapper.writeValueAsString(Instant.parse("2026-11-04T01:02:03Z")));
        String json = mapper.writeValueAsString(ApiResponse.success(
                new PageResult<>(Collections.singletonList("9223372036854775807"), 1L, 1, 20)));
        assertTrue(json.contains("\"total\":1"));
        assertTrue(json.contains("\"9223372036854775807\""));
    }

    @TestConfiguration
    static class TestEndpoints {
        @Bean TestController foundationTestController() { return new TestController(); }
    }

    /** 仅测试上下文加载，不进入正式Jar的Controller或业务API清单。 */
    @RestController
    static class TestController {
        @PostMapping("/foundation-test/page")
        ApiResponse<PageQuery> page(@Valid @RequestBody PageQuery query) { return ApiResponse.success(query); }
        @GetMapping({"/api/v1/student/foundation-test", "/api/v1/dictionaries/foundation-test"})
        ApiResponse<Object> protectedEndpoint() { return ApiResponse.success(null); }
        @PostMapping("/foundation-test/failure")
        ApiResponse<Object> failure() { throw new IllegalStateException("private-secret"); }
    }
}
