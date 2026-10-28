package app.library.controller;

import app.library.dao.UserSchoolDao;
import app.library.entity.user.UserSchool;
import app.library.exceptions.MyException;
import app.library.service.WebAccountService;
import app.library.util.ResMap;
import lombok.Data;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.validation.Valid;
import javax.validation.constraints.*;
import java.time.LocalDate;
import java.util.*;

@RestController
@RequestMapping("admin")
public class AdminWebController {
    @Resource private HttpServletRequest request;
    @Resource private UserSchoolDao memberships;
    @Resource private JdbcTemplate jdbc;
    @Resource private WebAccountService accounts;
    private String schoolId() { return memberships.queryByUserId((String) request.getAttribute("userId")).getSchoolId(); }
    @GetMapping("dashboard")
    public Object dashboard() {
        String school = schoolId();
        Map<String,Object> data = new LinkedHashMap<>();
        data.put("libraries", jdbc.queryForObject("SELECT COUNT(*) FROM library WHERE school_id=?", Integer.class, school));
        data.put("seats", jdbc.queryForObject("SELECT COUNT(*) FROM library_seat s JOIN library_room r ON r.room_id=s.room_id JOIN library l ON l.library_id=r.library_id WHERE l.school_id=?", Integer.class, school));
        data.put("students", jdbc.queryForObject("SELECT COUNT(*) FROM user_school WHERE school_id=? AND management=false", Integer.class, school));
        data.put("today", jdbc.queryForObject("SELECT COUNT(*) FROM receive_item r JOIN library l ON l.library_id=r.library_id WHERE l.school_id=? AND r.receive_date=CURDATE()", Integer.class, school));
        data.put("pendingFeedback", jdbc.queryForObject("SELECT COUNT(*) FROM library_feedback WHERE school_id=? AND tag=0", Integer.class, school));
        data.put("trend", jdbc.queryForList("SELECT r.receive_date AS day, COUNT(*) AS total FROM receive_item r JOIN library l ON l.library_id=r.library_id WHERE l.school_id=? AND r.receive_date>=DATE_SUB(CURDATE(), INTERVAL 6 DAY) AND r.receive_date<=CURDATE() GROUP BY r.receive_date ORDER BY r.receive_date", school));
        data.put("recent", jdbc.queryForList("SELECT p.nick_name AS name, l.name AS libraryName, room.name AS roomName, s.name AS seatName, r.receive_date AS day, r.time_idx AS timeIdx FROM receive_item r JOIN library l ON l.library_id=r.library_id JOIN library_room room ON room.room_id=r.room_id JOIN library_seat s ON s.seat_id=r.seat_id JOIN user_info p ON p.user_id=r.user_id WHERE l.school_id=? ORDER BY r.time DESC LIMIT 8", school));
        return ResMap.ok(data);
    }
    @GetMapping("users") public Object users() {
        return ResMap.ok(jdbc.queryForList("SELECT p.user_id AS userId, a.username, p.nick_name AS name, a.department, u.phone_num AS phone, u.email, COALESCE(r.credit,100) AS credit FROM user_school m JOIN user_info p ON p.user_id=m.user_id JOIN user u ON u.user_id=m.user_id LEFT JOIN web_account a ON a.user_id=m.user_id LEFT JOIN user_record r ON r.user_id=m.user_id WHERE m.school_id=? AND m.management=false ORDER BY a.username", schoolId()));
    }
    @PostMapping("users") public Object addUser(@Valid @RequestBody WebAuthController.Registration input) throws MyException {
        return accounts.register(input.getUsername(), input.getPassword(), input.getName(), schoolId(), input.getDepartment());
    }
    @DeleteMapping("users/{id}") @Transactional(rollbackFor=Exception.class)
    public Object deleteUser(@PathVariable String id) throws MyException {
        UserSchool member=memberships.queryByUserId(id);
        if(member==null || Boolean.TRUE.equals(member.getManagement()) || !schoolId().equals(member.getSchoolId()))throw new MyException(403,"无权删除该账号");
        accounts.logout(id);
        for(String table:Arrays.asList("web_attendance","receive_item","receive_fast","user_credit","user_learned","user_record","user_online","library_feedback","web_account","user_info","user_school","user")) jdbc.update("DELETE FROM "+table+" WHERE user_id=?",id);
        return ResMap.ok();
    }
    @Data public static class Credit {
        @NotBlank private String userId;
        @Min(-100) @Max(100) @NotNull private Integer amount;
        @NotBlank @Size(max=200) private String reason;
    }
    @PostMapping("credit") @Transactional(rollbackFor=Exception.class)
    public Object credit(@Valid @RequestBody Credit input) throws MyException {
        UserSchool member = memberships.queryByUserId(input.userId);
        if (member == null || !schoolId().equals(member.getSchoolId()) || Boolean.TRUE.equals(member.getManagement())) throw new MyException(403,"无权修改该用户");
        List<Map<String,Object>> rows = jdbc.queryForList("SELECT credit FROM user_record WHERE user_id=? FOR UPDATE", input.userId);
        int current = rows.isEmpty() ? 100 : ((Number)rows.get(0).get("credit")).intValue();
        int next = current + input.amount;
        if (next < 0 || next > 100) throw new MyException("调整后信用分须在0至100之间");
        if (rows.isEmpty()) jdbc.update("INSERT INTO user_record (user_id,credit) VALUES (?,?)", input.userId,next);
        else jdbc.update("UPDATE user_record SET credit=? WHERE user_id=?",next,input.userId);
        jdbc.update("INSERT INTO user_credit (id,user_id,user_credit,description) VALUES (?,?,?,?)",UUID.randomUUID().toString(),input.userId,input.amount,input.reason);
        return ResMap.ok();
    }
    @GetMapping("credit") public Object credits() {
        return ResMap.ok(jdbc.queryForList("SELECT c.id,p.nick_name AS name,c.user_credit AS amount,c.description AS reason FROM user_credit c JOIN user_school m ON m.user_id=c.user_id JOIN user_info p ON p.user_id=c.user_id WHERE m.school_id=?",schoolId()));
    }
}
