package com.fudan.reservation.service.reservation.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.reservation.*;
import com.fudan.reservation.dto.resource.StudentRoomQuery;
import com.fudan.reservation.entity.account.*;
import com.fudan.reservation.entity.resource.*;
import com.fudan.reservation.entity.reservation.Reservation;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.account.*;
import com.fudan.reservation.mapper.resource.*;
import com.fudan.reservation.mapper.reservation.ReservationMapper;
import com.fudan.reservation.security.*;
import com.fudan.reservation.service.resource.ResourceService;
import com.fudan.reservation.service.reservation.*;
import com.fudan.reservation.service.violation.ViolationService;
import com.fudan.reservation.service.notification.BookingNotificationService;
import com.fudan.reservation.service.system.ReservationPolicyService;
import com.fudan.reservation.util.*;
import com.fudan.reservation.vo.account.IdentityView;
import com.fudan.reservation.vo.resource.RoomView;
import com.fudan.reservation.vo.reservation.*;
import com.fudan.reservation.vo.violation.RestrictionView;
import org.springframework.beans.BeanUtils;
import org.springframework.dao.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class ReservationServiceImpl implements ReservationService {
    private final ReservationMapper reservations;
    private final AccountMapper accounts;
    private final StudentMapper students;
    private final RoomMapper rooms;
    private final SeatMapper seats;
    private final ResourceService resources;
    private final AccountSessionManager sessions;
    private final ReservationDueService due;
    private final ViolationService violations;
    private final BookingNotificationService notifications;
    private final RoomCodeService codes;
    private final ObjectMapper json;
    private final Clock clock;
    private final TransactionTemplate transactions;
    private final ReservationPolicyService policies;
    private final ManagementAccess access;
    private final com.fudan.reservation.mapper.resource.ClassroomBookingStore classroomBookings;
    public ReservationServiceImpl(ReservationMapper reservations,AccountMapper accounts,StudentMapper students,RoomMapper rooms,SeatMapper seats,
            ResourceService resources,AccountSessionManager sessions,ReservationDueService due,ViolationService violations,
            BookingNotificationService notifications,RoomCodeService codes,ObjectMapper json,Clock clock,PlatformTransactionManager manager,ReservationPolicyService policies,ManagementAccess access,com.fudan.reservation.mapper.resource.ClassroomBookingStore classroomBookings) {
        this.classroomBookings=classroomBookings;
        this.reservations=reservations;this.accounts=accounts;this.students=students;this.rooms=rooms;this.seats=seats;
        this.resources=resources;this.sessions=sessions;this.due=due;this.violations=violations;this.notifications=notifications;
        this.codes=codes;this.json=json;this.clock=clock;this.transactions=new TransactionTemplate(manager);
        this.policies=policies;
        this.access=access;
    }
    private IdentityView student() {
        LoginAccount account=sessions.currentAccount();
        if(!"STUDENT".equals(account.getAccountType())) throw new BusinessException(ErrorCode.FORBIDDEN);
        IdentityView result=accounts.identity(account.getId());
        if(result.getStudentId()==null) throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE);
        if(!"ENABLED".equals(result.getQualificationStatus())) throw new BusinessException(ErrorCode.QUALIFICATION_DISABLED);
        return result;
    }
    private void admin() { if(!"ADMIN".equals(sessions.currentAccount().getAccountType())) throw new BusinessException(ErrorCode.FORBIDDEN); }
    private long id(String value) { Long id=Identifiers.optional(value);if(id==null) throw new BusinessException(ErrorCode.INVALID_PARAMETER);return id; }
    public CalendarView calendar() {student();CalendarView result=new CalendarView();result.setServerTime(clock.instant());result.setAvailableDates(ReservationTime.dates(result.getServerTime()));result.setMaxSingleHours(policies.currentMaxHours());return result;}
    public RestrictionView restriction() {return violations.restriction(id(student().getStudentId()),clock.instant());}
    public List<RoomAvailability> availability(AvailabilityQuery q) {
        power(q.getHasPower());
        IdentityView student=student();LocalDate date=ReservationTime.date(q.getUsageDate());
        Instant start=ReservationTime.instant(q.getStartAt()),end=ReservationTime.instant(q.getEndAt()),now=clock.instant();
        ReservationTime.interval(date,start,end,now);
        ReservationDuration.require(start,end,policies.currentMaxHours());
        StudentRoomQuery candidate=new StudentRoomQuery();candidate.setCampusId(q.getCampusId());candidate.setBuildingId(q.getBuildingId());candidate.setBuildingFloorId(q.getBuildingFloorId());candidate.setStudyRoomId(q.getStudyRoomId());
        List<RoomView> visible=resources.studentRooms(candidate);
        if(visible.isEmpty()) return Collections.emptyList();
        List<Long> roomIds=visible.stream().map(r->id(r.getId())).collect(Collectors.toList());
        List<SeatAvailability> all=reservations.seats(roomIds);
        List<Reservation> occupied=reservations.occupied(roomIds,id(student.getStudentId()),start,end);
        List<com.fudan.reservation.mapper.resource.ClassroomBookingStore.Block> classroomBlocks=classroomBookings.intervals(roomIds,start,end);
        List<RoomAvailability> result=new ArrayList<>();
        for(RoomView room:visible) {
            RoomAvailability row=new RoomAvailability();row.setRoom(room);long total=0,free=0;
            for(SeatAvailability seat:all) if(seat.getStudyRoomId().equals(room.getId())) {
                total++;if(!com.fudan.reservation.mapper.resource.ClassroomBookingStore.overlaps(classroomBlocks,id(room.getId()),start,end) && free(room,seat,student,start,end,date,power(q.getHasPower()),occupied)) free++;
            }
            row.setSeatCount(total);row.setFreeSeatCount(free);result.add(row);
        }
        return result;
    }
    public SeatMapView seatMap(String roomId,IntervalQuery q) {
        power(q.getHasPower());
        IdentityView student=student();RoomView room=resources.studentRoom(roomId);
        LocalDate date=ReservationTime.date(q.getUsageDate());Instant start=ReservationTime.instant(q.getStartAt()),end=ReservationTime.instant(q.getEndAt());
        ReservationTime.interval(date,start,end,clock.instant());
        ReservationDuration.require(start,end,policies.currentMaxHours());
        List<SeatAvailability> list=reservations.seats(Collections.singletonList(id(roomId)));
        List<Reservation> occupied=reservations.occupied(Collections.singletonList(id(roomId)),id(student.getStudentId()),start,end);
        boolean classroomBlocked=classroomBookings.blocked(id(roomId),start,end);
        for(SeatAvailability seat:list) {
            boolean allowed=resourceAllows(room,seat,date,start,end,power(q.getHasPower()));
            seat.setAvailability(!allowed?"UNAVAILABLE":classroomBlocked?"OCCUPIED":free(room,seat,student,start,end,date,power(q.getHasPower()),occupied)?"FREE":"OCCUPIED");
        }
        SeatMapView result=new SeatMapView();result.setRoom(room);result.setUsageDate(date);result.setStartAt(start);result.setEndAt(end);result.setSeats(list);return result;
    }
    public TimeOptionsView timeOptions(String roomId,TimeOptionsQuery q) {
        power(q.getHasPower());
        IdentityView student=student();RoomView room=resources.studentRoom(roomId);LocalDate date=ReservationTime.date(q.getUsageDate());Instant now=clock.instant();
        if(!ReservationTime.dates(now).contains(date)) throw new BusinessException(ErrorCode.INVALID_INTERVAL);
        if(q.getStartHour()!=null && (q.getStartHour()<0 || q.getStartHour()>23)) throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        List<SeatAvailability> list=reservations.seats(Collections.singletonList(id(roomId)));
        if(q.getSeatId()!=null) {
            id(q.getSeatId());list=list.stream().filter(s->s.getId().equals(q.getSeatId())).collect(Collectors.toList());
            if(list.isEmpty()) throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        List<Reservation> occupied=reservations.occupied(Collections.singletonList(id(roomId)),id(student.getStudentId()),ReservationTime.hour(date,0),ReservationTime.hour(date,24));
        List<com.fudan.reservation.mapper.resource.ClassroomBookingStore.Block> classroomBlocks=classroomBookings.intervals(Collections.singletonList(id(roomId)),ReservationTime.hour(date,0),ReservationTime.hour(date,24));
        int maxHours=policies.currentMaxHours();
        TimeOptionsView result=new TimeOptionsView();result.setStudyRoomId(roomId);result.setSeatId(q.getSeatId());result.setUsageDate(date);result.setMaxSingleHours(maxHours);
        List<Integer> starts=new ArrayList<>(),ends=new ArrayList<>();
        for(int start=room.getOpenHour();start<room.getCloseHour();start++) {
            Instant at=ReservationTime.hour(date,start);if(!at.isAfter(now)) continue;
            boolean found=false;
            for(int end=start+1;end<=room.getCloseHour();end++) {
                Instant until=ReservationTime.hour(date,end);boolean can=false;
                if(!ReservationDuration.allows(at,until,maxHours) || com.fudan.reservation.mapper.resource.ClassroomBookingStore.overlaps(classroomBlocks,id(roomId),at,until)) break;
                for(SeatAvailability seat:list) if(free(room,seat,student,at,until,date,power(q.getHasPower()),occupied)) {can=true;break;}
                if(!can) break;
                found=true;if(q.getStartHour()!=null && q.getStartHour()==start) ends.add(end);
            }
            if(found) starts.add(start);
        }
        result.setStartHours(starts);result.setEndHours(ends);return result;
    }
    private Boolean power(String text) {
        if(text==null)return null;
        if(!"true".equals(text) && !"false".equals(text))throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        return Boolean.valueOf(text);
    }
    private boolean resourceAllows(RoomView room,SeatAvailability seat,LocalDate date,Instant start,Instant end,Boolean power) {
        return !room.getMaintenanceBlocked() && "ENABLED".equals(room.getResourceStatus()) && "ENABLED".equals(seat.getResourceStatus())
                && (power==null || power.equals(seat.getHasPower())) && !start.isBefore(ReservationTime.hour(date,room.getOpenHour())) && !end.isAfter(ReservationTime.hour(date,room.getCloseHour()));
    }
    private boolean free(RoomView room,SeatAvailability seat,IdentityView student,Instant start,Instant end,LocalDate date,Boolean power,List<Reservation> occupied) {
        if(!resourceAllows(room,seat,date,start,end,power)) return false;
        for(Reservation r:occupied) if(r.getStartAt().isBefore(end) && r.getEndAt().isAfter(start)
                && (r.getSeatId().toString().equals(seat.getId()) || r.getStudentId().toString().equals(student.getStudentId()))) return false;
        return true;
    }
    private ReservationView base(ReservationView view) {ReservationView result=new ReservationView();BeanUtils.copyProperties(view,result);return result;}
    private void validateQuery(ReservationQuery q,boolean isAdmin) {
        if(q.getUsageDate()!=null) ReservationTime.date(q.getUsageDate());
        if(q.getScope()!=null && !Arrays.asList("ALL","UPCOMING","HISTORY").contains(q.getScope())) throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        if(isAdmin) {
            if(q.getScope()!=null) throw new BusinessException(ErrorCode.INVALID_PARAMETER);
            Identifiers.optional(q.getStudyRoomId());Identifiers.optional(q.getSeatId());Identifiers.optional(q.getStudentId());
            if(q.getKeyword()!=null && q.getKeyword().codePointCount(0,q.getKeyword().length())>100) throw new BusinessException(ErrorCode.INVALID_PARAMETER);
            if(q.getStatus()!=null && !Arrays.asList("RESERVED","SIGNED","COMPLETED","CANCELLED").contains(q.getStatus())) throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        } else if(q.getKeyword()!=null || q.getStatus()!=null || q.getStudyRoomId()!=null || q.getSeatId()!=null || q.getStudentId()!=null) throw new BusinessException(ErrorCode.INVALID_PARAMETER);
    }
    public PageResult<ReservationView> mine(ReservationQuery q) {
        long student=id(student().getStudentId());validateQuery(q,false);
        List<ReservationView> list=reservations.list(q,student,null,null,((long)q.getPageNo()-1)*q.getPageSize(),null).stream().map(this::base).collect(Collectors.toList());
        return new PageResult<>(list,reservations.count(q,student,null,null,null),q.getPageNo(),q.getPageSize());
    }
    public ReservationView mine(String reservationId) {
        IdentityView student=student();ReservationView result=reservations.view(id(reservationId));
        if(result==null || !result.getStudentId().equals(student.getStudentId())) throw new BusinessException(ErrorCode.NOT_FOUND);return result;
    }
    public PageResult<AdminReservationView> adminList(ReservationQuery q) {
        admin();access.require("reservation.read");validateQuery(q,true);String pattern=q.getKeyword()==null?null:"%"+q.getKeyword().replace("!","!!").replace("%","!%").replace("_","!_")+"%";
        Long exact=null;try {exact=Identifiers.optional(q.getKeyword());} catch(BusinessException ignored) { /* 非ID关键词仍匹配文字字段。 */ }
        Long student=Identifiers.optional(q.getStudentId());
        List<Long> scope=access.roomIds("reservation.read");
        return new PageResult<>(reservations.list(q,student,pattern,exact,((long)q.getPageNo()-1)*q.getPageSize(),scope),reservations.count(q,student,pattern,exact,scope),q.getPageNo(),q.getPageSize());
    }
    public AdminReservationView adminDetail(String reservationId) {admin();access.require("reservation.read");AdminReservationView view=reservations.adminView(id(reservationId));if(view==null) throw new BusinessException(ErrorCode.NOT_FOUND);access.requireRoom("reservation.read",id(view.getStudyRoomId()));return view;}
    public Creation create(String rawKey,ReservationCreateInput input) {
        IdentityView student=student();long studentId=id(student.getStudentId()),seatId=id(input.getSeatId());
        LocalDate date=ReservationTime.date(input.getUsageDate());Instant start=ReservationTime.instant(input.getStartAt()),end=ReservationTime.instant(input.getEndAt());
        if(rawKey==null || !rawKey.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")) throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        byte[] key=Digests.sha256(rawKey.toLowerCase(Locale.ROOT)),payload;
        try {payload=Digests.sha256(json.writeValueAsString(Arrays.asList(Long.toString(studentId),Long.toString(seatId),date.toString(),ReservationTime.canonical(start),ReservationTime.canonical(end))));}
        catch(Exception failure) {throw new BusinessException(ErrorCode.INVALID_PARAMETER);}
        Reservation existing=reservations.byKey(studentId,key);
        if(existing!=null) return replay(existing,payload);
        Seat observed=seats.selectById(seatId);if(observed==null) throw new BusinessException(ErrorCode.NOT_FOUND);
        resources.studentRoom(observed.getStudyRoomId().toString());
        if("ARCHIVED".equals(observed.getResourceStatus()))throw new BusinessException(ErrorCode.NOT_FOUND);
        while(true) {
            due.catchUpFor(studentId,seatId,clock.instant());
            try {
                return write(() -> {
                    // 参数共享锁与管理员更新串行化；只限制新单，原幂等回放不重新判时长。
                    int maxHours=policies.lockedMaxHours();
                    StudyRoom room=rooms.share(observed.getStudyRoomId());Seat seat=seats.share(seatId);
                    LoginAccount account=accounts.lock(id(student.getAccountId()));StudentProfile profile=students.lock(studentId);
                    verifyCurrent(account,profile,student);
                    Reservation found=reservations.byKey(studentId,key);if(found!=null) return replay(found,payload);
                    if (room != null && rooms.hasMaintenance(room.getId())) throw new BusinessException(ErrorCode.RESOURCE_MAINTENANCE);
                    if (room != null && classroomBookings.blocked(room.getId(),start,end)) throw new BusinessException(ErrorCode.CLASSROOM_OCCUPIED);
                    Instant now=clock.instant();if(reservations.overdue(studentId,seatId,now)>0) throw new CatchUpRequired();
                    if(Boolean.TRUE.equals(account.getMustChangePassword())) throw new BusinessException(ErrorCode.PASSWORD_CHANGE_REQUIRED);
                    if(violations.restriction(studentId,now).getIsSuspended()) throw new BusinessException(ErrorCode.SUSPENDED);
                    ReservationTime.interval(date,start,end,now);
                    ReservationDuration.require(start,end,maxHours);
                    if(room==null || seat==null || "ARCHIVED".equals(seat.getResourceStatus()) || "ARCHIVED".equals(room.getResourceStatus())
                            || "DEPARTMENT".equals(room.getRoomType()) && !room.getDepartmentId().equals(profile.getDepartmentId())) throw new BusinessException(ErrorCode.NOT_FOUND);
                    if(!"ENABLED".equals(room.getResourceStatus()) || !"ENABLED".equals(seat.getResourceStatus()) || start.isBefore(ReservationTime.hour(date,room.getOpenHour())) || end.isAfter(ReservationTime.hour(date,room.getCloseHour()))) throw new BusinessException(ErrorCode.INVALID_INTERVAL);
                    if(reservations.studentConflict(studentId,start,end)>0) throw new BusinessException(ErrorCode.STUDENT_OVERLAP);
                    if(reservations.seatConflict(seatId,start,end)>0) throw new BusinessException(ErrorCode.SEAT_OCCUPIED);
                    Reservation r=new Reservation();r.setStudentId(studentId);r.setStudyRoomId(room.getId());r.setSeatId(seatId);r.setUsageDate(date);r.setStartAt(start);r.setEndAt(end);r.setStatus("RESERVED");r.setRequestKeyHash(key);r.setRequestPayloadHash(payload);r.setCreatedAt(now);r.setUpdatedAt(now);
                    reservations.insert(r);List<Instant> hours=new ArrayList<>();for(Instant hour=start;hour.isBefore(end);hour=hour.plusSeconds(3600))hours.add(hour);
                    reservations.allocate(r.getId(),studentId,seatId,hours);
                    if(now.equals(start.minusSeconds(900))) notifications.send(r,"BEFORE_REMINDER",now);
                    return new Creation(reservations.view(r.getId()),true);
                });
            } catch(CatchUpRequired retry) { /* 完整释放创建锁后，再独立补齐并重新校验。 */ }
            catch(DuplicateKeyException conflict) {
                Reservation found=reservations.byKey(studentId,key);if(found!=null)return replay(found,payload);
                if(reservations.studentConflict(studentId,start,end)>0)throw new BusinessException(ErrorCode.STUDENT_OVERLAP);
                throw new BusinessException(ErrorCode.SEAT_OCCUPIED);
            }
        }
    }
    private Creation replay(Reservation reservation,byte[] payload) {
        if(!Arrays.equals(reservation.getRequestPayloadHash(),payload)) throw new BusinessException(ErrorCode.CONFLICT,"同一提交标识不能用于不同预约内容",null);
        return new Creation(reservations.view(reservation.getId()),false);
    }
    private void verifyCurrent(LoginAccount account,StudentProfile profile,IdentityView identity) {
        // 重新核对Token绑定版本，避免等待事务锁时凭据或资格已经失效。
        sessions.currentAccount();
        if(account==null || profile==null || !account.getId().equals(profile.getAccountId()) || !profile.getAccountId().toString().equals(identity.getAccountId())) throw new BusinessException(ErrorCode.NOT_AUTHENTICATED);
        if(!"ENABLED".equals(profile.getQualificationStatus())) throw new BusinessException(ErrorCode.QUALIFICATION_DISABLED);
    }
    public ReservationView cancel(String reservationId) {
        IdentityView student=student();long reservation=id(reservationId);mine(reservationId);due.catchUpFor(id(student.getStudentId()),null,clock.instant());
        return write(() -> {
            LoginAccount account=accounts.lock(id(student.getAccountId()));StudentProfile profile=students.lock(id(student.getStudentId()));verifyCurrent(account,profile,student);
            Reservation r=reservations.lock(reservation);if(r==null || !r.getStudentId().toString().equals(student.getStudentId())) throw new BusinessException(ErrorCode.NOT_FOUND);
            if("CANCELLED".equals(r.getStatus())) return reservations.view(reservation);
            Instant now=clock.instant();
            if(!now.isBefore(r.getStartAt())) throw new BusinessException(ErrorCode.CANCELLATION_CLOSED);
            r.setStatus("CANCELLED");r.setCancelledAt(now);r.setCancelReason("STUDENT");reservations.cancel(r);
            reservations.release(reservation);return reservations.view(reservation);
        });
    }
    public ReservationView signIn(String reservationId,SignInInput input) {
        if(input.getCode()==null || !input.getCode().matches("[0-9]{6}"))throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        IdentityView student=student();ReservationView observed=mine(reservationId);due.catchUpFor(id(student.getStudentId()),null,clock.instant());
        // 失败次数属于Redis安全状态，业务失败不会回滚次数；成功状态仍在数据库事务内写入。
        return write(() -> {
            StudyRoom room=rooms.share(id(observed.getStudyRoomId()));Seat seat=seats.share(id(observed.getSeatId()));
            LoginAccount account=accounts.lock(id(student.getAccountId()));StudentProfile profile=students.lock(id(student.getStudentId()));verifyCurrent(account,profile,student);
            Reservation r=reservations.lock(id(reservationId));
            if(r.getSignedAt()!=null) return reservations.view(r.getId());
            Instant now=clock.instant();
            if(!"RESERVED".equals(r.getStatus()) || now.isBefore(r.getStartAt().minusSeconds(900)) || !now.isBefore(r.getStartAt().plusSeconds(900)) || !isOpen(room,now) || !"ENABLED".equals(seat.getResourceStatus())) throw new BusinessException(ErrorCode.SIGN_IN_CLOSED);
            long remaining=codes.attempt(r.getStudentId(),r.getId(),"CHECK");if(remaining>0) throw cooling(remaining);
            if(!input.getCode().equals(codes.code(room.getId(),now))) {
                long cooldown=codes.attempt(r.getStudentId(),r.getId(),"FAIL");if(cooldown>0)throw cooling(cooldown);throw new BusinessException(ErrorCode.INVALID_ROOM_CODE);
            }
            reservations.sign(r.getId(),now,"MANUAL");codes.attempt(r.getStudentId(),r.getId(),"CLEAR");return reservations.view(r.getId());
        });
    }
    private BusinessException cooling(long seconds) {return new BusinessException(ErrorCode.RATE_LIMITED,"签到码错误次数过多，请稍后重试",Collections.singletonMap("retryAfterSeconds",seconds));}
    private boolean isOpen(StudyRoom room, Instant now) {
        int hour = now.atZone(ReservationTime.ZONE).getHour();
        return room != null && "ENABLED".equals(room.getResourceStatus()) && !rooms.hasMaintenance(room.getId())
                && hour >= room.getOpenHour() && hour < room.getCloseHour();
    }
    public DisplayView display(String roomId) {
        StudyRoom room=rooms.selectById(id(roomId));if(room==null)throw new BusinessException(ErrorCode.NOT_FOUND);
        Instant now=clock.instant();DisplayView result=new DisplayView();result.setStudyRoomId(roomId);result.setName(room.getName());result.setServerTime(now);result.setDate(now.atZone(ReservationTime.ZONE).toLocalDate());
        boolean open=isOpen(room,now);result.setCode(open?codes.code(room.getId(),now):null);result.setMessage(open?"当前小时签到码":"已闭门，不可预约");return result;
    }
    private <T> T write(java.util.function.Supplier<T> action) {
        return transactions.execute(tx -> {
            try {return action.get();}
            catch(DuplicateKeyException conflict) {throw conflict;}
            catch(DataAccessException failure) {throw new BusinessException(ErrorCode.EXECUTION_FAILED);}
        });
    }
    private static class CatchUpRequired extends RuntimeException {}
}
