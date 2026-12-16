package app.library.service;

import app.library.dao.UserSchoolDao;
import app.library.entity.user.UserSchool;
import app.library.exceptions.MyException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import javax.annotation.Resource;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class WorkOrderService {
    @Resource private JdbcTemplate jdbc;
    @Resource private UserSchoolDao memberships;

    private String studentSchool(String userId) throws MyException {
        UserSchool member = memberships.queryByUserId(userId);
        if (member == null || !Boolean.FALSE.equals(member.getManagement())) {
            throw new MyException(403, "请使用学生账号报修");
        }
        return member.getSchoolId();
    }

    public Map<String, Object> report(String student, String roomId, String description) throws MyException {
        String school = studentSchool(student);
        if (description.codePoints().allMatch(c -> Character.isWhitespace(c) || Character.isSpaceChar(c))) {
            throw new MyException("请填写故障描述");
        }
        String id = UUID.randomUUID().toString();
        // Check ownership and snapshot the actual room names in the same statement.
        int inserted = jdbc.update(
            "INSERT INTO m3_work_order (order_id, school_id, reporter_id, room_id, " +
            "library_name, room_name, description, status) " +
            "SELECT ?, l.school_id, ?, r.room_id, l.name, r.name, ?, 'PENDING' " +
            "FROM library_room r JOIN library l ON l.library_id = r.library_id " +
            "WHERE r.room_id = ? AND l.school_id = ?", id, student, description.trim(), roomId, school);
        if (inserted != 1) throw new MyException(403, "该阅览室不存在或不属于本校");
        return jdbc.queryForMap("SELECT order_id AS orderId, status FROM m3_work_order WHERE order_id = ?", id);
    }

    public List<Map<String, Object>> mine(String student) throws MyException {
        return jdbc.queryForList(
            "SELECT order_id AS orderId, room_id AS roomId, library_name AS libraryName, " +
            "room_name AS roomName, description, status, created_at AS createdAt, phase_no AS phase, " +
            "(SELECT r.stars FROM m3_rating r WHERE r.order_id=o.order_id) AS stars, " +
            "(SELECT e.note FROM m3_repair_event e WHERE e.order_id=o.order_id AND e.phase_no=o.phase_no) AS note " +
            "FROM m3_work_order o WHERE school_id = ? AND reporter_id = ? " +
            "ORDER BY created_at DESC, order_id DESC", studentSchool(student), student);
    }

    public void rate(String student, String orderId, int stars) throws MyException {
        String school = studentSchool(student);
        // The terminal state cannot be reopened. The primary key decides simultaneous submissions.
        try {
            int inserted = jdbc.update("INSERT INTO m3_rating (order_id,stars) SELECT order_id,? " +
                "FROM m3_work_order WHERE order_id=? AND school_id=? AND reporter_id=? AND status='ACCEPTED'",
                stars, orderId, school, student);
            if (inserted == 1) return;
        } catch (DuplicateKeyException duplicate) {
            throw new MyException(409, "工单已评价，请刷新查看");
        }
        if (jdbc.queryForList("SELECT order_id FROM m3_work_order WHERE order_id=? AND school_id=? AND reporter_id=?",
                orderId, school, student).isEmpty()) throw new MyException(403, "只能评价本人的工单");
        throw new MyException(409, "请先完成验收");
    }
}
