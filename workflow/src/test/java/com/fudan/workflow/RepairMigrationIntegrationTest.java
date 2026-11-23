package com.fudan.workflow;

import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.util.StreamUtils;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named="RUN_WORKFLOW_REPAIR_INTEGRATION",matches="true")
class RepairMigrationIntegrationTest {
    Connection c;
    Map<String,Object> original;
    @BeforeEach void prepare()throws Exception{
        if(!"127.0.0.1".equals(System.getenv("WORKFLOW_DB_HOST"))||!"13306".equals(System.getenv("WORKFLOW_DB_PORT"))||!"fudan_workflow_repair_it".equals(System.getenv("WORKFLOW_DB_NAME")))throw new IllegalStateException("Migration tests require the owned M3 test environment");
        String expected=System.getProperty("integration.mysql.datadir");if(expected==null)throw new IllegalStateException("Missing verified MySQL directory");
        c=DriverManager.getConnection("jdbc:mysql://127.0.0.1:13306/fudan_workflow_repair_migration_it?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8",System.getenv("WORKFLOW_DB_USERNAME"),System.getenv("WORKFLOW_DB_PASSWORD"));
        try(Statement s=c.createStatement();ResultSet r=s.executeQuery("SELECT @@datadir,DATABASE()")){r.next();if(!Paths.get(expected).toAbsolutePath().normalize().equals(Paths.get(r.getString(1)).toAbsolutePath().normalize())||!"fudan_workflow_repair_migration_it".equals(r.getString(2)))throw new IllegalStateException("Refused a different migration target");}
        sql("DROP TABLE IF EXISTS workflow_repair_event");sql("DROP TABLE IF EXISTS workflow_repair_order");
        ScriptUtils.executeSqlScript(c,new ClassPathResource("legacy-repair.sql"));
        sql("INSERT INTO workflow_repair_order(work_order_id,room_id,title,description,created_by,created_by_name,idempotency_key,request_hash,status,sync_status,pending_target,last_sync_error,m1_state,maintenance_blocked,effective_resource_status,last_synced_at,created_at,updated_at) VALUES('M3-00000000-0000-0000-0000-000000000001',1,'legacy','preserve all original columns',1,'Reporter','00000000-0000-0000-0000-000000000002',REPEAT('a',64),'ACCEPTED','CONFIRMED',NULL,NULL,'ACCEPTED',0,'ENABLED',100,10,100)");
        original=snapshot();
    }
    @AfterEach void close()throws Exception{if(c!=null)c.close();}
    void sql(String statement)throws SQLException{try(Statement s=c.createStatement()){s.execute(statement);}}
    Map<String,Object> snapshot()throws SQLException{
        String fields="id,work_order_id,room_id,title,description,created_by,created_by_name,idempotency_key,request_hash,status,sync_status,pending_target,last_sync_error,m1_state,maintenance_blocked,effective_resource_status,last_synced_at,created_at,updated_at";
        try(Statement s=c.createStatement();ResultSet r=s.executeQuery("SELECT "+fields+" FROM workflow_repair_order")){assertTrue(r.next());Map<String,Object> row=new LinkedHashMap<>();for(int i=1;i<=r.getMetaData().getColumnCount();i++)row.put(r.getMetaData().getColumnName(i),r.getObject(i));return row;}
    }
    boolean has(String name)throws SQLException{try(PreparedStatement q=c.prepareStatement("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name=?")){q.setString(1,name);try(ResultSet r=q.executeQuery()){r.next();return r.getInt(1)>0;}}}
    void eventTable()throws Exception{
        String schema=StreamUtils.copyToString(new ClassPathResource("schema.sql").getInputStream(),StandardCharsets.UTF_8);int start=schema.indexOf("CREATE TABLE IF NOT EXISTS workflow_repair_event (");sql(schema.substring(start,schema.indexOf(';',start)+1));
    }
    @Test void upgradesTheRealOldStructureTwiceWithoutRewritingOriginalColumns()throws Exception{
        RepairSchemaUpgrade.apply(c);RepairSchemaUpgrade.apply(c);assertEquals(original,snapshot());
        try(Statement s=c.createStatement();ResultSet r=s.executeQuery("SELECT flow_version,deadline_at,assignee_account_id,escalated_at FROM workflow_repair_order")){r.next();assertEquals("LEGACY",r.getString(1));assertNull(r.getObject(2));assertNull(r.getObject(3));assertNull(r.getObject(4));}
    }
    @Test void aPartiallyAppliedAdditiveUpgradeResumesAndKeepsTheOldFacts()throws Exception{
        sql("ALTER TABLE workflow_repair_order ADD COLUMN flow_version VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'LEGACY', ADD COLUMN assignee_account_id BIGINT NULL");
        RepairSchemaUpgrade.apply(c);RepairSchemaUpgrade.apply(c);assertTrue(has("deadline_at"));assertEquals(original,snapshot());
    }
    @Test void aRealOldAcceptedOrderAllowsOnlyItsReporterOneReplayedEvaluation()throws Exception{
        RepairSchemaUpgrade.apply(c);
        DriverManagerDataSource data=new DriverManagerDataSource(c.getMetaData().getURL(),System.getenv("WORKFLOW_DB_USERNAME"),System.getenv("WORKFLOW_DB_PASSWORD"));
        JdbcTemplate jdbc=new JdbcTemplate(data);RepairRepository repository=new RepairRepository(jdbc,null);M1Client client=mock(M1Client.class);
        M1Client.UserIdentity reporter=new M1Client.UserIdentity("1","STUDENT","Reporter");when(client.identity("Bearer reporter")).thenReturn(reporter);
        RepairService service=new RepairService(repository,client,new ObjectMapper(),new DataSourceTransactionManager(data),Clock.fixed(Instant.parse("2032-03-04T00:00:00Z"),ZoneOffset.UTC));
        String id="M3-00000000-0000-0000-0000-000000000001";RepairEvaluationInput input=new RepairEvaluationInput();input.rating=5;input.comment="historical evaluation";
        assertTrue(service.detail(id,reporter).allowedActions.contains("evaluation"));service.evaluation(id,input,reporter,"Bearer reporter");service.evaluation(id,input,reporter,"Bearer reporter");
        assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM workflow_repair_event WHERE work_order_id=? AND event_type='EVALUATION'",Integer.class,id));
        assertEquals(5,repository.find(id,false).rating);assertNull(repository.find(id,false).assigneeAccountId);assertNull(repository.find(id,false).deadlineAt);assertNull(repository.find(id,false).escalatedAt);
        Map<String,Object> after=snapshot();Map<String,Object> preserved=new LinkedHashMap<>(original);preserved.remove("updated_at");after.remove("updated_at");assertEquals(preserved,after);
        input.rating=1;assertEquals(409,assertThrows(WorkflowException.class,()->service.evaluation(id,input,reporter,"Bearer reporter")).status);
        assertEquals(403,assertThrows(WorkflowException.class,()->service.evaluation(id,input,new M1Client.UserIdentity("2","STUDENT","Other"),"Bearer other")).status);
        verify(client,never()).read(anyString(),anyString());verify(client,never()).write(anyString(),anyString(),anyString());
    }
    @Test void aSameNamedWrongColumnFailsBeforeFurtherUpgradeWrites()throws Exception{
        sql("ALTER TABLE workflow_repair_order ADD COLUMN flow_version INT NULL");assertThrows(SQLException.class,()->RepairSchemaUpgrade.apply(c));assertFalse(has("deadline_at"));assertEquals(original,snapshot());
    }
    @Test void anEventTableWithoutItsBusinessUniqueKeyIsRejectedBeforeAddingColumns()throws Exception{
        eventTable();sql("ALTER TABLE workflow_repair_event DROP INDEX uk_workflow_repair_event");assertThrows(SQLException.class,()->RepairSchemaUpgrade.apply(c));assertFalse(has("flow_version"));assertEquals(original,snapshot());
    }
    @Test void anEventTableWithoutAutoIncrementIsRejectedBeforeAddingColumns()throws Exception{
        eventTable();sql("ALTER TABLE workflow_repair_event MODIFY id BIGINT NOT NULL");assertThrows(SQLException.class,()->RepairSchemaUpgrade.apply(c));assertFalse(has("flow_version"));
    }
    @Test void anAutoIncrementUniqueIdStillNeedsTheRequiredPrimaryKey()throws Exception{
        eventTable();sql("ALTER TABLE workflow_repair_event ADD UNIQUE KEY uk_only_id (id), DROP PRIMARY KEY");assertThrows(SQLException.class,()->RepairSchemaUpgrade.apply(c));assertFalse(has("flow_version"));
    }
    @Test void weakOrNonbinaryEventContractsAreNotAcceptedByNameAlone()throws Exception{
        eventTable();sql("ALTER TABLE workflow_repair_event MODIFY event_key VARCHAR(80) NOT NULL");assertThrows(SQLException.class,()->RepairSchemaUpgrade.apply(c));assertFalse(has("flow_version"));
    }
}
