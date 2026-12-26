package com.fudan.workflow.classroom;

import org.springframework.beans.factory.InitializingBean;
import org.springframework.context.annotation.DependsOn;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import javax.sql.DataSource;
import java.util.*;

@Component
@DependsOn("workflowSchemaInitializer")
public class ClassroomSchemaInitializer implements InitializingBean {
    private final JdbcTemplate jdbc;
    public ClassroomSchemaInitializer(DataSource source) { jdbc=new JdbcTemplate(source); }
    @Override public void afterPropertiesSet() {
        for(String table:new String[]{"workflow_classroom_application","workflow_classroom_event"}) {
            Integer primary=jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name='id' AND data_type='bigint' AND column_key='PRI' AND extra LIKE '%auto_increment%'",Integer.class,table);
            Integer foreign=jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name=? AND constraint_type='FOREIGN KEY'",Integer.class,table);
            if(primary==null || primary!=1 || foreign==null || foreign!=0)throw new IllegalStateException("M2 schema differs from the versioned migration; existing data was not rewritten");
        }
        columns("workflow_classroom_application","id:bigint:NO application_id:varchar(64):NO room_id:bigint:NO room_name:varchar(100):NO purpose:varchar(2000):NO applicant_account_id:bigint:NO applicant_name:varchar(100):NO idempotency_key:varchar(36):NO request_hash:char(64):NO start_at:bigint:NO end_at:bigint:NO submitted_at:bigint:NO deadline_at:bigint:NO status:varchar(24):NO sync_status:varchar(12):NO pending_target:varchar(8):YES initial_reviewer_account_id:bigint:YES initial_reviewed_at:bigint:YES initial_comment:varchar(500):YES final_reviewer_account_id:bigint:YES final_reviewed_at:bigint:YES final_comment:varchar(500):YES effective_at:bigint:YES released_at:bigint:YES last_synced_at:bigint:YES last_sync_error:varchar(240):YES result_code:varchar(48):YES created_at:bigint:NO updated_at:bigint:NO attendee_count:int:YES");
        columns("workflow_classroom_event","id:bigint:NO application_id:varchar(64):NO event_key:varchar(32):NO event_type:varchar(32):NO actor_account_id:bigint:YES actor_name:varchar(100):NO result_code:varchar(48):NO comment:varchar(500):NO occurred_at:bigint:NO");
        unique("workflow_classroom_application","uk_classroom_application","application_id");
        unique("workflow_classroom_application","uk_classroom_application_request","applicant_account_id,idempotency_key");
        unique("workflow_classroom_event","uk_classroom_event","application_id,event_key");
        Integer applicationChecks=jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='workflow_classroom_application' AND constraint_type='CHECK' AND enforced='YES' AND constraint_name IN ('ck_classroom_attendees','ck_classroom_application_status','ck_classroom_application_sync','ck_classroom_application_initial','ck_classroom_application_final','ck_classroom_application_interval','ck_classroom_application_times')",Integer.class);
        Integer eventChecks=jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name='workflow_classroom_event' AND constraint_type='CHECK' AND enforced='YES' AND constraint_name='ck_classroom_event_type'",Integer.class);
        Integer withdrawalChecks=jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.check_constraints WHERE constraint_schema=DATABASE() AND constraint_name IN ('ck_classroom_application_status','ck_classroom_event_type') AND check_clause LIKE '%WITHDRAWN%'",Integer.class);
        if(withdrawalChecks==null || withdrawalChecks!=2)throw new IllegalStateException("Missing M2 withdrawal migration");
        if(applicationChecks==null || applicationChecks!=7 || eventChecks==null || eventChecks!=1)throw new IllegalStateException("Existing M2 tables are missing the migration's enforced checks");
        for(String table:new String[]{"workflow_classroom_application","workflow_classroom_event"}) {
            Integer binary=jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name IN ('application_id','idempotency_key','request_hash','status','sync_status','pending_target','result_code','event_key','event_type') AND collation_name<>'ascii_bin'",Integer.class,table);
            if(binary==null || binary!=0)throw new IllegalStateException("M2 business keys must use the migration's binary comparison");
        }
    }
    private void columns(String table,String specification) {
        List<String> actual=jdbc.queryForList("SELECT CONCAT(column_name,':',column_type,':',is_nullable) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? ORDER BY ordinal_position",String.class,table);
        if(!actual.equals(Arrays.asList(specification.split(" "))))throw new IllegalStateException("Existing "+table+" columns differ from the versioned M2 migration");
    }
    private void unique(String table,String name,String columns) {
        List<String> values=jdbc.queryForList("SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',') FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=? AND non_unique=0 GROUP BY index_name",String.class,table,name);
        if(values.size()!=1 || !columns.equals(values.get(0)))throw new IllegalStateException("Existing "+table+" is missing the M2 uniqueness guard");
    }
}
