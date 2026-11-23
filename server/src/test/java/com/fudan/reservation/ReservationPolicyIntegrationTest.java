package com.fudan.reservation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fudan.reservation.mapper.system.ReservationPolicyMapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.beans.factory.annotation.Autowired;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;
import java.util.UUID;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@EnabledIfEnvironmentVariable(named="RUN_RESERVATION_INTEGRATION",matches="true")
class ReservationPolicyIntegrationTest extends ReservationIntegrationTest {
    static final String PATH="/api/v1/admin/system/reservation-policy";
    @SpyBean ReservationPolicyMapper policies;
    @Autowired SqlSessionTemplate sql;
    @BeforeAll static void isolatedOnly() {
        String database=System.getenv("DB_NAME");
        assertTrue(database!=null && database.startsWith("fudan_reservation_") && database.endsWith("_it")
                && "127.0.0.1".equals(System.getenv("DB_HOST")) && "13306".equals(System.getenv("DB_PORT"))
                && "16379".equals(System.getenv("REDIS_PORT")),
                "Policy integration requires an explicit dedicated _it database and isolated storage ports");
    }
    @BeforeEach void policyDefaults(TestInfo test) {
        if(test.getTestMethod().get().getDeclaringClass()==ReservationPolicyIntegrationTest.class)
            db.update("UPDATE reservation_policy SET max_single_hours=4,version=0,updated_by=NULL WHERE policy_key='GLOBAL'");
    }
    @AfterEach void resetPolicy() {
        reset(policies);
        db.update("DELETE FROM operation_log WHERE operator_account_id=? AND action_type='UPDATE_SYSTEM_SETTINGS'",adminId);
        db.update("UPDATE reservation_policy SET max_single_hours=4,version=0,updated_by=NULL WHERE policy_key='GLOBAL'");
    }
    MvcResult update(int hours,String version,String token) throws Exception {
        return request(patch(PATH).contentType(MediaType.APPLICATION_JSON)
                .content(input("maxSingleHours",hours,"expectedVersion",version)),token);
    }
    int maxHours() { return db.queryForObject("SELECT max_single_hours FROM reservation_policy WHERE policy_key='GLOBAL'",Integer.class); }
    @Test void configuredFourHourBoundaryAppliesToOptionsSearchSeatMapAndDirectCreation() throws Exception {
        assertEquals(4,data(request(get(PATH),admin)).path("maxSingleHours").asInt());
        JsonNode options=data(getAs("/student/rooms/"+room+"/time-options?usageDate="+day+"&startHour=10",t1));
        assertEquals(4,options.path("maxSingleHours").asInt());
        assertEquals(14,options.path("endHours").get(options.path("endHours").size()-1).asInt());
        assertEquals(201,create(seat1,10,14,UUID.randomUUID().toString(),t1).getResponse().getStatus());
        MvcResult tooLong=create(seat2,10,15,UUID.randomUUID().toString(),t2);
        assertEquals(409,tooLong.getResponse().getStatus());assertEquals(13009,body(tooLong).path("code").asInt());
        assertEquals(13009,body(getAs("/student/room-availability?"+interval(10,15),t2)).path("code").asInt());
        assertEquals(13009,body(getAs("/student/rooms/"+room+"/seat-map?"+interval(10,15),t2)).path("code").asInt());
        assertEquals(4,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s2));
    }
    @Test void changedLimitUpdatesOptionsButRetainsExistingLongOrderAndOriginalReplay() throws Exception {
        assertEquals(200,update(6,"0",admin).getResponse().getStatus());
        JsonNode options=data(getAs("/student/rooms/"+room+"/time-options?usageDate="+day+"&startHour=10",t1));
        assertEquals(16,options.path("endHours").get(options.path("endHours").size()-1).asInt());
        String key=UUID.randomUUID().toString();MvcResult first=create(seat1,10,16,key,t1);
        assertEquals(201,first.getResponse().getStatus());String id=data(first).path("id").asText();
        assertEquals(200,update(2,"1",admin).getResponse().getStatus());
        MvcResult replay=create(seat1,10,16,key,t1);assertEquals(200,replay.getResponse().getStatus());assertEquals(id,data(replay).path("id").asText());
        assertEquals("RESERVED",data(getAs("/student/reservations/"+id,t1)).path("status").asText());
        assertEquals(6,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
        assertEquals(409,create(seat2,10,16,UUID.randomUUID().toString(),t2).getResponse().getStatus());
        options=data(getAs("/student/rooms/"+room+"/time-options?usageDate="+day+"&startHour=10",t2));
        assertEquals(12,options.path("endHours").get(options.path("endHours").size()-1).asInt());
    }
    @Test void adjacentBookingsHaveNoContinuousOrDailyQuota() throws Exception {
        create(seat1,9,13,t1);create(otherSeat,13,17,t1);create(seat1,17,21,t1);
        assertEquals(12,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
    }
    @Test void studentAndAdministratorWithoutSystemRoleCannotReadOrChangeSettings() throws Exception {
        assertEquals(401,request(get(PATH),null).getResponse().getStatus());
        assertEquals(403,request(get(PATH),t1).getResponse().getStatus());
        assertEquals(403,update(2,"0",t1).getResponse().getStatus());
        long unassigned=account("ADMIN",marker+"no-role",passwords.hash("fudan123"));
        db.update("DELETE FROM management_account_role WHERE account_id=?",unassigned);
        try {
            String token=login("ADMIN",marker+"no-role");
            assertEquals(403,request(get(PATH),token).getResponse().getStatus());
            assertEquals(403,update(2,"0",token).getResponse().getStatus());
            assertEquals(4,maxHours());
        } finally { db.update("DELETE FROM login_account WHERE id=?",unassigned); }
    }
    @Test void staleVersionCannotOverwriteAndNoopDoesNotCreateAnotherAudit() throws Exception {
        assertEquals("1",data(update(3,"0",admin)).path("version").asText());
        assertEquals(409,update(2,"0",admin).getResponse().getStatus());
        assertEquals("1",data(update(3,"1",admin)).path("version").asText());
        assertEquals(3,maxHours());
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE operator_account_id=? AND action_type='UPDATE_SYSTEM_SETTINGS'",Integer.class,adminId));
        String details=db.queryForObject("SELECT CAST(details AS CHAR) FROM operation_log WHERE operator_account_id=? AND action_type='UPDATE_SYSTEM_SETTINGS'",String.class,adminId);
        assertEquals(4,json.readTree(details).path("before").path("maxSingleHours").asInt());
        assertEquals(3,json.readTree(details).path("after").path("maxSingleHours").asInt());
    }
    @Test void invalidInputsNeverWritePolicyOrAudit() throws Exception {
        for(String content:new String[]{input("maxSingleHours",0,"expectedVersion","0"),input("maxSingleHours",25,"expectedVersion","0"),
                input("maxSingleHours",1.5,"expectedVersion","0"),input("maxSingleHours",4),input("maxSingleHours",4,"expectedVersion","9223372036854775808"),
                input("maxSingleHours",4,"expectedVersion","0","other",true)}) {
            assertEquals(400,request(patch(PATH).contentType(MediaType.APPLICATION_JSON).content(content),admin).getResponse().getStatus(),content);
        }
        assertEquals(4,maxHours());
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE operator_account_id=? AND action_type='UPDATE_SYSTEM_SETTINGS'",Integer.class,adminId));
    }
    @Test void auditFailureRollsBackValueAndVersion() throws Exception {
        doThrow(new DataIntegrityViolationException("injected audit failure")).when(policies).audit(anyLong(),anyLong(),anyString(),any(byte[].class),any());
        assertEquals(500,update(2,"0",admin).getResponse().getStatus());
        assertEquals(4,maxHours());assertEquals(0L,db.queryForObject("SELECT version FROM reservation_policy WHERE policy_key='GLOBAL'",Long.class));
    }
    @Test void creationHoldingSharedPolicyLockFinishesBeforeADecreasingUpdate() throws Exception {
        db.update("UPDATE reservation_policy SET max_single_hours=6 WHERE policy_key='GLOBAL'");
        ReservationPolicyMapper real=sql.getMapper(ReservationPolicyMapper.class);
        CountDownLatch held=new CountDownLatch(1),release=new CountDownLatch(1),updateAttempted=new CountDownLatch(1);
        doAnswer(call->{Object row=real.share();held.countDown();assertTrue(release.await(10,TimeUnit.SECONDS));return row;}).when(policies).share();
        doAnswer(call->{updateAttempted.countDown();return real.lock();}).when(policies).lock();
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            Future<MvcResult> booking=pool.submit(()->create(seat1,10,15,UUID.randomUUID().toString(),t1));assertTrue(held.await(10,TimeUnit.SECONDS));
            Future<MvcResult> change=pool.submit(()->update(2,"0",admin));assertTrue(updateAttempted.await(10,TimeUnit.SECONDS));
            assertThrows(TimeoutException.class,()->change.get(200,TimeUnit.MILLISECONDS));release.countDown();
            assertEquals(201,booking.get(10,TimeUnit.SECONDS).getResponse().getStatus());assertEquals(200,change.get(10,TimeUnit.SECONDS).getResponse().getStatus());
            assertEquals(2,maxHours());assertEquals(5,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
        } finally { release.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(10,TimeUnit.SECONDS)); }
    }
    @Test void creationWaitingForAnUpdateUsesTheNewLimit() throws Exception {
        db.update("UPDATE reservation_policy SET max_single_hours=6 WHERE policy_key='GLOBAL'");
        ReservationPolicyMapper real=sql.getMapper(ReservationPolicyMapper.class);
        CountDownLatch held=new CountDownLatch(1),release=new CountDownLatch(1),createAttempted=new CountDownLatch(1);
        doAnswer(call->{Object row=real.lock();held.countDown();assertTrue(release.await(10,TimeUnit.SECONDS));return row;}).when(policies).lock();
        doAnswer(call->{createAttempted.countDown();return real.share();}).when(policies).share();
        ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            Future<MvcResult> change=pool.submit(()->update(2,"0",admin));assertTrue(held.await(10,TimeUnit.SECONDS));
            Future<MvcResult> booking=pool.submit(()->create(seat1,10,15,UUID.randomUUID().toString(),t1));assertTrue(createAttempted.await(10,TimeUnit.SECONDS));
            assertThrows(TimeoutException.class,()->booking.get(200,TimeUnit.MILLISECONDS));release.countDown();
            assertEquals(200,change.get(10,TimeUnit.SECONDS).getResponse().getStatus());assertEquals(409,booking.get(10,TimeUnit.SECONDS).getResponse().getStatus());
            assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
        } finally { release.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(10,TimeUnit.SECONDS)); }
    }
}
