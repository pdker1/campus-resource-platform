package app.library.controller;

import app.library.dao.*;
import app.library.entity.library.*;
import app.library.entity.receive.*;
import app.library.entity.user.*;
import app.library.exceptions.MyException;
import app.library.service.WebReservationService;
import app.library.service.library.*;
import app.library.service.receive.ReceiveService;
import app.library.service.user.UserInfoService;
import app.library.util.ResMap;
import lombok.Data;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.data.domain.PageRequest;
import org.springframework.web.bind.annotation.*;
import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import javax.validation.constraints.*;
import java.util.*;
import java.time.*;

@RestController
@RequestMapping("student")
public class StudentController {
    @Resource private HttpServletRequest request;
    @Resource private UserSchoolDao memberships;
    @Resource private SchoolService schools;
    @Resource private LibraryRoomDao rooms;
    @Resource private LibraryDao libraries;
    @Resource private LibraryRoomService roomService;
    @Resource private ReceiveItemDao bookings;
    @Resource private ReceiveService reservations;
    @Resource private WebReservationService webReservations;
    @Resource private app.library.service.RoomRestrictions restrictions;
    @Resource private UserInfoService profiles;
    @Resource private SchoolNotificationService notifications;
    @Resource private LibraryFeedbackService feedback;
    @Resource private JdbcTemplate jdbc;
    @Resource private app.library.service.WebFastService fast;
    @Resource private app.library.service.DepartmentCatalog departments;

    private String userId() { return (String) request.getAttribute("userId"); }
    private String schoolId() throws MyException {
        UserSchool membership = memberships.queryByUserId(userId());
        if (membership == null) throw new MyException("请先绑定学校");
        return membership.getSchoolId();
    }
    private void checkRoom(String id) throws MyException {
        LibraryRoom room = rooms.queryById(id);
        Library library = room == null ? null : libraries.queryById(room.getLibraryId());
        if (library == null || !schoolId().equals(library.getSchoolId())) throw new MyException(403, "无权访问该阅览室");
    }
    @GetMapping("school") public Object school() throws MyException { return schools.queryById(schoolId()); }
    @GetMapping("fast") public Object fast() { return fast.get(userId()); }
    @Data public static class Fast { private String seatId; @NotNull private Boolean open; }
    @PutMapping("fast") public Object fast(@Valid @RequestBody Fast input) throws MyException { return fast.save(userId(),input.seatId,input.open); }
    @GetMapping("rooms") public Object rooms(String libraryId) throws MyException {
        Library library = libraries.queryById(libraryId);
        if (library == null || !schoolId().equals(library.getSchoolId())) throw new MyException(403, "无权访问该馆");
        return ResMap.ok(rooms.queryByLibraryId(libraryId));
    }
    @GetMapping("seats") public Object seats(String roomId, @RequestParam Boolean today, @RequestParam Integer idx) throws MyException {
        if (idx < 0 || idx > 6) throw new MyException("时段无效");
        checkRoom(roomId);
        Map<String, Object> result = roomService.queryById(roomId);
        LibraryRoom room = (LibraryRoom) result.get("data");
        if (restrictions.blocked(roomId)) {
            room.setLibrarySeats(Collections.emptyList());
            result.put("maintenance", true);
            return result;
        }
        java.sql.Date day = java.sql.Date.valueOf(LocalDate.now().plusDays(today ? 0 : 1));
        List<String> occupied = jdbc.queryForList("SELECT seat_id FROM receive_item WHERE room_id=? AND receive_date=? AND time_idx=?", String.class, roomId, day, idx);
        for (LibrarySeat seat : room.getLibrarySeats()) seat.setRed(occupied.contains(seat.getSeatId()));
        return result;
    }
    @GetMapping("reservations") public Object reservations() throws MyException {
        Map<String,Object> result = reservations.queryAll(userId());
        result.put("maintenanceRooms", restrictions.affectedRooms(userId()));
        return result;
    }
    @PostMapping("reservations") public Object reserve(@RequestBody List<ReceiveItemPost> input) throws MyException { return webReservations.reserve(input, userId()); }
    @GetMapping("attendance") public Object attendance() {
        return ResMap.ok(jdbc.queryForList("SELECT receive_id AS receiveId,status,seconds FROM web_attendance WHERE user_id=?",userId()));
    }
    @Data public static class Attendance { @NotBlank private String action; }
    @PostMapping("reservations/{id}/attendance") public Object attendance(@PathVariable String id,@Valid @RequestBody Attendance input) throws MyException {
        return webReservations.attendance(userId(),id,input.action);
    }
    @DeleteMapping("reservations/{id}") public Object cancel(@PathVariable String id) throws MyException {
        ReceiveItem item = bookings.queryById(id);
        if (item == null || !userId().equals(item.getUserId())) throw new MyException(403, "无权取消该预约");
        return reservations.cancel(userId(), id);
    }
    @GetMapping("profile") public Object profile() {
        UserInfo profile = profiles.query(userId());
        profile.setDepartment(jdbc.queryForObject("SELECT department FROM web_account WHERE user_id=?",String.class,userId()));
        profile.setSessionKey(null); profile.setOpenid(null);
        return ResMap.ok(profile);
    }
    @Data public static class Profile {
        @NotBlank @Size(max=30) private String name;
        @Size(max=60,message="所属系最多60字") private String department;
    }
    @org.springframework.transaction.annotation.Transactional(rollbackFor=Exception.class)
    @PutMapping("profile") public Object profile(@Valid @RequestBody Profile input) throws MyException {
        String existing=jdbc.queryForObject("SELECT department FROM web_account WHERE user_id=?",String.class,userId());
        String selected=departments.normalize(input.department,existing);
        UserInfo profile = new UserInfo(); profile.setUserId(userId()); profile.setNickName(input.name.trim());
        profiles.update(profile);
        if (selected!=null) jdbc.update("UPDATE web_account SET department=? WHERE user_id=?",selected,userId());
        return ResMap.ok();
    }
    @GetMapping("notifications") public Object notifications() throws MyException {
        SchoolNotification filter = new SchoolNotification(); filter.setSchoolId(schoolId());
        return ResMap.ok(notifications.queryByPage(filter, PageRequest.of(0, 100)));
    }
    @Data public static class Feedback {
        @NotBlank @Size(max=50) private String title;
        @NotBlank @Size(max=2000) private String context;
    }
    @GetMapping("feedback") public Object feedback() throws MyException {
        LibraryFeedback filter = new LibraryFeedback(); filter.setSchoolId(schoolId()); filter.setUserId(userId());
        return ResMap.ok(feedback.queryByPage(filter, PageRequest.of(0, 100)));
    }
    @PostMapping("feedback") public Object feedback(@Valid @RequestBody Feedback input) throws MyException {
        LibraryFeedback item = new LibraryFeedback(); item.setSchoolId(schoolId()); item.setUserId(userId());
        item.setTitle(input.title); item.setContext(input.context);
        return ResMap.ok(feedback.insert(item));
    }
}
