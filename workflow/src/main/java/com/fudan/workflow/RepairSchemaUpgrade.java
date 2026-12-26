package com.fudan.workflow;

import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import java.sql.*;
import java.util.*;

/** Additive M3 upgrade, under the existing workflow migration lock. */
final class RepairSchemaUpgrade {
    private RepairSchemaUpgrade() { }
    static void apply(Connection connection) throws SQLException {
        Map<String,String> expected=new LinkedHashMap<>();
        expected.put("work_order_id","varchar");expected.put("id","bigint");expected.put("created_by","bigint");
        expected.put("room_id","bigint");expected.put("status","varchar");expected.put("created_at","bigint");
        expected.put("flow_version","varchar");expected.put("assignment_version","bigint");
        for(String name:Arrays.asList("assignee_name","assigned_by_name","evaluation_comment"))expected.put(name,"varchar");
        for(String name:Arrays.asList("assignee_account_id","assigned_by_account_id","assigned_at","deadline_at","started_at","completed_at","accepted_at","escalated_at","escalation_recorded_at","evaluated_at"))expected.put(name,"bigint");
        expected.put("rating","tinyint");
        for(Map.Entry<String,String> field:expected.entrySet()){
            try(PreparedStatement query=connection.prepareStatement("SELECT DATA_TYPE FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name=?")){
                query.setString(1,field.getKey());try(ResultSet row=query.executeQuery()){
                    boolean exists=row.next();
                    if(exists&&!field.getValue().equalsIgnoreCase(row.getString(1)))throw new SQLException("Incompatible M3 column: "+field.getKey());
                    if(!exists&&Arrays.asList("work_order_id","id","created_by","room_id","status","created_at").contains(field.getKey()))throw new SQLException("Missing legacy M3 column: "+field.getKey());
                }
            }
        }
        String statusCheck=check(connection,"ck_workflow_repair_status");
        String old=normalized("status IN ('CREATED','IN_REPAIR','AWAITING_ACCEPTANCE','ACCEPTED')");
        String current=normalized("status IN ('CREATED','ASSIGNED','IN_REPAIR','AWAITING_ACCEPTANCE','ACCEPTED')");
        if(!old.equals(statusCheck)&&!current.equals(statusCheck))throw new SQLException("Incompatible M3 status constraint");
        expectedCheck(connection,"ck_workflow_repair_flow","flow_version IN ('LEGACY','DISPATCH_V1')");
        expectedCheck(connection,"ck_workflow_repair_rating","(rating IS NULL AND evaluated_at IS NULL AND evaluation_comment IS NULL) OR (rating IS NOT NULL AND rating BETWEEN 1 AND 5 AND evaluated_at IS NOT NULL AND evaluation_comment IS NOT NULL AND status='ACCEPTED')");
        validateEvents(connection);
        validateKeys(connection,"workflow_repair_order",Arrays.asList("work_order_id"),Arrays.asList("created_by","idempotency_key"));
        try(Statement statement=connection.createStatement();ResultSet rows=statement.executeQuery("SELECT column_name,is_nullable,character_maximum_length,collation_name,column_default FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order'")){
            while(rows.next()){
                String name=rows.getString(1);
                if(expected.containsKey(name)&&!Arrays.asList("work_order_id","id","created_by","room_id","status","created_at").contains(name)){
                    boolean required="flow_version".equals(name)||"assignment_version".equals(name);
                    if(!(required?"NO":"YES").equals(rows.getString(2)))throw new SQLException("Incompatible M3 nullability: "+name);
                    int width="flow_version".equals(name)?20:"evaluation_comment".equals(name)?500:name.endsWith("_name")?100:0;
                    if(width>0&&rows.getLong(3)!=width)throw new SQLException("Incompatible M3 width: "+name);
                    if("flow_version".equals(name)&&(!"ascii_bin".equals(rows.getString(4))||!"LEGACY".equals(rows.getString(5))))throw new SQLException("Incompatible M3 flow column");
                }
            }
        }
        ScriptUtils.executeSqlScript(connection,new ClassPathResource("db/migrations/20261123-repair-dispatch.sql"));
    }
    private static void expectedCheck(Connection c,String name,String clause)throws SQLException{
        String existing=check(c,name);if(existing!=null&&!existing.equals(normalized(clause)))throw new SQLException("Incompatible M3 constraint: "+name);
    }
    private static void validateEvents(Connection c)throws SQLException{
        try(Statement s=c.createStatement();ResultSet rows=s.executeQuery("SELECT column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_event'")){
            Map<String,String> fields=new HashMap<>();while(rows.next())fields.put(rows.getString(1),rows.getString(2)+":"+rows.getString(3));
            if(fields.isEmpty())return;
            if(fields.size()!=10)throw new SQLException("Incompatible M3 event columns");
            for(String name:Arrays.asList("id","occurred_at","recorded_at"))if(!"bigint:NO".equals(fields.get(name)))throw new SQLException("Incompatible M3 event column: "+name);
            if(!"bigint:YES".equals(fields.get("actor_account_id")))throw new SQLException("Incompatible M3 actor column");
            for(String name:Arrays.asList("work_order_id","event_key","event_type","actor_name","result_code","comment"))if(!"varchar:NO".equals(fields.get(name)))throw new SQLException("Incompatible M3 event column: "+name);
        }
        expectedCheck(c,"ck_workflow_repair_event_type","event_type IN ('CREATED','ASSIGNMENT','START_REQUESTED','COMPLETION','ACCEPTANCE_REQUESTED','M1_CONFIRMED','ESCALATION','EVALUATION')");
        if(check(c,"ck_workflow_repair_event_type")==null)throw new SQLException("Missing M3 event constraint");
        validateKeys(c,"workflow_repair_event",Arrays.asList("work_order_id","event_key"));
        try(Statement s=c.createStatement();ResultSet r=s.executeQuery("SELECT column_name,collation_name,character_maximum_length FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_event' AND column_name IN ('work_order_id','event_key','event_type','result_code')")){
            while(r.next()){int length="work_order_id".equals(r.getString(1))?64:"event_type".equals(r.getString(1))?32:80;if(!"ascii_bin".equals(r.getString(2))||length!=r.getInt(3))throw new SQLException("Incompatible M3 event key: "+r.getString(1));}
        }
    }
    @SafeVarargs private static void validateKeys(Connection c,String table,List<String>... keys)throws SQLException{
        try(PreparedStatement q=c.prepareStatement("SELECT column_name,extra FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name='id'")){
            q.setString(1,table);try(ResultSet r=q.executeQuery()){if(!r.next()||!r.getString(2).contains("auto_increment"))throw new SQLException("M3 requires auto increment id: "+table);}
        }
        Set<String> unique=new HashSet<>();boolean primary=false;
        try(PreparedStatement q=c.prepareStatement("SELECT index_name,GROUP_CONCAT(column_name ORDER BY seq_in_index),MAX(sub_part) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND non_unique=0 GROUP BY index_name")){
            q.setString(1,table);try(ResultSet r=q.executeQuery()){while(r.next()){if(r.getObject(3)!=null)throw new SQLException("Prefix M3 unique key");String cols=r.getString(2);unique.add(cols);if("PRIMARY".equals(r.getString(1))){primary=true;if(!"id".equals(cols))throw new SQLException("M3 primary key must be id");}}}
        }
        if(!primary||!unique.contains("id"))throw new SQLException("Missing M3 primary key");for(List<String> key:keys)if(!unique.contains(String.join(",",key)))throw new SQLException("Missing M3 unique key: "+table);
        try(PreparedStatement q=c.prepareStatement("SELECT COUNT(*) FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND table_name=? AND constraint_type='FOREIGN KEY'")){q.setString(1,table);try(ResultSet r=q.executeQuery()){r.next();if(r.getInt(1)>0)throw new SQLException("Physical M3 foreign keys are not permitted");}}
    }
    private static String check(Connection c,String name)throws SQLException{
        try(PreparedStatement q=c.prepareStatement("SELECT cc.CHECK_CLAUSE,tc.ENFORCED FROM information_schema.check_constraints cc JOIN information_schema.table_constraints tc ON tc.constraint_schema=cc.constraint_schema AND tc.constraint_name=cc.constraint_name WHERE cc.constraint_schema=DATABASE() AND cc.constraint_name=? AND tc.table_name=?")){
            q.setString(1,name);q.setString(2,name.contains("event_type")?"workflow_repair_event":"workflow_repair_order");try(ResultSet r=q.executeQuery()){if(!r.next())return null;if(!"YES".equals(r.getString(2)))throw new SQLException("Unenforced M3 constraint: "+name);return normalized(r.getString(1));}
        }
    }
    private static String normalized(String value){return value.toLowerCase(Locale.ROOT).replace("_utf8mb4","").replace("_ascii","").replace("\\'","'").replace("`","").replaceAll("[\\s()]","");}
}
