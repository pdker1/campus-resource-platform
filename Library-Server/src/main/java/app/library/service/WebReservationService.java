package app.library.service;

import app.library.dao.*;
import app.library.entity.receive.*;
import app.library.entity.tools.RedisTool;
import app.library.entity.user.UserSchool;
import app.library.exceptions.MyException;
import app.library.util.ResMap;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import javax.annotation.Resource;
import java.time.*;
import java.sql.Date;
import java.util.*;
import java.util.concurrent.TimeUnit;
import javax.annotation.PostConstruct;

@Service
public class WebReservationService {
    @Resource private JdbcTemplate jdbc;
    @Resource private RoomRestrictions restrictions;
    @Resource private ReceiveItemDao bookings;
    @Resource private UserSchoolDao memberships;
    @Resource private RedisTool cache;

    @PostConstruct public void schema() {
        jdbc.execute("CREATE TABLE IF NOT EXISTS web_attendance (receive_id VARCHAR(100) PRIMARY KEY, user_id VARCHAR(100) NOT NULL, status VARCHAR(20) NOT NULL, started_at DATETIME, seconds BIGINT NOT NULL DEFAULT 0)");
        for (String index : Arrays.asList("uq_seat_slot", "uq_user_slot")) {
            if (jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='receive_item' AND index_name=?", Integer.class, index) == 0) {
                jdbc.execute("CREATE UNIQUE INDEX " + index + " ON receive_item (" + (index.equals("uq_seat_slot") ? "seat_id" : "user_id") + ",receive_date,time_idx)");
            }
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String,Object> cancel(String actorId, String id) throws MyException {
        jdbc.queryForList("SELECT user_id FROM user WHERE user_id=? FOR UPDATE", actorId);
        jdbc.queryForList("SELECT receive_id FROM receive_item WHERE receive_id=? FOR UPDATE", id);
        ReceiveItem item = bookings.queryById(id);
        if (item == null) throw new MyException("预约不存在");
        UserSchool actor = memberships.queryByUserId(actorId);
        UserSchool owner = memberships.queryByUserId(item.getUserId());
        boolean admin = actor != null && Boolean.TRUE.equals(actor.getManagement()) && owner != null && actor.getSchoolId().equals(owner.getSchoolId());
        if (!actorId.equals(item.getUserId()) && !admin) throw new MyException(403,"无权取消该预约");
        LocalDate day = new java.sql.Date(item.getReceiveDate().getTime()).toLocalDate();
        if (!day.atTime(10 + item.getTimeIdx()*2,0).isAfter(LocalDateTime.now())) throw new MyException("已结束的预约不可取消");
        List<String> states = jdbc.queryForList("SELECT status FROM web_attendance WHERE receive_id=?",String.class,id);
        if (!states.isEmpty() && !"completed".equals(states.get(0))) throw new MyException("请先结束学习，再取消预约");
        bookings.deleteById(id);
        cache.delete(String.format(RedisTool.FormatKey.RECEIVE.toString(),item.getUserId(),day.getDayOfMonth(),item.getTimeIdx()));
        cache.delete(String.format(RedisTool.FormatKey.RECEIVE.toString(),item.getSeatId(),day.getDayOfMonth(),item.getTimeIdx()));
        return ResMap.ok("取消成功");
    }

    @Transactional(rollbackFor = Exception.class)
    public Object attendance(String userId, String id, String action) throws MyException {
        jdbc.queryForList("SELECT receive_id FROM receive_item WHERE receive_id=? FOR UPDATE",id);
        ReceiveItem booking = bookings.queryById(id);
        if (booking == null || !userId.equals(booking.getUserId())) throw new MyException(403,"无权操作该预约");
        LocalDate day = new java.sql.Date(booking.getReceiveDate().getTime()).toLocalDate();
        LocalDateTime start = day.atTime(8 + booking.getTimeIdx()*2,0), end = start.plusHours(2), now=LocalDateTime.now();
        if (now.isBefore(start) || (!now.isBefore(end) && !"checkout".equals(action))) throw new MyException("请在预约时段内操作");
        List<Map<String,Object>> entries = jdbc.queryForList("SELECT * FROM web_attendance WHERE receive_id=? FOR UPDATE",id);
        if (entries.isEmpty()) {
            if (!"checkin".equals(action)) throw new MyException("请先签到");
            jdbc.update("INSERT INTO web_attendance (receive_id,user_id,status,started_at) VALUES (?,?,'checked_in',?)",id,userId,java.sql.Timestamp.valueOf(now));
            return ResMap.ok();
        }
        Map<String,Object> entry=entries.get(0);
        String status=(String)entry.get("status");
        long seconds=((Number)entry.get("seconds")).longValue();
        if ("completed".equals(status)) throw new MyException("该次学习已结束");
        if ("checked_in".equals(status)) {
            Object rawStartedAt = entry.get("started_at");
            LocalDateTime since = rawStartedAt instanceof LocalDateTime ? (LocalDateTime) rawStartedAt : ((java.sql.Timestamp) rawStartedAt).toLocalDateTime();
            seconds+=Math.max(0,Duration.between(since,now.isAfter(end)?end:now).getSeconds());
        }
        String next;
        if ("leave".equals(action) && "checked_in".equals(status)) next="away";
        else if ("resume".equals(action) && "away".equals(status)) next="checked_in";
        else if ("checkout".equals(action)) next="completed";
        else throw new MyException("当前状态不支持该操作");
        jdbc.update("UPDATE web_attendance SET status=?,started_at=?,seconds=? WHERE receive_id=?",next,java.sql.Timestamp.valueOf(now),seconds,id);
        return ResMap.ok();
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> reserve(List<ReceiveItemPost> input, String userId) throws MyException {
        if (input == null || input.isEmpty() || input.size() > 14) throw new MyException("请选择1至14个预约时段");
        UserSchool membership = memberships.queryByUserId(userId);
        if (membership == null) throw new MyException("请先绑定学校");
        jdbc.queryForList("SELECT user_id FROM user WHERE user_id=? FOR UPDATE", userId);
        List<ReceiveItemPost> sorted = new ArrayList<>(input);
        for (ReceiveItemPost item : sorted) {
            if (item == null || item.getSeatId() == null || item.getToday() == null || item.getTimeIdx() == null
                    || item.getTimeIdx() < 0 || item.getTimeIdx() > 6) throw new MyException("预约参数无效");
        }
        sorted.sort(Comparator.comparing(ReceiveItemPost::getSeatId));
        Set<String> slots = new HashSet<>();
        for (ReceiveItemPost item : sorted) {
            List<Map<String, Object>> seats = jdbc.queryForList("SELECT s.repair, r.library_id, l.school_id, l.weekend, l.begin_time, l.end_time FROM library_seat s JOIN library_room r ON r.room_id=s.room_id JOIN library l ON l.library_id=r.library_id WHERE s.seat_id=? AND s.room_id=? AND r.library_id=? FOR UPDATE", item.getSeatId(), item.getRoomId(), item.getLibraryId());
            if (seats.isEmpty() || !membership.getSchoolId().equals(seats.get(0).get("school_id"))) throw new MyException("座位不属于当前学校");
            Map<String, Object> seat = seats.get(0);
            restrictions.checkOpen(item.getRoomId());
            if (Boolean.TRUE.equals(seat.get("repair"))) throw new MyException("该座位正在维护");
            LocalDate day = LocalDate.now().plusDays(item.getToday() ? 0 : 1);
            LocalDateTime start = day.atTime(8 + item.getTimeIdx() * 2, 0);
            if (!start.plusHours(2).isAfter(LocalDateTime.now())) throw new MyException("该时段已结束");
            if (!Boolean.TRUE.equals(seat.get("weekend")) && day.getDayOfWeek().getValue() >= 6) throw new MyException("该馆周末不开放");
            if (seat.get("begin_time") != null && start.toLocalTime().isBefore(LocalTime.parse(seat.get("begin_time").toString()))) throw new MyException("该时段尚未开馆");
            if (seat.get("end_time") != null && start.plusHours(2).toLocalTime().isAfter(LocalTime.parse(seat.get("end_time").toString()))) throw new MyException("该时段已闭馆");
            if (!slots.add(day + ":" + item.getTimeIdx())) throw new MyException("同一时段只能预约一个座位");
            List<Map<String,Object>> conflicts = jdbc.queryForList("SELECT receive_id FROM receive_item WHERE receive_date=? AND time_idx=? AND (user_id=? OR seat_id=?) FOR UPDATE", Date.valueOf(day), item.getTimeIdx(), userId, item.getSeatId());
            if (!conflicts.isEmpty()) throw new MyException("该时段已有预约或座位已被预约，请刷新后重试");
            bookings.insert(new ReceiveItem(UUID.randomUUID().toString(), userId, item.getLibraryId(), item.getRoomId(), item.getSeatId(), Date.valueOf(day), item.getTimeIdx(), new java.util.Date()));
        }
        // Database rows, rather than transient cache entries, are authoritative for conflicts.
        for (ReceiveItemPost item : sorted) {
            int day = LocalDate.now().plusDays(item.getToday() ? 0 : 1).getDayOfMonth();
            cache.set(String.format(RedisTool.FormatKey.RECEIVE.toString(), item.getSeatId(), day, item.getTimeIdx()), true, 2, TimeUnit.DAYS);
            cache.set(String.format(RedisTool.FormatKey.RECEIVE.toString(), userId, day, item.getTimeIdx()), true, 2, TimeUnit.DAYS);
        }
        return ResMap.ok("预约成功");
    }
}
