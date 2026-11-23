package com.fudan.workflow;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;
import java.util.*;

@Component
public class M1Client {
    private final RestTemplate http;
    private final ObjectMapper json;
    private final String baseUrl;
    private final String serviceToken;

    public M1Client(RestTemplate http, ObjectMapper json,
            @Value("${workflow.m1-base-url}") String baseUrl,
            @Value("${workflow.service-token}") String serviceToken) {
        this.http = http;
        this.json = json;
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.serviceToken = serviceToken;
    }

    public UserIdentity identity(String authorization) {
        if (authorization == null || !authorization.matches("Bearer [^\\s]+")) {
            throw new WorkflowException(401, 10002, "请先登录");
        }
        JsonNode data = userGet("/api/v1/auth/me", authorization);
        String type = data.path("accountType").asText();
        String account = data.path("accountId").asText();
        if ((!"STUDENT".equals(type) && !"ADMIN".equals(type)) || !account.matches("[1-9][0-9]*")) {
            throw new WorkflowException(403, 10003, "当前身份无权使用报修功能");
        }
        String name = data.path("name").asText("");
        Map<String,RoomScope> permissions=new LinkedHashMap<>();
        JsonNode scopes=data.path("permissionScopes");
        data.path("permissions").forEach(key->{
            JsonNode scope=scopes.path(key.asText());
            if(scope.isObject() && scope.path("allRooms").isBoolean() && scope.path("roomIds").isArray()) {
                Set<String> ids=new LinkedHashSet<>();scope.path("roomIds").forEach(id->ids.add(id.asText()));
                permissions.put(key.asText(),new RoomScope(scope.path("allRooms").asBoolean(),ids));
            }
        });
        return new UserIdentity(account,type,name.isEmpty()?data.path("loginName").asText():name,permissions);
    }

    public void validateRoom(String roomId, UserIdentity user, String authorization) {
        if(user.isAdmin())user.requireRoom("repair.process",roomId);
        String scope = user.isAdmin() ? "admin" : "student";
        JsonNode room = userGet("/api/v1/" + scope + "/rooms/" + roomId, authorization);
        if (!roomId.equals(room.path("id").asText()) || room.path("resourceStatus").asText().isEmpty()) {
            throw new WorkflowException(503, 10007, "空间状态未确认，请稍后核对");
        }
        if ("ARCHIVED".equals(room.path("resourceStatus").asText())) {
            throw new WorkflowException(409, 12003, "空间已注销，不能新建报修");
        }
        if (!user.isAdmin() && room.path("maintenanceBlocked").asBoolean()) {
            throw new WorkflowException(409, 12004, "空间正在维修，暂不能提交此报修");
        }
    }

    private JsonNode userGet(String path, String authorization) {
        HttpHeaders headers = new HttpHeaders();
        headers.set(HttpHeaders.AUTHORIZATION, authorization);
        try {
            JsonNode response = http.exchange(baseUrl + path, HttpMethod.GET,
                    new HttpEntity<>(headers), JsonNode.class).getBody();
            return successfulData(response);
        } catch (HttpStatusCodeException error) {
            int status = error.getRawStatusCode();
            if (status == 401 || status == 403 || status == 404 || status == 400 || status == 409) {
                int code = errorCode(error);
                if (status == 401) code = 10002;
                if (status == 403 && code != 11002) code = 10003;
                if (status == 404) throw new WorkflowException(404, 10004, "空间不存在或无权访问");
                if (status == 401 || status == 403) throw new WorkflowException(status, code, "登录或访问权限已失效");
                throw new WorkflowException(status, code == 0 ? 10001 : code, rejectionMessage(code));
            }
            throw new WorkflowException(503, 10007, "预约服务暂不可用，无法核验访问权限");
        } catch (RestClientException | RemoteFailure error) {
            throw new WorkflowException(503, 10007, "预约服务暂不可用，无法核验访问权限");
        }
    }

    public RemoteState read(String roomId, String orderId) {
        return exchange(roomId, orderId, HttpMethod.GET, null);
    }

    public RemoteState write(String roomId, String orderId, String state) {
        return exchange(roomId, orderId, HttpMethod.PUT, state);
    }

    private RemoteState exchange(String roomId, String orderId, HttpMethod method, String state) {
        if (serviceToken == null || serviceToken.trim().isEmpty()) throw new RemoteFailure("M1服务凭证未配置");
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Service-Token", serviceToken);
        Object body = state == null ? null : Collections.singletonMap("state", state);
        try {
            JsonNode response = http.exchange(baseUrl + "/internal/v1/rooms/" + roomId
                    + "/maintenance-orders/" + orderId, method, new HttpEntity<>(body, headers), JsonNode.class).getBody();
            JsonNode data = successfulData(response);
            String actualState = data.path("state").asText();
            if (!roomId.equals(data.path("roomId").asText()) || !orderId.equals(data.path("workOrderId").asText())
                    || !"M3".equals(data.path("sourceModule").asText())
                    || (!"IN_REPAIR".equals(actualState) && !"ACCEPTED".equals(actualState))
                    || !data.path("maintenanceBlocked").isBoolean()
                    || data.path("effectiveResourceStatus").asText().isEmpty()) {
                throw new RemoteFailure("M1核对响应不完整，保留待同步状态");
            }
            return new RemoteState(actualState, data.path("maintenanceBlocked").asBoolean(),
                    data.path("effectiveResourceStatus").asText());
        } catch (HttpStatusCodeException error) {
            if (method == HttpMethod.GET && error.getRawStatusCode() == 404) return null;
            int status = error.getRawStatusCode();
            int code = errorCode(error);
            if ((status == 400 || status == 404 || status == 409) && code != 0) {
                throw new RemoteRejected(rejectionMessage(code));
            }
            throw new RemoteFailure("M1返回HTTP " + error.getRawStatusCode() + "，请核对或重试同步");
        } catch (RestClientException error) {
            throw new RemoteFailure("M1连接或响应未确认，请核对或重试同步");
        }
    }

    private int errorCode(HttpStatusCodeException error) {
        try { return json.readTree(error.getResponseBodyAsString()).path("code").asInt(); }
        catch (Exception invalid) { return 0; }
    }

    private String rejectionMessage(int code) {
        if (code == 12003) return "空间已注销，不能进入维修";
        if (code == 12004) return "空间正在维修，暂不能提交此报修";
        if (code == 10004) return "空间或工单不存在，当前操作已拒绝";
        return "预约服务已拒绝当前操作，请核对资源与工单状态";
    }

    private JsonNode successfulData(JsonNode response) {
        if (response == null || response.path("code").asInt(-1) != 0 || !response.path("data").isObject()) {
            throw new RemoteFailure("M1响应格式不正确");
        }
        return response.path("data");
    }

    public static class UserIdentity {
        public final String accountId;
        public final String accountType;
        public final String name;
        public final Map<String,RoomScope> permissions;
        public UserIdentity(String accountId, String accountType, String name) {
            this(accountId,accountType,name,Collections.emptyMap());
        }
        public UserIdentity(String accountId,String accountType,String name,Map<String,RoomScope> permissions) {
            this.accountId=accountId;this.accountType=accountType;this.name=name;this.permissions=permissions;
        }
        public void require(String permission) {
            if(!isAdmin() || !permissions.containsKey(permission))throw new WorkflowException(403,10003,"当前账号没有此管理权限");
        }
        public void requireRoom(String permission,String room) {
            require(permission);RoomScope scope=permissions.get(permission);
            if(!scope.allRooms && !scope.roomIds.contains(room))throw new WorkflowException(403,10003,"教室不在当前管理范围");
        }
        public List<String> roomIds(String permission) { require(permission);RoomScope scope=permissions.get(permission);return scope.allRooms?null:new ArrayList<>(scope.roomIds); }
        public boolean isAdmin() { return "ADMIN".equals(accountType); }
    }

    public static class RoomScope {
        public final boolean allRooms;public final Set<String> roomIds;
        public RoomScope(boolean allRooms,Set<String> roomIds) {this.allRooms=allRooms;this.roomIds=roomIds;}
    }

    public static class RemoteState {
        public final String state;
        public final boolean maintenanceBlocked;
        public final String effectiveResourceStatus;
        public RemoteState(String state, boolean maintenanceBlocked, String effectiveResourceStatus) {
            this.state = state;
            this.maintenanceBlocked = maintenanceBlocked;
            this.effectiveResourceStatus = effectiveResourceStatus;
        }
    }

    public static class RemoteFailure extends RuntimeException {
        public RemoteFailure(String message) { super(message); }
    }

    public static class RemoteRejected extends RuntimeException {
        public RemoteRejected(String message) { super(message); }
    }
}
