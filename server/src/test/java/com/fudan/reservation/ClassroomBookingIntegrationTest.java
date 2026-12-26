package com.fudan.reservation;

import com.fasterxml.jackson.databind.JsonNode;
import com.fudan.reservation.mapper.resource.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;
import org.mybatis.spring.SqlSessionTemplate;
import java.sql.Timestamp;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

@EnabledIfEnvironmentVariable(named="RUN_CLASSROOM_INTEGRATION",matches="true")
@Import(IsolatedIntegrationTestConfiguration.class)
@TestPropertySource(properties="reservation.workflow-service-token=fixture-classroom-service-token")
class ClassroomBookingIntegrationTest extends ReservationIntegrationTest {
    @SpyBean ClassroomBookingStore bookings;
    @SpyBean RoomMapper classroomRooms;
    @Autowired SqlSessionTemplate sql;
    final List<String> applications=new ArrayList<>();long initialReviewer;
    @BeforeAll static void targetOnly() {
        assertTrue(System.getenv("DB_NAME")!=null && System.getenv("DB_NAME").matches("[A-Za-z0-9_]+_m2_access_it")
                && "13306".equals(System.getenv("DB_PORT")) && "16379".equals(System.getenv("REDIS_PORT"))
                && "true".equals(System.getenv("RUN_RESERVATION_INTEGRATION")),"M2 tests need both opt-ins and their exclusive *_m2_access_it target");
    }
    @BeforeEach void classroomFixture() {
        initialReviewer=account("ADMIN",marker+"initial",db.queryForObject("SELECT password_hash FROM login_account WHERE id=?",String.class,adminId));
        db.update("INSERT INTO classroom_applicant(account_id,eligible) VALUES(?,1)",a1);
        db.update("UPDATE study_room SET classroom_booking_enabled=1 WHERE id IN (?,?)",room,otherRoom);
    }
    @AfterEach void classroomCleanup() {
        reset(bookings,classroomRooms);
        for(String id:applications)db.update("DELETE FROM classroom_booking_source WHERE application_id=?",id);
        db.update("DELETE FROM classroom_applicant WHERE account_id IN (?,?,?,?)",a1,a2,adminId,initialReviewer);
        db.update("DELETE FROM operation_log WHERE operator_account_id IN (?,?)",adminId,initialReviewer);
        db.update("DELETE FROM management_account_role WHERE account_id=?",initialReviewer);db.update("DELETE FROM login_account WHERE id=?",initialReviewer);
        applications.clear();
    }
    String app() {String id="M2-"+UUID.randomUUID();applications.add(id);return id;}
    String active(int start,int end) throws Exception {
        return input("state","ACTIVE","applicantAccountId",Long.toString(a1),"initialReviewerAccountId",Long.toString(initialReviewer),"finalReviewerAccountId",Long.toString(adminId),"startAt",at(start).toString(),"endAt",at(end).toString(),"submittedAt",at(8).toString(),"deadlineAt",at(start).toString());
    }
    MvcResult putSource(long target,String application,String body) throws Exception {
        return mvc.perform(put("/internal/v1/rooms/"+target+"/classroom-applications/"+application).header("X-Service-Token","fixture-classroom-service-token").contentType(MediaType.APPLICATION_JSON).content(body)).andReturn();
    }
    MvcResult getSource(long target,String application) throws Exception {
        return mvc.perform(get("/internal/v1/rooms/"+target+"/classroom-applications/"+application).header("X-Service-Token","fixture-classroom-service-token")).andReturn();
    }
    @Test void eligibilityAndExplicitRoomFlagsDoNotGrantStudentManagementOrChangePersonalVisibility() throws Exception {
        db.update("DELETE FROM classroom_applicant WHERE account_id=?",a1);
        assertEquals(403,getAs("/classroom-booking/rooms",t1).getResponse().getStatus());
        assertEquals(200,request(patch("/api/v1/admin/classroom-applicants/"+a1).contentType(MediaType.APPLICATION_JSON).content(input("eligible",true,"expectedVersion","0")),admin).getResponse().getStatus());
        JsonNode me=data(getAs("/auth/me",t1));assertTrue(me.path("classroomApplicationEligible").asBoolean());assertTrue(me.path("permissions").isEmpty());assertEquals(403,getAs("/admin/classroom-applicants",t1).getResponse().getStatus());
        db.update("UPDATE study_room SET department_id=(SELECT MAX(id) FROM department) WHERE id=?",otherRoom);
        assertEquals(404,getAs("/student/rooms/"+otherRoom,t1).getResponse().getStatus());assertEquals(200,getAs("/classroom-booking/rooms/"+otherRoom,t1).getResponse().getStatus());
        assertEquals(7,data(getAs("/classroom-booking/calendar",t1)).path("availableDates").size());
        assertEquals(200,request(patch("/api/v1/admin/rooms/"+room+"/classroom-booking").contentType(MediaType.APPLICATION_JSON).content(input("enabled",false)),admin).getResponse().getStatus());
        assertEquals(404,getAs("/classroom-booking/rooms/"+room,t1).getResponse().getStatus());
        assertEquals(200,request(patch("/api/v1/admin/classroom-applicants/"+a1).contentType(MediaType.APPLICATION_JSON).content(input("eligible",false,"expectedVersion","1")),admin).getResponse().getStatus());
        assertFalse(data(getAs("/auth/me",t1)).path("classroomApplicationEligible").asBoolean());
    }
    @Test void reservedAndSignedConflictsNeverModifyPersonalOrdersSlotsMailOrViolations() throws Exception {
        String reservation=create(seat1,10,14,t1);String source=app();
        long slots=db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=?",Long.class,Long.parseLong(reservation));
        assertEquals(14001,body(putSource(room,source,active(11,13))).path("code").asInt());
        now=at(10).minusSeconds(600);String code=data(getAs("/display/rooms/"+room,null)).path("code").asText();assertEquals(200,action("/student/reservations/"+reservation+"/sign-ins",input("code",code),t1).getResponse().getStatus());
        int mailBefore=db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE reservation_id=?",Integer.class,Long.parseLong(reservation));
        assertEquals(14001,body(putSource(room,source,active(11,13))).path("code").asInt());
        assertEquals("SIGNED",data(getAs("/student/reservations/"+reservation,t1)).path("status").asText());
        assertEquals(slots,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=?",Long.class,Long.parseLong(reservation)));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM classroom_booking_source WHERE application_id=?",Integer.class,source));
        assertEquals(mailBefore,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE reservation_id=?",Integer.class,Long.parseLong(reservation)));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE reservation_id=?",Integer.class,Long.parseLong(reservation)));
        assertEquals(200,putSource(room,app(),active(14,16)).getResponse().getStatus());assertEquals(200,putSource(otherRoom,app(),active(11,13)).getResponse().getStatus());
    }
    @Test void activeRoomSourceCoversAllCurrentAndFutureSeatsAcrossEveryPersonalEntryPoint() throws Exception {
        String id=app();assertEquals(200,putSource(room,id,active(10,12)).getResponse().getStatus());
        assertEquals(14002,body(create(seat1,10,11,UUID.randomUUID().toString(),t1)).path("code").asInt());
        JsonNode seatMap=data(getAs("/student/rooms/"+room+"/seat-map?"+interval(10,11),t1));for(JsonNode seat:seatMap.path("seats"))assertEquals("OCCUPIED",seat.path("availability").asText());
        JsonNode options=data(getAs("/student/rooms/"+room+"/time-options?usageDate="+day+"&startHour=10",t1));assertTrue(options.path("endHours").isEmpty());
        JsonNode available=data(getAs("/student/room-availability?"+interval(10,11)+"&studyRoomId="+room,t1));assertEquals(0,available.get(0).path("freeSeatCount").asInt());
        long extra=seat(room,"NEW",3);assertEquals(14002,body(create(extra,10,11,UUID.randomUUID().toString(),t1)).path("code").asInt());
        assertEquals(201,create(seat1,12,13,UUID.randomUUID().toString(),t1).getResponse().getStatus());assertEquals(201,create(otherSeat,10,11,UUID.randomUUID().toString(),t2).getResponse().getStatus());
        assertEquals("M2",data(getSource(room,id)).path("sourceModule").asText());assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM reservation WHERE study_room_id=? AND start_at<? AND end_at>?",Integer.class,room,Timestamp.from(at(12)),Timestamp.from(at(10))));
    }
    @Test void historicalReplayAndReleasedTombstonesDoNotReopenOrEraseOtherSources() throws Exception {
        String key=UUID.randomUUID().toString();String personal=data(create(seat1,10,11,key,t1)).path("id").asText();assertEquals(200,action("/student/reservations/"+personal+"/cancellations","",t1).getResponse().getStatus());
        String first=app(),second=app();assertEquals(200,putSource(room,first,active(10,11)).getResponse().getStatus());assertEquals(200,putSource(room,second,active(11,12)).getResponse().getStatus());
        assertEquals("CANCELLED",data(create(seat1,10,11,key,t1)).path("status").asText());
        assertEquals("ACTIVE",data(putSource(room,first,input("state","RELEASED","onlyIfNeverActivated",true))).path("state").asText());
        assertEquals("RELEASED",data(putSource(room,first,input("state","RELEASED"))).path("state").asText());assertEquals("ACTIVE",data(getSource(room,second)).path("state").asText());
        assertEquals("RELEASED",data(putSource(room,first,active(10,11))).path("state").asText());
        String tombstone=app();putSource(room,tombstone,input("state","RELEASED","onlyIfNeverActivated",true));assertEquals("RELEASED",data(putSource(room,tombstone,active(12,13))).path("state").asText());
        db.update("UPDATE study_room SET resource_status='DISABLED' WHERE id=?",room);putSource(room,second,input("state","RELEASED"));assertEquals("DISABLED",db.queryForObject("SELECT resource_status FROM study_room WHERE id=?",String.class,room));
    }
    @Test void deadlineIdentityReplaysAndCurrentEligibilityHaveSeparateSemantics() throws Exception {
        String id=app(),payload=active(10,15);now=at(10);assertEquals(14003,body(putSource(room,id,payload)).path("code").asInt());assertEquals(404,getSource(room,id).getResponse().getStatus());
        now=at(10).minusSeconds(1);db.update("DELETE FROM management_account_role WHERE account_id=?",initialReviewer);assertEquals(200,putSource(room,id,payload).getResponse().getStatus());
        String effective=data(getSource(room,id)).path("effectiveAt").asText();now=at(10).plusSeconds(1);db.update("UPDATE classroom_applicant SET eligible=0 WHERE account_id=?",a1);
        assertEquals(effective,data(putSource(room,id,payload)).path("effectiveAt").asText());assertEquals(409,putSource(otherRoom,id,payload).getResponse().getStatus());
        assertEquals(14005,body(putSource(otherRoom,app(),active(11,12))).path("code").asInt());
    }
    @Test void internalCredentialsAndImmutableRequestIdentityAreEnforced() throws Exception {
        String id=app(),payload=active(10,11);String path="/internal/v1/rooms/"+room+"/classroom-applications/"+id;
        assertEquals(401,mvc.perform(put(path).header("Authorization","Bearer "+admin).contentType(MediaType.APPLICATION_JSON).content(payload)).andReturn().getResponse().getStatus());
        assertEquals(200,putSource(room,id,payload).getResponse().getStatus());assertEquals(409,putSource(room,id,active(10,12)).getResponse().getStatus());
        assertEquals(403,putSource(otherRoom,app(),payload.replace("\"finalReviewerAccountId\":\""+adminId+"\"","\"finalReviewerAccountId\":\""+a1+"\"")).getResponse().getStatus());
    }
    @Test void roomExclusiveActivationWinsAgainstAWaitingPersonalBooking() throws Exception {
        CountDownLatch inserted=new CountDownLatch(1),release=new CountDownLatch(1),bookingAttempted=new CountDownLatch(1);RoomMapper real=sql.getMapper(RoomMapper.class);
        doAnswer(call->{call.callRealMethod();inserted.countDown();assertTrue(release.await(15,TimeUnit.SECONDS));return null;}).when(bookings).insertActive(any());
        doAnswer(call->{bookingAttempted.countDown();return real.share(call.getArgument(0));}).when(classroomRooms).share(room);
        ExecutorService pool=Executors.newFixedThreadPool(2);String id=app();
        try {Future<MvcResult> approval=pool.submit(()->putSource(room,id,active(10,11)));assertTrue(inserted.await(15,TimeUnit.SECONDS));Future<MvcResult> personal=pool.submit(()->create(seat1,10,11,UUID.randomUUID().toString(),t1));assertTrue(bookingAttempted.await(15,TimeUnit.SECONDS));assertThrows(TimeoutException.class,()->personal.get(150,TimeUnit.MILLISECONDS));release.countDown();assertEquals(200,approval.get(15,TimeUnit.SECONDS).getResponse().getStatus());assertEquals(14002,body(personal.get(15,TimeUnit.SECONDS)).path("code").asInt());}
        finally{release.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(20,TimeUnit.SECONDS));}
    }
    @Test void aPersonalCommitWinsAgainstAWaitingFinalApproval() throws Exception {
        CountDownLatch allocated=new CountDownLatch(1),release=new CountDownLatch(1),approvalAttempted=new CountDownLatch(1);com.fudan.reservation.mapper.reservation.ReservationMapper realReservation=sql.getMapper(com.fudan.reservation.mapper.reservation.ReservationMapper.class);RoomMapper realRooms=sql.getMapper(RoomMapper.class);
        doAnswer(call->{Object result=realReservation.allocate(call.getArgument(0),call.getArgument(1),call.getArgument(2),call.getArgument(3));allocated.countDown();assertTrue(release.await(15,TimeUnit.SECONDS));return result;}).when(mapper).allocate(anyLong(),anyLong(),anyLong(),anyList());
        doAnswer(call->{approvalAttempted.countDown();return realRooms.lock(call.getArgument(0));}).when(classroomRooms).lock(room);
        ExecutorService pool=Executors.newFixedThreadPool(2);String id=app();
        try {Future<MvcResult> personal=pool.submit(()->create(seat1,10,11,UUID.randomUUID().toString(),t1));assertTrue(allocated.await(15,TimeUnit.SECONDS));Future<MvcResult> approval=pool.submit(()->putSource(room,id,active(10,11)));assertTrue(approvalAttempted.await(15,TimeUnit.SECONDS));assertThrows(TimeoutException.class,()->approval.get(150,TimeUnit.MILLISECONDS));release.countDown();assertEquals(201,personal.get(15,TimeUnit.SECONDS).getResponse().getStatus());assertEquals(14001,body(approval.get(15,TimeUnit.SECONDS)).path("code").asInt());}
        finally{release.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(20,TimeUnit.SECONDS));}
    }
    @Test void conditionalDeadlineCleanupWaitsForThePriorActivationAndPreservesItsFact() throws Exception {
        CountDownLatch written=new CountDownLatch(1),release=new CountDownLatch(1),cleanupAttempted=new CountDownLatch(1);AtomicBoolean held=new AtomicBoolean();RoomMapper real=sql.getMapper(RoomMapper.class);
        doAnswer(call->{Object row=call.callRealMethod();if(!Boolean.TRUE.equals(call.getArgument(1)) && row instanceof com.fudan.reservation.vo.resource.ClassroomSourceView && "ACTIVE".equals(((com.fudan.reservation.vo.resource.ClassroomSourceView)row).state) && held.compareAndSet(false,true)){written.countDown();assertTrue(release.await(15,TimeUnit.SECONDS));}return row;}).when(bookings).source(anyString(),anyBoolean());
        doAnswer(call->{if(held.get())cleanupAttempted.countDown();return real.lock(call.getArgument(0));}).when(classroomRooms).lock(room);
        ExecutorService pool=Executors.newFixedThreadPool(2);String id=app(),payload=active(10,11);now=at(10).minusSeconds(1);
        try {Future<MvcResult> approval=pool.submit(()->putSource(room,id,payload));assertTrue(written.await(15,TimeUnit.SECONDS));assertEquals(404,getSource(room,id).getResponse().getStatus());now=at(10).plusSeconds(1);Future<MvcResult> cleanup=pool.submit(()->putSource(room,id,input("state","RELEASED","onlyIfNeverActivated",true)));assertTrue(cleanupAttempted.await(15,TimeUnit.SECONDS));assertThrows(TimeoutException.class,()->cleanup.get(150,TimeUnit.MILLISECONDS));release.countDown();assertEquals("ACTIVE",data(approval.get(15,TimeUnit.SECONDS)).path("state").asText());assertEquals("ACTIVE",data(cleanup.get(15,TimeUnit.SECONDS)).path("state").asText());assertTrue(java.time.Instant.parse(data(getSource(room,id)).path("effectiveAt").asText()).isBefore(at(10)));}
        finally{release.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(20,TimeUnit.SECONDS));}
    }
    @Test void submittedPlus24HoursDeadlineIsIndependentOfTheLaterStart() throws Exception {
        String id=app();java.time.Instant submitted=at(8).minusSeconds(3600),deadline=submitted.plusSeconds(86400),start=at(10).plusSeconds(86400),end=start.plusSeconds(6*3600);
        String payload=input("state","ACTIVE","applicantAccountId",Long.toString(a1),"initialReviewerAccountId",Long.toString(initialReviewer),"finalReviewerAccountId",Long.toString(adminId),"startAt",start.toString(),"endAt",end.toString(),"submittedAt",submitted.toString(),"deadlineAt",deadline.toString());
        now=deadline;assertEquals(14003,body(putSource(room,id,payload)).path("code").asInt());assertEquals(404,getSource(room,id).getResponse().getStatus());
        now=deadline.minusMillis(1);assertEquals(200,putSource(room,id,payload).getResponse().getStatus());assertEquals(deadline,java.time.Instant.parse(data(getSource(room,id)).path("deadlineAt").asText()));
    }
    @Test void systemInitialReviewNeedsExplicitRoomWhileFinalReviewRemainsGlobal() throws Exception {
        JsonNode scopes=data(getAs("/auth/me",admin)).path("permissionScopes");assertFalse(scopes.path("classroom.review").path("allRooms").asBoolean());assertTrue(scopes.path("classroom.review").path("roomIds").isEmpty());assertTrue(scopes.path("classroom.final-review").path("allRooms").asBoolean());assertTrue(scopes.path("resource.read").path("allRooms").asBoolean());
        try {db.update("INSERT INTO management_account_room(account_id,room_id) VALUES(?,?)",adminId,room);scopes=data(getAs("/auth/me",admin)).path("permissionScopes");assertEquals(1,scopes.path("classroom.review").path("roomIds").size());assertEquals(Long.toString(room),scopes.path("classroom.review").path("roomIds").get(0).asText());assertTrue(scopes.path("classroom.final-review").path("allRooms").asBoolean());}
        finally {db.update("DELETE FROM management_account_room WHERE account_id=?",adminId);}
    }
    @Test void studentPasswordResetPreventsFirstActivationButNeverInvalidatesTheOriginalReceipt() throws Exception {
        String id=app(),payload=active(10,11);assertEquals(200,putSource(room,id,payload).getResponse().getStatus());
        db.update("UPDATE login_account SET must_change_password=1 WHERE id=?",a1);
        assertEquals("ACTIVE",data(putSource(room,id,payload)).path("state").asText());String blocked=app();assertEquals(11003,body(putSource(otherRoom,blocked,active(10,11))).path("code").asInt());assertEquals(404,getSource(otherRoom,blocked).getResponse().getStatus());
    }
    @Test void insertThatCrossesTheDeadlineRollsBackItsSourceCompletely() throws Exception {
        String id=app(),payload=active(10,11);now=at(10).minusMillis(1);
        doAnswer(call->{call.callRealMethod();now=at(10);return null;}).when(bookings).insertActive(any());
        assertEquals(14003,body(putSource(room,id,payload)).path("code").asInt());assertEquals(404,getSource(room,id).getResponse().getStatus());assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE seat_id IN (?,?)",Integer.class,seat1,seat2));
    }
    @Test void twoConcurrentM2FinalApprovalsHaveOnlyOneActiveRoomSource() throws Exception {
        CountDownLatch inserted=new CountDownLatch(1),release=new CountDownLatch(1),secondAttempted=new CountDownLatch(1);AtomicBoolean first=new AtomicBoolean();
        doAnswer(call->{call.callRealMethod();if(first.compareAndSet(false,true)){inserted.countDown();assertTrue(release.await(15,TimeUnit.SECONDS));}return null;}).when(bookings).insertActive(any());
        doAnswer(call->{if(first.get())secondAttempted.countDown();return call.callRealMethod();}).when(bookings).lockCatalog();
        ExecutorService pool=Executors.newFixedThreadPool(2);String firstId=app(),secondId=app(),payload=active(10,12);
        try {Future<MvcResult> one=pool.submit(()->putSource(room,firstId,payload));assertTrue(inserted.await(15,TimeUnit.SECONDS));Future<MvcResult> two=pool.submit(()->putSource(room,secondId,payload));assertTrue(secondAttempted.await(15,TimeUnit.SECONDS));assertThrows(TimeoutException.class,()->two.get(150,TimeUnit.MILLISECONDS));release.countDown();assertEquals(200,one.get(15,TimeUnit.SECONDS).getResponse().getStatus());assertEquals(14002,body(two.get(15,TimeUnit.SECONDS)).path("code").asInt());assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM classroom_booking_source WHERE study_room_id=? AND state='ACTIVE'",Integer.class,room));}
        finally {release.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(20,TimeUnit.SECONDS));}
    }
}
