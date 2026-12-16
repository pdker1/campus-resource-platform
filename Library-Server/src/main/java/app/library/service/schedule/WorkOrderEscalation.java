package app.library.service.schedule;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
public class WorkOrderEscalation {
    private final JdbcTemplate jdbc;
    private final int pending, assigned, repairing;

    public WorkOrderEscalation(JdbcTemplate jdbc,
            @Value("${M3_PENDING_SECONDS:86400}") int pending,
            @Value("${M3_ASSIGNED_SECONDS:86400}") int assigned,
            @Value("${M3_REPAIRING_SECONDS:172800}") int repairing,
            @Value("${M3_SCAN_MS:60000}") long interval) {
        if (pending <= 0 || assigned <= 0 || repairing <= 0 || interval <= 0)
            throw new IllegalArgumentException("维修时限和扫描间隔必须为正数");
        this.jdbc = jdbc;
        this.pending = pending;
        this.assigned = assigned;
        this.repairing = repairing;
    }

    @Scheduled(fixedDelayString = "${M3_SCAN_MS:60000}")
    public void scan() {
        // Old dispatches predate phase_at. Re-entry into the same state has a new phase_no.
        jdbc.update("INSERT INTO m3_escalation (order_id,phase_no,stage) " +
            "SELECT o.order_id,o.phase_no,o.status FROM m3_work_order o " +
            "LEFT JOIN m3_dispatch d ON d.active_order=o.order_id " +
            "LEFT JOIN m3_escalation e ON e.order_id=o.order_id AND e.phase_no=o.phase_no " +
            "WHERE e.order_id IS NULL AND o.status IN ('PENDING','ASSIGNED','REPAIRING') " +
            "AND TIMESTAMPDIFF(SECOND, COALESCE(o.phase_at,d.assigned_at,o.created_at),NOW(6)) >= " +
            "CASE o.status WHEN 'PENDING' THEN ? WHEN 'ASSIGNED' THEN ? WHEN 'REPAIRING' THEN ? END " +
            "ON DUPLICATE KEY UPDATE triggered_at=m3_escalation.triggered_at", pending, assigned, repairing);
    }
}
