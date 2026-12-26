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
import com.fudan.workflow.classroom.ClassroomApplication;
import java.time.Instant;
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
        return new UserIdentity(account,type,name.isEmpty()?data.path("loginName").asText():name,permissions,
                data.path("classroomApplicationEligible").isBoolean() && data.path("classroomApplicationEligible").asBoolean(),
                !data.path("mustChangePassword").isBoolean() || data.path("mustChangePassword").asBoolean());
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

    public Assignee repairAssignee(String roomId, String accountId, String authorization) {
        JsonNode data;
        try{data=userGet("/api/v1/admin/rooms/"+roomId+"/repair-assignees/"+accountId,authorization);}
        catch(WorkflowException rejected){if(rejected.status==404)throw new WorkflowException(404,10004,"该教室当前无此可派维修员");throw rejected;}
        if(!data.path("accountId").isTextual() || !accountId.equals(data.path("accountId").asText()) || !data.path("name").isTextual())
            throw new WorkflowException(503,10007,"当前维修员资格未确认，请重新核对");
        return new Assignee(accountId,data.path("name").asText());
    }
    public static class Assignee {
        public final String accountId;
        public final String name;
        public Assignee(String accountId,String name){this.accountId=accountId;this.name=name;}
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

    public JsonNode classroomRoom(String roomId,String authorization) {
        JsonNode room=userGet("/api/v1/classroom-booking/rooms/"+roomId,authorization);
        if(!roomId.equals(room.path("id").asText()) || !room.path("classroomBookingEnabled").isBoolean()
                || !room.path("classroomBookingEnabled").asBoolean() || !"ENABLED".equals(room.path("resourceStatus").asText())
                || room.path("maintenanceBlocked").asBoolean()) throw new WorkflowException(409,10005,"教室当前不允许整室申请");
        return room;
    }

    public ClassroomRemoteState readClassroom(ClassroomApplication application) {
        return classroomExchange(application,HttpMethod.GET,null);
    }
    public ClassroomRemoteState writeClassroom(ClassroomApplication a,String target,boolean onlyIfNeverActivated) {
        Map<String,Object> body=new LinkedHashMap<>();body.put("state",target);
        if("ACTIVE".equals(target)) {
            if(a.attendeeCount!=null)body.put("attendeeCount",a.attendeeCount);
            body.put("applicantAccountId",a.applicantAccountId);body.put("initialReviewerAccountId",a.initialReviewerAccountId);
            body.put("finalReviewerAccountId",a.finalReviewerAccountId);body.put("startAt",a.startAt.toString());body.put("endAt",a.endAt.toString());
            body.put("submittedAt",a.submittedAt.toString());body.put("deadlineAt",a.deadlineAt.toString());
        }else body.put("onlyIfNeverActivated",onlyIfNeverActivated);
        return classroomExchange(a,HttpMethod.PUT,body);
    }
    private ClassroomRemoteState classroomExchange(ClassroomApplication a,HttpMethod method,Map<String,Object> body) {
        if(serviceToken==null || serviceToken.trim().isEmpty())throw new RemoteFailure("M1服务凭证未配置");
        HttpHeaders headers=new HttpHeaders();headers.set("X-Service-Token",serviceToken);
        try {
            JsonNode data=successfulData(http.exchange(baseUrl+"/internal/v1/rooms/"+a.roomId+"/classroom-applications/"+a.id,
                    method,new HttpEntity<>(body,headers),JsonNode.class).getBody());
            String state=data.path("state").asText();
            if(!a.id.equals(data.path("applicationId").asText()) || !a.roomId.equals(data.path("roomId").asText())
                    || !"M2".equals(data.path("sourceModule").asText()) || !("ACTIVE".equals(state)||"RELEASED".equals(state)))
                throw new RemoteFailure("M1整室回执不完整，保留待确认状态");
            Instant effective=nullableInstant(data,"effectiveAt"),released=nullableInstant(data,"releasedAt");
            if("ACTIVE".equals(state) && (effective==null || !effective.isBefore(a.deadlineAt)
                    || !a.applicantAccountId.equals(data.path("applicantAccountId").asText())
                    || !a.startAt.equals(nullableInstant(data,"startAt")) || !a.endAt.equals(nullableInstant(data,"endAt"))
                    || !a.deadlineAt.equals(nullableInstant(data,"deadlineAt"))))
                throw new RemoteFailure("M1占用内容或有效写入时刻不一致，请核对原申请");
            return new ClassroomRemoteState(state,effective,released);
        }catch(HttpStatusCodeException failure) {
            if(method==HttpMethod.GET && failure.getRawStatusCode()==404)return null;
            int status=failure.getRawStatusCode(),code=errorCode(failure);
            if((status==400 || status==403 || status==404 || status==409) && code!=0)
                throw new RemoteRejected("M1已拒绝整室占用，请核对资格、教室、截止和个人预约（"+code+"）",code);
            throw new RemoteFailure("M1整室响应未确认（HTTP "+status+"），请核对原申请");
        }catch(RestClientException failure){throw new RemoteFailure("M1连接或整室响应未确认，请核对原申请");}
    }
    private Instant nullableInstant(JsonNode data,String field) {
        JsonNode value=data.path(field);if(value.isMissingNode()||value.isNull())return null;
        try {if(!value.isTextual())throw new IllegalArgumentException();return Instant.parse(value.asText());}
        catch(RuntimeException invalid){throw new RemoteFailure("M1整室回执时间格式不正确");}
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
        public final boolean classroomApplicationEligible;
        public final boolean mustChangePassword;
        public UserIdentity(String accountId, String accountType, String name) {
            this(accountId,accountType,name,Collections.emptyMap());
        }
        public UserIdentity(String accountId,String accountType,String name,Map<String,RoomScope> permissions) {
            this(accountId,accountType,name,permissions,false);
        }
        public UserIdentity(String accountId,String accountType,String name,Map<String,RoomScope> permissions,boolean eligible) {
            this(accountId,accountType,name,permissions,eligible,false);
        }
        public UserIdentity(String accountId,String accountType,String name,Map<String,RoomScope> permissions,boolean eligible,boolean mustChangePassword) {
            this.accountId=accountId;this.accountType=accountType;this.name=name;this.permissions=permissions;this.classroomApplicationEligible=eligible;this.mustChangePassword=mustChangePassword;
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
        public boolean hasRoom(String permission,String room) {RoomScope scope=permissions.get(permission);return isAdmin() && scope!=null && (scope.allRooms || scope.roomIds.contains(room));}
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
        public final int code;
        public RemoteRejected(String message) { this(message,10005); }
        public RemoteRejected(String message,int code) { super(message);this.code=code; }
    }
    public static class ClassroomRemoteState {
        public final String state;
        public final Instant effectiveAt,releasedAt;
        public ClassroomRemoteState(String state,Instant effectiveAt,Instant releasedAt) {this.state=state;this.effectiveAt=effectiveAt;this.releasedAt=releasedAt;}
    }
}
