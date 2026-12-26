package com.fudan.workflow.classroom;

import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.*;

@Repository
public class ClassroomRepository {
    private final JdbcTemplate jdbc;
    private final RowMapper<ClassroomApplication> mapper=(row,index)->map(row);
    public ClassroomRepository(JdbcTemplate jdbc,ClassroomSchemaInitializer schema) { this.jdbc=jdbc; }
    public ClassroomApplication find(String id,boolean lock) {
        try{return jdbc.queryForObject("SELECT * FROM workflow_classroom_application WHERE application_id=?"+(lock?" FOR UPDATE":""),mapper,id);}
        catch(EmptyResultDataAccessException missing){return null;}
    }
    public ClassroomApplication byRequest(String owner,String key) {
        List<ClassroomApplication> rows=jdbc.query("SELECT * FROM workflow_classroom_application WHERE applicant_account_id=? AND idempotency_key=?",mapper,owner,key);
        return rows.isEmpty()?null:rows.get(0);
    }
    public ClassroomApplication findNowait(String id) {
        try{return jdbc.queryForObject("SELECT * FROM workflow_classroom_application WHERE application_id=? FOR UPDATE NOWAIT",mapper,id);}
        catch(EmptyResultDataAccessException missing){return null;}
    }
    public void insert(ClassroomApplication a) {
        jdbc.update("INSERT INTO workflow_classroom_application(application_id,room_id,room_name,purpose,attendee_count,applicant_account_id,applicant_name,idempotency_key,request_hash,start_at,end_at,submitted_at,deadline_at,status,sync_status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                a.id,a.roomId,a.roomName,a.purpose,a.attendeeCount,a.applicantAccountId,a.applicantName,a.idempotencyKey,a.requestHash,
                millis(a.startAt),millis(a.endAt),millis(a.submittedAt),millis(a.deadlineAt),a.status,a.syncStatus,millis(a.createdAt),millis(a.updatedAt));
    }
    public void save(ClassroomApplication a) {
        jdbc.update("UPDATE workflow_classroom_application SET status=?,sync_status=?,pending_target=?,initial_reviewer_account_id=?,initial_reviewed_at=?,initial_comment=?,final_reviewer_account_id=?,final_reviewed_at=?,final_comment=?,effective_at=?,released_at=?,last_synced_at=?,last_sync_error=?,result_code=?,updated_at=? WHERE application_id=?",
                a.status,a.syncStatus,a.pendingTarget,a.initialReviewerAccountId,millis(a.initialReviewedAt),a.initialComment,
                a.finalReviewerAccountId,millis(a.finalReviewedAt),a.finalComment,millis(a.effectiveAt),millis(a.releasedAt),
                millis(a.lastSyncedAt),a.lastSyncError,a.resultCode,millis(a.updatedAt),a.id);
    }
    public void event(ClassroomApplication a,String key,String type,String actor,String actorName,String result,String comment,Instant at) {
        jdbc.update("INSERT INTO workflow_classroom_event(application_id,event_key,event_type,actor_account_id,actor_name,result_code,comment,occurred_at) VALUES(?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id",
                a.id,key,type,actor,actorName,result,comment==null?"":comment,at.toEpochMilli());
    }
    public List<ClassroomEvent> events(String id) {
        return jdbc.query("SELECT * FROM workflow_classroom_event WHERE application_id=? ORDER BY occurred_at,id",(row,index)->{
            ClassroomEvent event=new ClassroomEvent();event.id=row.getString("id");event.eventType=row.getString("event_type");
            event.actorAccountId=row.getString("actor_account_id");event.actorName=row.getString("actor_name");event.resultCode=row.getString("result_code");
            event.comment=row.getString("comment");event.occurredAt=Instant.ofEpochMilli(row.getLong("occurred_at"));return event;
        },id);
    }
    public String eventCode(String id,String key) {
        List<String> values=jdbc.queryForList("SELECT result_code FROM workflow_classroom_event WHERE application_id=? AND event_key=?",String.class,id,key);
        return values.isEmpty()?null:values.get(0);
    }
    public ClassroomPage list(String owner,List<String> rooms,int page,int size) {
        String where=" WHERE 1=1";List<Object> args=new ArrayList<>();
        if(owner!=null){where+=" AND applicant_account_id=?";args.add(owner);}
        if(rooms!=null){if(rooms.isEmpty())where+=" AND 1=0";else{where+=" AND room_id IN ("+String.join(",",Collections.nCopies(rooms.size(),"?"))+")";args.addAll(rooms);}}
        return page(where,args,page,size);
    }
    // 用同一个时刻和读快照计算待办总数与当前页，避免审批并发时两次查询看到不同的队列。
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public ClassroomPage pendingReviews(String actor,List<String> rooms,boolean finalReviewer,Instant now,int page,int size) {
        List<String> stages=new ArrayList<>();
        List<Object> args=new ArrayList<>();
        String where=" WHERE applicant_account_id<>? AND deadline_at>? AND sync_status='CONFIRMED'";
        args.add(actor);
        args.add(now.toEpochMilli());
        if(!rooms.isEmpty()) {
            stages.add("(status='PENDING_INITIAL' AND room_id IN ("+String.join(",",Collections.nCopies(rooms.size(),"?"))+"))");
            args.addAll(rooms);
        }
        if(finalReviewer) {
            stages.add("(status='PENDING_FINAL' AND initial_reviewer_account_id<>?)");
            args.add(actor);
        }
        if(stages.isEmpty())return new ClassroomPage(Collections.emptyList(),0,page,size);
        return page(where+" AND ("+String.join(" OR ",stages)+")",args,page,size);
    }
    private ClassroomPage page(String where,List<Object> args,int page,int size) {
        long count=jdbc.queryForObject("SELECT COUNT(*) FROM workflow_classroom_application"+where,Long.class,args.toArray());
        args.add(size);args.add(((long)page-1)*size);
        return new ClassroomPage(jdbc.query("SELECT * FROM workflow_classroom_application"+where+" ORDER BY created_at DESC,application_id DESC LIMIT ? OFFSET ?",mapper,args.toArray()),count,page,size);
    }
    public List<String> work(Instant now,int limit) {
        return jdbc.queryForList("SELECT application_id FROM workflow_classroom_application WHERE pending_target IS NOT NULL OR (status IN ('PENDING_INITIAL','PENDING_FINAL') AND deadline_at<=?) OR (status='APPROVED' AND end_at<=?) ORDER BY updated_at,id LIMIT ?",String.class,now.toEpochMilli(),now.toEpochMilli(),limit);
    }
    private static Long millis(Instant value){return value==null?null:value.toEpochMilli();}
    private static Instant instant(ResultSet row,String column)throws SQLException{Object value=row.getObject(column);return value==null?null:Instant.ofEpochMilli(((Number)value).longValue());}
    private ClassroomApplication map(ResultSet row)throws SQLException {
        ClassroomApplication a=new ClassroomApplication();a.id=row.getString("application_id");a.roomId=row.getString("room_id");a.roomName=row.getString("room_name");a.purpose=row.getString("purpose");
        a.attendeeCount=(Integer)row.getObject("attendee_count");
        a.applicantAccountId=row.getString("applicant_account_id");a.applicantName=row.getString("applicant_name");a.idempotencyKey=row.getString("idempotency_key");a.requestHash=row.getString("request_hash");
        a.status=row.getString("status");a.syncStatus=row.getString("sync_status");a.pendingTarget=row.getString("pending_target");a.lastSyncError=row.getString("last_sync_error");a.resultCode=row.getString("result_code");
        a.initialReviewerAccountId=row.getString("initial_reviewer_account_id");a.initialComment=row.getString("initial_comment");a.finalReviewerAccountId=row.getString("final_reviewer_account_id");a.finalComment=row.getString("final_comment");
        a.startAt=instant(row,"start_at");a.endAt=instant(row,"end_at");a.submittedAt=instant(row,"submitted_at");a.deadlineAt=instant(row,"deadline_at");a.createdAt=instant(row,"created_at");a.updatedAt=instant(row,"updated_at");
        a.initialReviewedAt=instant(row,"initial_reviewed_at");a.finalReviewedAt=instant(row,"final_reviewed_at");a.effectiveAt=instant(row,"effective_at");a.releasedAt=instant(row,"released_at");a.lastSyncedAt=instant(row,"last_synced_at");return a;
    }
}
