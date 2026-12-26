package com.fudan.workflow;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import java.time.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Pure service decisions; persistence, timer races and SQL constraints have separate integration tests. */
class RepairDispatchTest {
    final String room="10",coordinatorAuth="Bearer coordinator-unit",workerAuth="Bearer worker-unit",reporterAuth="Bearer reporter-unit";
    final Instant reported=Instant.parse("2031-05-06T01:00:00Z");
    final M1Client.UserIdentity coordinator=admin("1","repair.read","repair.process"),worker=admin("3","repair.work"),otherWorker=admin("4","repair.work");
    final M1Client.UserIdentity reporter=new M1Client.UserIdentity("2","STUDENT","reporter");
    RepairRepository repository;M1Client m1;RepairService service;RepairOrder stored;Instant now;

    @BeforeEach void setUp() {
        repository=mock(RepairRepository.class);m1=mock(M1Client.class);now=reported;
        PlatformTransactionManager transactions=mock(PlatformTransactionManager.class);
        when(transactions.getTransaction(any())).thenReturn(new SimpleTransactionStatus());
        Clock clock=mock(Clock.class);when(clock.instant()).thenAnswer(call->now);
        service=new RepairService(repository,m1,new ObjectMapper(),transactions,clock);
        when(repository.find(anyString(),anyBoolean())).thenAnswer(call->matching(call.getArgument(0)));
        when(repository.findNowait(anyString())).thenAnswer(call->matching(call.getArgument(0)));
        when(repository.byRequest(anyString(),anyString())).thenAnswer(call->stored!=null&&stored.createdBy.equals(call.getArgument(0))&&Objects.equals(stored.idempotencyKey,call.getArgument(1))?stored:null);
        doAnswer(call->{stored=call.getArgument(0);return null;}).when(repository).insert(any());
        doAnswer(call->{stored.pendingTarget=call.getArgument(1);stored.syncStatus="PENDING";stored.lastSyncError=null;return null;}).when(repository).pending(anyString(),anyString(),anyLong());
        doAnswer(call->{M1Client.RemoteState remote=call.getArgument(1);stored.status=remote.state;stored.m1State=remote.state;stored.pendingTarget=null;stored.syncStatus="CONFIRMED";stored.maintenanceBlocked=remote.maintenanceBlocked;stored.effectiveResourceStatus=remote.effectiveResourceStatus;return null;}).when(repository).confirm(anyString(),any(),anyLong());
        doAnswer(call->{stored.lastSyncError=call.getArgument(2);return null;}).when(repository).failed(anyString(),anyString(),anyString(),anyLong());
        when(repository.events(anyString())).thenReturn(Collections.emptyList());
        when(m1.identity(coordinatorAuth)).thenReturn(coordinator);when(m1.identity(workerAuth)).thenReturn(worker);when(m1.identity(reporterAuth)).thenReturn(reporter);
        when(m1.repairAssignee(eq(room),anyString(),eq(coordinatorAuth))).thenAnswer(call->new M1Client.Assignee(call.getArgument(1),"technician-"+call.getArgument(1)));
        when(m1.write(eq(room),anyString(),anyString())).thenAnswer(call->{String target=call.getArgument(2);return new M1Client.RemoteState(target,"IN_REPAIR".equals(target),"IN_REPAIR".equals(target)?"DISABLED":"ENABLED");});
    }
    static M1Client.UserIdentity admin(String id,String... permissions) {
        Map<String,M1Client.RoomScope> scopes=new LinkedHashMap<>();for(String permission:permissions)scopes.put(permission,new M1Client.RoomScope(false,Collections.singleton("10")));
        return new M1Client.UserIdentity(id,"ADMIN","operator-"+id,scopes);
    }
    RepairOrder matching(String id){return stored!=null&&stored.id.equals(id)?stored:null;}
    CreateRepairInput input(){CreateRepairInput input=new CreateRepairInput();input.roomId=room;input.title="灯具故障";input.description="靠窗灯具不亮";return input;}
    RepairAssignmentInput assignment(String person){RepairAssignmentInput input=new RepairAssignmentInput();input.assigneeAccountId=person;return input;}
    RepairEvaluationInput evaluation(int rating,String comment){RepairEvaluationInput input=new RepairEvaluationInput();input.rating=rating;input.comment=comment;return input;}
    RepairOrder create(){return service.create(input(),UUID.randomUUID().toString(),reporter,reporterAuth);}
    RepairOrder assigned(){create();return service.assignment(stored.id,assignment(worker.accountId),coordinator,coordinatorAuth);}
    void status(int expected,Runnable action){assertEquals(expected,assertThrows(WorkflowException.class,action::run).status);}

    @Test void reportedDispatchedWorkedAcceptedAndRatedByTheCorrectActors() {
        RepairOrder order=create();String id=order.id;assertEquals("DISPATCH_V1",order.flowVersion);assertEquals(reported.plusSeconds(86400),order.deadlineAt);assertEquals(Collections.singletonList("assignment"),service.detail(id,coordinator).allowedActions);
        service.assignment(id,assignment(worker.accountId),coordinator,coordinatorAuth);assertEquals("ASSIGNED",stored.status);assertEquals(worker.accountId,stored.assigneeAccountId);assertEquals(coordinator.accountId,stored.assignedByAccountId);assertTrue(service.detail(id,worker).allowedActions.contains("start"));verify(m1,never()).write(anyString(),anyString(),anyString());
        now=reported.plusSeconds(60);assertEquals("IN_REPAIR",service.start(id,worker,workerAuth).status);assertEquals("CONFIRMED",stored.syncStatus);assertTrue(stored.maintenanceBlocked);
        status(409,()->service.evaluation(id,evaluation(5,""),reporter,reporterAuth));
        now=reported.plusSeconds(120);assertEquals("AWAITING_ACCEPTANCE",service.completion(id,worker,workerAuth).status);assertEquals(now,stored.completedAt);assertTrue(stored.maintenanceBlocked);verify(m1,never()).write(room,id,"ACCEPTED");assertFalse(service.detail(id,worker).allowedActions.contains("acceptance"));
        now=reported.plusSeconds(180);assertEquals("ACCEPTED",service.acceptance(id,coordinator,coordinatorAuth).status);assertFalse(stored.maintenanceBlocked);assertTrue(service.detail(id,reporter).allowedActions.contains("evaluation"));
        assertEquals(Integer.valueOf(5),service.evaluation(id,evaluation(5,"修复及时"),reporter,reporterAuth).rating);service.evaluation(id,evaluation(5,"修复及时"),reporter,reporterAuth);
        assertFalse(service.detail(id,reporter).allowedActions.contains("evaluation"));status(409,()->service.evaluation(id,evaluation(4,"修复及时"),reporter,reporterAuth));
        M1Client.UserIdentity unrelated=new M1Client.UserIdentity("8","STUDENT","unrelated");status(403,()->service.evaluation(id,evaluation(5,""),unrelated,"Bearer unrelated-unit"));
        service.acceptance(id,coordinator,coordinatorAuth);service.start(id,worker,workerAuth);assertEquals("ACCEPTED",stored.status);
        verify(m1,times(1)).write(room,id,"IN_REPAIR");verify(m1,times(1)).write(room,id,"ACCEPTED");
        verify(repository,times(1)).event(eq(stored),eq("EVALUATION"),eq("EVALUATION"),eq(reporter),eq("RATED_5"),eq("修复及时"),any(),any());
    }
    @Test void dispatchDoesNotLetAManagerOrAnUnassignedTechnicianSkipTheActualAssignee() {
        assigned();status(403,()->service.start(stored.id,coordinator,coordinatorAuth));status(403,()->service.start(stored.id,otherWorker,"Bearer other-worker-unit"));status(403,()->service.start(stored.id,reporter,reporterAuth));
        Map<String,M1Client.RoomScope> wrongRoom=Collections.singletonMap("repair.work",new M1Client.RoomScope(false,Collections.singleton("20")));
        status(403,()->service.start(stored.id,new M1Client.UserIdentity(worker.accountId,"ADMIN","worker",wrongRoom),workerAuth));verify(repository,never()).pending(anyString(),anyString(),anyLong());verify(m1,never()).write(anyString(),anyString(),anyString());
    }
    @Test void aTechnicianWithManagementPermissionStillCannotAcceptTheirOwnWork() {
        assigned();stored.status="AWAITING_ACCEPTANCE";stored.completedAt=now;
        M1Client.UserIdentity both=admin(worker.accountId,"repair.work","repair.process","repair.read");
        assertFalse(service.detail(stored.id,both).allowedActions.contains("acceptance"));status(403,()->service.acceptance(stored.id,both,workerAuth));verify(repository,never()).pending(anyString(),anyString(),anyLong());
    }
    @Test void executionOnlyListsActualAssignmentsAndCannotReadOtherOrdersInTheSameRoom() {
        assigned();when(repository.assigned(worker.accountId,Collections.singletonList(room),1,20)).thenReturn(new RepairPage(Collections.singletonList(stored),1,1,20));
        assertEquals(1,service.list(worker,1,20).items.size());verify(repository).assigned(worker.accountId,Collections.singletonList(room),1,20);status(403,()->service.list(worker,"managed",1,20));
        stored.assigneeAccountId=otherWorker.accountId;status(404,()->service.detail(stored.id,worker));assertEquals(stored.id,service.detail(stored.id,reporter).id);assertEquals(stored.id,service.detail(stored.id,coordinator).id);
    }
    @Test void reassignmentBeforeStartPreservesTheOriginalDeadlineAndInvalidatesTheOldActor() {
        assigned();Instant deadline=stored.deadlineAt;long version=stored.assignmentVersion;
        service.assignment(stored.id,assignment(worker.accountId),coordinator,coordinatorAuth);assertEquals(version,stored.assignmentVersion);
        now=reported.plusSeconds(7200);service.assignment(stored.id,assignment(otherWorker.accountId),coordinator,coordinatorAuth);assertEquals(version+1,stored.assignmentVersion);assertEquals(deadline,stored.deadlineAt);status(403,()->service.start(stored.id,worker,workerAuth));
        when(m1.identity("Bearer other-worker-unit")).thenReturn(otherWorker);service.start(stored.id,otherWorker,"Bearer other-worker-unit");status(409,()->service.assignment(stored.id,assignment(worker.accountId),coordinator,coordinatorAuth));
        verify(repository,times(1)).event(eq(stored),eq("ASSIGNMENT_1"),eq("ASSIGNMENT"),eq(coordinator),anyString(),eq(""),any(),any());verify(repository,times(1)).event(eq(stored),eq("ASSIGNMENT_2"),eq("ASSIGNMENT"),eq(coordinator),anyString(),eq(""),any(),any());
    }
    @Test void unavailableOrUnconfirmedCurrentCandidateCannotBeSavedAsAnAssignment() {
        create();doThrow(new WorkflowException(404,10004,"not currently assignable")).when(m1).repairAssignee(room,worker.accountId,coordinatorAuth);
        status(404,()->service.assignment(stored.id,assignment(worker.accountId),coordinator,coordinatorAuth));assertEquals("CREATED",stored.status);assertNull(stored.assigneeAccountId);verify(repository,never()).saveProgress(any());
        doThrow(new WorkflowException(503,10007,"unconfirmed")).when(m1).repairAssignee(room,worker.accountId,coordinatorAuth);status(503,()->service.assignment(stored.id,assignment(worker.accountId),coordinator,coordinatorAuth));verify(m1,never()).write(anyString(),anyString(),anyString());
    }
    @Test void freshAuthorizationAfterTheWaitCanRevokeDispatchAndWorkBeforeMutation() {
        create();when(m1.identity(coordinatorAuth)).thenReturn(admin(coordinator.accountId));status(403,()->service.assignment(stored.id,assignment(worker.accountId),coordinator,coordinatorAuth));verify(m1,never()).repairAssignee(anyString(),anyString(),anyString());
        when(m1.identity(coordinatorAuth)).thenReturn(coordinator);service.assignment(stored.id,assignment(worker.accountId),coordinator,coordinatorAuth);
        when(m1.identity(workerAuth)).thenReturn(admin(worker.accountId));status(403,()->service.start(stored.id,worker,workerAuth));verify(repository,never()).pending(anyString(),anyString(),anyLong());verify(m1,never()).write(anyString(),anyString(),anyString());
    }
    @Test void aChangedSessionIdentityDoesNotAuthorizeTheOriginalActorsDecision() {
        assigned();when(m1.identity(workerAuth)).thenReturn(otherWorker);status(401,()->service.start(stored.id,worker,workerAuth));verify(repository,never()).pending(anyString(),anyString(),anyLong());
    }
    @Test void anUncertainStartRetainsItsIntentAndAssignedWorkerCanReconcileTheOriginalId() {
        assigned();String id=stored.id;when(m1.read(room,id)).thenThrow(new M1Client.RemoteFailure("response not confirmed"));
        RepairOrder pending=service.start(id,worker,workerAuth);assertEquals("ASSIGNED",pending.status);assertEquals("IN_REPAIR",pending.pendingTarget);assertEquals("PENDING",pending.syncStatus);
        InOrder sequence=inOrder(repository,m1);sequence.verify(repository).pending(eq(id),eq("IN_REPAIR"),anyLong());sequence.verify(m1).read(room,id);
        status(409,()->service.assignment(id,assignment(otherWorker.accountId),coordinator,coordinatorAuth));
        doReturn(new M1Client.RemoteState("IN_REPAIR",true,"DISABLED")).when(m1).read(room,id);assertEquals("IN_REPAIR",service.sync(id,worker,workerAuth).status);assertNull(stored.pendingTarget);verify(m1,never()).write(anyString(),anyString(),anyString());
    }
    @Test void aLateDispatchRecordsAnEscalationWithoutStartingOrReleasingMaintenance() {
        create();Instant deadline=stored.deadlineAt;now=deadline.plusSeconds(60);service.assignment(stored.id,assignment(worker.accountId),coordinator,coordinatorAuth);
        assertEquals(deadline,stored.deadlineAt);assertEquals(deadline,stored.escalatedAt);assertEquals(now,stored.escalationRecordedAt);assertEquals("ASSIGNED",stored.status);assertNull(stored.pendingTarget);verify(m1,never()).write(anyString(),anyString(),anyString());
        verify(repository).event(eq(stored),eq("ESCALATION"),eq("ESCALATION"),isNull(),eq("COMPLETION_OVERDUE"),eq(""),eq(deadline),eq(now));
    }
    @Test void creationReplayReturnsTheOriginalDispatchFlowAndDoesNotResetItsClock() {
        String key=UUID.randomUUID().toString();RepairOrder first=service.create(input(),key.toUpperCase(Locale.ROOT),reporter,reporterAuth);Instant deadline=first.deadlineAt;now=reported.plusSeconds(300);
        assertSame(first,service.create(input(),key,reporter,reporterAuth));assertEquals(deadline,stored.deadlineAt);CreateRepairInput changed=input();changed.title="另一故障";status(409,()->service.create(changed,key,reporter,reporterAuth));verify(repository,times(1)).insert(any());verify(m1,times(1)).validateRoom(room,reporter,reporterAuth);
    }
    @Test void evaluationRequiresAConfirmedAcceptedReceiptAndStrictRatingInput() throws Exception {
        create();stored.status="ACCEPTED";stored.syncStatus="PENDING";status(409,()->service.evaluation(stored.id,evaluation(5,""),reporter,reporterAuth));stored.syncStatus="CONFIRMED";
        status(400,()->service.evaluation(stored.id,evaluation(0,""),reporter,reporterAuth));status(400,()->service.evaluation(stored.id,evaluation(6,""),reporter,reporterAuth));
        ObjectMapper json=new ObjectMapper();assertThrows(com.fasterxml.jackson.core.JsonProcessingException.class,()->json.readValue("{\"rating\":4.5}",RepairEvaluationInput.class));assertThrows(com.fasterxml.jackson.core.JsonProcessingException.class,()->json.readValue("{\"rating\":\"5\"}",RepairEvaluationInput.class));assertThrows(com.fasterxml.jackson.core.JsonProcessingException.class,()->json.readValue("{\"rating\":5,\"comment\":true}",RepairEvaluationInput.class));assertThrows(com.fasterxml.jackson.core.JsonProcessingException.class,()->json.readValue("{\"assigneeAccountId\":3}",RepairAssignmentInput.class));
        assertNull(stored.rating);verify(repository,never()).event(any(),eq("EVALUATION"),anyString(),any(),anyString(),anyString(),any(),any());
    }
}
