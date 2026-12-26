package com.fudan.workflow.classroom;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.workflow.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import java.time.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class ClassroomServiceTest {
    ClassroomRepository repository;M1Client m1;Clock clock;ClassroomService service;ClassroomApplication app;
    Instant time=Instant.parse("2026-11-23T00:00:00Z");
    final Map<String,ClassroomApplication> rows=new HashMap<>();final Map<String,String> events=new HashMap<>();
    final M1Client.UserIdentity applicant=user("10",false,Collections.emptyMap(),true);
    final M1Client.UserIdentity initial=user("20",true,Collections.singletonMap("classroom.review",scope(false,"1")),false);
    final M1Client.UserIdentity terminal=user("30",true,Collections.singletonMap("classroom.final-review",scope(true)),false);
    static M1Client.RoomScope scope(boolean all,String...rooms){return new M1Client.RoomScope(all,new HashSet<>(Arrays.asList(rooms)));}
    static M1Client.UserIdentity user(String id,boolean admin,Map<String,M1Client.RoomScope> grants,boolean eligible){return new M1Client.UserIdentity(id,admin?"ADMIN":"STUDENT","name-"+id,grants,eligible);}
    @BeforeEach void setup() throws Exception {
        repository=mock(ClassroomRepository.class);m1=mock(M1Client.class);clock=mock(Clock.class);when(clock.instant()).thenAnswer(i->time);
        PlatformTransactionManager manager=mock(PlatformTransactionManager.class);when(manager.getTransaction(any())).thenReturn(new SimpleTransactionStatus());
        service=new ClassroomService(repository,m1,clock,new ObjectMapper(),manager);
        app=new ClassroomApplication();app.id="M2-"+UUID.randomUUID();app.roomId="1";app.roomName="Test";app.purpose="";app.applicantAccountId="10";app.applicantName="Student";
        app.submittedAt=time;app.createdAt=time;app.updatedAt=time;app.startAt=time.plusSeconds(93600);app.endAt=app.startAt.plusSeconds(21600);app.deadlineAt=time.plusSeconds(86400);app.status="PENDING_INITIAL";app.syncStatus="CONFIRMED";rows.put(app.id,app);
        when(repository.find(anyString(),anyBoolean())).thenAnswer(i->rows.get(i.getArgument(0)));
        when(repository.findNowait(anyString())).thenAnswer(i->rows.get(i.getArgument(0)));
        when(repository.eventCode(anyString(),anyString())).thenAnswer(i->events.get(i.getArgument(0)+":"+i.getArgument(1)));
        doAnswer(i->{ClassroomApplication a=i.getArgument(0);rows.put(a.id,a);return null;}).when(repository).insert(any());
        doAnswer(i->{ClassroomApplication a=i.getArgument(0);events.putIfAbsent(a.id+":"+i.getArgument(1),i.getArgument(5));return null;}).when(repository).event(any(),anyString(),anyString(),nullable(String.class),anyString(),anyString(),nullable(String.class),any());
        when(repository.work(any(),anyInt())).thenReturn(Collections.singletonList(app.id));
        when(m1.classroomRoom(anyString(),anyString())).thenReturn(new ObjectMapper().readTree("{\"id\":\"1\",\"name\":\"Test\",\"openHour\":0,\"closeHour\":24,\"registeredSeatCount\":2}"));
        when(m1.writeClassroom(any(),eq("ACTIVE"),eq(false))).thenAnswer(i->new M1Client.ClassroomRemoteState("ACTIVE",time,null));
        when(m1.writeClassroom(any(),eq("RELEASED"),anyBoolean())).thenAnswer(i->new M1Client.ClassroomRemoteState("RELEASED",null,time));
    }
    ClassroomApplication initialFor(M1Client.UserIdentity actor,String comment){when(m1.identity("Bearer initial")).thenReturn(actor);return service.initialApproval(app.id,comment,actor,"Bearer initial");}
    ClassroomApplication finalFor(M1Client.UserIdentity actor,String comment){when(m1.identity("Bearer final")).thenReturn(actor);return service.finalApproval(app.id,comment,actor,"Bearer final");}
    ClassroomApplication rejectFor(M1Client.UserIdentity actor,String comment){when(m1.identity("Bearer reject")).thenReturn(actor);return service.reject(app.id,comment,actor,"Bearer reject");}
    void initiallyApproved(){assertEquals("PENDING_FINAL",initialFor(initial,null).status);}
    @Test void onlyTheOwnerMayWithdrawAndTheDeadlineWinsEvenBeforeTheSchedulerRuns() {
        assertEquals(404,assertThrows(WorkflowException.class,()->service.withdraw(app.id,terminal)).status);
        assertEquals("PENDING_INITIAL",app.status);
        time=app.deadlineAt;
        assertEquals("EXPIRED",service.withdraw(app.id,applicant).status);
        assertEquals("DEADLINE_EXCEEDED",events.get(app.id+":EXPIRED"));
        assertFalse(events.containsKey(app.id+":WITHDRAWN"));
        verifyNoInteractions(m1);
    }
    @Test void withdrawalCannotReopenOrReleaseAnExistingDecision() {
        for(String status:Arrays.asList("CONFIRMING","APPROVED","REJECTED","COMPLETED")) {
            app.status=status;
            assertEquals(409,assertThrows(WorkflowException.class,()->service.withdraw(app.id,applicant)).status);
            assertEquals(status,app.status);
        }
        verifyNoInteractions(m1);
    }
    @Test void attendanceDefaultsOnlyOnOmissionAndCannotExceedTheRegisteredCapacity() throws Exception {
        ObjectMapper mapper=new ObjectMapper();
        CreateClassroomInput input=mapper.readValue("{}",CreateClassroomInput.class);
        assertEquals(1,input.attendeeCount);
        for(String invalid:Arrays.asList("1.5","true","null","\"2\"","2147483648"))
            assertThrows(com.fasterxml.jackson.core.JsonProcessingException.class,
                    ()->mapper.readValue("{\"attendeeCount\":"+invalid+"}",CreateClassroomInput.class));
        input.roomId="1";input.startAt=app.startAt.toString();input.endAt=app.endAt.toString();
        String key=UUID.randomUUID().toString();
        for(int n:new int[]{-1,0,3}){
            input.attendeeCount=n;
            assertEquals(400,assertThrows(WorkflowException.class,()->service.create(input,key,applicant,"Bearer test")).status);
        }
        input.attendeeCount=2;
        assertEquals(2,service.create(input,key,applicant,"Bearer test").attendeeCount);
        when(m1.classroomRoom(anyString(),anyString())).thenReturn(mapper.readTree("{}"));
        assertEquals(503,assertThrows(WorkflowException.class,()->service.create(input,UUID.randomUUID().toString(),applicant,"Bearer test")).status);
    }
    @Test void submissionIsEligibleOnlyAndIdempotencyBindsNormalizedContent() {
        CreateClassroomInput input=new CreateClassroomInput();input.roomId="1";input.startAt=app.startAt.toString();input.endAt=app.endAt.toString();String key=UUID.randomUUID().toString();
        assertThrows(WorkflowException.class,()->service.create(input,key,user("10",false,Collections.emptyMap(),false),"Bearer test"));verifyNoInteractions(m1);
        assertEquals(11003,assertThrows(WorkflowException.class,()->service.create(input,key,new M1Client.UserIdentity("10","STUDENT","Student",Collections.emptyMap(),true,true),"Bearer test")).code);
        ClassroomApplication created=service.create(input,key.toUpperCase(Locale.ROOT),applicant,"Bearer test");assertEquals("PENDING_INITIAL",created.status);assertEquals(time.plusSeconds(86400),created.deadlineAt);assertEquals("",created.purpose);
        when(repository.byRequest(eq("10"),eq(key))).thenReturn(created);
        assertEquals(created.id,service.create(input,key, user("10",false,Collections.emptyMap(),false),"Bearer test").id);
        input.purpose="different";assertThrows(WorkflowException.class,()->service.create(input,key,applicant,"Bearer test"));
    }
    @Test void twoDistinctReviewsCommitIntentBeforeM1AndRepeatedActionsDoNotRepeatAudit() {
        initiallyApproved();assertEquals("APPROVED",finalFor(terminal,null).status);
        assertEquals("10",app.applicantAccountId);assertEquals("20",app.initialReviewerAccountId);assertEquals("30",app.finalReviewerAccountId);
        assertEquals("APPROVED",finalFor(terminal,null).status);
        assertEquals(3,events.size());verify(m1,times(1)).writeClassroom(any(),eq("ACTIVE"),eq(false));
    }
    @Test void systemWideAuthorityCannotReplaceAnExplicitInitialRoomAssignmentOrSelfRecusal() {
        Map<String,M1Client.RoomScope> all=new HashMap<>();all.put("classroom.review",scope(true));all.put("classroom.final-review",scope(true));
        assertEquals(403,assertThrows(WorkflowException.class,()->initialFor(user("30",true,all,false),null)).status);
        all.put("classroom.review",scope(false,"1"));
        assertEquals(403,assertThrows(WorkflowException.class,()->initialFor(user("10",true,all,true),null)).status);
        initialFor(user("30",true,all,false),null);
        assertEquals(403,assertThrows(WorkflowException.class,()->finalFor(user("30",true,all,false),null)).status);
        verify(m1,never()).writeClassroom(any(),anyString(),anyBoolean());
    }
    @Test void historicalInitialApprovalRemainsValidAfterItsAuthorLosesNewActionAuthority() {
        initiallyApproved();M1Client.UserIdentity revoked=user("20",true,Collections.emptyMap(),false);
        assertEquals(403,assertThrows(WorkflowException.class,()->initialFor(revoked,null)).status);
        assertEquals("20",service.detail(app.id,terminal).initialReviewerAccountId);
        assertEquals("APPROVED",finalFor(terminal,null).status);
    }
    @Test void waitingApplicationsExpireAtDeadlineWithoutEverContactingM1() {
        time=app.deadlineAt;assertEquals(1,service.tick());assertEquals("EXPIRED",app.status);assertEquals("DEADLINE_EXCEEDED",app.resultCode);verifyNoInteractions(m1);
    }
    @Test void lateFirstFinalReviewCannotCreateM1Occupancy() {
        initiallyApproved();time=app.deadlineAt;assertEquals("EXPIRED",finalFor(terminal,null).status);verify(m1,never()).writeClassroom(any(),anyString(),anyBoolean());assertFalse(events.containsKey(app.id+":FINAL"));
    }
    @Test void committedM1ResponseLossRecoversAfterRestartAndAfterDeadlineWithoutAnotherWrite() {
        initiallyApproved();Instant effective=app.deadlineAt.minusMillis(1);
        when(m1.writeClassroom(any(),eq("ACTIVE"),eq(false))).thenThrow(new M1Client.RemoteFailure("response lost"));
        assertEquals("CONFIRMING",finalFor(terminal,null).status);assertEquals("ACTIVE",app.pendingTarget);assertEquals("FINAL_REQUESTED",events.get(app.id+":FINAL"));
        time=app.deadlineAt.plusSeconds(1);when(m1.readClassroom(any())).thenReturn(new M1Client.ClassroomRemoteState("ACTIVE",effective,null));
        ClassroomApplication recovered=service.sync(app.id,user("10",false,Collections.emptyMap(),false));assertEquals("APPROVED",recovered.status);assertEquals(effective,recovered.effectiveAt);
        verify(m1,times(1)).writeClassroom(any(),eq("ACTIVE"),eq(false));assertEquals(3,events.size());
    }
    @Test void expiredUnknownIntentUsesConditionalTombstoneAndPreservesARacingBeforeDeadlineCommit() {
        initiallyApproved();app.finalReviewerAccountId="30";app.finalReviewedAt=time;app.status="CONFIRMING";app.syncStatus="PENDING";app.pendingTarget="ACTIVE";time=app.deadlineAt;
        when(m1.writeClassroom(any(),eq("RELEASED"),eq(true))).thenReturn(new M1Client.ClassroomRemoteState("ACTIVE",app.deadlineAt.minusMillis(1),null));
        assertEquals("APPROVED",service.sync(app.id,applicant).status);verify(m1).writeClassroom(any(),eq("RELEASED"),eq(true));verify(m1,never()).writeClassroom(any(),eq("ACTIVE"),anyBoolean());
    }
    @Test void expiredUnknownIntentThatNeverActivatedEndsWithAReleaseTombstone() {
        initiallyApproved();app.finalReviewerAccountId="30";app.status="CONFIRMING";app.syncStatus="PENDING";app.pendingTarget="ACTIVE";time=app.deadlineAt;
        assertEquals("EXPIRED",service.sync(app.id,applicant).status);assertNull(app.pendingTarget);verify(m1,never()).writeClassroom(any(),eq("ACTIVE"),anyBoolean());
    }
    @Test void aPersonalConflictClosesOnlyThisApplicationAndDoesNotRetryActivation() {
        initiallyApproved();when(m1.writeClassroom(any(),eq("ACTIVE"),eq(false))).thenThrow(new M1Client.RemoteRejected("personal conflict",14001));
        assertEquals("REJECTED",finalFor(terminal,null).status);assertEquals("M1_14001",app.resultCode);assertEquals("CONFIRMED",app.syncStatus);
        service.sync(app.id,applicant);verify(m1,times(1)).writeClassroom(any(),eq("ACTIVE"),eq(false));verify(m1,times(1)).writeClassroom(any(),eq("RELEASED"),eq(true));
    }
    @Test void firstActiveTransportCrossingDeadlineBecomesExpiredAfterAConfirmedConditionalRelease() {
        initiallyApproved();time=app.deadlineAt.minusMillis(1);
        when(m1.writeClassroom(any(),eq("ACTIVE"),eq(false))).thenAnswer(invocation->{time=app.deadlineAt.plusMillis(1);throw new M1Client.RemoteRejected("deadline",14003);});
        assertEquals("EXPIRED",finalFor(terminal,null).status);assertEquals("DEADLINE_EXCEEDED",app.resultCode);
        verify(m1).writeClassroom(any(),eq("RELEASED"),eq(true));
    }
    @Test void authorizationIsRefreshedAfterTheLocalLockBarrierBeforeInitialDecision() {
        when(m1.identity("Bearer old")).thenReturn(user("20",true,Collections.emptyMap(),false));
        assertEquals(403,assertThrows(WorkflowException.class,()->service.initialApproval(app.id,null,initial,"Bearer old")).status);
        assertEquals("PENDING_INITIAL",app.status);assertFalse(events.containsKey(app.id+":INITIAL"));
    }
    @Test void aConcurrentValidM1CommitWinsOverAnEarlierRejectionResponse() {
        initiallyApproved();when(m1.writeClassroom(any(),eq("ACTIVE"),eq(false))).thenThrow(new M1Client.RemoteRejected("earlier conflict",14001));
        when(m1.writeClassroom(any(),eq("RELEASED"),eq(true))).thenReturn(new M1Client.ClassroomRemoteState("ACTIVE",time,null));
        assertEquals("APPROVED",finalFor(terminal,null).status);assertEquals("APPROVED",app.resultCode);
    }
    @Test void approvedOccupancyOnlyReleasesAtEndAndKeepsItsEffectiveHistory() {
        initiallyApproved();finalFor(terminal,null);Instant effective=app.effectiveAt;
        service.sync(app.id,applicant);verify(m1,never()).writeClassroom(any(),eq("RELEASED"),anyBoolean());
        time=app.endAt;when(m1.readClassroom(any())).thenReturn(new M1Client.ClassroomRemoteState("ACTIVE",effective,null));
        when(m1.writeClassroom(any(),eq("RELEASED"),eq(false))).thenReturn(new M1Client.ClassroomRemoteState("RELEASED",effective,time));
        assertEquals("COMPLETED",service.sync(app.id,applicant).status);assertEquals(effective,app.effectiveAt);verify(m1).writeClassroom(any(),eq("RELEASED"),eq(false));
    }
    @Test void optionalRejectionCommentStillHasAStableResultAndNoExternalOccupancy() {
        assertEquals("REJECTED",rejectFor(initial,null).status);assertEquals("INITIAL_REJECTED",app.resultCode);rejectFor(initial,null);
        assertEquals(1,events.size());verify(m1,never()).writeClassroom(any(),anyString(),anyBoolean());
    }
    @Test void mineAndReviewListsNeverMergeOwnerAndUnrelatedGlobalReadScopes() {
        service.list(terminal,"mine",1,20);verify(repository).list(eq("30"),isNull(),eq(1),eq(20));
        service.list(initial,"review",1,20);verify(repository).list(isNull(),eq(Collections.singletonList("1")),eq(1),eq(20));
        assertThrows(WorkflowException.class,()->service.detail(app.id,user("40",true,Collections.emptyMap(),false)));
    }
    @Test void pendingReviewsRequireAnActualReviewerAndValidQuery() {
        assertEquals(403,assertThrows(WorkflowException.class,()->service.list(applicant,"pending",1,20)).status);
        M1Client.UserIdentity unrelated=user("40",true,Collections.singletonMap("resource.read",scope(true)),false);
        assertEquals(403,assertThrows(WorkflowException.class,()->service.list(unrelated,"pending",1,20)).status);
        M1Client.UserIdentity limited=user("41",true,Collections.singletonMap("classroom.final-review",scope(false,"1")),false);
        assertEquals(403,assertThrows(WorkflowException.class,()->service.list(limited,"pending",1,20)).status);
        assertEquals(400,assertThrows(WorkflowException.class,()->service.list(initial,"other",1,20)).status);
        assertEquals(400,assertThrows(WorkflowException.class,()->service.list(initial,"pending",0,20)).status);
        assertEquals(400,assertThrows(WorkflowException.class,()->service.list(initial,"pending",1,101)).status);
        verifyNoInteractions(repository);
    }
}
