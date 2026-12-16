package app.library.service;

import app.library.dao.UserSchoolDao;
import app.library.entity.user.UserSchool;
import app.library.exceptions.MyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.util.*;

@Service
public class DispatchService {
    @Resource private JdbcTemplate jdbc;
    @Resource private UserSchoolDao memberships;
    private static final String FIELDS = "o.order_id AS orderId, o.library_name AS libraryName, " +
        "o.room_name AS roomName, o.description, o.status, o.created_at AS createdAt, o.phase_no AS phase, " +
        "(SELECT e.note FROM m3_repair_event e WHERE e.order_id=o.order_id AND e.phase_no=o.phase_no) AS note ";

    private String school(String actor, boolean admin) throws MyException {
        UserSchool member = memberships.queryByUserId(actor);
        if (member == null || !Boolean.valueOf(admin).equals(member.getManagement()))
            throw new MyException(403, "无权执行该操作");
        return member.getSchoolId();
    }

    public Map<String,Object> board(String actor) throws MyException {
        String school = school(actor, true);
        Map<String,Object> board = new HashMap<>();
        board.put("orders", jdbc.queryForList("SELECT " + FIELDS +
            ", d.dispatch_id AS dispatchId, a.username AS technician, " +
            "e.triggered_at AS escalatedAt, r.stars FROM m3_work_order o " +
            "LEFT JOIN m3_dispatch d ON d.active_order=o.order_id " +
            "LEFT JOIN web_account a ON a.user_id=d.technician_id " +
            "LEFT JOIN m3_escalation e ON e.order_id=o.order_id AND e.phase_no=o.phase_no " +
            "LEFT JOIN m3_rating r ON r.order_id=o.order_id " +
            "WHERE o.school_id=? ORDER BY e.triggered_at IS NULL, e.triggered_at, o.created_at DESC", school));
        board.put("technicians", jdbc.queryForList("SELECT a.username FROM m3_technician t " +
            "JOIN web_account a ON a.user_id=t.user_id JOIN user_school s ON s.user_id=t.user_id " +
            "AND s.school_id=t.school_id WHERE t.school_id=? AND s.management=false ORDER BY a.username",
            String.class, school));
        return board;
    }

    public List<Map<String,Object>> assigned(String actor) throws MyException {
        return jdbc.queryForList("SELECT " + FIELDS + "FROM m3_work_order o " +
            "JOIN m3_dispatch d ON d.active_order=o.order_id " +
            "JOIN m3_technician t ON t.user_id=d.technician_id AND t.school_id=o.school_id " +
            "WHERE o.school_id=? AND d.technician_id=? AND o.status<>'ACCEPTED' ORDER BY d.assigned_at DESC",
            school(actor, false), actor);
    }

    // Serialize assignment and revocation on the same account, even before the first grant.
    private String lockCandidate(String school, String username) throws MyException {
        List<String> ids = jdbc.queryForList("SELECT a.user_id FROM web_account a " +
            "JOIN user_school s ON s.user_id=a.user_id WHERE a.username=? AND s.school_id=? " +
            "AND s.management=false FOR UPDATE", String.class, username.trim(), school);
        if (ids.size()!=1) throw new MyException(403, "请选择本校普通账号");
        return ids.get(0);
    }

    @Transactional(rollbackFor = Exception.class)
    public void authorize(String actor, String username, boolean enabled) throws MyException {
        String school = school(actor, true);
        String user = lockCandidate(school, username);
        if (enabled) {
            jdbc.update("INSERT INTO m3_technician (school_id,user_id,granted_by) VALUES (?,?,?) " +
                "ON DUPLICATE KEY UPDATE user_id=user_id", school, user, actor);
            return;
        }
        if (!jdbc.queryForList("SELECT d.dispatch_id FROM m3_dispatch d " +
                "JOIN m3_work_order o ON o.order_id=d.active_order " +
                "WHERE d.technician_id=? AND o.school_id=? AND o.status<>'ACCEPTED' FOR UPDATE", user, school).isEmpty())
            throw new MyException(409, "该账号还有维修任务，请先处理或撤回派单");
        jdbc.update("DELETE FROM m3_technician WHERE school_id=? AND user_id=?", school, user);
    }

    @Transactional(rollbackFor = Exception.class)
    public void assign(String actor, String orderId, String username) throws MyException {
        String school = school(actor, true);
        String user = lockCandidate(school, username);
        if (jdbc.queryForList("SELECT user_id FROM m3_technician WHERE school_id=? AND user_id=? FOR UPDATE",
                school, user).isEmpty()) throw new MyException(403, "该账号没有维修权限");
        List<String> owners = jdbc.queryForList("SELECT reporter_id FROM m3_work_order " +
            "WHERE order_id=? AND school_id=? FOR UPDATE", String.class, orderId, school);
        if (owners.isEmpty() || user.equals(owners.get(0))) throw new MyException(403, "无权派单或不能指派报修人本人");
        if (jdbc.update("UPDATE m3_work_order SET status='ASSIGNED',phase_no=phase_no+1,phase_at=NOW(6) WHERE order_id=? AND status='PENDING'",
                orderId)!=1) throw new MyException(409, "工单已变更，请刷新后再试");
        jdbc.update("INSERT INTO m3_dispatch (dispatch_id,order_id,technician_id,assigned_by) VALUES (?,?,?,?)",
            UUID.randomUUID().toString(), orderId, user, actor);
    }

    @Transactional(rollbackFor = Exception.class)
    public void withdraw(String actor, String dispatchId) throws MyException {
        int changed = jdbc.update("UPDATE m3_work_order o JOIN m3_dispatch d ON d.active_order=o.order_id " +
            "SET o.status='PENDING', o.phase_no=o.phase_no+1, o.phase_at=NOW(6), d.withdrawn_at=CURRENT_TIMESTAMP(6), d.withdrawn_by=? " +
            "WHERE d.dispatch_id=? AND o.school_id=? AND o.status='ASSIGNED'", actor, dispatchId, school(actor,true));
        if (changed == 0) throw new MyException(409, "仅能撤回当前尚未开工的派单");
    }
}
