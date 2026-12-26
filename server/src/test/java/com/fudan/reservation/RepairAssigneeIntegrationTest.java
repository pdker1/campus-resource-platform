package com.fudan.reservation;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@EnabledIfEnvironmentVariable(named="RUN_REPAIR_ACCESS_INTEGRATION",matches="true")
@Import(IsolatedIntegrationTestConfiguration.class)
class RepairAssigneeIntegrationTest extends ReservationIntegrationTest {
    final List<Long> extraAccounts=new ArrayList<>(),extraRoles=new ArrayList<>();
    @BeforeAll static void exclusiveTarget() {
        assertTrue(System.getenv("DB_NAME")!=null && System.getenv("DB_NAME").matches("[A-Za-z0-9_]+_repair_access_it")
                && "127.0.0.1".equals(System.getenv("DB_HOST")) && "13306".equals(System.getenv("DB_PORT"))
                && "16379".equals(System.getenv("REDIS_PORT")) && "true".equals(System.getenv("RUN_RESERVATION_INTEGRATION")),"Use both opt-ins and an exclusive *_repair_access_it database");
    }
    @AfterEach void removeAppointments() {
        List<Long> people=new ArrayList<>(extraAccounts);people.add(adminId);people.add(a1);people.add(a2);
        for(long person:people){db.update("DELETE FROM operation_log WHERE operator_account_id=?",person);db.update("DELETE FROM management_account_room WHERE account_id=?",person);}
        for(long role:extraRoles){db.update("DELETE FROM management_account_role WHERE role_id=?",role);db.update("DELETE FROM management_role_permission WHERE role_id=?",role);db.update("DELETE FROM management_role WHERE id=?",role);}
        for(long person:extraAccounts){db.update("DELETE FROM management_account_role WHERE account_id=?",person);db.update("DELETE FROM login_account WHERE id=?",person);}
    }
    long role(String scope,String... keys) {
        String code="CUSTOM_"+UUID.randomUUID().toString().replace("-","");db.update("INSERT INTO management_role(code,name,scope_type) VALUES(?,?,?)",code,marker,scope);
        long id=db.queryForObject("SELECT id FROM management_role WHERE code=?",Long.class,code);extraRoles.add(id);for(String key:keys)db.update("INSERT INTO management_role_permission(role_id,permission_key) VALUES(?,?)",id,key);return id;
    }
    long account(String suffix) {long id=account("ADMIN",marker+suffix,db.queryForObject("SELECT password_hash FROM login_account WHERE id=?",String.class,adminId));extraAccounts.add(id);db.update("DELETE FROM management_account_role WHERE account_id=?",id);return id;}
    void bind(long account,long role,long... assignedRooms) {db.update("INSERT INTO management_account_role(account_id,role_id) VALUES(?,?)",account,role);for(long assigned:assignedRooms)db.update("INSERT IGNORE INTO management_account_room(account_id,room_id) VALUES(?,?)",account,assigned);}
    long worker(String suffix,long assigned) {long id=account(suffix);bind(id,role("ASSIGNED_ROOMS","resource.read","repair.work"),assigned);return id;}
    String candidates(long target) {return "/admin/rooms/"+target+"/repair-assignees";}
    boolean has(JsonNode identity,String key) {for(JsonNode permission:identity.path("permissions"))if(key.equals(permission.asText()))return true;return false;}
    @Test void systemIsNotAnAutomaticTechnicianButMayBeExplicitlyAppointed() throws Exception {
        JsonNode before=data(getAs("/auth/me",admin));assertFalse(has(before,"repair.work"));assertTrue(has(before,"repair.process"));assertTrue(has(before,"repair.escalation.read"));
        assertEquals(404,getAs(candidates(room)+"/"+adminId,admin).getResponse().getStatus());
        bind(adminId,role("ASSIGNED_ROOMS","resource.read","repair.work"),room);
        JsonNode after=data(getAs("/auth/me",admin));assertTrue(has(after,"repair.work"));assertFalse(after.path("permissionScopes").path("repair.work").path("allRooms").asBoolean());assertEquals(1,after.path("permissionScopes").path("repair.work").path("roomIds").size());assertTrue(after.path("permissionScopes").path("repair.process").path("allRooms").asBoolean());
        assertEquals(200,getAs(candidates(room)+"/"+adminId,admin).getResponse().getStatus());assertEquals(404,getAs(candidates(otherRoom)+"/"+adminId,admin).getResponse().getStatus());
        for(JsonNode entry:data(getAs("/admin/access/roles",admin)))if("SYSTEM_ADMIN".equals(entry.path("code").asText()))assertFalse(entry.path("permissions").toString().contains("\"repair.work\""));
    }
    @Test void assignedCoordinatorCannotUseSchoolReadToListOrAppointOutsideItsRoom() throws Exception {
        long coordinator=account("coordinator");bind(coordinator,role("ASSIGNED_ROOMS","resource.read","repair.read","repair.process"),room);bind(coordinator,role("ALL_ROOMS","resource.read","repair.read"));String token=login("ADMIN",marker+"coordinator");
        long first=worker("workerA",room),second=worker("workerB",otherRoom);JsonNode page=data(getAs(candidates(room),token));assertEquals(1,page.path("total").asInt());JsonNode person=page.path("items").get(0);assertEquals(Long.toString(first),person.path("accountId").asText());assertEquals(2,person.size());assertFalse(person.has("email"));assertFalse(person.has("roleIds"));
        assertEquals(200,getAs(candidates(room)+"/"+first,token).getResponse().getStatus());assertEquals(404,getAs(candidates(room)+"/"+second,token).getResponse().getStatus());assertEquals(403,getAs(candidates(otherRoom),token).getResponse().getStatus());assertEquals(200,getAs("/admin/rooms/"+otherRoom,token).getResponse().getStatus());assertEquals(403,getAs("/admin/access/accounts",token).getResponse().getStatus());
    }
    @Test void executionOnlyAndStudentAccountsCannotReadManagementCandidates() throws Exception {
        long technician=worker("onlyWork",room);String token=login("ADMIN",marker+"onlyWork");JsonNode identity=data(getAs("/auth/me",token));assertTrue(has(identity,"repair.work"));assertFalse(has(identity,"repair.read"));assertFalse(has(identity,"repair.process"));assertFalse(has(identity,"repair.escalation.read"));
        assertEquals(403,getAs(candidates(room),token).getResponse().getStatus());assertEquals(200,getAs("/admin/rooms/"+room,token).getResponse().getStatus());assertEquals(403,getAs("/admin/rooms/"+otherRoom,token).getResponse().getStatus());assertEquals(403,getAs(candidates(room),t1).getResponse().getStatus());assertEquals(404,getAs(candidates(room)+"/"+a1,admin).getResponse().getStatus());
    }
    @Test void revokedRoleRoomOrAccountImmediatelyChangesTheExistingSessionAndCandidateFact() throws Exception {
        long person=worker("revoked",room);String token=login("ADMIN",marker+"revoked");long role=extraRoles.get(0);assertEquals(200,getAs(candidates(room)+"/"+person,admin).getResponse().getStatus());
        db.update("DELETE FROM management_role_permission WHERE role_id=? AND permission_key='repair.work'",role);assertEquals(404,getAs(candidates(room)+"/"+person,admin).getResponse().getStatus());assertFalse(has(data(getAs("/auth/me",token)),"repair.work"));
        db.update("INSERT INTO management_role_permission(role_id,permission_key) VALUES(?,'repair.work')",role);db.update("DELETE FROM management_account_room WHERE account_id=?",person);assertEquals(404,getAs(candidates(room)+"/"+person,admin).getResponse().getStatus());assertTrue(data(getAs("/auth/me",token)).path("permissionScopes").path("repair.work").path("roomIds").isEmpty());
        db.update("INSERT INTO management_account_room(account_id,room_id) VALUES(?,?)",person,otherRoom);assertEquals(200,getAs(candidates(otherRoom)+"/"+person,admin).getResponse().getStatus());assertEquals(404,getAs(candidates(room)+"/"+person,admin).getResponse().getStatus());db.update("DELETE FROM login_account WHERE id=?",person);assertEquals(404,getAs(candidates(otherRoom)+"/"+person,admin).getResponse().getStatus());assertEquals(401,getAs("/auth/me",token).getResponse().getStatus());
    }
    @Test void roleApiRequiresAssignedExecutionAndNeverDelegatesSystemEscalation() throws Exception {
        assertEquals(400,request(post("/api/v1/admin/access/roles").contentType(MediaType.APPLICATION_JSON).content(input("name",marker,"scopeType","ALL_ROOMS","permissions",Arrays.asList("resource.read","repair.work"))),admin).getResponse().getStatus());
        assertEquals(400,request(post("/api/v1/admin/access/roles").contentType(MediaType.APPLICATION_JSON).content(input("name",marker,"scopeType","ASSIGNED_ROOMS","permissions",Collections.singletonList("repair.work"))),admin).getResponse().getStatus());
        org.springframework.test.web.servlet.MvcResult created=request(post("/api/v1/admin/access/roles").contentType(MediaType.APPLICATION_JSON).content(input("name",marker,"scopeType","ASSIGNED_ROOMS","permissions",Arrays.asList("resource.read","repair.work"))),admin);assertEquals(201,created.getResponse().getStatus());extraRoles.add(Long.parseLong(data(created).path("id").asText()));
        assertEquals(400,request(post("/api/v1/admin/access/roles").contentType(MediaType.APPLICATION_JSON).content(input("name",marker,"scopeType","ALL_ROOMS","permissions",Collections.singletonList("repair.escalation.read"))),admin).getResponse().getStatus());
    }
    @Test void candidatePaginationDeduplicatesRolesAndEscapesLiteralSearch() throws Exception {
        long first=worker("candidate%one",room),second=worker("candidate_two",room);bind(first,role("ASSIGNED_ROOMS","resource.read","repair.work"),room);
        JsonNode firstPage=data(request(get("/api/v1"+candidates(room)).param("keyword",marker).param("pageSize","1"),admin));JsonNode secondPage=data(request(get("/api/v1"+candidates(room)).param("keyword",marker).param("pageSize","1").param("pageNo","2"),admin));assertEquals(2,firstPage.path("total").asInt());assertEquals(2,secondPage.path("total").asInt());assertEquals(Long.toString(first),firstPage.path("items").get(0).path("accountId").asText());assertEquals(Long.toString(second),secondPage.path("items").get(0).path("accountId").asText());
        JsonNode literal=data(request(get("/api/v1"+candidates(room)).param("keyword","%"),admin));assertEquals(1,literal.path("total").asInt());assertEquals(Long.toString(first),literal.path("items").get(0).path("accountId").asText());
        assertEquals(400,request(get("/api/v1"+candidates(room)).param("pageSize","101"),admin).getResponse().getStatus());db.update("UPDATE study_room SET resource_status='ARCHIVED',archived_at=? WHERE id=?",java.sql.Timestamp.from(now),room);assertEquals(409,getAs(candidates(room),admin).getResponse().getStatus());
    }
}
