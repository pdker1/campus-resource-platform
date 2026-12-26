package com.fudan.workflow.classroom;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.workflow.M1Client;
import com.fudan.workflow.WorkflowException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.*;
import java.util.*;

@Service
@Transactional(propagation=Propagation.NOT_SUPPORTED)
public class ClassroomService {
    private final ClassroomRepository applications;
    private final M1Client m1;
    private final Clock clock;
    private final ObjectMapper json;
    private final TransactionTemplate transactions;
    public ClassroomService(ClassroomRepository applications,M1Client m1,Clock clock,ObjectMapper json,PlatformTransactionManager manager) {
        this.applications=applications;this.m1=m1;this.clock=clock;this.json=json;
        transactions=new TransactionTemplate(manager);
        transactions.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        transactions.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }
    private Instant now(){return Instant.ofEpochMilli(clock.instant().toEpochMilli());}

    public ClassroomApplication create(CreateClassroomInput input,String key,M1Client.UserIdentity user,String authorization) {
        try{if(input.roomId==null || !input.roomId.matches("[1-9][0-9]{0,18}") || Long.parseLong(input.roomId)<1)throw new IllegalArgumentException();}
        catch(IllegalArgumentException invalid){throw ClassroomRules.invalid("教室编号不正确");}
        if(key==null || !key.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"))throw ClassroomRules.invalid("提交需要UUID格式的Idempotency-Key");
        String normalized=key.toLowerCase(Locale.ROOT),purpose=ClassroomRules.text(input.purpose,2000);
        Instant start=ClassroomRules.instant(input.startAt),end=ClassroomRules.instant(input.endAt);
        if(input.attendeeCount<1)throw ClassroomRules.invalid("申请人数须为正整数");
        // 旧请求省略人数，与显式 1 人共用原摘要，迁移前的提交键仍可回放。
        List<Object> content=new ArrayList<>(Arrays.asList(input.roomId,start.toString(),end.toString(),purpose));
        if(input.attendeeCount!=1)content.add(input.attendeeCount);
        String hash=hash(content);
        ClassroomApplication previous=applications.byRequest(user.accountId,normalized);
        if(previous!=null)return replay(previous,hash);
        if(!user.classroomApplicationEligible)throw new WorkflowException(403,10003,"当前账号未获整室申请资格");
        if("STUDENT".equals(user.accountType) && user.mustChangePassword)throw new WorkflowException(403,11003,"请先修改初始或重置密码，再新建整室申请");
        ClassroomRules.interval(start,end,now());
        JsonNode room=m1.classroomRoom(input.roomId,authorization);
        JsonNode capacity=room.path("registeredSeatCount");
        if(!capacity.isIntegralNumber() || !capacity.canConvertToInt() || capacity.intValue()<0)
            throw new WorkflowException(503,10005,"暂时无法核实教室容量，请稍后重试");
        if(input.attendeeCount>capacity.intValue())throw ClassroomRules.invalid("申请人数超过教室登记座位数（"+capacity.intValue()+" 人）");
        int open=room.path("openHour").asInt(-1),close=room.path("closeHour").asInt(-1);
        LocalDate day=start.atZone(ClassroomRules.ZONE).toLocalDate();
        int startHour=start.atZone(ClassroomRules.ZONE).getHour();
        int endHour=end.atZone(ClassroomRules.ZONE).toLocalDate().isAfter(day)?24:end.atZone(ClassroomRules.ZONE).getHour();
        if(open<0 || close<1 || startHour<open || endHour>close)throw ClassroomRules.invalid("申请时段不在教室开放时间内");
        Instant at=now();ClassroomRules.interval(start,end,at);
        try{return transactions.execute(tx->{
            ClassroomApplication existing=applications.byRequest(user.accountId,normalized);
            if(existing!=null)return replay(existing,hash);
            ClassroomApplication a=new ClassroomApplication();a.id="M2-"+UUID.randomUUID();a.roomId=input.roomId;a.roomName=room.path("name").asText();a.purpose=purpose;
            a.attendeeCount=input.attendeeCount;
            a.applicantAccountId=user.accountId;a.applicantName=user.name;a.startAt=start;a.endAt=end;a.submittedAt=at;a.deadlineAt=ClassroomRules.deadline(at,start);
            a.idempotencyKey=normalized;a.requestHash=hash;a.status="PENDING_INITIAL";a.syncStatus="CONFIRMED";a.createdAt=at;a.updatedAt=at;
            applications.insert(a);applications.event(a,"CREATE","SUBMITTED",user.accountId,user.name,"SUBMITTED","",at);
            return applications.find(a.id,false);
        });}catch(DuplicateKeyException collision){
            ClassroomApplication existing=applications.byRequest(user.accountId,normalized);if(existing==null)throw collision;return replay(existing,hash);
        }
    }
    public ClassroomPage list(M1Client.UserIdentity user,String scope,int page,int size) {
        if(page<1 || size<1 || size>100)throw ClassroomRules.invalid("分页参数不正确");
        if("mine".equals(scope))return applications.list(user.accountId,null,page,size);
        if(!"review".equals(scope) && !"pending".equals(scope))throw ClassroomRules.invalid("scope仅支持mine、review或pending");
        boolean finalReviewer=hasFinal(user);
        if(!finalReviewer)user.require("classroom.review");
        // 终审覆盖全校，初审始终只认显式分配的教室，兼任时仍须分开判断。
        M1Client.RoomScope initial=user.permissions.get("classroom.review");
        List<String> rooms=initial==null?Collections.emptyList():new ArrayList<>(initial.roomIds);
        if("pending".equals(scope))return applications.pendingReviews(user.accountId,rooms,finalReviewer,now(),page,size);
        return applications.list(null,finalReviewer?null:rooms,page,size);
    }
    public ClassroomApplication detail(String id,M1Client.UserIdentity user) {
        ClassroomApplication a=require(id,false);canRead(a,user);a.events=applications.events(id);return a;
    }
    public ClassroomApplication withdraw(String id,M1Client.UserIdentity user) {
        return transactions.execute(tx->{
            ClassroomApplication a=require(id,true);
            if(!user.accountId.equals(a.applicantAccountId))throw new WorkflowException(404,10004,"申请不存在或无权访问");
            if("WITHDRAWN".equals(a.status))return a;
            Instant at=now();
            expireWaiting(a,at);
            if("EXPIRED".equals(a.status))return a;
            if(!("PENDING_INITIAL".equals(a.status) || "PENDING_FINAL".equals(a.status))
                    || a.pendingTarget!=null || !"CONFIRMED".equals(a.syncStatus))throw ClassroomRules.conflict();
            // 两级待审均未占用教室，撤回只在本地落状态和事件。
            a.status="WITHDRAWN";a.resultCode="WITHDRAWN";a.updatedAt=at;
            applications.save(a);
            applications.event(a,"WITHDRAWN","WITHDRAWN",user.accountId,user.name,a.resultCode,"",at);
            return a;
        });
    }
    public ClassroomApplication initialApproval(String id,String comment,M1Client.UserIdentity user,String authorization) {
        ClassroomApplication before=require(id,false);initialActor(before,user);String text=ClassroomRules.text(comment,500);
        M1Client.UserIdentity fresh=refreshAfterBarrier(id,user,authorization);
        return transactions.execute(tx->{
            ClassroomApplication a=decisionLock(id);
            initialActor(a,fresh);expireWaiting(a,now());
            if("INITIAL_APPROVED".equals(applications.eventCode(id,"INITIAL"))) {
                if(user.accountId.equals(a.initialReviewerAccountId) && text.equals(a.initialComment))return a;
                throw ClassroomRules.conflict();
            }
            if("EXPIRED".equals(a.status))return a;
            if(!"PENDING_INITIAL".equals(a.status))throw ClassroomRules.conflict();
            Instant at=now();a.initialReviewerAccountId=user.accountId;a.initialReviewedAt=at;a.initialComment=text;a.status="PENDING_FINAL";a.updatedAt=at;
            applications.save(a);applications.event(a,"INITIAL","INITIAL_REVIEW",fresh.accountId,fresh.name,"INITIAL_APPROVED",text,at);return a;
        });
    }
    public ClassroomApplication finalApproval(String id,String comment,M1Client.UserIdentity user,String authorization) {
        finalActor(require(id,false),user);String text=ClassroomRules.text(comment,500);
        M1Client.UserIdentity fresh=refreshAfterBarrier(id,user,authorization);
        ClassroomApplication prepared=transactions.execute(tx->{
            ClassroomApplication a=decisionLock(id);finalActor(a,fresh);expireWaiting(a,now());
            if("FINAL_REQUESTED".equals(applications.eventCode(id,"FINAL"))) {
                if(user.accountId.equals(a.finalReviewerAccountId) && text.equals(a.finalComment))return a;
                throw ClassroomRules.conflict();
            }
            if("EXPIRED".equals(a.status))return a;
            if(!"PENDING_FINAL".equals(a.status) || a.initialReviewerAccountId==null)throw ClassroomRules.conflict();
            Instant at=now();a.finalReviewerAccountId=user.accountId;a.finalReviewedAt=at;a.finalComment=text;
            a.status="CONFIRMING";a.pendingTarget="ACTIVE";a.syncStatus="PENDING";a.lastSyncError=null;a.updatedAt=at;
            applications.save(a);applications.event(a,"FINAL","FINAL_REVIEW",fresh.accountId,fresh.name,"FINAL_REQUESTED",text,at);return a;
        });
        return prepared.pendingTarget==null?prepared:reconcile(id);
    }
    public ClassroomApplication reject(String id,String comment,M1Client.UserIdentity user,String authorization) {
        String text=ClassroomRules.text(comment,500);
        canRead(require(id,false),user);
        M1Client.UserIdentity fresh=refreshAfterBarrier(id,user,authorization);
        return transactions.execute(tx->{
            ClassroomApplication a=decisionLock(id);
            boolean initial="PENDING_INITIAL".equals(a.status) || "INITIAL_REJECTED".equals(a.resultCode);
            if(initial)initialActor(a,fresh);else finalActor(a,fresh);
            if("REJECTED".equals(a.status)) {
                String actor=initial?a.initialReviewerAccountId:a.finalReviewerAccountId,old=initial?a.initialComment:a.finalComment;
                if((initial?"INITIAL_REJECTED":"FINAL_REJECTED").equals(a.resultCode) && user.accountId.equals(actor) && text.equals(old))return a;
                throw ClassroomRules.conflict();
            }
            expireWaiting(a,now());if("EXPIRED".equals(a.status))return a;
            if(!(initial?"PENDING_INITIAL":"PENDING_FINAL").equals(a.status))throw ClassroomRules.conflict();
            Instant at=now();a.status="REJECTED";a.resultCode=initial?"INITIAL_REJECTED":"FINAL_REJECTED";a.updatedAt=at;
            if(initial){a.initialReviewerAccountId=user.accountId;a.initialReviewedAt=at;a.initialComment=text;}
            else{a.finalReviewerAccountId=user.accountId;a.finalReviewedAt=at;a.finalComment=text;}
            applications.save(a);applications.event(a,initial?"INITIAL":"FINAL",initial?"INITIAL_REVIEW":"FINAL_REVIEW",fresh.accountId,fresh.name,a.resultCode,text,at);return a;
        });
    }
    public ClassroomApplication sync(String id,M1Client.UserIdentity user) {canRead(require(id,false),user);return reconcile(id);}
    public int tick() {
        List<String> ids=applications.work(now(),10);
        for(String id:ids){try{reconcile(id);}catch(RuntimeException failure){recordFailure(id,"自动核对暂未完成，请稍后使用原申请核对");}}
        return ids.size();
    }
    public ClassroomApplication reconcile(String id) {
        // All local transactions finish before any M1 network operation. Saved intent survives a process restart.
        for(int step=0;step<3;step++) {
            ClassroomApplication a=transactions.execute(tx->{
                ClassroomApplication current=require(id,true);Instant at=now();expireWaiting(current,at);
                if("APPROVED".equals(current.status) && !at.isBefore(current.endAt) && current.pendingTarget==null){
                    current.pendingTarget="RELEASED";current.syncStatus="PENDING";current.updatedAt=at;applications.save(current);
                }
                return current;
            });
            if(a.pendingTarget==null)return a;
            String target=a.pendingTarget;
            try {
                M1Client.ClassroomRemoteState remote=m1.readClassroom(a);
                if("ACTIVE".equals(target)) {
                    if(remote==null) {
                        if(!now().isBefore(a.deadlineAt)) {
                            markClosing(id,target,"DEADLINE_EXCEEDED",null);
                            remote=m1.writeClassroom(a,"RELEASED",true);
                            target="RELEASED";
                        } else remote=m1.writeClassroom(a,"ACTIVE",false);
                    }
                } else if(remote==null || !"RELEASED".equals(remote.state)) {
                    boolean conditional=a.effectiveAt==null;
                    if(!conditional && now().isBefore(a.endAt))throw new M1Client.RemoteFailure("时段尚未结束，不能提前解除整室占用");
                    remote=m1.writeClassroom(a,"RELEASED",conditional);
                }
                final M1Client.ClassroomRemoteState confirmed=remote;
                final String expected=target;
                ClassroomApplication result=transactions.execute(tx->applyRemote(require(id,true),expected,confirmed));
                if(result.pendingTarget==null)return result;
            }catch(M1Client.RemoteRejected rejected) {
                if(a.effectiveAt==null)markClosing(id,target,rejected.code==14003?"DEADLINE_EXCEEDED":"M1_"+rejected.code,rejected.getMessage());
                else recordFailure(id,rejected.getMessage());
            }catch(M1Client.RemoteFailure failure){recordFailure(id,failure.getMessage());return require(id,false);}
        }
        return require(id,false);
    }
    private ClassroomApplication applyRemote(ClassroomApplication a,String expected,M1Client.ClassroomRemoteState remote) {
        if(!Objects.equals(a.pendingTarget,expected))return a;
        if(remote==null)throw new M1Client.RemoteFailure("M1未返回整室占用事实");
        Instant at=now();
        if("ACTIVE".equals(remote.state)) {
            if(remote.effectiveAt==null || !remote.effectiveAt.isBefore(a.deadlineAt))throw new M1Client.RemoteFailure("M1有效写入时刻尚未确认");
            if(a.effectiveAt!=null && "RELEASED".equals(expected) && !at.isBefore(a.endAt))throw new M1Client.RemoteFailure("M1解除尚未确认");
            a.status="APPROVED";a.effectiveAt=remote.effectiveAt;a.resultCode="APPROVED";
            a.pendingTarget=at.isBefore(a.endAt)?null:"RELEASED";
            applications.event(a,"ACTIVATED","M1_CONFIRMED",null,"SYSTEM","APPROVED","",remote.effectiveAt);
        }else {
            if(remote.effectiveAt!=null)a.effectiveAt=remote.effectiveAt;
            a.releasedAt=remote.releasedAt;
            if(a.effectiveAt!=null) {
                if(!a.effectiveAt.isBefore(a.deadlineAt))throw new M1Client.RemoteFailure("M1历史有效写入时刻不符合截止");
                a.status="COMPLETED";a.resultCode="COMPLETED";
                applications.event(a,"ACTIVATED","M1_CONFIRMED",null,"SYSTEM","APPROVED","",a.effectiveAt);
            }else {
                if(a.resultCode==null)a.resultCode=at.isBefore(a.deadlineAt)?"SOURCE_RELEASED":"DEADLINE_EXCEEDED";
                a.status="DEADLINE_EXCEEDED".equals(a.resultCode)?"EXPIRED":"REJECTED";
            }
            a.pendingTarget=null;
            applications.event(a,a.status,a.status,null,"SYSTEM",a.resultCode,"",at);
        }
        a.syncStatus=a.pendingTarget==null?"CONFIRMED":"PENDING";a.lastSyncError=null;a.lastSyncedAt=at;a.updatedAt=at;applications.save(a);return a;
    }
    private void markClosing(String id,String expected,String code,String error) {
        transactions.execute(tx->{ClassroomApplication a=require(id,true);if(Objects.equals(a.pendingTarget,expected) && a.effectiveAt==null){a.pendingTarget="RELEASED";a.syncStatus="PENDING";a.resultCode=code;a.lastSyncError=error;a.updatedAt=now();applications.save(a);}return null;});
    }
    private void recordFailure(String id,String error) {
        transactions.execute(tx->{ClassroomApplication a=require(id,true);if(a.pendingTarget!=null){a.lastSyncError=ClassroomRules.text(error,240);a.updatedAt=now();applications.save(a);}return null;});
    }
    private M1Client.UserIdentity refreshAfterBarrier(String id,M1Client.UserIdentity user,String authorization) {
        // End any older local lock wait before the latest external authorization check.
        transactions.execute(tx->require(id,true));
        M1Client.UserIdentity fresh=m1.identity(authorization);
        if(fresh==null || !user.accountId.equals(fresh.accountId))throw new WorkflowException(401,10002,"当前会话身份未确认，请重新登录");
        return fresh;
    }
    private ClassroomApplication decisionLock(String id) {
        ClassroomApplication a=applications.findNowait(id);
        if(a==null)throw new WorkflowException(404,10004,"整室申请不存在");
        return a;
    }
    private void expireWaiting(ClassroomApplication a,Instant at) {
        if(("PENDING_INITIAL".equals(a.status)||"PENDING_FINAL".equals(a.status)) && !at.isBefore(a.deadlineAt)){
            a.status="EXPIRED";a.resultCode="DEADLINE_EXCEEDED";a.updatedAt=at;applications.save(a);
            applications.event(a,"EXPIRED","EXPIRED",null,"SYSTEM",a.resultCode,"",a.deadlineAt);
        }
    }
    private void initialActor(ClassroomApplication a,M1Client.UserIdentity user) {
        user.require("classroom.review");
        if(!hasInitial(user,a.roomId))throw new WorkflowException(403,10003,"初审须显式分配该教室，系统身份不能代替分配");
        notApplicant(a,user);
    }
    private boolean hasInitial(M1Client.UserIdentity user,String room) {M1Client.RoomScope scope=user.permissions.get("classroom.review");return user.isAdmin() && scope!=null && scope.roomIds.contains(room);}
    private void finalActor(ClassroomApplication a,M1Client.UserIdentity user) {
        if(!hasFinal(user))throw new WorkflowException(403,10003,"当前账号没有整室终审权限");
        notApplicant(a,user);if(user.accountId.equals(a.initialReviewerAccountId))throw new WorkflowException(403,10003,"两级审批须由不同账号完成");
    }
    private void notApplicant(ClassroomApplication a,M1Client.UserIdentity user) {if(user.accountId.equals(a.applicantAccountId))throw new WorkflowException(403,10003,"申请人不能审批本人申请");}
    private boolean hasFinal(M1Client.UserIdentity user) {M1Client.RoomScope scope=user.permissions.get("classroom.final-review");return user.isAdmin() && scope!=null && scope.allRooms;}
    private void canRead(ClassroomApplication a,M1Client.UserIdentity user) {
        if(!user.accountId.equals(a.applicantAccountId) && !hasFinal(user) && !hasInitial(user,a.roomId))throw new WorkflowException(404,10004,"申请不存在或无权访问");
    }
    private ClassroomApplication require(String id,boolean lock) {
        if(id==null || !id.matches("M2-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"))throw ClassroomRules.invalid("申请编号不正确");
        ClassroomApplication a=applications.find(id,lock);if(a==null)throw new WorkflowException(404,10004,"整室申请不存在");return a;
    }
    private ClassroomApplication replay(ClassroomApplication a,String hash) {if(!hash.equals(a.requestHash))throw new WorkflowException(409,10005,"同一提交标识不能用于不同申请内容");return a;}
    private String hash(Object value) {
        try{byte[] bytes=MessageDigest.getInstance("SHA-256").digest(json.writeValueAsString(value).getBytes(StandardCharsets.UTF_8));StringBuilder result=new StringBuilder();for(byte b:bytes)result.append(String.format(Locale.ROOT,"%02x",b&255));return result.toString();}
        catch(Exception failure){throw new IllegalStateException("Cannot encode M2 request",failure);}
    }
}
