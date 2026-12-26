package com.fudan.reservation.service.resource;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.common.PageQuery;
import com.fudan.reservation.dto.resource.*;
import com.fudan.reservation.entity.account.LoginAccount;
import com.fudan.reservation.entity.resource.StudyRoom;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.account.AccountMapper;
import com.fudan.reservation.mapper.resource.*;
import com.fudan.reservation.security.*;
import com.fudan.reservation.util.*;
import com.fudan.reservation.vo.account.IdentityView;
import com.fudan.reservation.vo.resource.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;

@Service
public class ClassroomBookingService {
    private final ClassroomBookingStore store;private final RoomMapper rooms;private final JdbcTemplate jdbc;private final AccountMapper accounts;
    private final AccountSessionManager sessions;private final ManagementAccess access;private final AccessGrantResolver grants;private final Clock clock;private final ObjectMapper json;
    public ClassroomBookingService(ClassroomBookingStore store,RoomMapper rooms,JdbcTemplate jdbc,AccountMapper accounts,AccountSessionManager sessions,ManagementAccess access,AccessGrantResolver grants,Clock clock,ObjectMapper json) {
        this.store=store;this.rooms=rooms;this.jdbc=jdbc;this.accounts=accounts;this.sessions=sessions;this.access=access;this.grants=grants;this.clock=clock;this.json=json;
    }
    public Map<String,Object> calendar() {requireApplicant();return map("serverTime",clock.instant(),"availableDates",ClassroomBookingTime.dates(clock.instant()));}
    private long requireApplicant() {
        long account=sessions.currentAccount().getId();if(!store.eligible(account))throw new BusinessException(ErrorCode.CLASSROOM_ELIGIBILITY);return account;
    }
    public List<RoomView> candidates() {requireApplicant();return rooms.classroomCandidates();}
    public RoomView candidate(String rawRoom) {
        requireApplicant();RoomView room=rooms.classroomCandidate(id(rawRoom));
        if(room==null || !room.getClassroomBookingEnabled() || !"ENABLED".equals(room.getResourceStatus()) || room.getMaintenanceBlocked())throw new BusinessException(ErrorCode.NOT_FOUND);return room;
    }
    public Map<String,Object> availability(String rawRoom,String usageDate,String startAt,String endAt) {
        RoomView room=candidate(rawRoom);Instant start=ClassroomBookingTime.instant(startAt),end=ClassroomBookingTime.instant(endAt);
        if(usageDate==null || !start.atZone(ClassroomBookingTime.ZONE).toLocalDate().toString().equals(usageDate))throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        ClassroomBookingTime.interval(start,end,clock.instant(),room.getOpenHour(),room.getCloseHour());long roomId=id(rawRoom);
        String reason=store.personalConflicts(roomId,start,end)>0?"PERSONAL_RESERVATION":store.blocked(roomId,start,end)?"M2_OCCUPANCY":null;
        return map("room",room,"available",reason==null,"reason",reason);
    }
    public PageResult<Map<String,Object>> applicants(PageQuery page,String keyword) {
        access.require("classroom.configure");if(keyword!=null && keyword.codePointCount(0,keyword.length())>100)throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        String filter=" FROM login_account a LEFT JOIN student_profile s ON s.account_id=a.id LEFT JOIN classroom_applicant q ON q.account_id=a.id";
        List<Object> args=new ArrayList<>();
        if(keyword!=null && !keyword.isEmpty()) {filter+=" WHERE (a.login_name LIKE ? ESCAPE '!' OR s.name LIKE ? ESCAPE '!')";String pattern="%"+keyword.replace("!","!!").replace("%","!%").replace("_","!_")+"%";args.add(pattern);args.add(pattern);}
        long total=jdbc.queryForObject("SELECT COUNT(*)"+filter,Long.class,args.toArray());args.add(page.getPageSize());args.add(((long)page.getPageNo()-1)*page.getPageSize());
        List<Map<String,Object>> items=jdbc.query("SELECT a.id,a.account_type,a.login_name,s.name,COALESCE(q.eligible,0) eligible,COALESCE(q.version,0) version"+filter+" ORDER BY a.id LIMIT ? OFFSET ?",(r,n)->map("accountId",r.getString("id"),"accountType",r.getString("account_type"),"loginName",r.getString("login_name"),"name",r.getString("name"),"eligible",r.getBoolean("eligible"),"version",r.getString("version")),args.toArray());
        return new PageResult<>(items,total,page.getPageNo(),page.getPageSize());
    }
    @Transactional(isolation=Isolation.READ_COMMITTED) public Map<String,Object> updateApplicant(String rawAccount,ClassroomApplicantInput input) {
        store.lockCatalog();access.require("classroom.configure");long account=id(rawAccount);LoginAccount target=accounts.lock(account);if(target==null)throw new BusinessException(ErrorCode.NOT_FOUND);
        List<Map<String,Object>> matches=jdbc.queryForList("SELECT eligible,version FROM classroom_applicant WHERE account_id=? FOR UPDATE",account);
        boolean old=!matches.isEmpty() && ((Number)matches.get(0).get("eligible")).intValue()==1;long version=matches.isEmpty()?0:((Number)matches.get(0).get("version")).longValue();
        if(!Long.toString(version).equals(input.expectedVersion))throw new BusinessException(ErrorCode.CONFLICT,"申请资格已变化，请刷新后重试",null);
        if(old!=input.eligible) {
            if(version==Long.MAX_VALUE)throw new BusinessException(ErrorCode.CONFLICT);
            jdbc.update("INSERT INTO classroom_applicant(account_id,eligible,version,updated_by) VALUES(?,?,1,?) ON DUPLICATE KEY UPDATE eligible=VALUES(eligible),version=version+1,updated_by=VALUES(updated_by)",account,input.eligible,sessions.currentAccount().getId());
            audit("ACCOUNT",account,target.getLoginName(),map("eligible",old),map("eligible",input.eligible));version++;
        }
        IdentityView identity=accounts.identity(account);return map("accountId",Long.toString(account),"accountType",target.getAccountType(),"loginName",target.getLoginName(),"name",identity.getName(),"eligible",input.eligible,"version",Long.toString(version));
    }
    @Transactional(isolation=Isolation.READ_COMMITTED) public RoomView switchRoom(String rawRoom,boolean enabled) {
        store.lockCatalog();access.require("classroom.configure");long roomId=id(rawRoom);StudyRoom room=rooms.lock(roomId);if(room==null)throw new BusinessException(ErrorCode.NOT_FOUND);
        if("ARCHIVED".equals(room.getResourceStatus()))throw new BusinessException(ErrorCode.RESOURCE_ARCHIVED);
        if(Boolean.TRUE.equals(room.getClassroomBookingEnabled())!=enabled) {
            jdbc.update("UPDATE study_room SET classroom_booking_enabled=? WHERE id=?",enabled,roomId);
            audit("ROOM",roomId,room.getName(),map("classroomBookingEnabled",room.getClassroomBookingEnabled()),map("classroomBookingEnabled",enabled));
        }
        return rooms.view(roomId);
    }
    public ClassroomSourceView read(String rawRoom,String application) {
        long room=id(rawRoom);application(application);ClassroomSourceView found=store.source(application,false);
        if(found==null)throw new BusinessException(ErrorCode.NOT_FOUND);sameRoom(found,room);return found;
    }
    @Transactional(isolation=Isolation.READ_COMMITTED) public ClassroomSourceView change(String rawRoom,String application,ClassroomBookingInput input) {
        long roomId=id(rawRoom);application(application);
        // The authorization catalog serializes current eligibility/sys grants with final activation.
        if("ACTIVE".equals(input.state))store.lockCatalog();
        StudyRoom room=rooms.lock(roomId);if(room==null)throw new BusinessException(ErrorCode.NOT_FOUND);
        ClassroomSourceView current=store.source(application,true);
        if(current!=null) {sameRoom(current,roomId);if("RELEASED".equals(current.state))return current;}
        if("RELEASED".equals(input.state)) {
            if(current!=null && Boolean.TRUE.equals(input.onlyIfNeverActivated))return current;
            try {store.release(roomId,application,ClassroomBookingTime.now(clock),current!=null);}catch(DuplicateKeyException conflict){throw new BusinessException(ErrorCode.CONFLICT);}
            return store.source(application,false);
        }
        if(!"ACTIVE".equals(input.state))throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        ClassroomSourceView requested=request(roomId,application,input);
        if(current!=null) {if(!Objects.equals(current.requestHash,requested.requestHash))throw new BusinessException(ErrorCode.CONFLICT,"同一申请编号不能更换人数、时段或审批归属",null);return current;}
        long applicant=id(input.applicantAccountId),initial=id(input.initialReviewerAccountId),reviewer=id(input.finalReviewerAccountId);
        if(applicant==initial || applicant==reviewer || initial==reviewer)throw new BusinessException(ErrorCode.FORBIDDEN);
        LoginAccount account=accounts.lock(applicant);IdentityView identity=account==null?null:accounts.identity(applicant);
        if(identity==null || "STUDENT".equals(identity.getAccountType()) && !"ENABLED".equals(identity.getQualificationStatus()) || !store.eligible(applicant))throw new BusinessException(ErrorCode.CLASSROOM_ELIGIBILITY);
        if("STUDENT".equals(account.getAccountType()) && Boolean.TRUE.equals(account.getMustChangePassword()))throw new BusinessException(ErrorCode.PASSWORD_CHANGE_REQUIRED);
        if(!grants.grants(reviewer).containsKey("classroom.final-review"))throw new BusinessException(ErrorCode.FORBIDDEN);
        LoginAccount oldReviewer=accounts.selectById(initial);if(oldReviewer==null || !"ADMIN".equals(oldReviewer.getAccountType()))throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        // Completed initial approval is historical; later revocation does not erase that decision.
        if(!Boolean.TRUE.equals(room.getClassroomBookingEnabled()) || !"ENABLED".equals(room.getResourceStatus()) || rooms.hasMaintenance(roomId))throw new BusinessException(ErrorCode.CLASSROOM_NOT_AVAILABLE);
        Instant now=ClassroomBookingTime.now(clock);if(requested.submittedAt.isAfter(now))throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        if(!now.isBefore(requested.deadlineAt))throw new BusinessException(ErrorCode.CLASSROOM_DEADLINE);
        ClassroomBookingTime.interval(requested.startAt,requested.endAt,now,room.getOpenHour(),room.getCloseHour());
        // 座位注销与首次占用共用教室行锁。已生效的重试沿用原结果。
        int attendees=input.attendeeCount==null?1:input.attendeeCount;
        if(attendees>rooms.classroomCandidate(roomId).getRegisteredSeatCount())throw new BusinessException(ErrorCode.CLASSROOM_CAPACITY);
        if(store.personalConflicts(roomId,requested.startAt,requested.endAt)>0)throw new BusinessException(ErrorCode.CLASSROOM_PERSONAL_CONFLICT);
        if(store.blocked(roomId,requested.startAt,requested.endAt))throw new BusinessException(ErrorCode.CLASSROOM_OCCUPIED);
        requested.effectiveAt=ClassroomBookingTime.now(clock);
        if(!requested.effectiveAt.isBefore(requested.deadlineAt))throw new BusinessException(ErrorCode.CLASSROOM_DEADLINE);
        try {store.insertActive(requested);}catch(DuplicateKeyException conflict){throw new BusinessException(ErrorCode.CONFLICT);}
        // Validate after the actual INSERT too, so a delayed storage write cannot acquire a slot at D.
        Instant effective=ClassroomBookingTime.now(clock);if(!effective.isBefore(requested.deadlineAt))throw new BusinessException(ErrorCode.CLASSROOM_DEADLINE);
        store.effective(application,effective);return store.source(application,false);
    }
    private ClassroomSourceView request(long room,String application,ClassroomBookingInput input) {
        ClassroomSourceView v=new ClassroomSourceView();v.applicationId=application;v.roomId=Long.toString(room);v.sourceModule="M2";v.state="ACTIVE";
        v.applicantAccountId=Long.toString(id(input.applicantAccountId));v.initialReviewerAccountId=Long.toString(id(input.initialReviewerAccountId));v.finalReviewerAccountId=Long.toString(id(input.finalReviewerAccountId));
        v.startAt=ClassroomBookingTime.instant(input.startAt);v.endAt=ClassroomBookingTime.instant(input.endAt);v.submittedAt=ClassroomBookingTime.instant(input.submittedAt);v.deadlineAt=ClassroomBookingTime.instant(input.deadlineAt);
        Instant expected=v.submittedAt.plusSeconds(86400).isBefore(v.startAt)?v.submittedAt.plusSeconds(86400):v.startAt;
        if(!expected.equals(v.deadlineAt))throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        String content=String.join("|",v.roomId,v.applicationId,v.applicantAccountId,v.initialReviewerAccountId,v.finalReviewerAccountId,v.startAt.toString(),v.endAt.toString(),v.submittedAt.toString(),v.deadlineAt.toString());
        if(input.attendeeCount!=null && input.attendeeCount!=1)content+="|"+input.attendeeCount;
        v.requestHash=Digests.hex(content);return v;
    }
    private void audit(String type,long id,String label,Object before,Object after) {
        try {jdbc.update("INSERT INTO operation_log(operator_account_id,operation_source,action_type,object_type,object_id,object_label,details,event_key,occurred_at) VALUES(?,'ADMIN','UPDATE_CLASSROOM_CONFIG',?,?,?,?,?,?)",sessions.currentAccount().getId(),type,id,label,json.writeValueAsString(map("before",before,"after",after)),Digests.sha256("CLASSROOM_CONFIG:"+UUID.randomUUID()),Timestamp.from(ClassroomBookingTime.now(clock)));}
        catch(com.fasterxml.jackson.core.JsonProcessingException failure){throw new IllegalStateException("Cannot encode classroom configuration audit",failure);}
    }
    private void sameRoom(ClassroomSourceView source,long room) {if(!Long.toString(room).equals(source.roomId))throw new BusinessException(ErrorCode.CONFLICT);}
    private void application(String value) {if(value==null || !value.matches("[A-Za-z0-9_-]{1,64}"))throw new BusinessException(ErrorCode.INVALID_PARAMETER);}
    private long id(String raw) {try {long value=Long.parseLong(raw);if(value>0)return value;}catch(RuntimeException ignored){}throw new BusinessException(ErrorCode.INVALID_PARAMETER);}
    private static Map<String,Object> map(Object... pairs) {Map<String,Object> result=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)result.put((String)pairs[i],pairs[i+1]);return result;}
}
