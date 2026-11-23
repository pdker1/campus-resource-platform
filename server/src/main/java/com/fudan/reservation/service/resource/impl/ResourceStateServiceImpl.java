package com.fudan.reservation.service.resource.impl;
import com.fudan.reservation.entity.account.*;
import com.fudan.reservation.entity.resource.*;
import com.fudan.reservation.entity.reservation.Reservation;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.account.*;
import com.fudan.reservation.mapper.resource.*;
import com.fudan.reservation.mapper.reservation.ReservationMapper;
import com.fudan.reservation.mapper.audit.OperationLogMapper;
import com.fudan.reservation.security.AccountSessionManager;
import com.fudan.reservation.service.resource.ResourceStateService;
import com.fudan.reservation.service.reservation.*;
import com.fudan.reservation.util.*;
import com.fudan.reservation.vo.resource.*;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.*;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;
@Service
public class ResourceStateServiceImpl implements ResourceStateService {
    private final com.fudan.reservation.security.ManagementAccess access;
    private final RoomMapper rooms;private final SeatMapper seats;private final AccountMapper accounts;private final ReservationMapper reservations;
    private final AccountSessionManager sessions;private final OperationLogMapper audit;private final ReservationDueService due;
    private final ReservationCancellationService cancellations;private final Clock clock;private final TransactionTemplate tx;
    public ResourceStateServiceImpl(RoomMapper rooms,SeatMapper seats,AccountMapper accounts,ReservationMapper reservations,AccountSessionManager sessions,OperationLogMapper audit,ReservationDueService due,ReservationCancellationService cancellations,Clock clock,PlatformTransactionManager manager,com.fudan.reservation.security.ManagementAccess access) {
        this.access=access;
        this.rooms=rooms;this.seats=seats;this.accounts=accounts;this.reservations=reservations;this.sessions=sessions;this.audit=audit;this.due=due;this.cancellations=cancellations;this.clock=clock;this.tx=new TransactionTemplate(manager);tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }
    public RoomView roomStatus(String id,String status) {change(id,null,status);return rooms.view(number(id));}
    public SeatView seatStatus(String id,String status) {
        Seat seat=seats.selectById(number(id));if(seat==null)throw new BusinessException(ErrorCode.NOT_FOUND);
        change(seat.getStudyRoomId().toString(),id,status);return seats.view(number(id));
    }
    private long number(String raw) {Long id=Identifiers.optional(raw);if(id==null)throw new BusinessException(ErrorCode.INVALID_PARAMETER);return id;}
    private void change(String roomId,String seatId,String status) {
        LoginAccount admin=sessions.currentAccount();if(!"ADMIN".equals(admin.getAccountType()))throw new BusinessException(ErrorCode.FORBIDDEN);
        if(!Arrays.asList("ENABLED","DISABLED","ARCHIVED").contains(status))throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        long room=number(roomId);access.requireRoom("resource.manage",room);Long seat=seatId==null?null:number(seatId);
        while(true) {
            for(StudentProfile target:reservations.affectedStudents(seat==null?room:null,seat))due.catchUpFor(target.getId(),null,clock.instant());
            try {tx.execute(transaction->{
                try {
                    StudyRoom parent=seat==null?rooms.lock(room):rooms.share(room);
                    if(parent==null)throw new BusinessException(ErrorCode.NOT_FOUND);
                    Seat child=seat==null?null:seats.lock(seat);
                    if(seat!=null && child==null)throw new BusinessException(ErrorCode.NOT_FOUND);
                    String old=child==null?parent.getResourceStatus():child.getResourceStatus();
                    if(status.equals(old))return null;
                    if("ARCHIVED".equals(old) || "ARCHIVED".equals(parent.getResourceStatus()))throw new BusinessException(ErrorCode.RESOURCE_ARCHIVED);
                    List<Seat> children=seat==null && "ARCHIVED".equals(status)?seats.lockRoom(room):Collections.emptyList();
                    List<StudentProfile> affected=reservations.affectedStudents(seat==null?room:null,seat);
                    for(StudentProfile target:affected)accounts.lock(target.getAccountId());
                    sessions.currentAccount();Instant now=clock.instant();
                    for(StudentProfile target:affected)if(due.hasDue(target.getId(),now))throw new CatchUpRequired();
                    if(child==null)rooms.changeStatus(room,status,"ARCHIVED".equals(status)?now:null);
                    else seats.changeStatus(seat,status,"ARCHIVED".equals(status)?now:null);
                    for(Seat item:children)if(!"ARCHIVED".equals(item.getResourceStatus()))seats.changeStatus(item.getId(),"ARCHIVED",now);
                    if(!"ENABLED".equals(status)) {
                        List<Reservation> active=reservations.lockAffected(seat==null?room:null,seat);
                        Set<Long> locked=affected.stream().map(StudentProfile::getId).collect(Collectors.toSet());
                        if(active.stream().anyMatch(r->!locked.contains(r.getStudentId())))throw new CatchUpRequired();
                        cancellations.cancelAll(active,"RESOURCE_DISABLED",now);
                        audit.insertManagement(admin.getId(),"ARCHIVED".equals(status)?"ARCHIVE_RESOURCE":"DISABLE_RESOURCE",child==null?"ROOM":"SEAT",child==null?room:seat,child==null?parent.getName():child.getSeatCode(),null,Digests.sha256("RESOURCE_STATE:"+UUID.randomUUID()),now);
                    }
                    return null;
                }catch(DataAccessException failure) {throw new BusinessException(ErrorCode.EXECUTION_FAILED);}
            });return;} catch(CatchUpRequired retry) { /* 回滚资源修改，释放全部锁后独立补齐，不倒序扩展账号锁。 */ }
        }
    }
    private static class CatchUpRequired extends RuntimeException {}
}
