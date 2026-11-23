package com.fudan.reservation.security;

import com.fudan.reservation.entity.account.LoginAccount;
import com.fudan.reservation.exception.BusinessException;
import com.fudan.reservation.vo.account.IdentityView;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import java.sql.ResultSet;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class ManagementAccessTest {
    @Test void systemCoordinationDoesNotAppointATechnicianButExplicitAssignedRoleCan() throws Exception {
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        doAnswer(call->{row(call.getArgument(1),"SYSTEM_ADMIN","ALL_ROOMS",null,"101");return null;})
                .when(jdbc).query(contains("SELECT r.code"),any(RowCallbackHandler.class),eq(7L));
        Map<String,AccessGrantResolver.Scope> grants=new AccessGrantResolver(jdbc).grants(7);
        assertFalse(grants.containsKey("repair.work"));assertTrue(grants.get("repair.process").allRooms);assertTrue(grants.get("repair.escalation.read").allRooms);
        doAnswer(call->{RowCallbackHandler callback=call.getArgument(1);row(callback,"SYSTEM_ADMIN","ALL_ROOMS",null,"101");row(callback,"CUSTOM_TECH","ASSIGNED_ROOMS","repair.work","101");return null;})
                .when(jdbc).query(contains("SELECT r.code"),any(RowCallbackHandler.class),eq(7L));
        grants=new AccessGrantResolver(jdbc).grants(7);assertFalse(grants.get("repair.work").allRooms);assertEquals(Collections.singleton("101"),grants.get("repair.work").roomIds);assertTrue(grants.get("repair.process").allRooms);
    }
    @Test void anInvalidSchoolWideExecutionRowCannotGrantRepairWork() throws Exception {
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        doAnswer(call->{row(call.getArgument(1),"CUSTOM_INVALID","ALL_ROOMS","repair.work",null);return null;})
                .when(jdbc).query(contains("SELECT r.code"),any(RowCallbackHandler.class),eq(7L));
        assertFalse(new AccessGrantResolver(jdbc).grants(7).containsKey("repair.work"));
    }
    @Test void combiningSchoolReadWithAssignedWriteNeverWidensTheWriteScope() throws Exception {
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        doAnswer(call->{
            RowCallbackHandler callback=call.getArgument(1);
            row(callback,"CUSTOM_READ","ALL_ROOMS","resource.read");
            row(callback,"CUSTOM_WRITE","ASSIGNED_ROOMS","resource.read");
            row(callback,"CUSTOM_WRITE","ASSIGNED_ROOMS","resource.manage");
            row(callback,"CUSTOM_WRITE","ASSIGNED_ROOMS","repair.process");return null;
        }).when(jdbc).query(contains("SELECT r.code"),any(RowCallbackHandler.class),eq(7L));
        Map<String,AccessGrantResolver.Scope> grants=new AccessGrantResolver(jdbc).grants(7);
        assertTrue(grants.get("resource.read").allows(202));
        assertTrue(grants.get("resource.manage").allows(101));
        assertFalse(grants.get("resource.manage").allows(202));
        assertFalse(grants.get("repair.process").allRooms);
        verify(jdbc,times(1)).query(contains("LEFT JOIN management_account_room"),any(RowCallbackHandler.class),eq(7L));
        verifyNoMoreInteractions(jdbc);
    }
    @Test void customDatabaseRowsCannotGrantReservedCapabilities() throws Exception {
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        doAnswer(call->{row(call.getArgument(1),"CUSTOM_INVALID","ALL_ROOMS","access.manage");return null;})
                .when(jdbc).query(contains("SELECT r.code"),any(RowCallbackHandler.class),eq(7L));
        assertTrue(new AccessGrantResolver(jdbc).grants(7).isEmpty());
    }
    @Test void aSingleSnapshotKeepsNoRoomRolesAndDeduplicatesJoinedRoomRows() throws Exception {
        JdbcTemplate jdbc=mock(JdbcTemplate.class);
        doAnswer(call->{
            RowCallbackHandler callback=call.getArgument(1);
            row(callback,"CUSTOM_READ","ASSIGNED_ROOMS","resource.read",null);
            row(callback,"CUSTOM_STATS","ASSIGNED_ROOMS","statistics.read",null);
            row(callback,"CUSTOM_WRITE","ASSIGNED_ROOMS","repair.process","101");
            row(callback,"CUSTOM_WRITE","ASSIGNED_ROOMS","repair.process","101");return null;
        }).when(jdbc).query(contains("SELECT r.code"),any(RowCallbackHandler.class),eq(7L));
        Map<String,AccessGrantResolver.Scope> grants=new AccessGrantResolver(jdbc).grants(7);
        assertTrue(grants.get("resource.read").roomIds.isEmpty());assertFalse(grants.get("resource.read").allRooms);
        assertTrue(grants.get("statistics.read").allRooms);assertEquals(Collections.singleton("101"),grants.get("repair.process").roomIds);
    }
    @Test void studentIdentityNeverObtainsManagementGrants() {
        JdbcTemplate jdbc=mock(JdbcTemplate.class);IdentityView identity=new IdentityView();identity.setAccountType("STUDENT");identity.setAccountId("7");
        when(jdbc.queryForObject(contains("classroom_applicant"),eq(Long.class),eq(7L))).thenReturn(1L);
        new AccessGrantResolver(jdbc).enrich(identity);assertTrue(identity.getPermissions().isEmpty());assertTrue(identity.getClassroomApplicationEligible());
        verify(jdbc).queryForObject(contains("classroom_applicant"),eq(Long.class),eq(7L));verifyNoMoreInteractions(jdbc);
    }
    @Test void permissionsAreResolvedAgainForExistingSessionAndMissingScopeDenies() {
        AccountSessionManager sessions=mock(AccountSessionManager.class);AccessGrantResolver resolver=mock(AccessGrantResolver.class);
        LoginAccount account=new LoginAccount();account.setId(7L);account.setAccountType("ADMIN");when(sessions.currentAccount()).thenReturn(account);
        AccessGrantResolver.Scope assigned=new AccessGrantResolver.Scope();assigned.roomIds.add("101");
        when(resolver.grants(7)).thenReturn(Collections.singletonMap("resource.manage",assigned),Collections.emptyMap());
        ManagementAccess access=new ManagementAccess(sessions,resolver);access.requireRoom("resource.manage",101);
        assertThrows(BusinessException.class,()->access.requireRoom("resource.manage",101));verify(resolver,times(2)).grants(7);
        when(resolver.grants(7)).thenReturn(Collections.singletonMap("resource.manage",assigned));
        assertThrows(BusinessException.class,()->access.requireRoom("resource.manage",202));assertThrows(BusinessException.class,()->access.requireGlobal("resource.manage"));
    }
    private static void row(RowCallbackHandler callback,String code,String scope,String permission) throws Exception {
        row(callback,code,scope,permission,"101");
    }
    private static void row(RowCallbackHandler callback,String code,String scope,String permission,String room) throws Exception {
        ResultSet row=mock(ResultSet.class);when(row.getString("code")).thenReturn(code);when(row.getString("scope_type")).thenReturn(scope);when(row.getString("permission_key")).thenReturn(permission);when(row.getString("room_id")).thenReturn(room);callback.processRow(row);
    }
}
