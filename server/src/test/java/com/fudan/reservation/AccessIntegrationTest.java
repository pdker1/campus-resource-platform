package com.fudan.reservation;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceUtils;
import org.springframework.jdbc.core.RowCallbackHandler;
import javax.sql.DataSource;
import java.sql.*;
import java.util.concurrent.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

/** Enable only against the explicitly provisioned isolated M1 database/Redis. */
@EnabledIfEnvironmentVariable(named="RUN_ACCESS_INTEGRATION",matches="true")
@Import({AccessIntegrationTest.AccessTestConfiguration.class,IsolatedIntegrationTestConfiguration.class})
class AccessIntegrationTest extends ReservationIntegrationTest {
    static final String CATALOG_LOCK="SELECT id FROM management_role WHERE code='SYSTEM_ADMIN' FOR UPDATE";
    @Autowired JdbcTemplate accessJdbc;
    @Autowired DataSource accessDataSource;
    @TestConfiguration static class AccessTestConfiguration {
        @Bean JdbcTemplate jdbcTemplate(DataSource source) {return spy(new JdbcTemplate(source));}
    }
    @BeforeAll static void isolatedTargetOnly() {
        String database=System.getenv("DB_NAME");
        assertTrue(database!=null && database.matches("[A-Za-z0-9_]+_access_it") && "127.0.0.1".equals(System.getenv("DB_HOST"))
                && "13306".equals(System.getenv("DB_PORT")) && "16379".equals(System.getenv("REDIS_PORT")),"Access tests require their dedicated *_access_it database on isolated ports");
    }
    final List<Long> accessAccounts=new ArrayList<>(),accessRoles=new ArrayList<>();
    @AfterEach void cleanAccess() {
        reset(accessJdbc);
        for(Long id:accessAccounts){db.update("DELETE FROM operation_log WHERE (object_type='ACCOUNT' AND object_id=?) OR operator_account_id=?",id,id);db.update("DELETE FROM management_account_role WHERE account_id=?",id);db.update("DELETE FROM management_account_room WHERE account_id=?",id);db.update("DELETE FROM login_account WHERE id=?",id);}
        for(Long id:accessRoles){db.update("DELETE FROM management_role_permission WHERE role_id=?",id);db.update("DELETE FROM management_role WHERE id=?",id);}
        accessAccounts.clear();accessRoles.clear();
    }
    String role(String scope,String... permissions) throws Exception {
        MvcResult result=action("/admin/access/roles",input("name",marker+UUID.randomUUID().toString().substring(0,8),"scopeType",scope,"permissions",permissions),admin);
        assertEquals(201,result.getResponse().getStatus(),result.getResponse().getContentAsString());String id=data(result).path("id").asText();accessRoles.add(Long.parseLong(id));return id;
    }
    JsonNode account(String[] roles,String... rooms) throws Exception {
        MvcResult result=action("/admin/access/accounts",input("loginName",marker+accessAccounts.size(),"email","rbac@example.edu","initialPassword","fudan123","roleIds",roles,"roomIds",rooms),admin);
        assertEquals(201,result.getResponse().getStatus(),result.getResponse().getContentAsString());JsonNode view=data(result);accessAccounts.add(view.path("id").asLong());return view;
    }
    @Test void schoolReadAndAssignedWriteStaySeparateAndRevocationAffectsTheSameToken() throws Exception {
        String writer=role("ASSIGNED_ROOMS","resource.read","resource.manage");String reader=role("ALL_ROOMS","resource.read");
        JsonNode created=account(new String[]{writer,reader},Long.toString(room));String token=login("ADMIN",created.path("loginName").asText());
        assertEquals(200,getAs("/admin/rooms/"+otherRoom,token).getResponse().getStatus());
        assertEquals(200,request(patch("/api/v1/admin/rooms/"+room+"/reservation-policy").contentType(MediaType.APPLICATION_JSON).content(input("openHour",8,"closeHour",22)),token).getResponse().getStatus());
        assertEquals(403,request(patch("/api/v1/admin/rooms/"+otherRoom+"/reservation-policy").contentType(MediaType.APPLICATION_JSON).content(input("openHour",8)),token).getResponse().getStatus());
        assertEquals(403,getAs("/admin/access/roles",token).getResponse().getStatus());
        String floor=db.queryForObject("SELECT CAST(building_floor_id AS CHAR) FROM study_room WHERE id=?",String.class,room);
        assertEquals(403,action("/admin/rooms",input("name","denied","roomType","PUBLIC","locationDescription","guard","buildingFloorId",floor,"openHour",8,"closeHour",22),token).getResponse().getStatus());
        MvcResult removed=request(put("/api/v1/admin/access/accounts/"+created.path("id").asText()+"/grants").contentType(MediaType.APPLICATION_JSON).content(input("roleIds",Collections.emptyList(),"roomIds",Collections.emptyList(),"expectedVersion",created.path("version").asText())),admin);
        assertEquals(200,removed.getResponse().getStatus());assertEquals(403,getAs("/admin/rooms",token).getResponse().getStatus());assertTrue(data(getAs("/auth/me",token)).path("permissions").isEmpty());
    }
    @Test void roomListAndSeatDetailCannotBypassAssignedScope() throws Exception {
        String reader=role("ASSIGNED_ROOMS","resource.read");JsonNode created=account(new String[]{reader},Long.toString(room));String token=login("ADMIN",created.path("loginName").asText());
        JsonNode list=data(getAs("/admin/rooms",token));assertEquals(1,list.path("total").asInt());assertEquals(Long.toString(room),list.path("items").get(0).path("id").asText());
        assertEquals(403,getAs("/admin/rooms/"+otherRoom,token).getResponse().getStatus());assertEquals(403,getAs("/admin/seats/"+otherSeat,token).getResponse().getStatus());assertEquals(200,getAs("/admin/seats/"+seat1,token).getResponse().getStatus());
    }
    @Test void studentAndSelfModificationCannotEscalateAndReservedPermissionsAreRejected() throws Exception {
        assertEquals(403,getAs("/admin/access/roles",t1).getResponse().getStatus());
        assertEquals(403,request(put("/api/v1/admin/access/accounts/"+adminId+"/grants").contentType(MediaType.APPLICATION_JSON).content(input("roleIds",Collections.emptyList(),"roomIds",Collections.emptyList(),"expectedVersion",String.join("",Collections.nCopies(64,"a")))),admin).getResponse().getStatus());
        assertEquals(400,action("/admin/access/roles",input("name","forbidden","scopeType","ALL_ROOMS","permissions",new String[]{"system.settings.manage"}),admin).getResponse().getStatus());
        assertEquals(400,action("/admin/access/roles",input("name","unsafe","scopeType","ALL_ROOMS","permissions",new String[]{"resource.read","resource.manage"}),admin).getResponse().getStatus());
    }

    @Test void twoConnectionsUsingTheSameGrantVersionHaveOneWinnerAndOneConflict() throws Exception {
        String read=role("ASSIGNED_ROOMS","resource.read");JsonNode target=account(new String[]{read},Long.toString(room));
        String oldVersion=target.path("version").asText(),id=target.path("id").asText();
        ConcurrentGate gate=new ConcurrentGate();ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            Future<MvcResult> first=pool.submit(()->assign(id,new String[]{read},new String[]{Long.toString(otherRoom)},oldVersion,admin));
            Future<MvcResult> second=pool.submit(()->assign(id,new String[]{},new String[]{},oldVersion,admin));
            gate.releaseBoth();List<Integer> statuses=Arrays.asList(first.get(20,TimeUnit.SECONDS).getResponse().getStatus(),second.get(20,TimeUnit.SECONDS).getResponse().getStatus());
            Collections.sort(statuses);assertEquals(Arrays.asList(200,409),statuses);assertEquals(2,gate.connections.size());
            assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM operation_log WHERE action_type='MANAGE_ACCESS' AND object_type='ACCOUNT' AND object_id=? AND JSON_EXTRACT(details,'$.before')<>CAST('null' AS JSON)",Integer.class,Long.parseLong(id)));
        } finally {gate.release.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(20,TimeUnit.SECONDS));reset(accessJdbc);}
    }

    @Test void mutualRevocationOnTwoConnectionsLeavesExactlyOneAuthorizedSystemAdministrator() throws Exception {
        String system=db.queryForObject("SELECT CAST(id AS CHAR) FROM management_role WHERE code='SYSTEM_ADMIN'",String.class);
        JsonNode second=account(new String[]{system});long secondId=second.path("id").asLong();String secondToken=login("ADMIN",second.path("loginName").asText());
        List<Long> preserved=db.queryForList("SELECT account_id FROM management_account_role WHERE role_id=? AND account_id NOT IN (?,?)",Long.class,Long.parseLong(system),adminId,secondId);
        // This test owns its dedicated *_it database. Preserve and restore initialization grants.
        db.update("DELETE FROM management_account_role WHERE role_id=? AND account_id NOT IN (?,?)",Long.parseLong(system),adminId,secondId);
        String firstVersion=com.fudan.reservation.util.Digests.hex(Collections.singletonList(system).toString()+"/[]");
        ConcurrentGate gate=new ConcurrentGate();ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            Future<MvcResult> first=pool.submit(()->assign(Long.toString(secondId),new String[]{},new String[]{},second.path("version").asText(),admin));
            Future<MvcResult> other=pool.submit(()->assign(Long.toString(adminId),new String[]{},new String[]{},firstVersion,secondToken));
            gate.releaseBoth();List<Integer> statuses=Arrays.asList(first.get(20,TimeUnit.SECONDS).getResponse().getStatus(),other.get(20,TimeUnit.SECONDS).getResponse().getStatus());
            Collections.sort(statuses);assertEquals(Arrays.asList(200,403),statuses);assertEquals(2,gate.connections.size());
            assertEquals(1,db.queryForObject("SELECT COUNT(*) FROM management_account_role WHERE role_id=?",Integer.class,Long.parseLong(system)));
            List<Integer> accessStatuses=Arrays.asList(getAs("/admin/access/roles",admin).getResponse().getStatus(),getAs("/admin/access/roles",secondToken).getResponse().getStatus());
            Collections.sort(accessStatuses);assertEquals(Arrays.asList(200,403),accessStatuses);
        } finally {
            gate.release.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(20,TimeUnit.SECONDS));reset(accessJdbc);
            for(Long id:preserved)db.update("INSERT IGNORE INTO management_account_role(account_id,role_id) VALUES(?,?)",id,Long.parseLong(system));
        }
    }

    @Test void concurrentRoleCreationAtNinetyNineStopsAtTheHundredRoleLimit() throws Exception {
        long initial=db.queryForObject("SELECT COUNT(*) FROM management_role",Long.class);assertTrue(initial<99);
        String prefix="LIMIT_"+UUID.randomUUID().toString().replace("-","").substring(0,12)+"_";
        for(long i=initial;i<99;i++)db.update("INSERT INTO management_role(code,name,scope_type) VALUES(?,?,'ASSIGNED_ROOMS')",prefix+i,prefix+i);
        accessRoles.addAll(db.queryForList("SELECT id FROM management_role WHERE code LIKE ?",Long.class,prefix+"%"));
        ConcurrentGate gate=new ConcurrentGate();ExecutorService pool=Executors.newFixedThreadPool(2);
        try {
            Future<MvcResult> first=pool.submit(()->action("/admin/access/roles",input("name","parallel-one","scopeType","ASSIGNED_ROOMS","permissions",Collections.emptyList()),admin));
            Future<MvcResult> second=pool.submit(()->action("/admin/access/roles",input("name","parallel-two","scopeType","ASSIGNED_ROOMS","permissions",Collections.emptyList()),admin));
            gate.releaseBoth();MvcResult one=first.get(20,TimeUnit.SECONDS),two=second.get(20,TimeUnit.SECONDS);
            for(MvcResult value:Arrays.asList(one,two))if(value.getResponse().getStatus()==201)accessRoles.add(data(value).path("id").asLong());
            List<Integer> statuses=Arrays.asList(one.getResponse().getStatus(),two.getResponse().getStatus());Collections.sort(statuses);
            assertEquals(Arrays.asList(201,400),statuses);assertEquals(100,db.queryForObject("SELECT COUNT(*) FROM management_role",Integer.class));assertEquals(2,gate.connections.size());
        } finally {gate.release.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(20,TimeUnit.SECONDS));reset(accessJdbc);}
    }

    @Test void assignedRoomAndStudentFiltersUseTheSameScopeBeforePaginationAndCounting() throws Exception {
        String one=create(seat1,10,11,t1),two=create(seat1,12,13,t1);create(otherSeat,14,15,t1);create(seat2,11,12,t2);
        String reader=role("ASSIGNED_ROOMS","resource.read","reservation.read");JsonNode created=account(new String[]{reader},Long.toString(room));String token=login("ADMIN",created.path("loginName").asText());
        String filter="/admin/reservations?studentId="+s1+"&pageSize=1";JsonNode first=data(getAs(filter+"&pageNo=1",token)),next=data(getAs(filter+"&pageNo=2",token));
        assertEquals(2,first.path("total").asInt());assertEquals(2,next.path("total").asInt());
        Set<String> ids=new HashSet<>();for(JsonNode page:Arrays.asList(first,next)){assertEquals(1,page.path("items").size());JsonNode item=page.path("items").get(0);assertEquals(Long.toString(room),item.path("studyRoomId").asText());assertEquals(Long.toString(s1),item.path("studentId").asText());ids.add(item.path("id").asText());}
        assertEquals(new HashSet<>(Arrays.asList(one,two)),ids);
        assertEquals(0,data(getAs(filter+"&studyRoomId="+otherRoom,token)).path("total").asInt());
        assertEquals(1,data(getAs("/admin/reservations?studentId="+s2,token)).path("total").asInt());
    }

    @Test void changingRolesAndRoomsCannotCombineANewRepairCapabilityWithAnOldRoom() throws Exception {
        String reader=role("ASSIGNED_ROOMS","resource.read"),processor=role("ASSIGNED_ROOMS","resource.read","repair.read","repair.process");
        JsonNode target=account(new String[]{reader},Long.toString(room));long targetId=target.path("id").asLong();String token=login("ADMIN",target.path("loginName").asText());
        CountDownLatch captured=new CountDownLatch(1),changed=new CountDownLatch(1);java.util.concurrent.atomic.AtomicBoolean separateRoomRead=new java.util.concurrent.atomic.AtomicBoolean(false);
        // Exercise the old split-read failure deterministically too: if a room-only read reappears,
        // pause after it and replace role+room before the capability query can run.
        doAnswer(call->{Object result=call.callRealMethod();separateRoomRead.set(true);captured.countDown();assertTrue(changed.await(15,TimeUnit.SECONDS));return result;})
                .when(accessJdbc).queryForList(contains("management_account_room"),eq(String.class),eq(targetId));
        doAnswer(call->{Object result=call.callRealMethod();if(!separateRoomRead.get()){captured.countDown();assertTrue(changed.await(15,TimeUnit.SECONDS));}return result;})
                .when(accessJdbc).query(contains("SELECT r.code"),any(RowCallbackHandler.class),eq(targetId));
        ExecutorService pool=Executors.newSingleThreadExecutor();
        try {
            Future<MvcResult> reading=pool.submit(()->getAs("/auth/me",token));assertTrue(captured.await(15,TimeUnit.SECONDS));
            MvcResult update=assign(Long.toString(targetId),new String[]{processor},new String[]{Long.toString(otherRoom)},target.path("version").asText(),admin);
            assertEquals(200,update.getResponse().getStatus());changed.countDown();JsonNode prior=data(reading.get(20,TimeUnit.SECONDS));
            assertFalse(prior.path("permissions").toString().contains("repair.process"));
            reset(accessJdbc);JsonNode current=data(getAs("/auth/me",token));
            assertEquals(Long.toString(otherRoom),current.path("permissionScopes").path("repair.process").path("roomIds").get(0).asText());
            assertEquals(1,current.path("permissionScopes").path("repair.process").path("roomIds").size());
            assertEquals(403,getAs("/admin/rooms/"+room,token).getResponse().getStatus());
        } finally {changed.countDown();pool.shutdownNow();assertTrue(pool.awaitTermination(20,TimeUnit.SECONDS));reset(accessJdbc);}
    }

    private MvcResult assign(String target,String[] roles,String[] rooms,String version,String actor) throws Exception {
        return request(put("/api/v1/admin/access/accounts/"+target+"/grants").contentType(MediaType.APPLICATION_JSON).content(input("roleIds",roles,"roomIds",rooms,"expectedVersion",version)),actor);
    }
    private class ConcurrentGate {
        final Set<Long> connections=ConcurrentHashMap.newKeySet();final CountDownLatch entered=new CountDownLatch(2),release=new CountDownLatch(1);
        ConcurrentGate() {
            doAnswer(call->{
                Connection connection=DataSourceUtils.getConnection(accessDataSource);
                try(Statement statement=connection.createStatement();ResultSet result=statement.executeQuery("SELECT CONNECTION_ID()")) {result.next();connections.add(result.getLong(1));}
                finally {DataSourceUtils.releaseConnection(connection,accessDataSource);}
                entered.countDown();assertTrue(release.await(15,TimeUnit.SECONDS));return call.callRealMethod();
            }).when(accessJdbc).queryForObject(eq(CATALOG_LOCK),eq(Long.class));
        }
        void releaseBoth() throws Exception {assertTrue(entered.await(15,TimeUnit.SECONDS));assertEquals(2,connections.size());release.countDown();}
    }
}
