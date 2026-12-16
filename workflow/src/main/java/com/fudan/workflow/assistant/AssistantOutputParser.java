package com.fudan.workflow.assistant;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.*;

final class AssistantOutputParser {
    static final Set<String> INTENTS = new LinkedHashSet<>(Arrays.asList(
            "help", "identity", "confirm", "cancel", "retry", "clarify", "unsupported",
            "search_seats", "reserve_seat", "rebook_seat", "cancel_reservation",
            "query_history", "query_reservations", "query_reservation",
            "apply_classroom", "query_applications", "query_application", "query_eligible_classrooms",
            "create_repair", "query_repairs", "query_repair", "query_assignees", "classroom_action", "repair_action"));
    static final Set<String> CLASSROOM_ACTIONS = new LinkedHashSet<>(Arrays.asList("initial-approval", "final-approval", "rejection", "sync"));
    static final Set<String> REPAIR_ACTIONS = new LinkedHashSet<>(Arrays.asList("assignment", "start", "completion", "acceptance", "sync", "evaluation"));
    static final Set<String> APPLICATION_SCOPES = new LinkedHashSet<>(Arrays.asList("mine", "review"));
    static final Set<String> REPAIR_SCOPES = new LinkedHashSet<>(Arrays.asList("mine", "managed", "assigned", "escalated"));
    static final Set<String> CLEARABLE = new LinkedHashSet<>(Arrays.asList(
            "date", "startHour", "endHour", "roomId", "seatId", "campus", "building", "floor", "hasPower", "id", "title", "description",
            "purpose", "assigneeAccountId", "rating", "comment"));
    private static final Map<String, Set<String>> FIELDS_BY_INTENT = new HashMap<>();
    static {
        Set<String> timeRoomSeat = new LinkedHashSet<>(Arrays.asList(
                "date", "startHour", "endHour", "roomId", "seatId", "campus", "building", "floor", "hasPower"));
        FIELDS_BY_INTENT.put("search_seats", timeRoomSeat);
        FIELDS_BY_INTENT.put("reserve_seat", timeRoomSeat);
        FIELDS_BY_INTENT.put("rebook_seat", new LinkedHashSet<>(Arrays.asList("date", "startHour", "endHour", "id")));
        FIELDS_BY_INTENT.put("cancel_reservation", Collections.singleton("id"));
        FIELDS_BY_INTENT.put("apply_classroom", new LinkedHashSet<>(Arrays.asList(
                "date", "startHour", "endHour", "roomId", "purpose", "campus", "building", "floor")));
        FIELDS_BY_INTENT.put("query_eligible_classrooms", new LinkedHashSet<>(Arrays.asList("campus", "building", "floor")));
        FIELDS_BY_INTENT.put("query_reservation", Collections.singleton("id"));
        FIELDS_BY_INTENT.put("query_application", Collections.singleton("id"));
        FIELDS_BY_INTENT.put("query_repair", Collections.singleton("id"));
        FIELDS_BY_INTENT.put("query_assignees", Collections.singleton("roomId"));
        FIELDS_BY_INTENT.put("create_repair", new LinkedHashSet<>(Arrays.asList("roomId", "title", "description")));
        FIELDS_BY_INTENT.put("classroom_action", new LinkedHashSet<>(Arrays.asList("id", "comment")));
        FIELDS_BY_INTENT.put("repair_action", new LinkedHashSet<>(Arrays.asList("id", "assigneeAccountId", "rating", "comment")));
    }

    private AssistantOutputParser() {}

    private static final String UNKNOWN_INTENT_CLARIFICATION = "我暂时没有理解这个请求，请换一种说法。";

    static AssistantInterpretation normalize(JsonNode root) {
        if (root == null || !root.isObject()) throw new IllegalArgumentException("model output is not an object");
        String intent = text(root.get("intent")).toLowerCase(Locale.ROOT);
        if (!INTENTS.contains(intent)) {
            AssistantInterpretation result = new AssistantInterpretation();
            result.intent = "clarify";
            String clarification = limited(text(root.get("clarification")), 400);
            result.clarification = clarification != null ? clarification : UNKNOWN_INTENT_CLARIFICATION;
            return result;
        }
        AssistantInterpretation result = new AssistantInterpretation();
        result.intent = intent;
        result.clarification = limited(text(root.get("clarification")), 400);
        if (result.clarification != null && result.clarification.isEmpty()) result.clarification = null;

        if ("classroom_action".equals(intent) || "repair_action".equals(intent)) {
            String action = text(root.get("action")).toLowerCase(Locale.ROOT);
            Set<String> allowed = "classroom_action".equals(intent) ? CLASSROOM_ACTIONS : REPAIR_ACTIONS;
            if (!allowed.contains(action)) {
                result.intent = "clarify";
                result.clarification = result.clarification != null ? result.clarification
                        : "请明确要执行的工单或申请操作。";
            } else {
                result.action = action;
            }
        }
        if ("query_applications".equals(result.intent)) {
            String scope = text(root.get("scope")).toLowerCase(Locale.ROOT);
            result.scope = APPLICATION_SCOPES.contains(scope) ? scope : "mine";
        } else if ("query_repairs".equals(result.intent)) {
            String scope = text(root.get("scope")).toLowerCase(Locale.ROOT);
            result.scope = REPAIR_SCOPES.contains(scope) ? scope : "mine";
        }

        JsonNode fieldsNode = root.path("fields");
        Set<String> allowedFields = FIELDS_BY_INTENT.getOrDefault(result.intent, Collections.emptySet());
        if (fieldsNode.isObject() && !allowedFields.isEmpty()) {
            AssistantFields fields = normalizeFields(fieldsNode, allowedFields, result.intent);
            if (hasAny(fields)) result.fields = fields;
        }
        result.clear = normalizeClear(root.path("clear"));
        if (result.clear == null || result.clear.isEmpty()) result.clear = null;
        return result;
    }

    private static AssistantFields normalizeFields(JsonNode node, Set<String> allowed, String intent) {
        AssistantFields fields = new AssistantFields();
        if (allowed.contains("date")) fields.date = validDate(text(node.get("date")));
        if (allowed.contains("startHour") || allowed.contains("endHour")) {
            Integer start = hour(node.get("startHour")), end = hour(node.get("endHour"));
            if (start != null && end != null && start < end) {
                fields.startHour = start;
                fields.endHour = end;
            }
        }
        if (allowed.contains("roomId")) {
            boolean reference = "search_seats".equals(intent) || "reserve_seat".equals(intent) || "apply_classroom".equals(intent);
            fields.roomId = reference ? roomRef(node.get("roomId")) : id(node.get("roomId"));
        }
        if (allowed.contains("seatId")) fields.seatId = id(node.get("seatId"));
        if (allowed.contains("campus")) fields.campus = roomRef(node.get("campus"));
        if (allowed.contains("building")) fields.building = roomRef(node.get("building"));
        if (allowed.contains("floor")) fields.floor = roomRef(node.get("floor"));
        if (allowed.contains("hasPower")) {
            JsonNode power = node.get("hasPower");
            if (power != null && power.isBoolean()) fields.hasPower = power.asBoolean();
        }
        if (allowed.contains("id")) fields.id = id(node.get("id"));
        if (allowed.contains("assigneeAccountId")) {
            String assignee = id(node.get("assigneeAccountId"));
            fields.assigneeAccountId = assignee != null && assignee.matches("[1-9][0-9]{0,18}") ? assignee : null;
        }
        if (allowed.contains("title")) fields.title = limited(text(node.get("title")), 120);
        if (allowed.contains("description")) fields.description = limited(text(node.get("description")), 2000);
        if (allowed.contains("purpose")) fields.purpose = limited(text(node.get("purpose")), 2000);
        if (allowed.contains("comment")) fields.comment = limited(text(node.get("comment")), 500);
        if (allowed.contains("rating")) {
            JsonNode rating = node.get("rating");
            if (rating != null && rating.isIntegralNumber() && rating.canConvertToInt()) {
                int value = rating.asInt();
                if (value >= 1 && value <= 5) fields.rating = value;
            }
        }
        return fields;
    }

    private static List<String> normalizeClear(JsonNode node) {
        if (node == null || !node.isArray()) return null;
        Set<String> values = new LinkedHashSet<>();
        for (JsonNode item : node) {
            if (!item.isTextual()) continue;
            String name = item.asText().trim();
            if ("hours".equals(name) || "time".equals(name)) {
                values.add("startHour");
                values.add("endHour");
            } else if (CLEARABLE.contains(name)) {
                values.add(name);
            }
            if (values.size() >= CLEARABLE.size()) break;
        }
        return new ArrayList<>(values);
    }

    private static String validDate(String value) {
        if (value == null || !value.matches("\\d{4}-\\d{2}-\\d{2}")) return null;
        try { return LocalDate.parse(value).toString(); }
        catch (DateTimeParseException invalid) { return null; }
    }

    private static Integer hour(JsonNode value) {
        if (value == null || !value.isIntegralNumber() || !value.canConvertToInt()) return null;
        int hour = value.asInt();
        return hour >= 0 && hour <= 24 ? hour : null;
    }

    private static String id(JsonNode value) {
        String text;
        if (value == null || value.isNull()) return null;
        if (value.isTextual()) text = value.asText().trim();
        else if (value.isIntegralNumber() && value.canConvertToLong()) text = Long.toString(value.asLong());
        else return null;
        return text.matches("[A-Za-z0-9_-]{1,64}") ? text : null;
    }

    private static String roomRef(JsonNode value) {
        String text = text(value);
        return validRoomReference(text) ? text : null;
    }

    static boolean validRoomReference(String text) {
        if (text == null || text.isEmpty() || text.codePointCount(0, text.length()) > 80) return false;
        if (text.matches(".*[/\\\\?#&=%<>`\"';].*")) return false;
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (ch < 0x20 || ch == 0x7f) return false;
        }
        return true;
    }

    private static String text(JsonNode value) {
        return value != null && value.isTextual() ? value.asText().trim() : "";
    }

    private static String limited(String value, int codePoints) {
        if (value == null) return null;
        String trimmed = value.trim();
        if (trimmed.isEmpty()) return null;
        return trimmed.codePointCount(0, trimmed.length()) <= codePoints ? trimmed : null;
    }

    private static boolean hasAny(AssistantFields fields) {
        return fields.date != null || fields.startHour != null || fields.endHour != null || fields.roomId != null
                || fields.seatId != null || fields.campus != null || fields.building != null || fields.floor != null
                || fields.hasPower != null || fields.id != null || fields.title != null || fields.description != null
                || fields.purpose != null || fields.assigneeAccountId != null || fields.rating != null
                || fields.comment != null;
    }
}
