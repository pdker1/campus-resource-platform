package com.fudan.workflow.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.workflow.M1Client;
import com.fudan.workflow.WorkflowException;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import java.util.regex.Pattern;

@Service
public class AssistantService {
    private static final Pattern CREDENTIAL_LIKE = Pattern.compile(
            "Bearer\\s+\\S+|(?:密码|口令|token|令牌)\\s*[:：]\\s*\\S+", Pattern.CASE_INSENSITIVE);
    private static final Set<String> CONTEXT_KEYS = new HashSet<>(Arrays.asList(
            "kind", "phase", "action", "rebook", "fields"));
    private static final Set<String> DRAFT_KINDS = new HashSet<>(Arrays.asList(
            "seat", "reservation-cancel", "classroom", "repair", "classroom-action", "repair-action"));
    private static final Set<String> DRAFT_PHASES = new HashSet<>(Arrays.asList(
            "COLLECTING", "READY", "UNKNOWN"));
    private static final Set<String> CONTEXT_FIELD_KEYS = new HashSet<>(Arrays.asList(
            "date", "startHour", "endHour", "roomId", "seatId", "campus", "building", "floor", "hasPower", "id", "title", "description",
            "purpose", "assigneeAccountId", "rating", "comment"));
    private static final Set<String> NUMERIC_FIELD_KEYS = new HashSet<>(Arrays.asList(
            "startHour", "endHour", "rating"));
    private static final Set<String> REFERENCE_FIELD_KEYS = new HashSet<>(Arrays.asList(
            "roomId", "campus", "building", "floor"));
    private final ObjectMapper json;
    private final M1Client m1;
    private final AssistantModelClient model;
    private final Clock clock;

    public AssistantService(ObjectMapper json, M1Client m1, AssistantModelClient model, Clock clock) {
        this.json = json;
        this.m1 = m1;
        this.model = model;
        this.clock = clock;
    }

    public AssistantInterpretation interpret(AssistantInterpretRequest request, String authorization) {
        M1Client.UserIdentity user = m1.identity(authorization);
        String text = request == null || request.getText() == null ? "" : request.getText().trim();
        if (text.isEmpty() || text.length() > 2500) throw invalid();
        String rawContext = request.getContext() == null ? "" : request.getContext().trim();
        if (rawContext.length() > 2000) throw invalid();
        if (CREDENTIAL_LIKE.matcher(text).find() || CREDENTIAL_LIKE.matcher(rawContext).find()) {
            throw new WorkflowException(400, 10001, "请勿在对话中发送密码、密钥或令牌");
        }
        JsonNode context = null;
        if (!rawContext.isEmpty()) {
            try {
                JsonNode parsed = json.readTree(rawContext);
                validateContext(parsed);
                context = parsed;
            } catch (WorkflowException failure) {
                throw failure;
            } catch (Exception malformed) {
                throw invalid();
            }
        }
        return model.interpret(user, text, context, clock);
    }

    private static void validateContext(JsonNode context) {
        if (context == null || !context.isObject()) throw invalid();
        Iterator<String> keys = context.fieldNames();
        while (keys.hasNext()) {
            if (!CONTEXT_KEYS.contains(keys.next())) throw invalid();
        }
        JsonNode kindNode = context.get("kind");
        JsonNode phaseNode = context.get("phase");
        if (kindNode == null || !kindNode.isTextual() || !DRAFT_KINDS.contains(kindNode.asText())) throw invalid();
        if (phaseNode == null || !phaseNode.isTextual() || !DRAFT_PHASES.contains(phaseNode.asText())) throw invalid();
        String kind = kindNode.asText();
        boolean actionKind = "classroom-action".equals(kind) || "repair-action".equals(kind);
        if (actionKind) {
            JsonNode actionNode = context.get("action");
            Set<String> allowed = "classroom-action".equals(kind)
                    ? AssistantOutputParser.CLASSROOM_ACTIONS : AssistantOutputParser.REPAIR_ACTIONS;
            if (actionNode == null || !actionNode.isTextual() || !allowed.contains(actionNode.asText())) throw invalid();
        } else if (context.has("action")) {
            throw invalid();
        }
        if (context.has("rebook")) {
            JsonNode rebookNode = context.get("rebook");
            if (!rebookNode.isBoolean() || !"seat".equals(kind)) throw invalid();
        }
        if (context.has("fields")) {
            JsonNode fieldsNode = context.get("fields");
            if (!fieldsNode.isObject()) throw invalid();
            Iterator<String> fieldNames = fieldsNode.fieldNames();
            while (fieldNames.hasNext()) {
                String name = fieldNames.next();
                if (!CONTEXT_FIELD_KEYS.contains(name)) throw invalid();
                JsonNode value = fieldsNode.get(name);
                if ("hasPower".equals(name)) {
                    if (!value.isBoolean()) throw invalid();
                } else if (NUMERIC_FIELD_KEYS.contains(name)) {
                    if (!value.isIntegralNumber() || !value.canConvertToInt()) throw invalid();
                    int number = value.asInt();
                    if ("rating".equals(name) ? (number < 1 || number > 5) : (number < 0 || number > 24)) throw invalid();
                } else if (!value.isTextual()) {
                    throw invalid();
                } else if (REFERENCE_FIELD_KEYS.contains(name)
                        && !AssistantOutputParser.validRoomReference(value.asText().trim())) {
                    throw invalid();
                }
            }
        }
    }

    private static WorkflowException invalid() {
        return new WorkflowException(400, 10001, "请求参数不正确");
    }
}
