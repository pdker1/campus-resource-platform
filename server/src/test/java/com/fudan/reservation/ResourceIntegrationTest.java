package com.fudan.reservation;

import com.fasterxml.jackson.databind.*;
import com.fudan.reservation.security.PasswordHasher;
import com.fudan.reservation.mapper.audit.OperationLogMapper;
import com.fudan.reservation.util.Digests;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named="RUN_RESOURCE_INTEGRATION",matches="true")
class ResourceIntegrationTest {
    static final String PREFIX="fudan:reservation:resource-tests:"+UUID.randomUUID()+":";
    @DynamicPropertySource static void settings(DynamicPropertyRegistry registry) { registry.add("reservation.redis-key-prefix",()->PREFIX); }
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired PasswordHasher passwords;
    @Autowired StringRedisTemplate redis;
    @SpyBean OperationLogMapper audit;
    String marker,admin,student;
    long adminId,studentAccount,studentProfile,department,otherDepartment,floor1,floor2,building,campus,otherCampus;
    final List<Long> roomIds=new ArrayList<>();
    final List<String> tokens=new ArrayList<>();

    @BeforeEach void setup() throws Exception {
        marker="it-resource-"+UUID.randomUUID().toString().replace("-","").substring(0,12);
        department=db.queryForObject("SELECT MIN(id) FROM department",Long.class);
        otherDepartment=db.queryForObject("SELECT MAX(id) FROM department",Long.class);
        floor1=db.queryForObject("SELECT f.id FROM building_floor f JOIN building_floor s ON s.building_id=f.building_id AND s.floor_label='2F' WHERE f.floor_label='1F' ORDER BY f.id LIMIT 1",Long.class);
        building=db.queryForObject("SELECT building_id FROM building_floor WHERE id=?",Long.class,floor1);
        floor2=db.queryForObject("SELECT id FROM building_floor WHERE building_id=? AND floor_label='2F'",Long.class,building);
        campus=db.queryForObject("SELECT campus_id FROM building WHERE id=?",Long.class,building);
        otherCampus=db.queryForObject("SELECT id FROM campus WHERE id<>? ORDER BY id LIMIT 1",Long.class,campus);
        String hash=passwords.hash("fudan123");
        db.update("INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES ('ADMIN',?,'resource-admin@example.edu',?,0)",marker+"a",hash);
        adminId=db.queryForObject("SELECT id FROM login_account WHERE login_name=? AND account_type='ADMIN'",Long.class,marker+"a");
        db.update("INSERT INTO management_account_role(account_id,role_id) SELECT ?,id FROM management_role WHERE code='SYSTEM_ADMIN'",adminId);
        db.update("INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password) VALUES ('STUDENT',?,'resource-student@example.edu',?,0)",marker+"s",hash);
        studentAccount=db.queryForObject("SELECT id FROM login_account WHERE login_name=? AND account_type='STUDENT'",Long.class,marker+"s");
        db.update("INSERT INTO student_profile(account_id,name,department_id) VALUES (?,'资源测试',?)",studentAccount,department);
        studentProfile=db.queryForObject("SELECT id FROM student_profile WHERE account_id=?",Long.class,studentAccount);
        admin=login("ADMIN",marker+"a"); student=login("STUDENT",marker+"s");
    }
    @AfterEach void cleanup() throws Exception {
        for(String token:tokens) mvc.perform(delete("/api/v1/auth/sessions/current").header("Authorization","Bearer "+token));
        for(Long id:roomIds) {
            db.update("DELETE FROM reservation_slot WHERE reservation_id IN (SELECT id FROM reservation WHERE study_room_id=?)",id);
            db.update("DELETE FROM reservation WHERE study_room_id=?",id);
            db.update("DELETE FROM operation_log WHERE object_type='ROOM' AND object_id=?",id);
            db.update("DELETE FROM seat WHERE study_room_id=?",id);
            db.update("DELETE FROM study_room WHERE id=?",id);
        }
        db.update("DELETE FROM student_profile WHERE account_id=?",studentAccount);
        db.update("DELETE FROM management_account_role WHERE account_id=?",adminId);
        db.update("DELETE FROM login_account WHERE id IN (?,?)",adminId,studentAccount);
        Set<String> keys=redis.keys(PREFIX+"*");if(keys!=null && !keys.isEmpty()) redis.delete(keys);
    }
    String input(Object... values) throws Exception {
        Map<String,Object> data=new LinkedHashMap<>();for(int i=0;i<values.length;i+=2)data.put(values[i].toString(),values[i+1]);return json.writeValueAsString(data);
    }
    JsonNode body(MvcResult result) throws Exception { return json.readTree(result.getResponse().getContentAsByteArray()); }
    MvcResult request(MockHttpServletRequestBuilder request,String token) throws Exception {
        if(token!=null)request.header("Authorization","Bearer "+token);return mvc.perform(request).andReturn();
    }
    MvcResult postTo(String url,String data,String token) throws Exception {return request(post("/api/v1"+url).contentType(MediaType.APPLICATION_JSON).content(data),token);}
    MvcResult getAs(String url,String token) throws Exception {return request(get("/api/v1"+url),token);}
    MvcResult patchPolicy(String id,String data) throws Exception {return request(patch("/api/v1/admin/rooms/"+id+"/reservation-policy").contentType(MediaType.APPLICATION_JSON).content(data),admin);}
    JsonNode roomPage(Object... parameters) throws Exception {
        MockHttpServletRequestBuilder query=get("/api/v1/admin/rooms").param("keyword",marker);
        for(int i=0;i<parameters.length;i+=2)query.param(parameters[i].toString(),parameters[i+1].toString());
        MvcResult result=request(query,admin);
        assertEquals(200,result.getResponse().getStatus(),result.getResolvedException()==null?"Unexpected room query response":result.getResolvedException().getMessage());
        return body(result).path("data");
    }
    String login(String type,String name) throws Exception {
        MvcResult result=postTo("/auth/sessions",input("accountType",type,"loginName",name,"password","fudan123"),null);
        assertEquals(200,result.getResponse().getStatus());String token=body(result).path("data").path("token").asText();tokens.add(token);return token;
    }
    String room(boolean publicRoom,long location,String suffix) throws Exception {
        MvcResult result=postTo("/admin/rooms",input("name",marker+suffix,"roomType",publicRoom?"PUBLIC":"DEPARTMENT","locationDescription","登记位置",
                "buildingFloorId",Long.toString(publicRoom?location:floor1),"departmentId",publicRoom?null:Long.toString(location),"openHour",0,"closeHour",24),admin);
        assertEquals(201,result.getResponse().getStatus());String id=body(result).path("data").path("id").asText();roomIds.add(Long.parseLong(id));return id;
    }
    MvcResult seat(String room,Object row,Object column,Object power,String... code) throws Exception {
        Map<String,Object> data=new LinkedHashMap<>();data.put("rowNo",row);data.put("columnNo",column);data.put("hasPower",power);if(code.length>0)data.put("seatCode",code[0]);
        return postTo("/admin/rooms/"+room+"/seats",json.writeValueAsString(data),admin);
    }
    @Test void dictionaryAndResourceReadsRespectAuthenticationAndRoles() throws Exception {
        assertEquals(401,getAs("/dictionaries/campuses",null).getResponse().getStatus());
        assertEquals(200,getAs("/dictionaries/campuses",student).getResponse().getStatus());
        JsonNode floors=body(getAs("/dictionaries/floors?buildingId="+building,student)).path("data");
        assertTrue(floors.size()>=3);for(JsonNode item:floors)assertEquals(Long.toString(building),item.path("buildingId").asText());
        assertEquals(404,getAs("/dictionaries/buildings?campusId=9223372036854775807",admin).getResponse().getStatus());
        assertEquals(400,getAs("/dictionaries/buildings?campusId=9223372036854775808",admin).getResponse().getStatus());
        assertEquals(403,getAs("/admin/rooms",student).getResponse().getStatus());
        assertEquals(403,getAs("/student/rooms",admin).getResponse().getStatus());
    }
    @Test void publicAndDepartmentRegistrationValidateOwnershipAndImmutableFields() throws Exception {
        String publicId=room(true,floor1,"public"), privateId=room(false,department,"lab");
        JsonNode publicRoom=body(getAs("/admin/rooms/"+publicId,admin)).path("data");
        assertEquals("1F",publicRoom.path("floorLabel").asText());assertTrue(publicRoom.path("departmentId").isNull());
        JsonNode privateRoom=body(getAs("/admin/rooms/"+privateId,admin)).path("data");assertEquals(Long.toString(floor1),privateRoom.path("buildingFloorId").asText());assertEquals(Long.toString(campus),privateRoom.path("campusId").asText());
        assertEquals(400,postTo("/admin/rooms",input("name","invalid","roomType","PUBLIC","locationDescription","x","buildingFloorId",Long.toString(floor1),"departmentId",Long.toString(department),"openHour",8,"closeHour",22),admin).getResponse().getStatus());
        assertEquals(400,patchPolicy(publicId,input("name","改名","openHour",8)).getResponse().getStatus());
        assertEquals(400,patchPolicy(publicId,input("maxSingleHours",4)).getResponse().getStatus());
        assertEquals(400,postTo("/admin/rooms",input("name","invalid","roomType","DEPARTMENT","locationDescription","x","departmentId",Long.toString(department),"openHour",22,"closeHour",8),admin).getResponse().getStatus());
        assertFalse(publicRoom.has("maxSingleHours"));assertFalse(publicRoom.has("maxContinuousHours"));
    }
    @Test void studentCandidatesNeverLeakOtherDepartmentsOrFallbackAcrossFloors() throws Exception {
        String one=room(true,floor1,"floor1"),two=room(true,floor2,"floor2"),own=room(false,department,"own"),other=room(false,otherDepartment,"other");
        String all=body(getAs("/student/rooms",student)).path("data").toString();
        assertTrue(all.contains(marker+"own"));assertFalse(all.contains(marker+"other"));
        assertEquals(404,getAs("/student/rooms/"+other,student).getResponse().getStatus());
        assertEquals(404,getAs("/student/rooms?studyRoomId="+other,student).getResponse().getStatus());
        JsonNode first=body(getAs("/student/rooms?buildingFloorId="+floor1,student)).path("data");for(JsonNode row:first)assertEquals(Long.toString(floor1),row.path("buildingFloorId").asText());
        assertEquals(0,body(getAs("/student/rooms?studyRoomId="+one+"&buildingFloorId="+floor2,student)).path("data").size());
        assertEquals(400,getAs("/student/rooms?campusId="+otherCampus+"&buildingId="+building,student).getResponse().getStatus());
        db.update("UPDATE study_room SET resource_status='ARCHIVED',archived_at=UTC_TIMESTAMP(3) WHERE id=?",Long.parseLong(two));
        assertEquals(404,getAs("/student/rooms/"+two,student).getResponse().getStatus());
        assertEquals(200,getAs("/admin/rooms/"+two,admin).getResponse().getStatus());
    }
    @Test void departmentSpacesUseLocationFiltersWithoutLosingDepartmentPermissionsOrCustomCodes() throws Exception {
        String own=room(false,department,"located-lab"),other=room(false,otherDepartment,"hidden-lab");
        for(String filter:new String[]{"campusId="+campus,"buildingId="+building,"buildingFloorId="+floor1}) {
            String candidates=body(getAs("/student/rooms?"+filter,student)).path("data").toString();
            assertTrue(candidates.contains(marker+"located-lab"));assertFalse(candidates.contains(marker+"hidden-lab"));
        }
        assertEquals(0,body(getAs("/student/rooms?studyRoomId="+own+"&campusId="+otherCampus,student)).path("data").size());
        assertEquals(0,body(getAs("/student/rooms?studyRoomId="+own+"&buildingFloorId="+floor2,student)).path("data").size());
        assertEquals(404,getAs("/student/rooms/"+other,student).getResponse().getStatus());
        assertEquals("LAB-CUSTOM",body(seat(own,1,1,true,"LAB-CUSTOM")).path("data").path("seatCode").asText());
        String missing=input("name",marker+"missing","roomType","DEPARTMENT","departmentId",Long.toString(department),"locationDescription","201室","openHour",8,"closeHour",22);
        assertEquals(400,postTo("/admin/rooms",missing,admin).getResponse().getStatus());
        assertEquals(404,postTo("/admin/rooms",input("name",marker+"badfloor","roomType","DEPARTMENT","departmentId",Long.toString(department),"buildingFloorId","9223372036854775807","locationDescription","201室","openHour",8,"closeHour",22),admin).getResponse().getStatus());
    }
    @Test void publicSeatCodesAreFloorSpecificAndStrictlyTyped() throws Exception {
        String one=room(true,floor1,"f1"),two=room(true,floor2,"f2");
        MvcResult a=seat(one,1,1,true),b=seat(two,1,1,false);
        assertEquals(201,a.getResponse().getStatus());assertEquals("A101",body(a).path("data").path("seatCode").asText());
        assertEquals("A201",body(b).path("data").path("seatCode").asText());assertFalse(body(a).path("data").has("liveUniqueKey"));
        assertEquals(400,seat(one,2,1,true,"CUSTOM").getResponse().getStatus());
        assertEquals(400,seat(one,27,1,true).getResponse().getStatus());assertEquals(400,seat(one,1,100,true).getResponse().getStatus());
        assertEquals(400,seat(one,1.9,2,true).getResponse().getStatus());assertEquals(400,seat(one,2,2,"true").getResponse().getStatus());
        assertEquals(400,seat(one,2,2,1).getResponse().getStatus());
        assertEquals(400,seat(one,"2",2,true).getResponse().getStatus());
        assertEquals(12001,body(seat(one,1,1,false)).path("code").asInt());
        String old=body(a).path("data").path("id").asText();
        db.update("UPDATE seat SET resource_status='DISABLED' WHERE id=?",Long.parseLong(old));
        assertEquals(409,seat(one,1,1,false).getResponse().getStatus());
        db.update("UPDATE seat SET resource_status='ARCHIVED',archived_at=UTC_TIMESTAMP(3) WHERE id=?",Long.parseLong(old));
        MvcResult replacement=seat(one,1,1,false);assertEquals(201,replacement.getResponse().getStatus());assertNotEquals(old,body(replacement).path("data").path("id").asText());
        assertEquals("ARCHIVED",body(getAs("/admin/seats/"+old,admin)).path("data").path("resourceStatus").asText());
        assertEquals(1,body(getAs("/admin/rooms/"+one+"/seats?resourceStatus=ENABLED",admin)).path("data").size());
    }
    @Test void departmentSeatsSupportCustomCaseSensitiveCodesAndUnsignedCoordinates() throws Exception {
        String id=room(false,department,"lab");
        assertEquals(201,seat(id,1,1,true,"LabA").getResponse().getStatus());assertEquals(201,seat(id,1,2,false,"laba").getResponse().getStatus());
        assertEquals(409,seat(id,1,3,true,"LabA").getResponse().getStatus());
        MvcResult large=seat(id,4294967295L,4294967295L,false,"LARGE");assertEquals(201,large.getResponse().getStatus());assertEquals(4294967295L,body(large).path("data").path("rowNo").asLong());
        assertEquals(400,seat(id,4294967296L,1,true,"TOO-LARGE").getResponse().getStatus());
        assertEquals(400,seat(id,2,1,true).getResponse().getStatus());
        db.update("UPDATE study_room SET resource_status='ARCHIVED',archived_at=UTC_TIMESTAMP(3) WHERE id=?",Long.parseLong(id));
        assertEquals(12003,body(seat(id,2,1,true,"NEW")).path("code").asInt());
    }
    @Test void policyChangesArePartialIsolatedAuditedAndProtectSignedReservations() throws Exception {
        String id=room(true,floor1,"policy"),other=room(true,floor2,"other");
        String seatId=body(seat(id,1,1,true)).path("data").path("id").asText();
        assertEquals(200,patchPolicy(id,input("openHour",8)).getResponse().getStatus());
        assertEquals(0,body(getAs("/admin/rooms/"+other,admin)).path("data").path("openHour").asInt());
        LocalDate date=LocalDate.now(ZoneId.of("Asia/Shanghai")).minusDays(1);
        Instant start=date.atTime(22,0).atZone(ZoneId.of("Asia/Shanghai")).toInstant(),end=date.plusDays(1).atStartOfDay(ZoneId.of("Asia/Shanghai")).toInstant();
        db.update("INSERT INTO reservation(student_id,study_room_id,seat_id,usage_date,start_at,end_at,status,signed_at,sign_in_source,request_key_hash,request_payload_hash) VALUES (?,?,?,?,?,?,'SIGNED',?,'MANUAL',?,?)",
                studentProfile,Long.parseLong(id),Long.parseLong(seatId),java.sql.Date.valueOf(date),Timestamp.from(start),Timestamp.from(end),Timestamp.from(start),Digests.sha256(marker),Digests.sha256(marker+"payload"));
        long reservation=db.queryForObject("SELECT id FROM reservation WHERE study_room_id=?",Long.class,Long.parseLong(id));
        for(int hour=0;hour<2;hour++)db.update("INSERT INTO reservation_slot(reservation_id,student_id,seat_id,slot_start_at) VALUES (?,?,?,?)",reservation,studentProfile,Long.parseLong(seatId),Timestamp.from(start.plusSeconds(hour*3600L)));
        assertEquals(12002,body(patchPolicy(id,input("closeHour",23))).path("code").asInt());
        assertEquals(24,body(getAs("/admin/rooms/"+id,admin)).path("data").path("closeHour").asInt());
        assertEquals(400,patchPolicy(id,"{}").getResponse().getStatus());assertEquals(400,patchPolicy(id,"{\"openHour\":null}").getResponse().getStatus());
        assertEquals(400,patchPolicy(id,input("openHour",8.5)).getResponse().getStatus());
        assertEquals(400,patchPolicy(id,input("openHour",24)).getResponse().getStatus());
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE object_type='ROOM' AND object_id=?",Integer.class,Long.parseLong(id)));
        String details=db.queryForObject("SELECT CAST(details AS CHAR) FROM operation_log WHERE object_type='ROOM' AND object_id=?",String.class,Long.parseLong(id));
        assertEquals(0,json.readTree(details).path("before").path("openHour").asInt());assertEquals(8,json.readTree(details).path("after").path("openHour").asInt());
    }
    @Test void roomFiltersTreatWildcardsLiterallyAndRejectPaginationOverflow() throws Exception {
        room(true,floor1,"%_!");room(true,floor2,"ordinary");
        MvcResult result=request(get("/api/v1/admin/rooms").param("keyword",marker+"%_!"),admin);
        assertEquals(1,body(result).path("data").path("total").asInt());
        assertEquals(0,body(request(get("/api/v1/admin/rooms").param("keyword",marker).param("pageNo","99999"),admin)).path("data").path("items").size());
        assertEquals(400,getAs("/admin/rooms?pageSize=101",admin).getResponse().getStatus());
        assertEquals(400,getAs("/admin/rooms?resourceStatus=UNKNOWN",admin).getResponse().getStatus());
    }
    @Test void adminCampusAndBuildingFiltersApplyBeforePaginationAndCount() throws Exception {
        long anotherBuildingFloor=db.queryForObject("SELECT f.id FROM building_floor f JOIN building b ON b.id=f.building_id WHERE b.campus_id=? AND b.id<>? AND f.floor_label REGEXP '^[0-9]+F$' ORDER BY f.id LIMIT 1",Long.class,campus,building);
        long otherCampusFloor=db.queryForObject("SELECT f.id FROM building_floor f JOIN building b ON b.id=f.building_id WHERE b.campus_id=? AND f.floor_label REGEXP '^[0-9]+F$' ORDER BY f.id LIMIT 1",Long.class,otherCampus);
        String first=room(true,floor1,"campus-first"),second=room(true,floor2,"campus-second");
        room(true,anotherBuildingFloor,"same-campus-other-building");String outside=room(true,otherCampusFloor,"other-campus");
        assertEquals(4,roomPage().path("total").asInt());

        // Omitting building and floor means all descendants of the selected campus.
        JsonNode allCampus=roomPage("campusId",campus);
        assertEquals(3,allCampus.path("total").asInt());assertEquals(3,allCampus.path("items").size());
        for(JsonNode item:allCampus.path("items"))assertEquals(Long.toString(campus),item.path("campusId").asText());
        JsonNode buildingOnly=roomPage("buildingId",building);
        assertEquals(2,buildingOnly.path("total").asInt());
        for(JsonNode item:buildingOnly.path("items"))assertEquals(Long.toString(building),item.path("buildingId").asText());
        assertEquals(2,roomPage("campusId",campus,"buildingId",building).path("total").asInt());
        JsonNode oneFloor=roomPage("campusId",campus,"buildingId",building,"buildingFloorId",floor1);
        assertEquals(1,oneFloor.path("total").asInt());assertEquals(first,oneFloor.path("items").get(0).path("id").asText());

        JsonNode secondPage=roomPage("campusId",campus,"pageSize",1,"pageNo",2);
        assertEquals(3,secondPage.path("total").asInt());assertEquals(1,secondPage.path("items").size());
        assertEquals(second,secondPage.path("items").get(0).path("id").asText());
        JsonNode beyond=roomPage("campusId",campus,"pageSize",1,"pageNo",4);
        assertEquals(3,beyond.path("total").asInt());assertEquals(0,beyond.path("items").size());
        JsonNode other=roomPage("campusId",otherCampus);
        assertEquals(1,other.path("total").asInt());assertEquals(outside,other.path("items").get(0).path("id").asText());
    }
    @Test void adminLocationOwnershipAndStatusFiltersFormOneIntersection() throws Exception {
        room(true,floor1,"public");String own=room(false,department,"own-lab");room(false,otherDepartment,"other-lab");
        db.update("UPDATE study_room SET resource_status='DISABLED' WHERE id=?",Long.parseLong(own));
        assertEquals(1,roomPage("campusId",campus,"roomType","PUBLIC").path("total").asInt());
        assertEquals(2,roomPage("campusId",campus,"roomType","DEPARTMENT").path("total").asInt());
        JsonNode ownLab=roomPage("campusId",campus,"buildingId",building,"roomType","DEPARTMENT","departmentId",department,"resourceStatus","DISABLED");
        assertEquals(1,ownLab.path("total").asInt());assertEquals(own,ownLab.path("items").get(0).path("id").asText());
        assertEquals(0,roomPage("campusId",campus,"roomType","DEPARTMENT","departmentId",department,"resourceStatus","ENABLED").path("total").asInt());
        assertEquals(0,roomPage("campusId",otherCampus,"roomType","DEPARTMENT","departmentId",department).path("total").asInt());
        // Existing filter intersection semantics are retained for contradictory API inputs.
        assertEquals(0,roomPage("campusId",campus,"roomType","PUBLIC","departmentId",department).path("total").asInt());
    }
    @Test void adminLocationFiltersRejectInvalidIdsAndCrossHierarchyCombinations() throws Exception {
        long otherBuilding=db.queryForObject("SELECT id FROM building WHERE campus_id=? ORDER BY id LIMIT 1",Long.class,otherCampus);
        assertEquals(400,getAs("/admin/rooms?campusId="+otherCampus+"&buildingId="+building,admin).getResponse().getStatus());
        assertEquals(400,getAs("/admin/rooms?campusId="+otherCampus+"&buildingFloorId="+floor1,admin).getResponse().getStatus());
        assertEquals(400,getAs("/admin/rooms?buildingId="+otherBuilding+"&buildingFloorId="+floor1,admin).getResponse().getStatus());
        assertEquals(400,getAs("/admin/rooms?campusId=invalid",admin).getResponse().getStatus());
        assertEquals(400,getAs("/admin/rooms?buildingId=0",admin).getResponse().getStatus());
        assertEquals(404,getAs("/admin/rooms?campusId=9223372036854775807",admin).getResponse().getStatus());
        assertEquals(404,getAs("/admin/rooms?buildingId=9223372036854775807",admin).getResponse().getStatus());
    }
    @Test void policyAuditFailureRollsBackHours() throws Exception {
        String id=room(true,floor1,"rollback");
        doThrow(new org.springframework.dao.DataIntegrityViolationException("test rollback")).when(audit)
                .insertRoomHours(anyLong(),eq(Long.parseLong(id)),anyString(),anyString(),any(byte[].class),any(Instant.class));
        assertEquals(503,patchPolicy(id,input("openHour",9)).getResponse().getStatus());
        assertEquals(0,db.queryForObject("SELECT open_hour FROM study_room WHERE id=?",Integer.class,Long.parseLong(id)));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE object_type='ROOM' AND object_id=?",Integer.class,Long.parseLong(id)));
    }
    @Test void concurrentSeatRegistrationCannotDuplicatePosition() throws Exception {
        String id=room(true,floor1,"race");ExecutorService pool=Executors.newFixedThreadPool(2);CountDownLatch start=new CountDownLatch(1);
        try {
            Callable<Integer> action=()->{start.await();return seat(id,1,1,true).getResponse().getStatus();};
            Future<Integer> a=pool.submit(action),b=pool.submit(action);start.countDown();
            List<Integer> result=Arrays.asList(a.get(20,TimeUnit.SECONDS),b.get(20,TimeUnit.SECONDS));Collections.sort(result);assertEquals(Arrays.asList(201,409),result);
            assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM seat WHERE study_room_id=?",Integer.class,Long.parseLong(id)));
        } finally {pool.shutdownNow();}
    }
}
