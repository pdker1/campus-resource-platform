package com.fudan.workflow.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.workflow.M1Client;
import com.fudan.workflow.WorkflowException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AssistantServiceTest {
    private M1Client m1;
    private AssistantModelClient model;
    private AssistantService service;
    private final ObjectMapper json = new ObjectMapper();
    private final Clock clock = Clock.fixed(Instant.parse("2026-12-15T02:00:00Z"), ZoneOffset.UTC);
    private final M1Client.UserIdentity student = new M1Client.UserIdentity("2", "STUDENT", "学生");

    @BeforeEach
    void prepare() {
        m1 = mock(M1Client.class);
        model = mock(AssistantModelClient.class);
        service = new AssistantService(json, m1, model, clock);
        when(m1.identity("Bearer token")).thenReturn(student);
    }

    @Test
    void requiresAuthenticatedIdentityBeforeCallingModel() {
        when(m1.identity(null)).thenThrow(new WorkflowException(401, 10002, "请先登录"));
        WorkflowException error = assertThrows(WorkflowException.class,
                () -> service.interpret(request("查我的预约", null), null));
        assertEquals(401, error.status);
        assertEquals(10002, error.code);
        verifyNoInteractions(model);
    }

    @Test
    void passesTrimmedTextAndParsedContextToModel() {
        AssistantInterpretation expected = new AssistantInterpretation();
        expected.intent = "query_repairs";
        expected.scope = "mine";
        when(model.interpret(eq(student), eq("查我的报修"), any(), eq(clock))).thenReturn(expected);

        AssistantInterpretation result = service.interpret(
                request("  查我的报修  ", " {\"kind\":\"seat\",\"phase\":\"READY\",\"rebook\":true,"
                        + "\"fields\":{\"date\":\"2026-12-16\",\"startHour\":9,\"endHour\":11,\"roomId\":\"1201\",\"seatId\":\"A17\","
                        + "\"campus\":\"邯郸校区\",\"building\":\"图书馆\",\"floor\":\"1楼\",\"hasPower\":true,\"id\":\"M2-1\"}} "),
                "Bearer token");

        assertSame(expected, result);
        verify(m1).identity("Bearer token");
        ArgumentCaptor<JsonNode> context = ArgumentCaptor.forClass(JsonNode.class);
        verify(model).interpret(eq(student), eq("查我的报修"), context.capture(), eq(clock));
        assertTrue(context.getValue().isObject());
        assertEquals("seat", context.getValue().path("kind").asText());
        assertEquals("READY", context.getValue().path("phase").asText());
        assertEquals("1201", context.getValue().path("fields").path("roomId").asText());
        assertEquals("邯郸校区", context.getValue().path("fields").path("campus").asText());
        assertEquals("图书馆", context.getValue().path("fields").path("building").asText());
        assertEquals("1楼", context.getValue().path("fields").path("floor").asText());
        assertTrue(context.getValue().path("fields").path("hasPower").isBoolean());
        assertTrue(context.getValue().path("fields").path("hasPower").asBoolean());
        assertTrue(context.getValue().path("rebook").asBoolean());
    }

    @Test
    void acceptsOutletAndCancellationDraftContext() {
        AssistantInterpretation expected = new AssistantInterpretation();
        expected.intent = "cancel_reservation";
        when(model.interpret(eq(student), eq("取消预约 R1"), any(), eq(clock))).thenReturn(expected);
        service.interpret(request("取消预约 R1", "{\"kind\":\"reservation-cancel\",\"phase\":\"READY\",\"fields\":{\"id\":\"R1\"}}"), "Bearer token");
        ArgumentCaptor<JsonNode> context = ArgumentCaptor.forClass(JsonNode.class);
        verify(model).interpret(eq(student), eq("取消预约 R1"), context.capture(), eq(clock));
        assertEquals("reservation-cancel", context.getValue().path("kind").asText());
        assertEquals("R1", context.getValue().path("fields").path("id").asText());

        AssistantInterpretation search = new AssistantInterpretation();
        search.intent = "search_seats";
        when(model.interpret(eq(student), eq("只看无插座"), any(), eq(clock))).thenReturn(search);
        service.interpret(request("只看无插座", "{\"kind\":\"seat\",\"phase\":\"COLLECTING\",\"fields\":{\"hasPower\":false}}"), "Bearer token");
        verify(model).interpret(eq(student), eq("只看无插座"), context.capture(), eq(clock));
        assertFalse(context.getValue().path("fields").path("hasPower").asBoolean(true));
        assertTrue(context.getValue().path("fields").path("hasPower").isBoolean());
    }

    @Test
    void acceptsActionDraftContextWithMinimalStructure() {
        AssistantInterpretation expected = new AssistantInterpretation();
        expected.intent = "repair_action";
        when(model.interpret(eq(student), eq("开工"), any(), eq(clock))).thenReturn(expected);
        service.interpret(request("开工", "{\"kind\":\"repair-action\",\"phase\":\"READY\",\"action\":\"start\","
                + "\"fields\":{\"id\":\"M3-1\",\"comment\":\"尽快\",\"rating\":5}}"), "Bearer token");
        verify(model).interpret(eq(student), eq("开工"), any(), eq(clock));
    }

    @Test
    void contextWithUnknownKeysOrInternalDataIsRejectedBeforeModel() {
        for (String context : new String[]{
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"token\":\"abc\"}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"password\":\"secret\"}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"key\":\"uuid\"}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"args\":{}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"meta\":{}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"preview\":[\"x\"]}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"key\":\"uuid\"}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"args\":{}}}",
                "{\"type\":\"seat\",\"phase\":\"READY\"}"
        }) {
            WorkflowException error = assertThrows(WorkflowException.class,
                    () -> service.interpret(request("查预约", context), "Bearer token"));
            assertEquals(400, error.status, context);
            assertEquals(10001, error.code, context);
        }
        verifyNoInteractions(model);
    }

    @Test
    void contextMustMatchMinimalDraftStructure() {
        for (String context : new String[]{
                "{}",
                "{\"kind\":\"seat\"}",
                "{\"phase\":\"READY\"}",
                "{\"kind\":\"unknown\",\"phase\":\"READY\"}",
                "{\"kind\":\"seat\",\"phase\":\"PENDING\"}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"action\":\"rejection\"}",
                "{\"kind\":\"classroom-action\",\"phase\":\"READY\",\"action\":\"drop\"}",
                "{\"kind\":\"classroom-action\",\"phase\":\"READY\"}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"rebook\":\"yes\"}",
                "{\"kind\":\"classroom\",\"phase\":\"READY\",\"rebook\":true}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":[]}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"startHour\":\"9\"}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"startHour\":25}}",
                "{\"kind\":\"repair-action\",\"phase\":\"READY\",\"action\":\"evaluation\",\"fields\":{\"rating\":6}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"roomId\":{\"x\":1}}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"campus\":123}}",
                "{\"kind\":\"classroom\",\"phase\":\"READY\",\"fields\":{\"building\":[\"图书馆\"]}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"campus\":\"邯郸校区?x=1\"}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"building\":\"图书馆;drop\"}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"floor\":\"1楼?x=1\"}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"floor\":123}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"floor\":\"" + String.join("", java.util.Collections.nCopies(81, "1")) + "\"}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"hasPower\":\"true\"}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"hasPower\":1}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"hasPower\":null}}",
                "{\"kind\":\"reservation-cancel\",\"phase\":\"READY\",\"rebook\":true}",
                "{\"kind\":\"reservation-cancel\",\"phase\":\"READY\",\"action\":\"start\"}",
                "{\"kind\":\"reservation-cancel\",\"phase\":\"READY\",\"fields\":{\"id\":123}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"roomId\":\"1201#frag\"}}",
                "{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"campus\":\"   \"}}"
        }) {
            WorkflowException error = assertThrows(WorkflowException.class,
                    () -> service.interpret(request("查预约", context), "Bearer token"));
            assertEquals(400, error.status, context);
            assertEquals(10001, error.code, context);
        }
        StringBuilder longCampus = new StringBuilder("{\"kind\":\"seat\",\"phase\":\"READY\",\"fields\":{\"campus\":\"");
        for (int i = 0; i < 81; i++) longCampus.append('a');
        longCampus.append("\"}}");
        WorkflowException oversized = assertThrows(WorkflowException.class,
                () -> service.interpret(request("查预约", longCampus.toString()), "Bearer token"));
        assertEquals(400, oversized.status);
        verifyNoInteractions(model);
    }

    @Test
    void propagatesIdentityFailuresWithoutCallingModel() {
        when(m1.identity("Bearer expired")).thenThrow(new WorkflowException(401, 10002, "登录状态已失效"));
        WorkflowException expired = assertThrows(WorkflowException.class,
                () -> service.interpret(request("查预约", null), "Bearer expired"));
        assertEquals(401, expired.status);
        assertEquals(10002, expired.code);
        when(m1.identity("Bearer forged")).thenThrow(new WorkflowException(403, 10003, "当前身份无权使用该功能"));
        WorkflowException forged = assertThrows(WorkflowException.class,
                () -> service.interpret(request("查预约", null), "Bearer forged"));
        assertEquals(403, forged.status);
        assertEquals(10003, forged.code);
        verifyNoInteractions(model);
    }

    @Test
    void blankOrOversizedInputIsRejectedWithoutCallingModel() {
        WorkflowException blank = assertThrows(WorkflowException.class,
                () -> service.interpret(request("   ", null), "Bearer token"));
        assertEquals(400, blank.status);
        assertEquals(10001, blank.code);
        StringBuilder longText = new StringBuilder();
        for (int i = 0; i < 2501; i++) longText.append('a');
        assertEquals(400, assertThrows(WorkflowException.class,
                () -> service.interpret(request(longText.toString(), null), "Bearer token")).status);
        StringBuilder longContext = new StringBuilder("{\"k\":\"");
        for (int i = 0; i < 2000; i++) longContext.append('a');
        longContext.append("\"}");
        assertEquals(400, assertThrows(WorkflowException.class,
                () -> service.interpret(request("查预约", longContext.toString()), "Bearer token")).status);
        verifyNoInteractions(model);
    }

    @Test
    void credentialLikeInputIsRejectedBeforeModelOrStorage() {
        for (String text : new String[]{"帮我记住 Bearer secret-value", "密码：abc123", "token: xyz", "令牌：123"}) {
            WorkflowException error = assertThrows(WorkflowException.class,
                    () -> service.interpret(request(text, null), "Bearer token"));
            assertEquals(400, error.status);
            assertEquals(10001, error.code);
            assertTrue(error.getMessage().contains("请勿在对话中发送密码、密钥或令牌"));
        }
        WorkflowException contextError = assertThrows(WorkflowException.class,
                () -> service.interpret(request("查预约", "{\"note\":\"密码:123456\"}"), "Bearer token"));
        assertEquals(400, contextError.status);
        verifyNoInteractions(model);
    }

    @Test
    void nonObjectOrMalformedContextIsRejected() {
        for (String context : new String[]{"not-json", "[1,2,3]", "\"text\"", "{\"a\":"}) {
            WorkflowException error = assertThrows(WorkflowException.class,
                    () -> service.interpret(request("查预约", context), "Bearer token"));
            assertEquals(400, error.status);
            assertEquals(10001, error.code);
        }
        verifyNoInteractions(model);
    }

    private static AssistantInterpretRequest request(String text, String context) {
        AssistantInterpretRequest request = new AssistantInterpretRequest();
        request.setText(text);
        request.setContext(context);
        return request;
    }
}
