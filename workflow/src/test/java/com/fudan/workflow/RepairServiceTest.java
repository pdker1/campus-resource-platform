package com.fudan.workflow;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RepairServiceTest {
    RepairRepository repository;
    M1Client m1;
    RepairService service;
    RepairOrder order;
    final M1Client.UserIdentity admin = new M1Client.UserIdentity("1", "ADMIN", "admin", java.util.Collections.singletonMap("repair.process",new M1Client.RoomScope(true,java.util.Collections.emptySet())));

    @BeforeEach
    void prepare() {
        repository = mock(RepairRepository.class);
        m1 = mock(M1Client.class);
        PlatformTransactionManager manager = mock(PlatformTransactionManager.class);
        when(manager.getTransaction(any())).thenReturn(new SimpleTransactionStatus());
        service = new RepairService(repository, m1, new ObjectMapper(), manager);
        order = new RepairOrder();
        order.id = "M3-" + UUID.randomUUID();
        order.roomId = "10";
        order.createdBy = "2";
        order.status = "CREATED";
        when(repository.find(eq(order.id), anyBoolean())).thenAnswer(call -> order);
        when(repository.findNowait(order.id)).thenAnswer(call -> order);
        when(m1.identity("Bearer example")).thenReturn(admin);
        doAnswer(call -> { order.pendingTarget = call.getArgument(1); order.syncStatus = "PENDING"; return null; })
                .when(repository).pending(eq(order.id), anyString(), anyLong());
        doAnswer(call -> { order.status = "AWAITING_ACCEPTANCE"; return null; })
                .when(repository).completion(eq(order.id), anyLong());
        doAnswer(call -> {
            M1Client.RemoteState remote = call.getArgument(1);
            order.status = remote.state;
            order.pendingTarget = null;
            order.syncStatus = "CONFIRMED";
            order.lastSyncError = null;
            return null;
        }).when(repository).confirm(eq(order.id), any(), anyLong());
        doAnswer(call -> { order.lastSyncError = call.getArgument(2); return null; })
                .when(repository).failed(eq(order.id), anyString(), anyString(), anyLong());
        doAnswer(call -> {
            order.syncStatus = "REJECTED";
            order.lastSyncError = call.getArgument(2);
            return null;
        }).when(repository).rejected(eq(order.id), anyString(), anyString(), anyLong());
    }

    @Test void anAdminAccountTypeWithoutGrantsCannotProcessDirectWorkflowRequests() {
        M1Client.UserIdentity unassigned=new M1Client.UserIdentity("8","ADMIN","unassigned");
        WorkflowException denied=assertThrows(WorkflowException.class,()->service.start(order.id, unassigned, "Bearer example"));
        assertEquals(403,denied.status);verify(repository,never()).pending(anyString(),anyString(),anyLong());verifyNoInteractions(m1);
    }

    @Test void globalReadDoesNotWidenTheAssignedRepairProcessScope() {
        java.util.Map<String,M1Client.RoomScope> grants=new java.util.HashMap<>();
        grants.put("repair.read",new M1Client.RoomScope(true,java.util.Collections.emptySet()));
        grants.put("repair.process",new M1Client.RoomScope(false,java.util.Collections.singleton("20")));
        M1Client.UserIdentity operator=new M1Client.UserIdentity("8","ADMIN","manager",grants);
        assertEquals(order.id,service.detail(order.id,operator).id);
        assertThrows(WorkflowException.class,()->service.start(order.id, operator, "Bearer example"));
        assertThrows(WorkflowException.class,()->service.completion(order.id, operator, "Bearer example"));
        assertThrows(WorkflowException.class,()->service.acceptance(order.id, operator, "Bearer example"));
        assertThrows(WorkflowException.class,()->service.sync(order.id, operator, "Bearer example"));
        verify(repository,never()).pending(anyString(),anyString(),anyLong());verifyNoInteractions(m1);
    }

    @Test void scopedWorkflowListsPassRoomLimitsToThePersistentQuery() {
        M1Client.UserIdentity scoped=new M1Client.UserIdentity("8","ADMIN","reader",java.util.Collections.singletonMap("repair.read",new M1Client.RoomScope(false,java.util.Collections.singleton("10"))));
        when(repository.list(any(),any(),anyInt(),anyInt())).thenReturn(new RepairPage(java.util.Collections.emptyList(),0,1,20));
        service.list(scoped,1,20);verify(repository).list(isNull(),eq(java.util.Collections.singletonList("10")),eq(1),eq(20));
        assertThrows(WorkflowException.class,()->service.detail(order.id,new M1Client.UserIdentity("9","ADMIN","none")));
    }

    @Test
    void m3RejectsTheM1DatabaseBeforeOpeningAnyConnection() {
        assertThrows(IllegalArgumentException.class,
                () -> new WorkflowConfiguration().dataSource("127.0.0.1", 3306, "fudan_reservation", "root", ""));
    }

    @Test
    void pendingIntentIsStoredBeforeFailedHttpAndCanBeRetriedAfterRead() {
        when(m1.read("10", order.id)).thenThrow(new M1Client.RemoteFailure("connection uncertain"));
        RepairOrder pending = service.start(order.id, admin, "Bearer example");
        assertEquals("CREATED", pending.status);
        assertEquals("IN_REPAIR", pending.pendingTarget);
        assertEquals("PENDING", pending.getSyncStatus());
        InOrder sequence = inOrder(repository, m1);
        sequence.verify(repository).pending(eq(order.id), eq("IN_REPAIR"), anyLong());
        sequence.verify(m1).read("10", order.id);
        doReturn(new M1Client.RemoteState("IN_REPAIR", true, "DISABLED")).when(m1).read("10", order.id);
        assertEquals("IN_REPAIR", service.sync(order.id, admin, "Bearer example").status);
        assertNull(order.pendingTarget);
        verify(m1, never()).write(anyString(), anyString(), anyString());
    }

    @Test
    void archivedRoomRejectionIsDurableAndDoesNotKeepResendingTheCommand() {
        when(m1.write("10", order.id, "IN_REPAIR")).thenThrow(new M1Client.RemoteRejected("空间已注销，不能进入维修"));
        RepairOrder rejected = service.start(order.id, admin, "Bearer example");
        assertEquals("CREATED", rejected.status);
        assertEquals("REJECTED", rejected.getSyncStatus());
        assertTrue(rejected.lastSyncError.contains("已注销"));
        service.sync(order.id, admin, "Bearer example");
        verify(m1, times(1)).write("10", order.id, "IN_REPAIR");
    }

    @Test
    void reconciliationCleansUpARejectedIntentWhenM1AlreadyAcceptedIt() {
        order.pendingTarget = "IN_REPAIR";
        order.syncStatus = "REJECTED";
        order.lastSyncError = "previous rejection";
        when(m1.read("10", order.id)).thenReturn(new M1Client.RemoteState("ACCEPTED", false, "ARCHIVED"));
        RepairOrder accepted = service.sync(order.id, admin, "Bearer example");
        assertEquals("ACCEPTED", accepted.status);
        assertEquals("CONFIRMED", accepted.getSyncStatus());
        assertNull(accepted.pendingTarget);
        assertNull(accepted.lastSyncError);
        verify(m1, never()).write(anyString(), anyString(), anyString());
    }

    @Test
    void completionKeepsMaintenanceAndNeverCallsM1() {
        order.status = "IN_REPAIR";
        assertEquals("AWAITING_ACCEPTANCE", service.completion(order.id, admin, "Bearer example").status);
        service.completion(order.id, admin, "Bearer example");
        verify(m1, never()).read(anyString(),anyString());
        verify(m1, never()).write(anyString(),anyString(),anyString());
    }

    @Test
    void acceptanceUsesSameOrderAndConfirmsRemoteTombstoneAfterLostResponse() {
        order.status = "AWAITING_ACCEPTANCE";
        when(m1.read("10", order.id)).thenReturn(new M1Client.RemoteState("IN_REPAIR", true, "DISABLED"));
        when(m1.write("10", order.id, "ACCEPTED")).thenThrow(new M1Client.RemoteFailure("response lost"));
        assertEquals("ACCEPTED", service.acceptance(order.id, admin, "Bearer example").pendingTarget);
        assertEquals("AWAITING_ACCEPTANCE", order.status);
        when(m1.read("10", order.id)).thenReturn(new M1Client.RemoteState("ACCEPTED", false, "ENABLED"));
        assertEquals("ACCEPTED", service.sync(order.id, admin, "Bearer example").status);
        verify(m1, times(1)).write("10", order.id, "ACCEPTED");
    }

    @Test
    void acceptedRemoteStateDoesNotReopenOnLateStart() {
        when(m1.read("10", order.id)).thenReturn(new M1Client.RemoteState("ACCEPTED", false, "ENABLED"));
        assertEquals("ACCEPTED", service.start(order.id, admin, "Bearer example").status);
        verify(m1, never()).write(anyString(), anyString(), anyString());
    }

    @Test
    void studentsCannotProcessOrReadOtherReportersOrders() {
        M1Client.UserIdentity other = new M1Client.UserIdentity("3", "STUDENT", "other");
        assertEquals(403, assertThrows(WorkflowException.class, () -> service.start(order.id, other, "Bearer example")).status);
        assertEquals(404, assertThrows(WorkflowException.class, () -> service.detail(order.id, other)).status);
    }

    @Test
    void creationValidatesM1RoomAccessBeforeWritingAndReplaysSameIntent() {
        M1Client.UserIdentity student = new M1Client.UserIdentity("2", "STUDENT", "student");
        CreateRepairInput input = new CreateRepairInput();
        input.roomId = "10";
        input.title = "灯具故障";
        input.description = "靠窗灯具不亮";
        String key = UUID.randomUUID().toString();
        RepairOrder created = service.create(input, key, student, "Bearer example");
        assertEquals("CREATED", created.status);
        InOrder sequence = inOrder(m1, repository);
        sequence.verify(m1).validateRoom("10", student, "Bearer example");
        sequence.verify(repository).insert(created);
        when(repository.byRequest("2", key)).thenReturn(created);
        assertSame(created, service.create(input, key, student, "Bearer example"));
        input.title = "其他故障";
        assertEquals(409, assertThrows(WorkflowException.class,
                () -> service.create(input, key, student, "Bearer example")).status);
        verify(repository, times(1)).insert(any());
    }

    @Test
    void rejectedRoomAccessCreatesNoOrder() {
        CreateRepairInput input = new CreateRepairInput();
        input.roomId = "10";
        input.title = "故障";
        input.description = "故障说明";
        doThrow(new WorkflowException(404, 10004, "unavailable"))
                .when(m1).validateRoom(anyString(), any(), anyString());
        assertThrows(WorkflowException.class, () -> service.create(input, UUID.randomUUID().toString(), admin, "Bearer example"));
        verify(repository, never()).insert(any());
    }
}
