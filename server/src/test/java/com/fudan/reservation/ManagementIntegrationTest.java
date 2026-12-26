package com.fudan.reservation;

import com.fudan.reservation.mapper.audit.OperationLogMapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

/** 同时继承第四阶段17项完整预约回归，复用其隔离账号、资源和测试时钟。 */
@EnabledIfEnvironmentVariable(named="RUN_MANAGEMENT_INTEGRATION",matches="true")
class ManagementIntegrationTest extends ReservationIntegrationTest {
    @SpyBean OperationLogMapper audit;
    @AfterEach void cleanupManagement() {reset(audit);db.update("DELETE FROM operation_log WHERE operator_account_id=?",adminId);}
    MvcResult qualify(String state) throws Exception {return request(patch("/api/v1/admin/students/"+s1+"/qualification").contentType(MediaType.APPLICATION_JSON).content(input("qualificationStatus",state)),admin);}
    MvcResult resource(long id,boolean isRoom,String state) throws Exception {return request(patch("/api/v1/admin/"+(isRoom?"rooms/":"seats/")+id+"/status").contentType(MediaType.APPLICATION_JSON).content(input("resourceStatus",state)),admin);}
    void sign(String id) throws Exception {now=at(10).minusSeconds(600);String code=data(getAs("/display/rooms/"+room,null)).path("code").asText();assertEquals(200,action("/student/reservations/"+id+"/sign-ins",input("code",code),t1).getResponse().getStatus());}
    void failAudit() {doThrow(new org.springframework.dao.DataAccessResourceFailureException("fixture")).when(audit).insertManagement(anyLong(),anyString(),anyString(),anyLong(),anyString(),nullable(String.class),any(byte[].class),any(Instant.class));}
    List<Long> fourViolations() throws Exception {
        create(seat1,9,10,t1);create(seat1,10,11,t1);create(seat1,11,12,t1);create(seat1,12,13,t1);now=at(14);catchup();
        return db.queryForList("SELECT id FROM violation_record WHERE student_id=? ORDER BY occurred_at,id",Long.class,s1);
    }
    MvcResult revoke(long id,String reason) throws Exception {return action("/admin/violations/"+id+"/revocations",input("reason",reason),admin);}
    @Test void qualificationDisablesOldSessionsAndCancelsSignedAndFutureAcrossSpaces() throws Exception {
        String signed=create(seat1,10,11,t1),future=create(otherSeat,12,13,t1);sign(signed);
        long version=db.queryForObject("SELECT credential_version FROM login_account WHERE id=?",Long.class,a1);
        assertEquals(200,qualify("DISABLED").getResponse().getStatus());assertEquals(403,getAs("/student/reservations",t1).getResponse().getStatus());
        assertEquals(403,action("/auth/sessions",input("accountType","STUDENT","loginName",marker+"1","password","fudan123"),null).getResponse().getStatus());
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM reservation WHERE student_id=? AND cancel_reason='QUALIFICATION_DISABLED'",Integer.class,s1));
        assertNotNull(db.queryForObject("SELECT signed_at FROM reservation WHERE id=?",java.sql.Timestamp.class,Long.parseLong(signed)));
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE recipient_account_id=? AND template_code='QUALIFICATION_CANCELLED'",Integer.class,a1));
        assertTrue(db.queryForObject("SELECT body FROM mock_email WHERE reservation_id=? AND template_code='QUALIFICATION_CANCELLED'",String.class,Long.parseLong(signed)).contains("结束使用"));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE student_id=?",Integer.class,s1));
        assertEquals(200,qualify("DISABLED").getResponse().getStatus());assertEquals(version+1,db.queryForObject("SELECT credential_version FROM login_account WHERE id=?",Long.class,a1));
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE operator_account_id=? AND action_type='DISABLE_STUDENT'",Integer.class,adminId));
        assertEquals(400,qualify("ENABLED").getResponse().getStatus());
    }
    @Test void disabledSeatOnlyCancelsItsReservationsAndRestorationDoesNotRestoreHistory() throws Exception {
        String first=create(seat1,10,11,t1);String next=create(seat1,11,12,t2);String outside=create(otherSeat,11,12,t1);sign(first);
        assertEquals(200,resource(seat1,false,"DISABLED").getResponse().getStatus());
        assertEquals("CANCELLED",data(getAs("/student/reservations/"+first,t1)).path("status").asText());
        assertEquals("CANCELLED",data(getAs("/student/reservations/"+next,t2)).path("status").asText());
        assertEquals("RESERVED",data(getAs("/student/reservations/"+outside,t1)).path("status").asText());
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE student_id IN (?,?)",Integer.class,s1,s2));
        assertEquals(200,resource(seat1,false,"ENABLED").getResponse().getStatus());
        assertEquals("CANCELLED",data(getAs("/student/reservations/"+first,t1)).path("status").asText());
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE operator_account_id=?",Integer.class,adminId));
    }
    @Test void roomArchiveCoversChildrenIsPermanentAndKeepsOriginalSeatIdentity() throws Exception {
        String id=create(seat1,10,11,t1);db.update("UPDATE seat SET resource_status='DISABLED' WHERE id=?",seat2);
        assertEquals(200,resource(room,true,"ARCHIVED").getResponse().getStatus());
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM seat WHERE study_room_id=? AND resource_status='ARCHIVED' AND archived_at IS NOT NULL",Integer.class,room));
        assertEquals(409,resource(room,true,"ENABLED").getResponse().getStatus());assertEquals(409,resource(seat1,false,"ENABLED").getResponse().getStatus());
        assertEquals(200,resource(room,true,"ARCHIVED").getResponse().getStatus());
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE operator_account_id=? AND action_type='ARCHIVE_RESOURCE'",Integer.class,adminId));
        assertEquals(Long.toString(seat1),data(getAs("/student/reservations/"+id,t1)).path("seatId").asText());
        assertTrue(data(getAs("/display/rooms/"+room,null)).path("code").isNull());
    }
    @Test void seatArchiveAllowsNewInternalIdWhileHistoryStillPointsToOldSeat() throws Exception {
        String id=create(seat1,10,11,t1);assertEquals(200,resource(seat1,false,"ARCHIVED").getResponse().getStatus());
        MvcResult recreated=action("/admin/rooms/"+room+"/seats",input("seatCode","A101","rowNo",1,"columnNo",1,"hasPower",true),admin);
        assertEquals(201,recreated.getResponse().getStatus());assertNotEquals(Long.toString(seat1),data(recreated).path("id").asText());
        assertEquals(Long.toString(seat1),data(getAs("/student/reservations/"+id,t1)).path("seatId").asText());
        assertEquals(409,resource(seat1,false,"ENABLED").getResponse().getStatus());
    }
    @Test void resourceMailFailureRollsBackAllAffectedStudentsAndResourceState() throws Exception {
        create(seat1,10,11,t1);create(seat2,10,11,t2);
        doThrow(new org.springframework.dao.DataAccessResourceFailureException("fixture")).when(mail).insertBooking(eq(a2),anyString(),anyLong(),eq("RESOURCE_CANCELLED"),anyString(),anyString(),any(byte[].class),any(Instant.class));
        assertEquals(500,resource(room,true,"DISABLED").getResponse().getStatus());
        assertEquals("ENABLED",db.queryForObject("SELECT resource_status FROM study_room WHERE id=?",String.class,room));
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM reservation WHERE study_room_id=? AND status='RESERVED'",Integer.class,room));
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id IN (?,?)",Integer.class,s1,s2));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE template_code='RESOURCE_CANCELLED' AND recipient_account_id IN (?,?)",Integer.class,a1,a2));
    }
    @Test void qualificationAuditFailureRollsBackVersionStatusCancellationAndMail() throws Exception {
        create(seat1,10,11,t1);long version=db.queryForObject("SELECT credential_version FROM login_account WHERE id=?",Long.class,a1);failAudit();
        assertEquals(500,qualify("DISABLED").getResponse().getStatus());
        assertEquals("ENABLED",db.queryForObject("SELECT qualification_status FROM student_profile WHERE id=?",String.class,s1));
        assertEquals(version,db.queryForObject("SELECT credential_version FROM login_account WHERE id=?",Long.class,a1));
        assertEquals(200,getAs("/student/reservations",t1).getResponse().getStatus());
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE recipient_account_id=? AND template_code='QUALIFICATION_CANCELLED'",Integer.class,a1));
    }
    @Test void revocationRecomputesEveryOriginalWindowAndPreservesBasisAndCancellation() throws Exception {
        List<Long> ids=fourViolations();assertEquals(2,data(getAs("/student/reservation-suspensions",t1)).path("total").asInt());
        assertEquals(200,revoke(ids.get(0),"核对到场记录").getResponse().getStatus());
        assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM reservation_suspension WHERE student_id=? AND is_valid=0",Integer.class,s1));
        assertTrue(data(getAs("/student/reservation-restriction",t1)).path("isSuspended").asBoolean());
        assertEquals(7,db.queryForObject("SELECT COUNT(*) FROM suspension_basis WHERE reservation_suspension_id IN (SELECT id FROM reservation_suspension WHERE student_id=?)",Integer.class,s1));
        assertEquals("核对到场记录",data(revoke(ids.get(0),"不应覆盖第一次原因")).path("revocationReason").asText());
        assertEquals(200,revoke(ids.get(1),"第二条误判").getResponse().getStatus());
        assertFalse(data(getAs("/student/reservation-restriction",t1)).path("isSuspended").asBoolean());
        assertEquals(4,db.queryForObject("SELECT COUNT(*) FROM reservation WHERE student_id=? AND status='CANCELLED' AND cancel_reason='NO_SHOW'",Integer.class,s1));
        MvcResult filtered=getAs("/student/violations?revoked=true",t1);assertEquals(200,filtered.getResponse().getStatus());assertEquals(2,data(filtered).path("total").asInt());
        assertEquals(2,data(getAs("/student/violations?revoked=false",t1)).path("total").asInt());
        assertEquals(0,data(getAs("/student/violations",t2)).path("total").asInt());
        assertFalse(data(getAs("/student/violations",t1)).toString().contains("loginName"));
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE operator_account_id=? AND action_type='REVOKE_VIOLATION'",Integer.class,adminId));
    }
    @Test void revocationAuditFailureRollsBackRevocationAndAllRecalculations() throws Exception {
        List<Long> ids=fourViolations();failAudit();assertEquals(500,revoke(ids.get(0),"人工核实").getResponse().getStatus());
        assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM violation_record WHERE student_id=? AND revoked_at IS NOT NULL",Integer.class,s1));
        assertEquals(2,db.queryForObject("SELECT COUNT(*) FROM reservation_suspension WHERE student_id=? AND is_valid=1",Integer.class,s1));
    }
    @Test void managementReadsValidatePermissionsPagingAndInputWithoutChangingFacts() throws Exception {
        List<Long> ids=fourViolations();
        assertEquals(403,getAs("/admin/violations",t1).getResponse().getStatus());assertEquals(401,getAs("/student/violations",null).getResponse().getStatus());
        assertEquals(400,getAs("/student/violations?studentId="+s2,t1).getResponse().getStatus());assertEquals(400,getAs("/student/violations?revoked=1",t1).getResponse().getStatus());
        assertEquals(4,data(getAs("/admin/violations?studentId="+s1+"&pageSize=1",admin)).path("total").asInt());
        assertEquals(1,data(getAs("/admin/violations?studentId="+s1+"&pageSize=1",admin)).path("items").size());
        assertEquals(404,getAs("/admin/students/9223372036854775807/reservation-suspensions",admin).getResponse().getStatus());
        assertEquals(400,revoke(ids.get(0),String.join("",Collections.nCopies(501,"字"))).getResponse().getStatus());assertEquals(400,revoke(ids.get(0)," ").getResponse().getStatus());
        assertEquals(400,resource(room,true,"unknown").getResponse().getStatus());
    }
    @Test void concurrentQualificationAndRoomDisableAvoidLockInversionAndDoubleNotifications() throws Exception {
        create(seat1,10,11,t1);ExecutorService pool=Executors.newFixedThreadPool(2);CountDownLatch start=new CountDownLatch(1);
        try {
            Future<MvcResult> a=pool.submit(()->{start.await();return qualify("DISABLED");});Future<MvcResult> b=pool.submit(()->{start.await();return resource(room,true,"DISABLED");});start.countDown();
            assertEquals(200,a.get(20,TimeUnit.SECONDS).getResponse().getStatus());assertEquals(200,b.get(20,TimeUnit.SECONDS).getResponse().getStatus());
            assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM mock_email WHERE recipient_account_id=? AND template_code IN ('RESOURCE_CANCELLED','QUALIFICATION_CANCELLED')",Integer.class,a1));
            assertEquals(0,db.queryForObject("SELECT COUNT(*) FROM reservation_slot WHERE student_id=?",Integer.class,s1));
        } finally {pool.shutdownNow();}
    }
}
