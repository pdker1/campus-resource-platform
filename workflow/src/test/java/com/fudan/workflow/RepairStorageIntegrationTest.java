package com.fudan.workflow;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.*;
import org.springframework.context.*;
import org.springframework.core.env.Environment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import javax.sql.DataSource;
import java.nio.file.*;
import java.sql.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

@SpringBootTest(properties={"workflow.classroom-scheduling-enabled=false","workflow.repair-scheduling-enabled=false"})
@ContextConfiguration(initializers=RepairStorageIntegrationTest.IsolatedTarget.class)
@EnabledIfEnvironmentVariable(named="RUN_WORKFLOW_REPAIR_INTEGRATION",matches="true")
class RepairStorageIntegrationTest {
    public static class IsolatedTarget implements ApplicationContextInitializer<ConfigurableApplicationContext>{
        public void initialize(ConfigurableApplicationContext context){
            Environment e=context.getEnvironment();String expected=System.getProperty("integration.mysql.datadir");
            if(!"127.0.0.1".equals(e.getProperty("workflow.database-host"))||!"13306".equals(e.getProperty("workflow.database-port"))||!"fudan_workflow_repair_it".equals(e.getProperty("workflow.database-name"))||expected==null)throw new IllegalStateException("M3 storage tests require their explicit dedicated database before SQL initialization");
            try{Class.forName("com.mysql.cj.jdbc.Driver");DriverManager.setLoginTimeout(15);
                try(Connection c=DriverManager.getConnection("jdbc:mysql://127.0.0.1:13306/fudan_workflow_repair_it?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8",e.getProperty("workflow.database-username"),e.getProperty("workflow.database-password"));Statement s=c.createStatement();ResultSet r=s.executeQuery("SELECT @@datadir")){
                    if(!r.next()||!Paths.get(expected).toAbsolutePath().normalize().equals(Paths.get(r.getString(1)).toAbsolutePath().normalize()))throw new IllegalStateException("Different MySQL directory");
                }
            }catch(Exception failure){throw new IllegalStateException("Cannot verify the owned M3 target before schema initialization",failure);}
        }
    }
    @Autowired RepairService service;
    @SpyBean RepairRepository orders;
    @Autowired JdbcTemplate jdbc;
    @Autowired DataSource source;
    @Autowired ObjectMapper json;
    @Autowired PlatformTransactionManager manager;
    @MockBean M1Client m1;
    @MockBean Clock clock;
    volatile Instant time;
    String marker;
    RepairTask task;
    final AtomicReference<M1Client.UserIdentity> actor=new AtomicReference<>();
    final Map<String,M1Client.RemoteState> remote=new ConcurrentHashMap<>();
    final AtomicBoolean loseAck=new AtomicBoolean();
    final M1Client.UserIdentity reporter=new M1Client.UserIdentity("101","STUDENT","Reporter");
    final M1Client.UserIdentity coordinator=user("201","repair.process","repair.read");
    final M1Client.UserIdentity system=user("202","repair.process","repair.read","repair.escalation.read");
    final M1Client.UserIdentity worker=user("301","repair.work");
    static M1Client.UserIdentity user(String id,String...keys){
        Map<String,M1Client.RoomScope> scopes=new HashMap<>();for(String key:keys)scopes.put(key,new M1Client.RoomScope(false,Collections.singleton("1")));
        return new M1Client.UserIdentity(id,"ADMIN",id,scopes);
    }
    @BeforeEach void setup(){
        time=Instant.parse("2032-03-04T00:00:00Z");when(clock.instant()).thenAnswer(call->time);marker="m3-storage-"+UUID.randomUUID();actor.set(coordinator);remote.clear();loseAck.set(false);
        when(m1.identity(anyString())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return actor.get();});
        when(m1.repairAssignee(eq("1"),anyString(),anyString())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return new M1Client.Assignee(call.getArgument(1),"Worker");});
        when(m1.read(eq("1"),anyString())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return remote.get(call.getArgument(1));});
        when(m1.write(eq("1"),anyString(),anyString())).thenAnswer(call->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());String id=call.getArgument(1),state=call.getArgument(2);
            M1Client.RemoteState result=remote.compute(id,(key,previous)->previous!=null&&"ACCEPTED".equals(previous.state)?previous:new M1Client.RemoteState(state,!"ACCEPTED".equals(state),"ACCEPTED".equals(state)?"ENABLED":"DISABLED"));
            if(loseAck.compareAndSet(true,false))throw new M1Client.RemoteFailure("committed response lost");return result;
        });
    }
    @AfterEach void cleanup(){
        if(task!=null)task.destroy();reset(orders);
        jdbc.update("DELETE e FROM workflow_repair_event e JOIN workflow_repair_order a ON a.work_order_id=e.work_order_id WHERE a.description=?",marker);
        jdbc.update("DELETE FROM workflow_repair_order WHERE description=?",marker);
    }
    RepairOrder create(){
        CreateRepairInput input=new CreateRepairInput();input.roomId="1";input.title="Repair fixture";input.description=marker;
        return service.create(input,UUID.randomUUID().toString(),reporter,"Bearer reporter");
    }
    RepairOrder assign(RepairOrder a){actor.set(coordinator);RepairAssignmentInput i=new RepairAssignmentInput();i.assigneeAccountId=worker.accountId;return service.assignment(a.id,i,coordinator,"Bearer coordinator");}
    RepairOrder start(RepairOrder a){actor.set(worker);return service.start(a.id,worker,"Bearer worker");}
    RepairOrder completed(RepairOrder a){actor.set(worker);return service.completion(a.id,worker,"Bearer worker");}
    RepairOrder accepted(RepairOrder a){actor.set(coordinator);return service.acceptance(a.id,coordinator,"Bearer coordinator");}
    int events(String id,String type){return jdbc.queryForObject("SELECT COUNT(*) FROM workflow_repair_event WHERE work_order_id=? AND event_type=?",Integer.class,id,type);}
    @Test void newChainPersistsTheConfirmedStateAndOnceOnlyEvaluation(){
        RepairOrder a=create();Instant deadline=a.deadlineAt;assertEquals(a.createdAt.plusSeconds(86400),deadline);
        assign(a);assertEquals("ASSIGNED",orders.find(a.id,false).status);assertTrue(remote.isEmpty());
        start(a);assertEquals("IN_REPAIR",orders.find(a.id,false).status);assertEquals("IN_REPAIR",remote.get(a.id).state);
        completed(a);assertEquals("AWAITING_ACCEPTANCE",orders.find(a.id,false).status);assertTrue(remote.get(a.id).maintenanceBlocked);
        accepted(a);RepairOrder persisted=orders.find(a.id,false);assertEquals("ACCEPTED",persisted.status);assertEquals("CONFIRMED",persisted.syncStatus);assertNull(persisted.pendingTarget);
        assertEquals("ACCEPTED",remote.get(a.id).state);assertEquals(deadline,persisted.deadlineAt);
        actor.set(reporter);RepairEvaluationInput input=new RepairEvaluationInput();input.rating=5;
        service.evaluation(a.id,input,reporter,"Bearer reporter");service.evaluation(a.id,input,reporter,"Bearer reporter");
        assertEquals(5,orders.find(a.id,false).rating);assertEquals(1,events(a.id,"EVALUATION"));
    }
    @Test void realBackgroundTaskEscalatesAtDeadlineWithoutAReadOrManualTick()throws Exception{
        RepairOrder a=create();time=a.deadlineAt.minusMillis(1);task=new RepairTask(service,true);task.start();
        Thread.sleep(200);assertEquals(0,events(a.id,"ESCALATION"));
        time=a.deadlineAt;long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(9);
        while(events(a.id,"ESCALATION")==0&&System.nanoTime()<until)Thread.sleep(50);
        RepairOrder saved=orders.find(a.id,false);assertEquals(1,events(a.id,"ESCALATION"));assertEquals(a.deadlineAt,saved.escalatedAt);assertNotNull(saved.escalationRecordedAt);assertEquals("CREATED",saved.status);assertTrue(remote.isEmpty());
        assertTrue(service.list(system,"escalated",1,20).items.stream().anyMatch(row->a.id.equals(row.id)));
        assertEquals(403,assertThrows(WorkflowException.class,()->service.list(coordinator,"escalated",1,20)).status);
        assertEquals(403,assertThrows(WorkflowException.class,()->service.list(worker,"escalated",1,20)).status);
        assertEquals(403,assertThrows(WorkflowException.class,()->service.list(reporter,"escalated",1,20)).status);
    }
    @Test void completionBeforeTheScannerStillRetainsTheAlreadyOverdueFact(){
        RepairOrder a=create();assign(a);start(a);time=a.deadlineAt.plusMillis(1);completed(a);
        RepairOrder saved=orders.find(a.id,false);assertEquals(a.deadlineAt,saved.escalatedAt);assertEquals(time,saved.completedAt);assertEquals(1,events(a.id,"ESCALATION"));
        assertEquals(0,service.list(system,"escalated",1,20).total);
    }
    @Test void twoScannersAndLateCompletionSerializeOneEscalation()throws Exception{
        RepairOrder a=create();assign(a);start(a);time=a.deadlineAt;actor.set(worker);
        ExecutorService pool=Executors.newFixedThreadPool(3);CountDownLatch go=new CountDownLatch(1);
        try{
            Future<?> one=pool.submit(()->{await(go);service.tick();}),two=pool.submit(()->{await(go);service.tick();});
            Future<?> finish=pool.submit(()->{await(go);try{service.completion(a.id,worker,"Bearer worker");}catch(WorkflowException busy){assertEquals(409,busy.status);}});
            go.countDown();one.get(20,TimeUnit.SECONDS);two.get(20,TimeUnit.SECONDS);finish.get(20,TimeUnit.SECONDS);
            if("IN_REPAIR".equals(orders.find(a.id,false).status))completed(a);
            assertEquals(1,events(a.id,"ESCALATION"));assertEquals(1,events(a.id,"COMPLETION"));assertEquals("AWAITING_ACCEPTANCE",orders.find(a.id,false).status);
        }finally{pool.shutdownNow();}
    }
    @Test void concurrentSameEvaluationAndChangedRetryPersistOneOpinion()throws Exception{
        RepairOrder a=create();assign(a);start(a);completed(a);accepted(a);actor.set(reporter);RepairEvaluationInput input=new RepairEvaluationInput();input.rating=4;input.comment="done";
        ExecutorService pool=Executors.newFixedThreadPool(2);CountDownLatch go=new CountDownLatch(1);
        Runnable evaluate=()->{await(go);try{service.evaluation(a.id,input,reporter,"Bearer reporter");}catch(WorkflowException busy){assertEquals(409,busy.status);}};
        try{Future<?> left=pool.submit(evaluate),right=pool.submit(evaluate);go.countDown();left.get(20,TimeUnit.SECONDS);right.get(20,TimeUnit.SECONDS);service.evaluation(a.id,input,reporter,"Bearer reporter");assertEquals(1,events(a.id,"EVALUATION"));assertEquals(4,orders.find(a.id,false).rating);
            input.rating=2;assertEquals(409,assertThrows(WorkflowException.class,()->service.evaluation(a.id,input,reporter,"Bearer reporter")).status);
        }finally{pool.shutdownNow();}
    }
    @Test void aLostCommittedAcceptanceRecoversAfterServiceRecreationWithoutStatusRegression(){
        RepairOrder a=create();assign(a);start(a);completed(a);loseAck.set(true);
        RepairOrder pending=accepted(a);assertEquals("AWAITING_ACCEPTANCE",pending.status);assertEquals("PENDING",pending.syncStatus);assertEquals("ACCEPTED",remote.get(a.id).state);
        RepairService restored=new RepairService(orders,m1,json,manager,clock);RepairOrder done=restored.sync(a.id,coordinator,"Bearer coordinator");
        assertEquals("ACCEPTED",done.status);assertEquals("CONFIRMED",orders.find(a.id,false).syncStatus);assertEquals("ACCEPTED",orders.find(a.id,false).status);
        verify(m1,times(1)).write("1",a.id,"ACCEPTED");assertEquals(2,events(a.id,"M1_CONFIRMED"));
    }
    @Test void revocationDuringARealRowLockWaitPreventsCompletion()throws Exception{
        RepairOrder a=create();assign(a);start(a);actor.set(worker);CountDownLatch waiting=new CountDownLatch(1);
        doAnswer(call->{if(Boolean.TRUE.equals(call.getArgument(1)))waiting.countDown();return call.callRealMethod();}).when(orders).find(eq(a.id),eq(true));
        ExecutorService pool=Executors.newSingleThreadExecutor();
        try(Connection lock=source.getConnection()){
            lock.setAutoCommit(false);try(PreparedStatement q=lock.prepareStatement("SELECT id FROM workflow_repair_order WHERE work_order_id=? FOR UPDATE")){q.setString(1,a.id);q.executeQuery().close();}
            Future<?> request=pool.submit(()->{WorkflowException denied=assertThrows(WorkflowException.class,()->service.completion(a.id,worker,"Bearer worker"));assertEquals(403,denied.status);});
            assertTrue(waiting.await(5,TimeUnit.SECONDS));assertFalse(request.isDone());actor.set(user(worker.accountId));lock.commit();request.get(15,TimeUnit.SECONDS);
            assertEquals("IN_REPAIR",orders.find(a.id,false).status);assertEquals(0,events(a.id,"COMPLETION"));
        }finally{pool.shutdownNow();}
    }
    @Test void rerunnableUpgradeRetainsLegacyOriginalColumnsAndInventsNoHistory()throws Exception{
        RepairOrder a=create();jdbc.update("UPDATE workflow_repair_order SET flow_version='LEGACY',deadline_at=NULL WHERE work_order_id=?",a.id);
        String fields="id,work_order_id,room_id,title,description,created_by,created_by_name,idempotency_key,request_hash,status,sync_status,pending_target,last_sync_error,m1_state,maintenance_blocked,effective_resource_status,last_synced_at,created_at,updated_at";
        Map<String,Object> before=jdbc.queryForMap("SELECT "+fields+" FROM workflow_repair_order WHERE work_order_id=?",a.id);
        try(Connection c=source.getConnection()){RepairSchemaUpgrade.apply(c);RepairSchemaUpgrade.apply(c);}
        assertEquals(before,jdbc.queryForMap("SELECT "+fields+" FROM workflow_repair_order WHERE work_order_id=?",a.id));
        RepairOrder saved=orders.find(a.id,false);assertNull(saved.assigneeAccountId);assertNull(saved.deadlineAt);time=time.plusSeconds(172800);service.tick();assertEquals(0,events(a.id,"ESCALATION"));
        actor.set(coordinator);assertEquals("IN_REPAIR",service.start(a.id,coordinator,"Bearer coordinator").status);
    }
    static void await(CountDownLatch latch){try{assertTrue(latch.await(5,TimeUnit.SECONDS));}catch(InterruptedException interrupted){throw new RuntimeException(interrupted);}}
}
