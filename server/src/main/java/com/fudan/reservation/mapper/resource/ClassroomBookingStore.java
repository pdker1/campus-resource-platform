package com.fudan.reservation.mapper.resource;

import com.fudan.reservation.vo.resource.ClassroomSourceView;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import java.sql.*;
import java.time.Instant;
import java.util.*;

@Repository
public class ClassroomBookingStore {
    private final JdbcTemplate jdbc;
    public ClassroomBookingStore(JdbcTemplate jdbc) {this.jdbc=jdbc;}
    public long lockCatalog() {return jdbc.queryForObject("SELECT id FROM management_role WHERE code='SYSTEM_ADMIN' FOR UPDATE",Long.class);}
    public ClassroomSourceView source(String application,boolean lock) {
        List<ClassroomSourceView> rows=jdbc.query("SELECT * FROM classroom_booking_source WHERE application_id=?"+(lock?" FOR UPDATE":""),(r,n)->source(r),application);
        return rows.isEmpty()?null:rows.get(0);
    }
    public boolean eligible(long account) {return jdbc.queryForObject("SELECT COUNT(*) FROM classroom_applicant WHERE account_id=? AND eligible=1",Long.class,account)>0;}
    public long personalConflicts(long room,Instant start,Instant end) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM reservation WHERE study_room_id=? AND status IN ('RESERVED','SIGNED') AND start_at<? AND end_at>?",Long.class,room,Timestamp.from(end),Timestamp.from(start));
    }
    public boolean blocked(long room,Instant start,Instant end) {return !intervals(Collections.singletonList(room),start,end).isEmpty();}
    public List<Block> intervals(List<Long> rooms,Instant start,Instant end) {
        if(rooms.isEmpty())return Collections.emptyList();List<Object> args=new ArrayList<>(rooms);args.add(Timestamp.from(end));args.add(Timestamp.from(start));
        return jdbc.query("SELECT study_room_id,start_at,end_at FROM classroom_booking_source WHERE state='ACTIVE' AND study_room_id IN ("+String.join(",",Collections.nCopies(rooms.size(),"?"))+") AND start_at<? AND end_at>?",(r,n)->new Block(r.getLong(1),r.getTimestamp(2).toInstant(),r.getTimestamp(3).toInstant()),args.toArray());
    }
    public static boolean overlaps(List<Block> blocks,long room,Instant start,Instant end) {
        for(Block b:blocks)if(b.room==room && b.start.isBefore(end) && b.end.isAfter(start))return true;return false;
    }
    public void insertActive(ClassroomSourceView source) {
        jdbc.update("INSERT INTO classroom_booking_source(study_room_id,application_id,source_module,state,applicant_account_id,initial_reviewer_account_id,final_reviewer_account_id,start_at,end_at,submitted_at,deadline_at,effective_at,request_hash) VALUES(?,?,'M2','ACTIVE',?,?,?,?,?,?,?,?,?)",
                source.roomId,source.applicationId,source.applicantAccountId,source.initialReviewerAccountId,source.finalReviewerAccountId,Timestamp.from(source.startAt),Timestamp.from(source.endAt),Timestamp.from(source.submittedAt),Timestamp.from(source.deadlineAt),Timestamp.from(source.effectiveAt),source.requestHash);
    }
    public void release(long room,String application,Instant at,boolean exists) {
        if(exists)jdbc.update("UPDATE classroom_booking_source SET state='RELEASED',released_at=COALESCE(released_at,?) WHERE application_id=? AND study_room_id=?",Timestamp.from(at),application,room);
        else jdbc.update("INSERT INTO classroom_booking_source(study_room_id,application_id,source_module,state,released_at) VALUES(?,?,'M2','RELEASED',?)",room,application,Timestamp.from(at));
    }
    public void effective(String application,Instant at) {jdbc.update("UPDATE classroom_booking_source SET effective_at=? WHERE application_id=?",Timestamp.from(at),application);}
    private ClassroomSourceView source(ResultSet r) throws SQLException {
        ClassroomSourceView v=new ClassroomSourceView();v.applicationId=r.getString("application_id");v.roomId=r.getString("study_room_id");v.sourceModule=r.getString("source_module");v.state=r.getString("state");v.applicantAccountId=r.getString("applicant_account_id");v.initialReviewerAccountId=r.getString("initial_reviewer_account_id");v.finalReviewerAccountId=r.getString("final_reviewer_account_id");v.startAt=at(r,"start_at");v.endAt=at(r,"end_at");v.submittedAt=at(r,"submitted_at");v.deadlineAt=at(r,"deadline_at");v.effectiveAt=at(r,"effective_at");v.releasedAt=at(r,"released_at");v.requestHash=r.getString("request_hash");return v;
    }
    private Instant at(ResultSet r,String column) throws SQLException {Timestamp t=r.getTimestamp(column);return t==null?null:t.toInstant();}
    public static class Block {
        public final long room;public final Instant start,end;
        public Block(long room,Instant start,Instant end){this.room=room;this.start=start;this.end=end;}
    }
}
