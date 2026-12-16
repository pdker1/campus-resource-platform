package app.library.service;

import app.library.exceptions.MyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.util.*;

@Service
public class RepairWorkflow {
    @Resource private JdbcTemplate jdbc;

    public enum Action {
        start("ASSIGNED", "REPAIRING", true),
        finish("REPAIRING", "VERIFYING", true),
        reject("VERIFYING", "REPAIRING", false),
        accept("VERIFYING", "ACCEPTED", false);

        final String from, to;
        final boolean technician;
        Action(String from, String to, boolean technician) {
            this.from = from;
            this.to = to;
            this.technician = technician;
        }
    }

    // The receiver uses the room returned here, never a caller-supplied location.
    @Transactional(rollbackFor = Exception.class)
    public String move(String actor, String orderId, Action action, int phase, String note) throws MyException {
        List<Map<String,Object>> records = jdbc.queryForList(
            "SELECT o.room_id, o.reporter_id, o.status, o.phase_no, t.user_id AS technician " +
            "FROM m3_work_order o JOIN user_school s ON s.school_id=o.school_id " +
            "AND s.user_id=? AND s.management=false " +
            "JOIN m3_dispatch d ON d.active_order=o.order_id " +
            "LEFT JOIN m3_technician t ON t.user_id=d.technician_id AND t.school_id=o.school_id " +
            "WHERE o.order_id=? FOR UPDATE", actor, orderId);
        if (records.isEmpty() || !actor.equals(records.get(0).get(action.technician ? "technician" : "reporter_id")))
            throw new MyException(403, "无权处理这张工单");
        Map<String,Object> order = records.get(0);
        if (!action.from.equals(order.get("status")) || !Integer.valueOf(phase).equals(order.get("phase_no")))
            throw new MyException(409, "工单状态已变化，请刷新后再试");
        boolean needsNote = action == Action.finish || action == Action.reject;
        if (needsNote && (note == null || note.length() > 500 ||
                note.codePoints().allMatch(c -> Character.isWhitespace(c) || Character.isSpaceChar(c))))
            throw new MyException("请填写不超过 500 字的处理说明");
        jdbc.update("UPDATE m3_work_order SET status=?, phase_no=phase_no+1, phase_at=NOW(6) WHERE order_id=?",
            action.to, orderId);
        jdbc.update("INSERT INTO m3_repair_event (order_id,phase_no,actor_id,action_name,note) VALUES (?,?,?,?,?)",
            orderId, phase+1, actor, action.name(), needsNote ? note.trim() : "");
        return (String)order.get("room_id");
    }
}
