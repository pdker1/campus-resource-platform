package com.fudan.workflow;

import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;

@Repository
public class RepairRepository {
    private final JdbcTemplate jdbc;
    private final RowMapper<RepairOrder> mapper = (row, index) -> map(row);

    public RepairRepository(JdbcTemplate jdbc, WorkflowSchemaInitializer schema) { this.jdbc = jdbc; }

    public RepairOrder find(String id, boolean lock) {
        try {
            return jdbc.queryForObject("SELECT * FROM workflow_repair_order WHERE work_order_id=?" + (lock ? " FOR UPDATE" : ""), mapper, id);
        } catch (EmptyResultDataAccessException missing) { return null; }
    }

    public RepairOrder byRequest(String account, String key) {
        List<RepairOrder> rows = jdbc.query("SELECT * FROM workflow_repair_order WHERE created_by=? AND idempotency_key=?", mapper, account, key);
        return rows.isEmpty() ? null : rows.get(0);
    }

    public RepairOrder findNowait(String id) {
        try {return jdbc.queryForObject("SELECT * FROM workflow_repair_order WHERE work_order_id=? FOR UPDATE NOWAIT",mapper,id);}
        catch(EmptyResultDataAccessException missing){return null;}
    }

    public RepairPage list(String owner,List<String> roomIds,int pageNo,int pageSize) {
        String filter=" WHERE 1=1";java.util.List<Object> args=new java.util.ArrayList<>();
        if(owner!=null) {filter+=" AND created_by=?";args.add(owner);}
        if(roomIds!=null) {
            if(roomIds.isEmpty())filter+=" AND 1=0";
            else {filter+=" AND room_id IN ("+String.join(",",java.util.Collections.nCopies(roomIds.size(),"?"))+")";args.addAll(roomIds);}
        }
        long total=jdbc.queryForObject("SELECT COUNT(*) FROM workflow_repair_order"+filter,Long.class,args.toArray());
        args.add(pageSize);args.add(((long)pageNo-1)*pageSize);
        List<RepairOrder> items=jdbc.query("SELECT * FROM workflow_repair_order"+filter+" ORDER BY created_at DESC,work_order_id DESC LIMIT ? OFFSET ?",mapper,args.toArray());
        return new RepairPage(items,total,pageNo,pageSize);
    }

    public void insert(RepairOrder order) {
        jdbc.update("INSERT INTO workflow_repair_order(work_order_id,room_id,title,description,created_by,created_by_name,idempotency_key,request_hash,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                order.id, order.roomId, order.title, order.description, order.createdBy, order.createdByName,
                order.idempotencyKey, order.requestHash, order.status, order.createdAt.toEpochMilli(), order.updatedAt.toEpochMilli());
        saveProgress(order);
    }

    public RepairPage assigned(String account,List<String> roomIds,int pageNo,int pageSize) {
        return filtered("assignee_account_id=?",account,roomIds,pageNo,pageSize);
    }
    public RepairPage escalated(int pageNo,int pageSize) {
        return filtered("escalated_at IS NOT NULL AND completed_at IS NULL AND status NOT IN ('AWAITING_ACCEPTANCE','ACCEPTED')",null,null,pageNo,pageSize);
    }
    private RepairPage filtered(String condition,String account,List<String> roomIds,int pageNo,int pageSize){
        String filter=" WHERE "+condition;java.util.List<Object> args=new java.util.ArrayList<>();if(account!=null)args.add(account);
        if(roomIds!=null){if(roomIds.isEmpty())filter+=" AND 1=0";else{filter+=" AND room_id IN ("+String.join(",",java.util.Collections.nCopies(roomIds.size(),"?"))+")";args.addAll(roomIds);}}
        long total=jdbc.queryForObject("SELECT COUNT(*) FROM workflow_repair_order"+filter,Long.class,args.toArray());
        args.add(pageSize);args.add(((long)pageNo-1)*pageSize);
        return new RepairPage(jdbc.query("SELECT * FROM workflow_repair_order"+filter+" ORDER BY created_at DESC,work_order_id DESC LIMIT ? OFFSET ?",mapper,args.toArray()),total,pageNo,pageSize);
    }
    public void saveProgress(RepairOrder a){
        jdbc.update("UPDATE workflow_repair_order SET status=?,flow_version=?,assignee_account_id=?,assignee_name=?,assigned_by_account_id=?,assigned_by_name=?,assigned_at=?,assignment_version=?,deadline_at=?,started_at=?,completed_at=?,accepted_at=?,escalated_at=?,escalation_recorded_at=?,rating=?,evaluation_comment=?,evaluated_at=?,updated_at=? WHERE work_order_id=?",
                a.status,a.flowVersion,a.assigneeAccountId,a.assigneeName,a.assignedByAccountId,a.assignedByName,epoch(a.assignedAt),a.assignmentVersion,epoch(a.deadlineAt),epoch(a.startedAt),epoch(a.completedAt),epoch(a.acceptedAt),epoch(a.escalatedAt),epoch(a.escalationRecordedAt),a.rating,a.evaluationComment,epoch(a.evaluatedAt),epoch(a.updatedAt),a.id);
    }
    public void assignedStatus(String id){jdbc.update("UPDATE workflow_repair_order SET status='ASSIGNED' WHERE work_order_id=?",id);}
    public void event(RepairOrder a,String key,String type,M1Client.UserIdentity actor,String result,String comment,Instant occurred,Instant recorded){
        jdbc.update("INSERT INTO workflow_repair_event(work_order_id,event_key,event_type,actor_account_id,actor_name,result_code,comment,occurred_at,recorded_at) VALUES(?,?,?,?,?,?,?,?,?)",a.id,key,type,actor==null?null:actor.accountId,actor==null?"SYSTEM":actor.name,result,comment==null?"":comment,epoch(occurred),epoch(recorded));
    }
    public java.util.List<RepairEvent> events(String id){return jdbc.query("SELECT * FROM workflow_repair_event WHERE work_order_id=? ORDER BY id",(row,index)->{
        RepairEvent e=new RepairEvent();e.id=row.getString("id");e.eventType=row.getString("event_type");e.actorAccountId=row.getString("actor_account_id");e.actorName=row.getString("actor_name");e.resultCode=row.getString("result_code");e.comment=row.getString("comment");e.occurredAt=time(row,"occurred_at");e.recordedAt=time(row,"recorded_at");return e;
    },id);}
    public java.util.List<String> pendingWork(long now){return jdbc.queryForList("SELECT work_order_id FROM workflow_repair_order WHERE (pending_target IS NOT NULL AND sync_status='PENDING') OR (flow_version='DISPATCH_V1' AND deadline_at<=? AND escalated_at IS NULL AND completed_at IS NULL AND status NOT IN ('AWAITING_ACCEPTANCE','ACCEPTED')) ORDER BY updated_at,work_order_id LIMIT 100",String.class,now);}
    private static Long epoch(Instant value){return value==null?null:value.toEpochMilli();}
    private static Instant time(ResultSet row,String name)throws SQLException{long value=row.getLong(name);return row.wasNull()?null:Instant.ofEpochMilli(value);}

    public void pending(String id, String target, long now) {
        jdbc.update("UPDATE workflow_repair_order SET pending_target=?,sync_status='PENDING',last_sync_error=NULL,updated_at=? WHERE work_order_id=?", target, now, id);
    }

    public void completion(String id, long now) {
        jdbc.update("UPDATE workflow_repair_order SET status='AWAITING_ACCEPTANCE',updated_at=? WHERE work_order_id=?", now, id);
    }

    public void confirm(String id, M1Client.RemoteState state, long now) {
        jdbc.update("UPDATE workflow_repair_order SET status=?,pending_target=NULL,sync_status='CONFIRMED',last_sync_error=NULL,m1_state=?,maintenance_blocked=?,effective_resource_status=?,last_synced_at=?,updated_at=? WHERE work_order_id=?",
                state.state, state.state, state.maintenanceBlocked, state.effectiveResourceStatus, now, now, id);
    }

    public void failed(String id, String target, String error, long now) {
        jdbc.update("UPDATE workflow_repair_order SET last_sync_error=?,updated_at=? WHERE work_order_id=? AND pending_target=? AND sync_status='PENDING'", error, now, id, target);
    }

    public void rejected(String id, String target, String error, long now) {
        jdbc.update("UPDATE workflow_repair_order SET sync_status='REJECTED',last_sync_error=?,updated_at=? WHERE work_order_id=? AND pending_target=?", error, now, id, target);
    }

    private RepairOrder map(ResultSet row) throws SQLException {
        RepairOrder order = new RepairOrder();
        order.id = row.getString("work_order_id");
        order.roomId = row.getString("room_id");
        order.title = row.getString("title");
        order.description = row.getString("description");
        order.createdBy = row.getString("created_by");
        order.createdByName = row.getString("created_by_name");
        order.idempotencyKey = row.getString("idempotency_key");
        order.requestHash = row.getString("request_hash");
        order.status = row.getString("status");
        order.syncStatus = row.getString("sync_status");
        order.pendingTarget = row.getString("pending_target");
        order.lastSyncError = row.getString("last_sync_error");
        order.m1State = row.getString("m1_state");
        order.maintenanceBlocked = row.getObject("maintenance_blocked") == null ? null : row.getBoolean("maintenance_blocked");
        order.effectiveResourceStatus = row.getString("effective_resource_status");
        Long synced = (Long) row.getObject("last_synced_at");
        order.lastSyncedAt = synced == null ? null : Instant.ofEpochMilli(synced);
        order.createdAt = Instant.ofEpochMilli(row.getLong("created_at"));
        order.updatedAt = Instant.ofEpochMilli(row.getLong("updated_at"));
        order.flowVersion=row.getString("flow_version");order.assigneeAccountId=row.getString("assignee_account_id");order.assigneeName=row.getString("assignee_name");
        order.assignedByAccountId=row.getString("assigned_by_account_id");order.assignedByName=row.getString("assigned_by_name");order.assignedAt=time(row,"assigned_at");order.assignmentVersion=row.getLong("assignment_version");
        order.deadlineAt=time(row,"deadline_at");order.startedAt=time(row,"started_at");order.completedAt=time(row,"completed_at");order.acceptedAt=time(row,"accepted_at");order.escalatedAt=time(row,"escalated_at");order.escalationRecordedAt=time(row,"escalation_recorded_at");
        int rating=row.getInt("rating");order.rating=row.wasNull()?null:rating;order.evaluationComment=row.getString("evaluation_comment");order.evaluatedAt=time(row,"evaluated_at");
        return order;
    }
}
