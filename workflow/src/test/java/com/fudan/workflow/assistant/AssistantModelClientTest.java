package com.fudan.workflow.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.workflow.M1Client;
import com.fudan.workflow.WorkflowException;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class AssistantModelClientTest {
    private static final String KEY = "test-key-not-real";
    private final ObjectMapper json = new ObjectMapper();
    private final Clock clock = Clock.fixed(Instant.parse("2026-12-15T02:00:00Z"), ZoneOffset.UTC);
    private final M1Client.UserIdentity student = new M1Client.UserIdentity("2", "STUDENT", "学生");

    private static String completion(String content) {
        return "{\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":" + quote(content) + "}}]}";
    }

    private static String quote(String value) {
        try { return new ObjectMapper().writeValueAsString(value); }
        catch (Exception failure) { throw new IllegalStateException(failure); }
    }

    @Test
    void sendsControlledPayloadAndParsesFencedJson() throws Exception {
        RestTemplate http = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.bindTo(http).build();
        String modelContent = "```json\n{\"intent\":\"reserve_seat\",\"fields\":{\"date\":\"2026-12-16\",\"startHour\":9,\"endHour\":11,\"roomId\":\"1201\",\"seatId\":\"A17\",\"key\":\"secret\"},\"clear\":[\"hours\",\"unknown\"]}\n```";
        server.expect(requestTo("https://api.deepseek.com/chat/completions"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Authorization", "Bearer " + KEY))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(content().string(validPayload("查明天9到11点1201教室A17", true)))
                .andRespond(withSuccess(completion(modelContent), MediaType.APPLICATION_JSON));
        AssistantModelClient client = new AssistantModelClient(json, http, KEY, "https://api.deepseek.com/", "deepseek-flash");

        JsonNode context = json.readTree("{\"kind\":\"seat\",\"fields\":{\"roomId\":\"1201\"}}");
        AssistantInterpretation result = client.interpret(student, "查明天9到11点1201教室A17", context, clock);

        assertEquals("reserve_seat", result.intent);
        assertEquals("2026-12-16", result.fields.date);
        assertEquals(9, result.fields.startHour);
        assertEquals(11, result.fields.endHour);
        assertEquals("1201", result.fields.roomId);
        assertEquals("A17", result.fields.seatId);
        assertNull(result.fields.comment);
        assertEquals(java.util.Arrays.asList("startHour", "endHour"), result.clear);
        server.verify();
    }

    @Test
    void missingApiKeyOrUnsafeBaseUrlFailsWithoutHttp() {
        AssistantModelClient noKey = new AssistantModelClient(json, mock(RestTemplate.class), "", "https://api.deepseek.com", "deepseek-flash");
        WorkflowException missing = assertThrows(WorkflowException.class,
                () -> noKey.interpret(student, "查预约", null, clock));
        assertEquals(503, missing.status);
        assertEquals(10008, missing.code);
        assertTrue(missing.getMessage().contains("尚未配置模型服务"));

        for (String url : new String[]{"http://api.deepseek.com", "https://user:pw@api.deepseek.com", "https://api.deepseek.com?x=1", "ftp://127.0.0.1", ""}) {
            RestTemplate http = mock(RestTemplate.class);
            AssistantModelClient client = new AssistantModelClient(json, http, KEY, url, "deepseek-flash");
            WorkflowException invalid = assertThrows(WorkflowException.class,
                    () -> client.interpret(student, "查预约", null, clock));
            assertEquals(503, invalid.status);
            assertEquals(10008, invalid.code);
            verifyNoInteractions(http);
        }
    }

    @Test
    void modelFailuresAreMappedToSafeMessages() {
        assertFailureStatus(401, "认证失败");
        assertFailureStatus(429, "请求较多");
        assertFailureStatus(400, "未接受当前请求");
        assertFailureStatus(500, "暂时不可用");

        RestTemplate timeoutHttp = mock(RestTemplate.class);
        when(timeoutHttp.exchange(anyString(), any(), any(), eq(String.class)))
                .thenThrow(new ResourceAccessException("Read timed out"));
        AssistantModelClient timeoutClient = new AssistantModelClient(json, timeoutHttp, KEY, "https://api.deepseek.com", "deepseek-flash");
        WorkflowException timeout = assertThrows(WorkflowException.class,
                () -> timeoutClient.interpret(student, "查预约", null, clock));
        assertEquals(503, timeout.status);
        assertEquals(10008, timeout.code);
        assertTrue(timeout.getMessage().contains("超时"));
        assertFalse(timeout.getMessage().contains(KEY));
    }

    @Test
    void unreadableModelContentFailsSafely() {
        RestTemplate http = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.bindTo(http).build();
        server.expect(requestTo("https://api.deepseek.com/chat/completions"))
                .andRespond(withSuccess(completion("我觉得你想查预约"), MediaType.APPLICATION_JSON));
        AssistantModelClient client = new AssistantModelClient(json, http, KEY, "https://api.deepseek.com", "deepseek-flash");
        WorkflowException error = assertThrows(WorkflowException.class,
                () -> client.interpret(student, "查预约", null, clock));
        assertEquals(503, error.status);
        assertEquals(10008, error.code);
        assertTrue(error.getMessage().contains("无法解析"));
        server.verify();
    }

    @Test
    void unknownModelIntentFallsBackToClarifyInsteadOfFailure() {
        RestTemplate http = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.bindTo(http).build();
        server.expect(requestTo("https://api.deepseek.com/chat/completions"))
                .andRespond(withSuccess(completion("{\"intent\":\"delete_all\"}"), MediaType.APPLICATION_JSON));
        AssistantModelClient client = new AssistantModelClient(json, http, KEY, "https://api.deepseek.com", "deepseek-flash");
        AssistantInterpretation result = client.interpret(student, "把所有座位删掉", null, clock);
        assertEquals("clarify", result.intent);
        assertNotNull(result.clarification);
        server.verify();
    }

    @Test
    void parserFiltersUnknownFieldsAndInvalidValues() throws Exception {
        RestTemplate http = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.bindTo(http).build();
        String modelContent = "{\"intent\":\"reserve_seat\",\"fields\":{\"date\":\"2026-02-30\",\"startHour\":11,\"endHour\":9,\"roomId\":\"../../etc\",\"seatId\":\"A1\",\"id\":\"x\"},\"clear\":[\"seatId\",\"password\"]}";
        server.expect(requestTo("http://127.0.0.1:9999/chat/completions"))
                .andRespond(withSuccess(completion(modelContent), MediaType.APPLICATION_JSON));
        AssistantModelClient client = new AssistantModelClient(json, http, KEY, "http://127.0.0.1:9999", "deepseek-flash");

        AssistantInterpretation result = client.interpret(student, "订座", null, clock);
        assertEquals("reserve_seat", result.intent);
        assertNotNull(result.fields);
        assertNull(result.fields.date);
        assertNull(result.fields.startHour);
        assertNull(result.fields.endHour);
        assertNull(result.fields.roomId);
        assertNull(result.fields.id);
        assertEquals("A1", result.fields.seatId);
        assertEquals(java.util.Collections.singletonList("seatId"), result.clear);
        server.verify();
    }

    @Test
    void parserNormalizesActionsScopesAndClarifiesUnknownIntent() {
        AssistantInterpretation unknown = AssistantOutputParser.normalize(read("{\"intent\":\"delete_all\"}"));
        assertEquals("clarify", unknown.intent);
        assertEquals("我暂时没有理解这个请求，请换一种说法。", unknown.clarification);
        assertNull(unknown.fields);
        assertNull(unknown.action);
        AssistantInterpretation unknownWithHint = AssistantOutputParser.normalize(
                read("{\"intent\":\"delete_all\",\"clarification\":\"暂不支持删除\"}"));
        assertEquals("clarify", unknownWithHint.intent);
        assertEquals("暂不支持删除", unknownWithHint.clarification);
        assertEquals("clarify", AssistantOutputParser.normalize(read("{}")).intent);

        AssistantInterpretation badAction = AssistantOutputParser.normalize(read("{\"intent\":\"repair_action\",\"action\":\"drop\"}"));
        assertEquals("clarify", badAction.intent);
        assertNull(badAction.action);
        assertNotNull(badAction.clarification);

        AssistantInterpretation scoped = AssistantOutputParser.normalize(read("{\"intent\":\"query_repairs\",\"scope\":\"everyone\"}"));
        assertEquals("mine", scoped.scope);
        AssistantInterpretation review = AssistantOutputParser.normalize(read("{\"intent\":\"query_applications\",\"scope\":\"review\"}"));
        assertEquals("review", review.scope);
        AssistantInterpretation action = AssistantOutputParser.normalize(read("{\"intent\":\"classroom_action\",\"action\":\"rejection\",\"fields\":{\"id\":\"M2-1\",\"comment\":\"材料不全\",\"rating\":5}}"));
        assertEquals("rejection", action.action);
        assertEquals("M2-1", action.fields.id);
        assertEquals("材料不全", action.fields.comment);
        assertNull(action.fields.rating);
        AssistantInterpretation numericId = AssistantOutputParser.normalize(read("{\"intent\":\"repair_action\",\"action\":\"assignment\",\"fields\":{\"id\":1234567890123456789,\"assigneeAccountId\":35}}"));
        assertEquals("1234567890123456789", numericId.fields.id);
        assertEquals("35", numericId.fields.assigneeAccountId);
        AssistantInterpretation badAssignee = AssistantOutputParser.normalize(read("{\"intent\":\"repair_action\",\"action\":\"assignment\",\"fields\":{\"id\":\"M3-1\",\"assigneeAccountId\":\"035\"}}"));
        assertNull(badAssignee.fields.assigneeAccountId);
        AssistantInterpretation badRating = AssistantOutputParser.normalize(read("{\"intent\":\"repair_action\",\"action\":\"evaluation\",\"fields\":{\"id\":\"M3-1\",\"rating\":4.5}}"));
        assertNull(badRating.fields.rating);
        AssistantInterpretation overflowRating = AssistantOutputParser.normalize(read("{\"intent\":\"repair_action\",\"action\":\"evaluation\",\"fields\":{\"id\":\"M3-1\",\"rating\":4294967297}}"));
        assertNull(overflowRating.fields.rating);
        AssistantInterpretation hugeRating = AssistantOutputParser.normalize(read("{\"intent\":\"repair_action\",\"action\":\"evaluation\",\"fields\":{\"id\":\"M3-1\",\"rating\":99999999999999999999999999}}"));
        assertNull(hugeRating.fields.rating);
        AssistantInterpretation overflowHours = AssistantOutputParser.normalize(read("{\"intent\":\"reserve_seat\",\"fields\":{\"startHour\":4294967305,\"endHour\":4294967307}}"));
        assertNull(overflowHours.fields);
        AssistantInterpretation validHours = AssistantOutputParser.normalize(read("{\"intent\":\"reserve_seat\",\"fields\":{\"startHour\":4294967305,\"endHour\":13}}"));
        assertNull(validHours.fields);
        AssistantInterpretation oversized = AssistantOutputParser.normalize(read("{\"intent\":\"create_repair\",\"fields\":{\"roomId\":\"10\",\"title\":\"" + repeat('标', 121) + "\",\"description\":\"漏水\"}}"));
        assertNull(oversized.fields.title);
        assertEquals("漏水", oversized.fields.description);
        AssistantInterpretation empty = AssistantOutputParser.normalize(read("{\"intent\":\"help\",\"fields\":{\"roomId\":\"10\"}}"));
        assertNull(empty.fields);
    }

    @Test
    void roomNameReferencesAreOnlyAcceptedForSeatAndClassroomIntents() {
        AssistantInterpretation seat = AssistantOutputParser.normalize(read("{\"intent\":\"reserve_seat\",\"fields\":{\"roomId\":\"第一教学楼 1201\",\"seatId\":\"A17\"}}"));
        assertEquals("第一教学楼 1201", seat.fields.roomId);
        AssistantInterpretation search = AssistantOutputParser.normalize(read("{\"intent\":\"search_seats\",\"fields\":{\"roomId\":\"报告厅\"}}"));
        assertEquals("报告厅", search.fields.roomId);
        AssistantInterpretation classroom = AssistantOutputParser.normalize(read("{\"intent\":\"apply_classroom\",\"fields\":{\"roomId\":\"H3101 报告厅\",\"purpose\":\"班会\"}}"));
        assertEquals("H3101 报告厅", classroom.fields.roomId);

        AssistantInterpretation repair = AssistantOutputParser.normalize(read("{\"intent\":\"create_repair\",\"fields\":{\"roomId\":\"第一教学楼 1201\",\"title\":\"灯不亮\",\"description\":\"不亮\"}}"));
        assertNull(repair.fields.roomId);
        AssistantInterpretation assignees = AssistantOutputParser.normalize(read("{\"intent\":\"query_assignees\",\"fields\":{\"roomId\":\"报告厅\"}}"));
        assertNull(assignees.fields);

        AssistantInterpretation unsafe = AssistantOutputParser.normalize(read("{\"intent\":\"apply_classroom\",\"fields\":{\"roomId\":\"报告厅?x=1\"}}"));
        assertNull(unsafe.fields == null ? null : unsafe.fields.roomId);
        AssistantInterpretation control = AssistantOutputParser.normalize(read("{\"intent\":\"reserve_seat\",\"fields\":{\"roomId\":\"12\\u000001\"}}"));
        assertNull(control.fields);
        AssistantInterpretation oversized = AssistantOutputParser.normalize(read("{\"intent\":\"search_seats\",\"fields\":{\"roomId\":\"" + repeat('教', 81) + "\"}}"));
        assertNull(oversized.fields);
    }

    @Test
    void locationReferencesAreSanitizedAndRestrictedToCandidateIntents() {
        AssistantInterpretation search = AssistantOutputParser.normalize(read(
                "{\"intent\":\"search_seats\",\"fields\":{\"date\":\"2026-12-16\",\"startHour\":9,\"endHour\":11,"
                        + "\"campus\":\"邯郸校区\",\"building\":\"图书馆\",\"floor\":\"1楼\"}}"));
        assertEquals("邯郸校区", search.fields.campus);
        assertEquals("图书馆", search.fields.building);
        assertEquals("1楼", search.fields.floor);
        AssistantInterpretation onlyLocation = AssistantOutputParser.normalize(read(
                "{\"intent\":\"query_eligible_classrooms\",\"fields\":{\"campus\":\"邯郸\",\"building\":\"理科图书馆\",\"floor\":\"2F\"}}"));
        assertEquals("邯郸", onlyLocation.fields.campus);
        assertEquals("理科图书馆", onlyLocation.fields.building);
        assertEquals("2F", onlyLocation.fields.floor);
        AssistantInterpretation reserve = AssistantOutputParser.normalize(read(
                "{\"intent\":\"reserve_seat\",\"fields\":{\"date\":\"2026-12-16\",\"startHour\":9,\"endHour\":11,"
                        + "\"campus\":\"邯郸校区\",\"building\":\"图书馆\",\"floor\":\"一楼\"}}"));
        assertEquals("邯郸校区", reserve.fields.campus);
        assertEquals("图书馆", reserve.fields.building);
        assertEquals("一楼", reserve.fields.floor);
        AssistantInterpretation classroom = AssistantOutputParser.normalize(read(
                "{\"intent\":\"apply_classroom\",\"fields\":{\"campus\":\"邯郸校区\",\"building\":\"图书馆\",\"floor\":\"3F\"}}"));
        assertEquals("邯郸校区", classroom.fields.campus);
        assertEquals("图书馆", classroom.fields.building);
        assertEquals("3F", classroom.fields.floor);

        AssistantInterpretation repair = AssistantOutputParser.normalize(read(
                "{\"intent\":\"create_repair\",\"fields\":{\"campus\":\"邯郸校区\",\"building\":\"图书馆\",\"floor\":\"1F\",\"roomId\":\"12\",\"title\":\"灯不亮\",\"description\":\"不亮\"}}"));
        assertNull(repair.fields.campus);
        assertNull(repair.fields.building);
        assertNull(repair.fields.floor);
        assertEquals("12", repair.fields.roomId);
        AssistantInterpretation rebook = AssistantOutputParser.normalize(read(
                "{\"intent\":\"rebook_seat\",\"fields\":{\"campus\":\"邯郸校区\",\"building\":\"图书馆\",\"floor\":\"1F\"}}"));
        assertNull(rebook.fields);

        AssistantInterpretation unsafe = AssistantOutputParser.normalize(read(
                "{\"intent\":\"search_seats\",\"fields\":{\"campus\":\"邯郸校区?x=1\",\"building\":\"图书馆;drop\",\"floor\":\"1F;drop\"}}"));
        assertNull(unsafe.fields);
        AssistantInterpretation control = AssistantOutputParser.normalize(read(
                "{\"intent\":\"apply_classroom\",\"fields\":{\"campus\":\"邯郸\\u0000校区\"}}"));
        assertNull(control.fields);
        AssistantInterpretation oversized = AssistantOutputParser.normalize(read(
                "{\"intent\":\"search_seats\",\"fields\":{\"building\":\"" + repeat('楼', 81) + "\",\"floor\":\"" + repeat('层', 81) + "\"}}"));
        assertNull(oversized.fields);
        AssistantInterpretation cleared = AssistantOutputParser.normalize(read(
                "{\"intent\":\"search_seats\",\"clear\":[\"campus\",\"building\",\"floor\",\"unknown\"]}"));
        assertEquals(java.util.Arrays.asList("campus", "building", "floor"), cleared.clear);
    }

    @Test
    void outletConditionIsWhitelistedOnlyForSeatSearchAndReservation() {
        AssistantInterpretation search = AssistantOutputParser.normalize(read(
                "{\"intent\":\"search_seats\",\"fields\":{\"date\":\"2026-12-16\",\"startHour\":9,\"endHour\":11,\"hasPower\":true}}"));
        assertEquals(Boolean.TRUE, search.fields.hasPower);
        AssistantInterpretation reserve = AssistantOutputParser.normalize(read(
                "{\"intent\":\"reserve_seat\",\"fields\":{\"roomId\":\"1201\",\"seatId\":\"A17\",\"hasPower\":false}}"));
        assertEquals(Boolean.FALSE, reserve.fields.hasPower);
        AssistantInterpretation badType = AssistantOutputParser.normalize(read(
                "{\"intent\":\"reserve_seat\",\"fields\":{\"roomId\":\"1201\",\"hasPower\":\"true\"}}"));
        assertNull(badType.fields.hasPower);
        assertEquals("1201", badType.fields.roomId);
        AssistantInterpretation numeric = AssistantOutputParser.normalize(read(
                "{\"intent\":\"search_seats\",\"fields\":{\"hasPower\":1}}"));
        assertNull(numeric.fields);

        for (String other : new String[]{
                "{\"intent\":\"rebook_seat\",\"fields\":{\"id\":\"R1\",\"hasPower\":true}}",
                "{\"intent\":\"apply_classroom\",\"fields\":{\"roomId\":\"1201\",\"hasPower\":true}}",
                "{\"intent\":\"create_repair\",\"fields\":{\"roomId\":\"12\",\"title\":\"灯不亮\",\"hasPower\":true}}",
                "{\"intent\":\"cancel_reservation\",\"fields\":{\"id\":\"R1\",\"hasPower\":true}}"}) {
            AssistantInterpretation result = AssistantOutputParser.normalize(read(other));
            assertTrue(result.fields == null || result.fields.hasPower == null, other);
        }

        AssistantInterpretation cleared = AssistantOutputParser.normalize(read(
                "{\"intent\":\"reserve_seat\",\"clear\":[\"hasPower\",\"seatId\",\"unknown\"]}"));
        assertEquals(java.util.Arrays.asList("hasPower", "seatId"), cleared.clear);
    }

    @Test
    void reservationCancellationAcceptsOptionalIdOnly() {
        AssistantInterpretation withId = AssistantOutputParser.normalize(read(
                "{\"intent\":\"cancel_reservation\",\"fields\":{\"id\":\"R-1001\",\"roomId\":\"1201\",\"comment\":\"不去了\"}}"));
        assertEquals("cancel_reservation", withId.intent);
        assertEquals("R-1001", withId.fields.id);
        assertNull(withId.fields.roomId);
        assertNull(withId.fields.comment);
        AssistantInterpretation numericId = AssistantOutputParser.normalize(read(
                "{\"intent\":\"cancel_reservation\",\"fields\":{\"id\":1234567890123456789}}"));
        assertEquals("1234567890123456789", numericId.fields.id);
        AssistantInterpretation listOnly = AssistantOutputParser.normalize(read(
                "{\"intent\":\"cancel_reservation\",\"fields\":{\"id\":\"bad id!\"}}"));
        assertNull(listOnly.fields);
        AssistantInterpretation noFields = AssistantOutputParser.normalize(read("{\"intent\":\"cancel_reservation\"}"));
        assertEquals("cancel_reservation", noFields.intent);
        assertNull(noFields.fields);
    }

    private org.hamcrest.Matcher<String> validPayload(String expectedText, boolean expectDraft) {
        return new org.hamcrest.TypeSafeMatcher<String>() {
            @Override protected boolean matchesSafely(String raw) {
                try {
                    JsonNode body = json.readTree(raw);
                    assertEquals("deepseek-flash", body.path("model").asText());
                    assertEquals("json_object", body.path("response_format").path("type").asText());
                    assertFalse(body.path("stream").asBoolean(true));
                    assertEquals(2, body.path("messages").size());
                    assertEquals("system", body.path("messages").get(0).path("role").asText());
                    assertEquals("user", body.path("messages").get(1).path("role").asText());
                    String system = body.path("messages").get(0).path("content").asText();
                    assertTrue(system.contains("只输出一个 JSON 对象"));
                    assertTrue(system.contains("当 accountType 为 ADMIN 时"));
                    assertTrue(system.contains("campus、building、floor 位置筛选"));
                    assertTrue(system.contains("不要把模糊楼宇词当作 roomId"));
                    assertTrue(system.contains("不要拆成 campus/building/floor"));
                    assertTrue(system.contains("floor 填用户说出的楼层"));
                    assertTrue(system.contains("如“1楼”“一楼”“1层”“1F”"));
                    assertTrue(system.contains("hasPower"));
                    assertTrue(system.contains("不要为 rebook_seat 填 hasPower"));
                    assertTrue(system.contains("cancel_reservation"));
                    assertTrue(system.contains("不要与放弃草稿的 cancel 混淆"));
                    assertTrue(system.contains("不输出 search_seats、reserve_seat、rebook_seat、cancel_reservation"));
                    assertFalse(system.contains("取消报修，如"));
                    assertEquals(expectedText, extractUserText(raw));
                    if (!expectDraft) return true;
                    JsonNode userPayload = json.readTree(body.path("messages").get(1).path("content").asText());
                    assertEquals("STUDENT", userPayload.path("accountType").asText());
                    assertEquals("2026-12-15 10:00 星期二", userPayload.path("currentBeijingTime").asText());
                    assertEquals("seat", userPayload.path("draftContext").path("kind").asText());
                    assertFalse(raw.contains(KEY));
                    assertFalse(raw.toLowerCase().contains("idempotencykey"));
                    assertFalse(raw.contains("Bearer "));
                    return true;
                } catch (Exception failure) {
                    throw new AssertionError(failure);
                }
            }
            @Override public void describeTo(org.hamcrest.Description description) {
                description.appendText("assistant model request payload");
            }
        };
    }

    private String extractUserText(String raw) throws Exception {
        JsonNode body = json.readTree(raw);
        return json.readTree(body.path("messages").get(1).path("content").asText()).path("userText").asText();
    }

    private void assertFailureStatus(int upstreamStatus, String messagePart) {
        RestTemplate http = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.bindTo(http).build();
        server.expect(requestTo("https://api.deepseek.com/chat/completions"))
                .andRespond(withStatus(HttpStatus.valueOf(upstreamStatus)).body("{\"error\":\"detail " + KEY + "\"}").contentType(MediaType.APPLICATION_JSON));
        AssistantModelClient client = new AssistantModelClient(json, http, KEY, "https://api.deepseek.com", "deepseek-flash");
        WorkflowException error = assertThrows(WorkflowException.class,
                () -> client.interpret(student, "查预约", null, clock));
        assertEquals(503, error.status);
        assertEquals(10008, error.code);
        assertTrue(error.getMessage().contains(messagePart));
        assertFalse(error.getMessage().contains(KEY));
        assertFalse(error.getMessage().contains("detail"));
        server.verify();
    }

    private JsonNode read(String source) {
        try { return json.readTree(source); }
        catch (Exception failure) { throw new IllegalStateException(failure); }
    }

    private static String repeat(char value, int count) {
        StringBuilder builder = new StringBuilder();
        for (int i = 0; i < count; i++) builder.append(value);
        return builder.toString();
    }
}
