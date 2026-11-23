package com.fudan.workflow;

import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;

@Repository
public class RepairRepository {
    private final JdbcTemplate jdbc;
    private final RowMapper<RepairOrder> mapper = (row, index) -> map(row);

    public RepairRepository(JdbcTemplate jdbc, WorkflowSchemaInitializer schema) { this.jdbc = jdbc; }

    public RepairOrder find(String id, boolean lock) {
        try {
            return jdbc.queryForObject("SELECT * FROM workflow_repair_order WHERE work_order_id=?" + (lock ? " FOR UPDATE" : ""), mapper, id);
        } catch (EmptyResultDataAccessException missing) { return null; }
    }

    public RepairOrder byRequest(String account, String key) {
        List<RepairOrder> rows = jdbc.query("SELECT * FROM workflow_repair_order WHERE created_by=? AND idempotency_key=?", mapper, account, key);
        return rows.isEmpty() ? null : rows.get(0);
    }

    public RepairPage list(String owner, int pageNo, int pageSize) {
        String filter = owner == null ? "" : " WHERE created_by=?";
        long total;
        List<RepairOrder> items;
        long offset = ((long) pageNo - 1) * pageSize;
        if (owner == null) {
            total = jdbc.queryForObject("SELECT COUNT(*) FROM workflow_repair_order", Long.class);
            items = jdbc.query("SELECT * FROM workflow_repair_order ORDER BY created_at DESC,work_order_id DESC LIMIT ? OFFSET ?", mapper, pageSize, offset);
        } else {
            total = jdbc.queryForObject("SELECT COUNT(*) FROM workflow_repair_order" + filter, Long.class, owner);
            items = jdbc.query("SELECT * FROM workflow_repair_order" + filter + " ORDER BY created_at DESC,work_order_id DESC LIMIT ? OFFSET ?", mapper, owner, pageSize, offset);
        }
        return new RepairPage(items, total, pageNo, pageSize);
    }

    public void insert(RepairOrder order) {
        jdbc.update("INSERT INTO workflow_repair_order(work_order_id,room_id,title,description,created_by,created_by_name,idempotency_key,request_hash,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                order.id, order.roomId, order.title, order.description, order.createdBy, order.createdByName,
                order.idempotencyKey, order.requestHash, order.status, order.createdAt.toEpochMilli(), order.updatedAt.toEpochMilli());
    }

    public void pending(String id, String target, long now) {
        jdbc.update("UPDATE workflow_repair_order SET pending_target=?,sync_status='PENDING',last_sync_error=NULL,updated_at=? WHERE work_order_id=?", target, now, id);
    }

    public void completion(String id, long now) {
        jdbc.update("UPDATE workflow_repair_order SET status='AWAITING_ACCEPTANCE',updated_at=? WHERE work_order_id=?", now, id);
    }

    public void confirm(String id, M1Client.RemoteState state, long now) {
        jdbc.update("UPDATE workflow_repair_order SET status=?,pending_target=NULL,sync_status='CONFIRMED',last_sync_error=NULL,m1_state=?,maintenance_blocked=?,effective_resource_status=?,last_synced_at=?,updated_at=? WHERE work_order_id=?",
                state.state, state.state, state.maintenanceBlocked, state.effectiveResourceStatus, now, now, id);
    }

    public void failed(String id, String target, String error, long now) {
        jdbc.update("UPDATE workflow_repair_order SET last_sync_error=?,updated_at=? WHERE work_order_id=? AND pending_target=? AND sync_status='PENDING'", error, now, id, target);
    }

    public void rejected(String id, String target, String error, long now) {
        jdbc.update("UPDATE workflow_repair_order SET sync_status='REJECTED',last_sync_error=?,updated_at=? WHERE work_order_id=? AND pending_target=?", error, now, id, target);
    }

    private RepairOrder map(ResultSet row) throws SQLException {
        RepairOrder order = new RepairOrder();
        order.id = row.getString("work_order_id");
        order.roomId = row.getString("room_id");
        order.title = row.getString("title");
        order.description = row.getString("description");
        order.createdBy = row.getString("created_by");
        order.createdByName = row.getString("created_by_name");
        order.idempotencyKey = row.getString("idempotency_key");
        order.requestHash = row.getString("request_hash");
        order.status = row.getString("status");
        order.syncStatus = row.getString("sync_status");
        order.pendingTarget = row.getString("pending_target");
        order.lastSyncError = row.getString("last_sync_error");
        order.m1State = row.getString("m1_state");
        order.maintenanceBlocked = row.getObject("maintenance_blocked") == null ? null : row.getBoolean("maintenance_blocked");
        order.effectiveResourceStatus = row.getString("effective_resource_status");
        Long synced = (Long) row.getObject("last_synced_at");
        order.lastSyncedAt = synced == null ? null : Instant.ofEpochMilli(synced);
        order.createdAt = Instant.ofEpochMilli(row.getLong("created_at"));
        order.updatedAt = Instant.ofEpochMilli(row.getLong("updated_at"));
        return order;
    }
}
