package com.fudan.reservation.service.resource.impl;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.resource.*;
import com.fudan.reservation.entity.account.LoginAccount;
import com.fudan.reservation.entity.resource.*;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.account.AccountMapper;
import com.fudan.reservation.mapper.audit.OperationLogMapper;
import com.fudan.reservation.mapper.resource.*;
import com.fudan.reservation.security.AccountSessionManager;
import com.fudan.reservation.service.resource.ResourceService;
import com.fudan.reservation.util.*;
import com.fudan.reservation.vo.account.IdentityView;
import com.fudan.reservation.vo.resource.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.math.BigInteger;
import java.time.Instant;
import java.util.*;
import java.util.regex.*;

@Service
public class ResourceServiceImpl implements ResourceService {
    private final com.fudan.reservation.security.ManagementAccess access;
    private final DictionaryMapper dictionary;
    private final RoomMapper rooms;
    private final SeatMapper seats;
    private final AccountMapper accounts;
    private final AccountSessionManager sessions;
    private final OperationLogMapper audit;
    private final ObjectMapper json;

    public ResourceServiceImpl(DictionaryMapper dictionary,RoomMapper rooms,SeatMapper seats,AccountMapper accounts,
                               AccountSessionManager sessions,OperationLogMapper audit,ObjectMapper json,com.fudan.reservation.security.ManagementAccess access) {
        this.access=access;
        this.dictionary=dictionary; this.rooms=rooms; this.seats=seats; this.accounts=accounts;
        this.sessions=sessions; this.audit=audit; this.json=json;
    }
    public List<CampusView> campuses() { return dictionary.campuses(); }
    public List<BuildingView> buildings(String campusId) {
        Long id=Identifiers.optional(campusId); if(id!=null) requireCampus(id);
        return dictionary.buildings(id);
    }
    public List<FloorView> floors(String buildingId) {
        Long id=Identifiers.optional(buildingId); if(id!=null) requireBuilding(id);
        return dictionary.floors(id);
    }
    public List<DepartmentView> departments() { return dictionary.departments(); }

    public PageResult<RoomView> rooms(RoomQuery query) {
        requireAdmin(); access.require("resource.read");
        java.util.List<Long> scope=access.roomIds("resource.read");
        Long campus=Identifiers.optional(query.getCampusId()),building=Identifiers.optional(query.getBuildingId());
        Long floor=Identifiers.optional(query.getBuildingFloorId()), department=Identifiers.optional(query.getDepartmentId());
        validateLocation(campus,building,floor);
        if(department!=null) requireDepartment(department);
        String keyword=literalPattern(query.getKeyword());
        long total=rooms.count(keyword,query.getRoomType(),campus,building,floor,department,query.getResourceStatus(),scope);
        return new PageResult<>(rooms.list(keyword,query.getRoomType(),campus,building,floor,department,query.getResourceStatus(),query.getPageSize(),
                ((long)query.getPageNo()-1)*query.getPageSize(),scope),total,query.getPageNo(),query.getPageSize());
    }
    private static String literalPattern(String keyword) {
        return keyword==null?null:"%"+keyword.replace("!","!!").replace("%","!%").replace("_","!_")+"%";
    }
    public RoomView room(String id) { requireAdmin(); access.requireRoom("resource.read",number(id)); return requireRoom(number(id)); }

    @Transactional
    public RoomView createRoom(RoomCreateInput input) {
        requireAdmin(); access.requireGlobal("resource.manage");
        validateHours(input.getOpenHour(),input.getCloseHour());
        Long floor=Identifiers.optional(input.getBuildingFloorId()), department=Identifiers.optional(input.getDepartmentId());
        if(floor==null) throw invalid("buildingFloorId","所有空间须选择所属校区、楼宇及楼层");
        FloorView location=requireFloor(floor);
        if("PUBLIC".equals(input.getRoomType())) {
            if(department!=null) throw invalid("departmentId","公共空间不能填写所属院系");
            floorNumber(location.getFloorLabel());
        } else {
            if(department==null) throw invalid("departmentId","院系空间须选择所属院系");
            requireDepartment(department);
        }
        StudyRoom room=new StudyRoom();
        room.setName(input.getName()); room.setRoomType(input.getRoomType()); room.setBuildingFloorId(floor);
        room.setDepartmentId(department); room.setLocationDescription(input.getLocationDescription());
        room.setOpenHour(input.getOpenHour()); room.setCloseHour(input.getCloseHour()); room.setResourceStatus("ENABLED");
        rooms.insert(room);
        return requireRoom(room.getId());
    }
    @Transactional
    public RoomView updatePolicy(String id,PolicyInput input) {
        access.requireRoom("resource.manage",number(id));
        if(input.getOpenHour()==null && input.getCloseHour()==null) throw invalid("openHour","请至少提供开放时间或关闭时间一项");
        StudyRoom room=rooms.lock(number(id));
        if(room==null) throw new BusinessException(ErrorCode.NOT_FOUND);
        LoginAccount admin=requireAdmin();
        if("ARCHIVED".equals(room.getResourceStatus())) throw new BusinessException(ErrorCode.RESOURCE_ARCHIVED);
        int open=input.getOpenHour()==null?room.getOpenHour():input.getOpenHour();
        int close=input.getCloseHour()==null?room.getCloseHour():input.getCloseHour();
        validateHours(open,close);
        if(rooms.excludedReservations(room.getId(),open,close)>0) throw new BusinessException(ErrorCode.POLICY_CONFLICT);
        if(open==room.getOpenHour() && close==room.getCloseHour()) return requireRoom(room.getId());
        Map<String,Object> details=new LinkedHashMap<>();
        details.put("before",hours(room.getOpenHour(),room.getCloseHour())); details.put("after",hours(open,close));
        String encoded;
        try { encoded=json.writeValueAsString(details); } catch(JsonProcessingException failure) { throw new IllegalStateException("Cannot encode policy audit"); }
        rooms.updateHours(room.getId(),open,close);
        audit.insertRoomHours(admin.getId(),room.getId(),room.getName(),encoded,
                Digests.sha256("UPDATE_ROOM_RULES:"+UUID.randomUUID()),Instant.now());
        return requireRoom(room.getId());
    }
    private Map<String,Integer> hours(int open,int close) {
        Map<String,Integer> value=new LinkedHashMap<>(); value.put("openHour",open); value.put("closeHour",close); return value;
    }
    public List<SeatView> seats(String roomId,String status) {
        requireAdmin(); long id=number(roomId); access.requireRoom("resource.read",id); requireRoom(id);
        if(status!=null && !Arrays.asList("ENABLED","DISABLED","ARCHIVED").contains(status)) throw invalid("resourceStatus","资源状态不正确");
        return seats.list(id,status);
    }
    public SeatView seat(String id) {
        requireAdmin(); SeatView seat=seats.view(number(id));
        if(seat==null) throw new BusinessException(ErrorCode.NOT_FOUND); access.requireRoom("resource.read",Long.parseLong(seat.getStudyRoomId())); return seat;
    }
    @Transactional
    public SeatView createSeat(String roomId,SeatCreateInput input) {
        access.requireRoom("resource.manage",number(roomId));
        // 先锁空间，再插入座位，防止未来的空间注销与登记交错。
        StudyRoom room=rooms.lock(number(roomId)); requireAdmin();
        if(room==null) throw new BusinessException(ErrorCode.NOT_FOUND);
        if("ARCHIVED".equals(room.getResourceStatus())) throw new BusinessException(ErrorCode.RESOURCE_ARCHIVED);
        String code;
        if("PUBLIC".equals(room.getRoomType())) {
            if(input.getSeatCode()!=null) throw invalid("seatCode","公共空间座位号由服务端生成，请勿提交自填编号");
            if(input.getRowNo()>26 || input.getColumnNo()>99) throw invalid("rowNo","公共空间行号范围1—26，列号范围1—99");
            code=Character.toString((char)('A'+input.getRowNo()-1))+floorNumber(requireFloor(room.getBuildingFloorId()).getFloorLabel())
                    +String.format(Locale.ROOT,"%02d",input.getColumnNo());
        } else {
            code=input.getSeatCode();
            if(code==null || code.trim().isEmpty()) throw invalid("seatCode","院系空间须填写座位号");
        }
        Seat seat=new Seat(); seat.setStudyRoomId(room.getId()); seat.setSeatCode(code);
        seat.setRowNo(input.getRowNo()); seat.setColumnNo(input.getColumnNo()); seat.setHasPower(input.getHasPower()); seat.setResourceStatus("ENABLED");
        try { seats.insert(seat); }
        catch(DuplicateKeyException duplicate) { throw new BusinessException(ErrorCode.SEAT_CONFLICT); }
        return seats.view(seat.getId());
    }
    public List<RoomView> studentRooms(StudentRoomQuery query) {
        IdentityView student=student();
        Long campus=Identifiers.optional(query.getCampusId()),building=Identifiers.optional(query.getBuildingId()),floor=Identifiers.optional(query.getBuildingFloorId());
        validateLocation(campus,building,floor);
        Long room=Identifiers.optional(query.getStudyRoomId());
        if(room!=null) requireStudentRoom(room,student);
        return rooms.candidates(Long.parseLong(student.getDepartmentId()),campus,building,floor,room);
    }
    public RoomView studentRoom(String id) { return requireStudentRoom(number(id),student()); }
    private RoomView requireStudentRoom(long id,IdentityView student) {
        RoomView room=requireRoom(id);
        if("ARCHIVED".equals(room.getResourceStatus()) || "DEPARTMENT".equals(room.getRoomType()) && !student.getDepartmentId().equals(room.getDepartmentId()))
            throw new BusinessException(ErrorCode.NOT_FOUND);
        if (room.getMaintenanceBlocked()) throw new BusinessException(ErrorCode.RESOURCE_MAINTENANCE);
        return room;
    }
    private IdentityView student() {
        LoginAccount account=sessions.currentAccount();
        if(!"STUDENT".equals(account.getAccountType())) throw new BusinessException(ErrorCode.FORBIDDEN);
        IdentityView student=accounts.identity(account.getId());
        if(student.getDepartmentId()==null) throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE);
        return student;
    }
    private LoginAccount requireAdmin() {
        LoginAccount account=sessions.currentAccount();
        if(!"ADMIN".equals(account.getAccountType())) throw new BusinessException(ErrorCode.FORBIDDEN); return account;
    }
    private RoomView requireRoom(long id) { RoomView room=rooms.view(id); if(room==null) throw new BusinessException(ErrorCode.NOT_FOUND); return room; }
    private void validateHours(int open,int close) { if(open<0 || open>23 || close<1 || close>24 || open>=close) throw invalid("closeHour","关闭时间须晚于开放时间，且在同一自然日内，最晚24:00"); }
    private String floorNumber(String label) {
        Matcher match=Pattern.compile("([0-9]+)F").matcher(label);
        if(!match.matches()) throw invalid("buildingFloorId","请选择预置的数字楼层");
        String number=new BigInteger(match.group(1)).toString();
        if(number.length()>17) throw invalid("buildingFloorId","楼层编号不能生成合法的公共座位号");
        return number;
    }
    private CampusView requireCampus(long id) { CampusView campus=dictionary.campus(id); if(campus==null) throw new BusinessException(ErrorCode.NOT_FOUND); return campus; }
    private BuildingView requireBuilding(long id) { BuildingView building=dictionary.building(id); if(building==null) throw new BusinessException(ErrorCode.NOT_FOUND); requireCampus(Long.parseLong(building.getCampusId())); return building; }
    private FloorView requireFloor(long id) { FloorView floor=dictionary.floor(id); if(floor==null) throw new BusinessException(ErrorCode.NOT_FOUND); requireBuilding(Long.parseLong(floor.getBuildingId())); return floor; }
    private void requireDepartment(long id) { if(dictionary.department(id)==null) throw new BusinessException(ErrorCode.NOT_FOUND); }
    private void validateLocation(Long campus,Long building,Long floor) {
        if(campus!=null) requireCampus(campus);
        BuildingView b=building==null?null:requireBuilding(building);
        if(b!=null && campus!=null && !campus.toString().equals(b.getCampusId())) throw invalid("buildingId","楼宇不属于所选校区");
        FloorView f=floor==null?null:requireFloor(floor);
        if(f!=null) {
            if(building!=null && !building.toString().equals(f.getBuildingId())) throw invalid("buildingFloorId","楼层不属于所选楼宇");
            BuildingView actual=requireBuilding(Long.parseLong(f.getBuildingId()));
            if(campus!=null && !campus.toString().equals(actual.getCampusId())) throw invalid("buildingFloorId","楼层不属于所选校区");
        }
    }
    private long number(String value) { Long id=Identifiers.optional(value); if(id==null) throw new BusinessException(ErrorCode.INVALID_PARAMETER); return id; }
    private BusinessException invalid(String field,String message) {
        Map<String,String> detail=new LinkedHashMap<>();detail.put("field",field);detail.put("message",message);
        return new BusinessException(ErrorCode.INVALID_PARAMETER,"参数校验失败",Collections.singletonMap("fieldErrors",Collections.singletonList(detail)));
    }
}
