package com.fudan.workflow;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import java.security.MessageDigest;
import java.time.*;
import java.util.*;

@Service
@Transactional(propagation=Propagation.NOT_SUPPORTED)
public class RepairService {
    private final RepairRepository orders;
    private final M1Client m1;
    private final ObjectMapper json;
    private final TransactionTemplate transactions;
    private final Clock clock;
    public RepairService(RepairRepository r,M1Client m,ObjectMapper j,PlatformTransactionManager t){this(r,m,j,t,Clock.systemUTC());}
    @Autowired public RepairService(RepairRepository r,M1Client m,ObjectMapper j,PlatformTransactionManager t,Clock c){
        orders=r;m1=m;json=j;clock=c;transactions=new TransactionTemplate(t);
        transactions.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
        transactions.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }
    public RepairOrder create(CreateRepairInput input,String key,M1Client.UserIdentity user,String authorization){
        if(input.roomId==null||!input.roomId.matches("[1-9][0-9]{0,18}"))throw invalid("空间编号不正确");
        if(key==null||!key.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"))throw invalid("创建报修需要UUID格式的Idempotency-Key");
        if(user.isAdmin())user.requireRoom("repair.process",input.roomId);
        String title=text(input.title,120,true),description=text(input.description,2000,true),normalized=key.toLowerCase(Locale.ROOT);
        String hash=hash(input.roomId,title,description);RepairOrder found=orders.byRequest(user.accountId,normalized);
        if(found!=null)return present(replay(found,hash),user,false);
        m1.validateRoom(input.roomId,user,authorization);
        try{return transactions.execute(tx->{
            RepairOrder existing=orders.byRequest(user.accountId,normalized);if(existing!=null)return present(replay(existing,hash),user,false);
            RepairOrder a=new RepairOrder();a.id="M3-"+UUID.randomUUID();a.roomId=input.roomId;a.title=title;a.description=description;
            a.createdBy=user.accountId;a.createdByName=user.name;a.idempotencyKey=normalized;a.requestHash=hash;
            a.status="CREATED";a.flowVersion="DISPATCH_V1";a.createdAt=now();a.updatedAt=a.createdAt;a.deadlineAt=a.createdAt.plus(Duration.ofHours(24));
            orders.insert(a);event(a,"CREATED","CREATED",user,"REPORTED","",a.createdAt,a.createdAt);return present(a,user,false);
        });}catch(DuplicateKeyException conflict){RepairOrder existing=orders.byRequest(user.accountId,normalized);if(existing==null)throw conflict;return present(replay(existing,hash),user,false);}
    }
    public RepairPage list(M1Client.UserIdentity user,int no,int size){return list(user,null,no,size);}
    public RepairPage list(M1Client.UserIdentity user,String scope,int no,int size){
        if(no<1||size<1||size>100)throw invalid("分页参数不正确");
        if(scope==null||scope.isEmpty())scope=user.isAdmin()&&has(user,"repair.read",null)?"managed":user.isAdmin()&&has(user,"repair.work",null)?"assigned":"mine";
        RepairPage page;
        switch(scope){
            case "mine":page=orders.list(user.accountId,null,no,size);break;
            case "managed":page=orders.list(null,user.roomIds("repair.read"),no,size);break;
            case "assigned":page=orders.assigned(user.accountId,user.roomIds("repair.work"),no,size);break;
            case "escalated":user.require("repair.escalation.read");page=orders.escalated(no,size);break;
            default:throw invalid("工单查询范围不正确");
        }
        for(RepairOrder a:page.items)present(a,user,false);return page;
    }
    public RepairOrder detail(String id,M1Client.UserIdentity user){RepairOrder a=require(id,false);canRead(a,user);return present(a,user,true);}
    public RepairOrder assignment(String id,RepairAssignmentInput input,M1Client.UserIdentity user,String authorization){
        RepairOrder before=require(id,false);user.requireRoom("repair.process",before.roomId);
        if(input.assigneeAccountId==null||!input.assigneeAccountId.matches("[1-9][0-9]{0,18}"))throw invalid("维修员编号不正确");
        M1Client.UserIdentity fresh=refresh(id,user,authorization);fresh.requireRoom("repair.process",before.roomId);
        M1Client.Assignee assignee=m1.repairAssignee(before.roomId,input.assigneeAccountId,authorization);
        return transactions.execute(tx->{RepairOrder a=decision(id);fresh.requireRoom("repair.process",a.roomId);escalate(a,now());
            if(!enhanced(a)||a.pendingTarget!=null||!("CREATED".equals(a.status)||"ASSIGNED".equals(a.status)))throw conflict();
            if(assignee.accountId.equals(a.assigneeAccountId))return present(a,fresh,true);
            a.assigneeAccountId=assignee.accountId;a.assigneeName=assignee.name;a.assignedByAccountId=fresh.accountId;a.assignedByName=fresh.name;
            a.assignedAt=now();a.assignmentVersion++;a.status="ASSIGNED";a.updatedAt=a.assignedAt;orders.saveProgress(a);
            event(a,"ASSIGNMENT_"+a.assignmentVersion,"ASSIGNMENT",fresh,"ASSIGNED_TO_"+assignee.accountId,"",a.assignedAt,a.assignedAt);return present(a,fresh,true);
        });
    }
    public RepairOrder start(String id,M1Client.UserIdentity user,String authorization){
        actionActor(require(id,false),user,"start");M1Client.UserIdentity fresh=refresh(id,user,authorization);
        prepare(id,"start","IN_REPAIR",fresh);return present(reconcile(id),fresh,true);
    }
    public RepairOrder completion(String id,M1Client.UserIdentity user,String authorization){
        actionActor(require(id,false),user,"completion");M1Client.UserIdentity fresh=refresh(id,user,authorization);
        return transactions.execute(tx->{RepairOrder a=decision(id);actionActor(a,fresh,"completion");
            if("AWAITING_ACCEPTANCE".equals(a.status)||"ACCEPTED".equals(a.status))return present(a,fresh,true);
            if(a.pendingTarget!=null||!"IN_REPAIR".equals(a.status))throw conflict();
            Instant at=now();escalate(a,at);a.completedAt=at;a.updatedAt=at;orders.completion(id,at.toEpochMilli());a.status="AWAITING_ACCEPTANCE";orders.saveProgress(a);
            event(a,"COMPLETION","COMPLETION",fresh,"AWAITING_ACCEPTANCE","",at,at);return present(a,fresh,true);
        });
    }
    public RepairOrder acceptance(String id,M1Client.UserIdentity user,String authorization){
        actionActor(require(id,false),user,"acceptance");M1Client.UserIdentity fresh=refresh(id,user,authorization);
        prepare(id,"acceptance","ACCEPTED",fresh);return present(reconcile(id),fresh,true);
    }
    private void prepare(String id,String action,String target,M1Client.UserIdentity user){
        transactions.execute(tx->{RepairOrder a=decision(id);actionActor(a,user,action);escalate(a,now());
            if(target.equals(a.status)||"ACCEPTED".equals(a.status))return null;
            if(a.pendingTarget!=null){if(!target.equals(a.pendingTarget))throw conflict();return null;}
            String expected="start".equals(action)?enhanced(a)?"ASSIGNED":"CREATED":"AWAITING_ACCEPTANCE";
            if(!expected.equals(a.status))throw conflict();Instant at=now();orders.pending(id,target,at.toEpochMilli());
            event(a,target+"_REQUESTED","start".equals(action)?"START_REQUESTED":"ACCEPTANCE_REQUESTED",user,target+"_REQUESTED","",at,at);return null;
        });
    }
    public RepairOrder sync(String id,M1Client.UserIdentity user,String authorization){
        syncActor(require(id,false),user);M1Client.UserIdentity fresh=refresh(id,user,authorization);syncActor(require(id,false),fresh);
        return present(reconcile(id),fresh,true);
    }
    public RepairOrder evaluation(String id,RepairEvaluationInput input,M1Client.UserIdentity user,String authorization){
        owner(require(id,false),user);M1Client.UserIdentity fresh=refresh(id,user,authorization);
        if(input.rating==null||input.rating<1||input.rating>5)throw invalid("评价须为1至5的整数");String comment=text(input.comment,500,false);
        return transactions.execute(tx->{RepairOrder a=decision(id);owner(a,fresh);
            if(!"ACCEPTED".equals(a.status)||a.pendingTarget!=null||!"CONFIRMED".equals(a.syncStatus))throw conflict();
            if(a.rating!=null){if(!a.rating.equals(input.rating)||!Objects.equals(a.evaluationComment,comment))throw new WorkflowException(409,10005,"评价已提交，不能修改为其他内容");return present(a,fresh,true);}
            Instant at=now();a.rating=input.rating;a.evaluationComment=comment;a.evaluatedAt=at;a.updatedAt=at;orders.saveProgress(a);
            event(a,"EVALUATION","EVALUATION",fresh,"RATED_"+a.rating,comment,at,at);return present(a,fresh,true);
        });
    }
    private RepairOrder reconcile(String id){
        RepairOrder a=require(id,false);String target=a.pendingTarget;if(target==null)return a;
        try{
            M1Client.RemoteState remote=m1.read(a.roomId,a.id);
            if(remote==null||(!target.equals(remote.state)&&!"ACCEPTED".equals(remote.state))){if("REJECTED".equals(a.syncStatus))return a;remote=m1.write(a.roomId,a.id,target);}
            final M1Client.RemoteState confirmed=remote;
            return transactions.execute(tx->{RepairOrder current=require(id,true);if(target.equals(current.pendingTarget)){
                Instant at=now();escalate(current,at);orders.confirm(id,confirmed,at.toEpochMilli());
                current.status=confirmed.state;
                if("IN_REPAIR".equals(confirmed.state)&&current.startedAt==null)current.startedAt=at;
                if("ACCEPTED".equals(confirmed.state)&&current.acceptedAt==null)current.acceptedAt=at;
                current.updatedAt=at;orders.saveProgress(current);event(current,"M1_"+confirmed.state,"M1_CONFIRMED",null,confirmed.state,"",at,at);
            }return orders.find(id,false);});
        }catch(M1Client.RemoteRejected rejected){orders.rejected(id,target,rejected.getMessage(),now().toEpochMilli());return require(id,false);}
        catch(M1Client.RemoteFailure failure){orders.failed(id,target,failure.getMessage(),now().toEpochMilli());return require(id,false);}
    }
    public int tick(){int changed=0;for(String id:orders.pendingWork(now().toEpochMilli())){
        try{transactions.execute(tx->{RepairOrder a=require(id,true);escalate(a,now());return null;});RepairOrder a=require(id,false);
            if(a.pendingTarget!=null&&"PENDING".equals(a.syncStatus))reconcile(id);changed++;
        }catch(RuntimeException failure){org.slf4j.LoggerFactory.getLogger(RepairService.class).warn("M3 work retry failed ({})",failure.getClass().getSimpleName());}
    }return changed;}
    private void escalate(RepairOrder a,Instant at){
        if(enhanced(a)&&a.deadlineAt!=null&&!at.isBefore(a.deadlineAt)&&a.escalatedAt==null&&a.completedAt==null&&!"AWAITING_ACCEPTANCE".equals(a.status)&&!"ACCEPTED".equals(a.status)){
            a.escalatedAt=a.deadlineAt;a.escalationRecordedAt=at;a.updatedAt=at;orders.saveProgress(a);
            event(a,"ESCALATION","ESCALATION",null,"COMPLETION_OVERDUE","",a.deadlineAt,at);
        }
    }
    private M1Client.UserIdentity refresh(String id,M1Client.UserIdentity user,String authorization){
        transactions.execute(tx->require(id,true));M1Client.UserIdentity fresh=m1.identity(authorization);
        if(fresh==null||!user.accountId.equals(fresh.accountId))throw new WorkflowException(401,10002,"当前会话身份未确认，请重新登录");return fresh;
    }
    private RepairOrder decision(String id){try{RepairOrder a=orders.findNowait(id);if(a==null)throw new WorkflowException(404,10004,"工单不存在");return a;}
        catch(PessimisticLockingFailureException busy){throw new WorkflowException(409,10005,"工单正在处理中，请重试原操作");}}
    private void actionActor(RepairOrder a,M1Client.UserIdentity user,String action){
        if(!enhanced(a)){user.requireRoom("repair.process",a.roomId);return;}
        if("acceptance".equals(action)){user.requireRoom("repair.process",a.roomId);if(user.accountId.equals(a.assigneeAccountId))throw new WorkflowException(403,10003,"维修员不能验收本人完成的工单");}
        else{user.requireRoom("repair.work",a.roomId);if(!user.accountId.equals(a.assigneeAccountId))throw new WorkflowException(403,10003,"只能处理实际分派给本人的工单");}
    }
    private void syncActor(RepairOrder a,M1Client.UserIdentity user){if(!has(user,"repair.process",a.roomId)&&!worker(a,user))throw new WorkflowException(403,10003,"没有该工单的核对权限");}
    private boolean worker(RepairOrder a,M1Client.UserIdentity user){return user.accountId.equals(a.assigneeAccountId)&&has(user,"repair.work",a.roomId);}
    private void canRead(RepairOrder a,M1Client.UserIdentity user){if(!user.accountId.equals(a.createdBy)&&!has(user,"repair.read",a.roomId)&&!worker(a,user))throw new WorkflowException(404,10004,"工单不存在或无权访问");}
    private void owner(RepairOrder a,M1Client.UserIdentity user){if(a.createdBy==null||!a.createdBy.equals(user.accountId))throw new WorkflowException(403,10003,"只有原报修人可以评价");}
    private boolean has(M1Client.UserIdentity user,String permission,String room){M1Client.RoomScope scope=user.permissions.get(permission);return user.isAdmin()&&scope!=null&&(room==null||scope.allRooms||scope.roomIds.contains(room));}
    private boolean enhanced(RepairOrder a){return "DISPATCH_V1".equals(a.flowVersion);}
    private RepairOrder present(RepairOrder a,M1Client.UserIdentity user,boolean detail){
        List<String> actions=new ArrayList<>();boolean idle=a.pendingTarget==null,process=has(user,"repair.process",a.roomId),work=worker(a,user);
        if(idle&&enhanced(a)&&process&&("CREATED".equals(a.status)||"ASSIGNED".equals(a.status)))actions.add("assignment");
        boolean executor=enhanced(a)?work:process;
        if(idle&&executor&&(enhanced(a)?"ASSIGNED":"CREATED").equals(a.status))actions.add("start");
        if(idle&&executor&&"IN_REPAIR".equals(a.status))actions.add("completion");
        if(idle&&process&&"AWAITING_ACCEPTANCE".equals(a.status)&&(!enhanced(a)||!user.accountId.equals(a.assigneeAccountId)))actions.add("acceptance");
        if(!idle&&(process||work))actions.add("sync");
        if(idle&&"ACCEPTED".equals(a.status)&&"CONFIRMED".equals(a.syncStatus)&&a.rating==null&&user.accountId.equals(a.createdBy))actions.add("evaluation");
        a.allowedActions=actions;if(detail)a.events=orders.events(a.id);return a;
    }
    private RepairOrder require(String id,boolean lock){if(id==null||!id.matches("M3-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"))throw invalid("工单编号不正确");RepairOrder a=orders.find(id,lock);if(a==null)throw new WorkflowException(404,10004,"工单不存在");return a;}
    private RepairOrder replay(RepairOrder a,String hash){if(!hash.equals(a.requestHash))throw new WorkflowException(409,10005,"同一提交标识不能用于不同报修内容");return a;}
    private String text(String value,int max,boolean required){if(value==null)value="";if(value.codePointCount(0,value.length())>max||required&&value.trim().isEmpty())throw invalid("文字长度不正确");return value.trim();}
    private String hash(String room,String title,String description){try{byte[] bytes=MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(Arrays.asList(room,title,description)));StringBuilder s=new StringBuilder();for(byte b:bytes)s.append(String.format(Locale.ROOT,"%02x",b&255));return s.toString();}catch(Exception e){throw new IllegalStateException("Cannot encode repair request",e);}}
    private Instant now(){return clock.instant();}
    private void event(RepairOrder a,String key,String type,M1Client.UserIdentity actor,String result,String comment,Instant at,Instant recorded){orders.event(a,key,type,actor,result,comment,at,recorded);}
    private WorkflowException invalid(String message){return new WorkflowException(400,10001,message);}
    private WorkflowException conflict(){return new WorkflowException(409,10005,"当前工单状态不允许该操作，请先核对同步结果");}
}
