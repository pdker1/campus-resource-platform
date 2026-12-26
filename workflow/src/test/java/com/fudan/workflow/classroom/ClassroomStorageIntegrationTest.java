package com.fudan.workflow.classroom;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.workflow.M1Client;
import com.fudan.workflow.WorkflowException;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.*;
import org.springframework.context.*;
import org.springframework.core.env.Environment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import javax.sql.DataSource;
import java.nio.file.*;
import java.sql.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

@SpringBootTest(properties={"workflow.classroom-scheduling-enabled=false","workflow.repair-scheduling-enabled=false"})
@ContextConfiguration(initializers=ClassroomStorageIntegrationTest.IsolatedTarget.class)
@EnabledIfEnvironmentVariable(named="RUN_WORKFLOW_CLASSROOM_INTEGRATION",matches="true")
class ClassroomStorageIntegrationTest {
    public static class IsolatedTarget implements ApplicationContextInitializer<ConfigurableApplicationContext> {
        @Override public void initialize(ConfigurableApplicationContext context) {
            Environment e=context.getEnvironment();
            if(!"127.0.0.1".equals(e.getProperty("workflow.database-host")) || !"13306".equals(e.getProperty("workflow.database-port"))
                    || !"fudan_workflow_m2_it".equals(e.getProperty("workflow.database-name")))
                throw new IllegalStateException("M2 storage tests require their dedicated loopback database before SQL initialization");
            String expected=System.getProperty("integration.mysql.datadir");
            if(expected==null)throw new IllegalStateException("Provide the verified isolated MySQL data directory");
            try {
                Class.forName("com.mysql.cj.jdbc.Driver");DriverManager.setLoginTimeout(15);
                try(Connection connection=DriverManager.getConnection("jdbc:mysql://127.0.0.1:13306/fudan_workflow_m2_it?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8",e.getProperty("workflow.database-username"),e.getProperty("workflow.database-password"));Statement statement=connection.createStatement();ResultSet result=statement.executeQuery("SELECT @@datadir")) {
                    if(!result.next() || !Paths.get(expected).toAbsolutePath().normalize().equals(Paths.get(result.getString(1)).toAbsolutePath().normalize()))
                        throw new IllegalStateException("M2 tests refused a different MySQL directory before schema initialization");
                }
            }catch(Exception failure){throw new IllegalStateException("Cannot verify the isolated M2 database before initialization",failure);}
        }
    }
    @Autowired ClassroomService service;
    @SpyBean ClassroomRepository repository;
    @Autowired JdbcTemplate jdbc;
    @Autowired DataSource source;
    @Autowired ObjectMapper json;
    @Autowired PlatformTransactionManager manager;
    @MockBean M1Client m1;
    @MockBean Clock clock;
    volatile Instant time;
    String marker;
    final List<String> legacyIds=new ArrayList<>();
    final AtomicReference<M1Client.UserIdentity> liveActor=new AtomicReference<>();
    final M1Client.UserIdentity applicant=new M1Client.UserIdentity("101","STUDENT","Applicant",Collections.emptyMap(),true);
    final M1Client.UserIdentity reviewer=new M1Client.UserIdentity("201","ADMIN","Reviewer",Collections.singletonMap("classroom.review",new M1Client.RoomScope(false,Collections.singleton("1"))));
    final M1Client.UserIdentity terminal=new M1Client.UserIdentity("301","ADMIN","Final",Collections.singletonMap("classroom.final-review",new M1Client.RoomScope(true,Collections.emptySet())));
    @BeforeEach void prepare()throws Exception {
        time=Instant.parse("2031-05-06T00:00:00Z");when(clock.instant()).thenAnswer(invocation->time);marker="m2-dbtest-"+UUID.randomUUID();liveActor.set(reviewer);
        when(m1.identity(anyString())).thenAnswer(invocation->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return liveActor.get();});
        when(m1.readClassroom(any())).thenAnswer(invocation->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return null;});
        when(m1.classroomRoom(eq("1"),anyString())).thenReturn(json.readTree("{\"id\":\"1\",\"name\":\"M2 test\",\"openHour\":0,\"closeHour\":24,\"registeredSeatCount\":2}"));
        when(m1.writeClassroom(any(),eq("ACTIVE"),eq(false))).thenAnswer(invocation->{assertFalse(TransactionSynchronizationManager.isActualTransactionActive());return new M1Client.ClassroomRemoteState("ACTIVE",time,null);});
        when(m1.writeClassroom(any(),eq("RELEASED"),anyBoolean())).thenAnswer(invocation->new M1Client.ClassroomRemoteState("RELEASED",null,time));
    }
    @AfterEach void cleanup() {
        reset(repository);
        jdbc.update("DELETE e FROM workflow_classroom_event e JOIN workflow_classroom_application a ON a.application_id=e.application_id WHERE a.purpose=?",marker);
        jdbc.update("DELETE FROM workflow_classroom_application WHERE purpose=?",marker);
        for(String id:legacyIds)jdbc.update("DELETE FROM workflow_repair_order WHERE work_order_id=?",id);
    }
    CreateClassroomInput input() {
        CreateClassroomInput input=new CreateClassroomInput();input.roomId="1";input.purpose=marker;
        input.startAt="2031-05-07T02:00:00Z";input.endAt="2031-05-07T08:00:00Z";return input;
    }
    ClassroomApplication create(){return service.create(input(),UUID.randomUUID().toString(),applicant,"Bearer applicant");}
    @Test void withdrawalPersistsOneEventAndRetainsInitialReviewWithoutWritingM1() {
        CreateClassroomInput input=input();input.attendeeCount=2;
        String key=UUID.randomUUID().toString();
        ClassroomApplication a=service.create(input,key,applicant,"Bearer applicant");
        assertEquals(2,a.attendeeCount);
        service.initialApproval(a.id,"checked",reviewer,"Bearer initial");
        time=a.deadlineAt.minusMillis(1);
        assertEquals("WITHDRAWN",service.withdraw(a.id,applicant).status);
        time=a.deadlineAt;
        assertEquals("WITHDRAWN",service.withdraw(a.id,applicant).status);
        ClassroomApplication result=service.detail(a.id,applicant);
        assertEquals("checked",result.initialComment);
        assertEquals(3,result.events.size());
        assertEquals("WITHDRAWN",result.events.get(2).eventType);
        assertEquals(applicant.accountId,result.events.get(2).actorAccountId);
        assertEquals(0,service.list(terminal,"pending",1,20).total);
        assertEquals("WITHDRAWN",service.create(input,key,applicant,"Bearer applicant").status);
        input.attendeeCount=1;
        assertEquals(409,assertThrows(WorkflowException.class,()->service.create(input,key,applicant,"Bearer applicant")).status);
        verify(m1,never()).writeClassroom(any(),anyString(),anyBoolean());
    }
    @Test void preUpgradeDigestWithoutAttendanceStillReplaysWithoutInventingHistory() throws Exception {
        String key=UUID.randomUUID().toString();
        CreateClassroomInput input=input();
        ClassroomApplication a=service.create(input,key,applicant,"Bearer applicant");
        byte[] legacy=json.writeValueAsBytes(Arrays.asList(input.roomId,input.startAt,input.endAt,input.purpose));
        String digest=String.format("%064x",new java.math.BigInteger(1,java.security.MessageDigest.getInstance("SHA-256").digest(legacy)));
        jdbc.update("UPDATE workflow_classroom_application SET attendee_count=NULL,request_hash=? WHERE application_id=?",digest,a.id);
        ClassroomApplication replay=service.create(input,key,applicant,"Bearer applicant");
        assertEquals(a.id,replay.id);assertNull(replay.attendeeCount);
        service.initialApproval(a.id,null,reviewer,"Bearer reviewer");liveActor.set(terminal);
        assertEquals("APPROVED",service.finalApproval(a.id,null,terminal,"Bearer final").status);
        assertNull(service.detail(a.id,applicant).attendeeCount);
    }
    @Test void pendingReviewsFilterBothStagesBeforeCountingAndPaging()throws Exception {
        ClassroomApplication first=create();
        time=time.plusMillis(1);
        ClassroomApplication second=create();
        time=time.plusMillis(1);
        ClassroomApplication next=create();
        service.initialApproval(next.id,null,reviewer,"Bearer reviewer");
        ClassroomApplication rejected=create();
        service.reject(rejected.id,null,reviewer,"Bearer reviewer");
        when(m1.classroomRoom(eq("2"),anyString())).thenReturn(json.readTree("{\"id\":\"2\",\"name\":\"Other\",\"openHour\":0,\"closeHour\":24,\"registeredSeatCount\":2}"));
        CreateClassroomInput other=input();other.roomId="2";
        service.create(other,UUID.randomUUID().toString(),applicant,"Bearer applicant");
        M1Client.UserIdentity owner=new M1Client.UserIdentity(reviewer.accountId,"ADMIN","Owner",reviewer.permissions,true);
        ClassroomApplication own=service.create(input(),UUID.randomUUID().toString(),owner,"Bearer owner");

        ClassroomPage page=service.list(reviewer,"pending",1,1);
        assertEquals(2,page.total);assertEquals(1,page.items.size());assertEquals(second.id,page.items.get(0).id);
        assertEquals(first.id,service.list(reviewer,"pending",2,1).items.get(0).id);
        assertTrue(service.list(reviewer,"pending",3,1).items.isEmpty());
        assertEquals(5,service.list(reviewer,"review",1,20).total);
        assertEquals(1,service.list(reviewer,"mine",1,20).total);
        ClassroomPage finals=service.list(terminal,"pending",1,20);
        assertEquals(1,finals.total);assertEquals(next.id,finals.items.get(0).id);

        Map<String,M1Client.RoomScope> both=new HashMap<>(reviewer.permissions);
        both.putAll(terminal.permissions);
        M1Client.UserIdentity dual=new M1Client.UserIdentity("401","ADMIN","Dual",both);
        ClassroomPage combined=service.list(dual,"pending",1,20);
        Set<String> ids=new HashSet<>();
        for(ClassroomApplication row:combined.items)ids.add(row.id);
        assertEquals(new HashSet<>(Arrays.asList(first.id,second.id,next.id,own.id)),ids);
        assertEquals(4,combined.total);
        assertEquals(2,service.list(new M1Client.UserIdentity(reviewer.accountId,"ADMIN","Dual",both),"pending",1,20).total);
        M1Client.UserIdentity unassigned=new M1Client.UserIdentity("402","ADMIN","No rooms",
                Collections.singletonMap("classroom.review",new M1Client.RoomScope(true,Collections.emptySet())));
        assertEquals(0,service.list(unassigned,"pending",1,20).total);

        liveActor.set(dual);
        service.initialApproval(own.id,null,dual,"Bearer dual");
        assertEquals(2,service.list(new M1Client.UserIdentity(owner.accountId,"ADMIN","Owner",both),"pending",1,20).total);
        liveActor.set(terminal);
        when(m1.writeClassroom(any(),eq("ACTIVE"),eq(false))).thenThrow(new M1Client.RemoteFailure("lost"));
        assertEquals("CONFIRMING",service.finalApproval(next.id,null,terminal,"Bearer terminal").status);
        ClassroomPage remaining=service.list(terminal,"pending",1,20);
        assertEquals(1,remaining.total);assertEquals(own.id,remaining.items.get(0).id);
        time=first.deadlineAt;
        assertEquals(1,service.list(reviewer,"pending",1,20).total);
        assertEquals("PENDING_INITIAL",repository.find(first.id,false).status);
        time=second.deadlineAt;
        assertEquals(0,service.list(reviewer,"pending",1,20).total);
        time=own.deadlineAt;
        assertEquals(0,service.list(terminal,"pending",1,20).total);
        assertEquals("PENDING_FINAL",repository.find(own.id,false).status);
    }
    @Test void realStorageKeepsIntentAcrossARecreatedServiceAndRecoversTheBeforeDeadlineFact() {
        ClassroomApplication a=create();service.initialApproval(a.id,null,reviewer,"Bearer reviewer");liveActor.set(terminal);
        when(m1.writeClassroom(any(),eq("ACTIVE"),eq(false))).thenThrow(new M1Client.RemoteFailure("lost response"));
        assertEquals("CONFIRMING",service.finalApproval(a.id,null,terminal,"Bearer final").status);
        assertEquals(409,assertThrows(WorkflowException.class,()->service.withdraw(a.id,applicant)).status);
        assertEquals("ACTIVE",jdbc.queryForObject("SELECT pending_target FROM workflow_classroom_application WHERE application_id=?",String.class,a.id));
        time=a.deadlineAt.plusMillis(1);Instant effective=a.deadlineAt.minusMillis(1);
        when(m1.readClassroom(any())).thenReturn(new M1Client.ClassroomRemoteState("ACTIVE",effective,null));
        ClassroomService restored=new ClassroomService(repository,m1,clock,json,manager);
        assertEquals("APPROVED",restored.sync(a.id,applicant).status);
        assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM workflow_classroom_event WHERE application_id=? AND event_key='FINAL'",Integer.class,a.id));
        assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM workflow_classroom_event WHERE application_id=? AND event_key='ACTIVATED'",Integer.class,a.id));
        verify(m1,times(1)).writeClassroom(any(),eq("ACTIVE"),eq(false));
    }
    @Test void concurrentSameCreationKeyHasOneRowAndOneCreationAudit()throws Exception {
        String key=UUID.randomUUID().toString();ExecutorService pool=Executors.newFixedThreadPool(2);CountDownLatch go=new CountDownLatch(1);
        try {
            Future<ClassroomApplication> left=pool.submit(()->{go.await();return service.create(input(),key,applicant,"Bearer applicant");});
            Future<ClassroomApplication> right=pool.submit(()->{go.await();return service.create(input(),key,applicant,"Bearer applicant");});
            go.countDown();String id=left.get(15,TimeUnit.SECONDS).id;assertEquals(id,right.get(15,TimeUnit.SECONDS).id);
            assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM workflow_classroom_application WHERE applicant_account_id=101 AND idempotency_key=?",Integer.class,key));
            assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM workflow_classroom_event WHERE application_id=? AND event_key='CREATE'",Integer.class,id));
        }finally{pool.shutdownNow();}
    }
    @Test void initialApprovalRechecksRevocationAfterARealDatabaseLockWait()throws Exception { revokedWhileWaiting(false,false); }
    @Test void initialRejectionRechecksRevocationAfterARealDatabaseLockWait()throws Exception { revokedWhileWaiting(false,true); }
    @Test void finalReviewRechecksRevocationBeforeItCanPersistAWriteIntent()throws Exception { revokedWhileWaiting(true,false); }
    void revokedWhileWaiting(boolean finalStage,boolean reject)throws Exception {
        ClassroomApplication a=create();if(finalStage)service.initialApproval(a.id,null,reviewer,"Bearer initial");
        M1Client.UserIdentity original=finalStage?terminal:reviewer;liveActor.set(original);
        ExecutorService pool=Executors.newSingleThreadExecutor();CountDownLatch waiting=new CountDownLatch(1);
        doAnswer(invocation->{waiting.countDown();return invocation.callRealMethod();}).when(repository).find(eq(a.id),eq(true));
        try(Connection held=source.getConnection()) {
            held.setAutoCommit(false);
            try(PreparedStatement lock=held.prepareStatement("SELECT application_id FROM workflow_classroom_application WHERE application_id=? FOR UPDATE")){
                lock.setString(1,a.id);try(ResultSet row=lock.executeQuery()){assertTrue(row.next());}
            }
            Future<ClassroomApplication> request=pool.submit(()->finalStage?service.finalApproval(a.id,null,original,"Bearer review"):
                    reject?service.reject(a.id,null,original,"Bearer review"):service.initialApproval(a.id,null,original,"Bearer review"));
            assertTrue(waiting.await(5,TimeUnit.SECONDS));assertFalse(request.isDone());
            liveActor.set(new M1Client.UserIdentity(original.accountId,"ADMIN","Revoked",Collections.emptyMap()));held.commit();
            ExecutionException failure=assertThrows(ExecutionException.class,()->request.get(15,TimeUnit.SECONDS));
            assertTrue(failure.getCause() instanceof WorkflowException);assertEquals(403,((WorkflowException)failure.getCause()).status);
            assertEquals(finalStage?"PENDING_FINAL":"PENDING_INITIAL",repository.find(a.id,false).status);
            assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM workflow_classroom_event WHERE application_id=? AND event_key=?",Integer.class,a.id,finalStage?"FINAL":"INITIAL"));
            verify(m1,never()).writeClassroom(any(),anyString(),anyBoolean());
        }finally{pool.shutdownNow();}
    }
    @Test void additiveMigrationIsRerunnableAndRetainsAllLegacyM3Fields()throws Exception {
        String id="M3-"+UUID.randomUUID();legacyIds.add(id);long at=System.currentTimeMillis();
        jdbc.update("INSERT INTO workflow_repair_order(work_order_id,room_id,title,description,created_by,created_by_name,idempotency_key,request_hash,status,sync_status,m1_state,maintenance_blocked,effective_resource_status,created_at,updated_at) VALUES(?,1,'Preserved M3','Existing complete record',901,'Legacy',?,?,'ACCEPTED','CONFIRMED','ACCEPTED',0,'ENABLED',?,?)",id,UUID.randomUUID().toString(),String.join("",Collections.nCopies(64,"a")),at,at);
        Map<String,Object> before=jdbc.queryForMap("SELECT * FROM workflow_repair_order WHERE work_order_id=?",id);
        try(Connection connection=source.getConnection()) {
            for(int index=0;index<2;index++){
                ScriptUtils.executeSqlScript(connection,new ClassPathResource("db/migrations/20261123-classroom-applications.sql"));
                ScriptUtils.executeSqlScript(connection,new ClassPathResource("db/migrations/20261226-classroom-withdrawal.sql"));
            }
        }
        assertEquals(before,jdbc.queryForMap("SELECT * FROM workflow_repair_order WHERE work_order_id=?",id));
        assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND constraint_type='FOREIGN KEY'",Integer.class));
    }
    @Test void databaseChecksRejectSelfReviewWithoutChangingTheApplication() {
        ClassroomApplication a=create();assertThrows(DataAccessException.class,()->jdbc.update("UPDATE workflow_classroom_application SET initial_reviewer_account_id=applicant_account_id WHERE application_id=?",a.id));
        assertNull(repository.find(a.id,false).initialReviewerAccountId);
    }
}
