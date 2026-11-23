package com.fudan.workflow;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Arrays;
import java.util.UUID;

@Service
public class RepairService {
    private final RepairRepository orders;
    private final M1Client m1;
    private final ObjectMapper json;
    private final TransactionTemplate transactions;

    public RepairService(RepairRepository orders, M1Client m1, ObjectMapper json, PlatformTransactionManager manager) {
        this.orders = orders;
        this.m1 = m1;
        this.json = json;
        this.transactions = new TransactionTemplate(manager);
    }

    public RepairOrder create(CreateRepairInput input, String key, M1Client.UserIdentity user, String authorization) {
        try {
            if (input.roomId == null || Long.parseLong(input.roomId) < 1) throw new IllegalArgumentException();
        } catch (IllegalArgumentException invalid) { throw invalid("空间编号不正确"); }
        if (key == null || !key.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")) {
            throw invalid("创建报修需要UUID格式的Idempotency-Key");
        }
        if(user.isAdmin())user.requireRoom("repair.process",input.roomId);
        String title = text(input.title, 120);
        String description = text(input.description, 2000);
        String normalizedKey = key.toLowerCase(java.util.Locale.ROOT);
        String hash = hash(input.roomId, title, description);
        RepairOrder found = orders.byRequest(user.accountId, normalizedKey);
        if (found != null) return replay(found, hash);
        m1.validateRoom(input.roomId, user, authorization);
        try {
            return transactions.execute(status -> {
                RepairOrder existing = orders.byRequest(user.accountId, normalizedKey);
                if (existing != null) return replay(existing, hash);
                RepairOrder order = new RepairOrder();
                order.id = "M3-" + UUID.randomUUID();
                order.roomId = input.roomId;
                order.title = title;
                order.description = description;
                order.createdBy = user.accountId;
                order.createdByName = user.name;
                order.idempotencyKey = normalizedKey;
                order.requestHash = hash;
                order.status = "CREATED";
                order.createdAt = Instant.now();
                order.updatedAt = order.createdAt;
                orders.insert(order);
                return order;
            });
        } catch (DuplicateKeyException conflict) {
            RepairOrder existing = orders.byRequest(user.accountId, normalizedKey);
            if (existing == null) throw conflict;
            return replay(existing, hash);
        }
    }

    public RepairPage list(M1Client.UserIdentity user, int pageNo, int pageSize) {
        if (pageNo < 1 || pageSize < 1 || pageSize > 100) throw invalid("分页参数不正确");
        return orders.list(user.isAdmin() ? null : user.accountId, user.isAdmin()?user.roomIds("repair.read"):null, pageNo, pageSize);
    }

    public RepairOrder detail(String id, M1Client.UserIdentity user) {
        RepairOrder order = requireOrder(id, false);
        if (!user.isAdmin() && !user.accountId.equals(order.createdBy)) {
            throw new WorkflowException(404, 10004, "工单不存在或无权访问");
        }
        if(user.isAdmin())user.requireRoom("repair.read",order.roomId);
        return order;
    }

    public RepairOrder start(String id, M1Client.UserIdentity user) {
        requireAdmin(user);
        user.requireRoom("repair.process",requireOrder(id,false).roomId);
        prepare(id, "CREATED", "IN_REPAIR");
        return sync(id, user);
    }

    public RepairOrder completion(String id, M1Client.UserIdentity user) {
        requireAdmin(user);
        user.requireRoom("repair.process",requireOrder(id,false).roomId);
        return transactions.execute(transaction -> {
            RepairOrder order = requireOrder(id, true);
            if ("AWAITING_ACCEPTANCE".equals(order.status) || "ACCEPTED".equals(order.status)) return order;
            if (order.pendingTarget != null || !"IN_REPAIR".equals(order.status)) throw conflict();
            orders.completion(id, System.currentTimeMillis());
            return orders.find(id, false);
        });
    }

    public RepairOrder acceptance(String id, M1Client.UserIdentity user) {
        requireAdmin(user);
        user.requireRoom("repair.process",requireOrder(id,false).roomId);
        prepare(id, "AWAITING_ACCEPTANCE", "ACCEPTED");
        return sync(id, user);
    }

    private void prepare(String id, String expected, String target) {
        transactions.execute(transaction -> {
            RepairOrder order = requireOrder(id, true);
            if (target.equals(order.status) || "ACCEPTED".equals(order.status)) return null;
            if (order.pendingTarget != null) {
                if (!target.equals(order.pendingTarget)) throw conflict();
                return null;
            }
            if (!expected.equals(order.status)) throw conflict();
            orders.pending(id, target, System.currentTimeMillis());
            return null;
        });
    }

    public RepairOrder sync(String id, M1Client.UserIdentity user) {
        requireAdmin(user);
        user.requireRoom("repair.process",requireOrder(id,false).roomId);
        RepairOrder order = requireOrder(id, false);
        String target = order.pendingTarget;
        if (target == null) return order;
        try {
            M1Client.RemoteState remote = m1.read(order.roomId, order.id);
            if (remote == null || (!target.equals(remote.state) && !"ACCEPTED".equals(remote.state))) {
                if ("REJECTED".equals(order.syncStatus)) return order;
                remote = m1.write(order.roomId, order.id, target);
            }
            final M1Client.RemoteState confirmed = remote;
            return transactions.execute(transaction -> {
                RepairOrder current = requireOrder(id, true);
                if (target.equals(current.pendingTarget)) orders.confirm(id, confirmed, System.currentTimeMillis());
                return orders.find(id, false);
            });
        } catch (M1Client.RemoteRejected rejection) {
            orders.rejected(id, target, rejection.getMessage(), System.currentTimeMillis());
            return requireOrder(id, false);
        } catch (M1Client.RemoteFailure failure) {
            orders.failed(id, target, failure.getMessage(), System.currentTimeMillis());
            return requireOrder(id, false);
        }
    }

    private RepairOrder requireOrder(String id, boolean lock) {
        if (id == null || !id.matches("M3-[0-9a-fA-F-]{36}")) throw invalid("工单编号不正确");
        RepairOrder order = orders.find(id, lock);
        if (order == null) throw new WorkflowException(404, 10004, "工单不存在");
        return order;
    }

    private RepairOrder replay(RepairOrder order, String hash) {
        if (!hash.equals(order.requestHash)) throw new WorkflowException(409, 10005, "同一提交标识不能用于不同报修内容");
        return order;
    }

    private String text(String value, int maximum) {
        if (value == null || value.trim().isEmpty() || value.codePointCount(0, value.length()) > maximum) throw invalid("标题或问题说明长度不正确");
        return value.trim();
    }

    private String hash(String room, String title, String description) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(json.writeValueAsString(Arrays.asList(room, title, description)).getBytes(StandardCharsets.UTF_8));
            StringBuilder result = new StringBuilder();
            for (byte value : digest) result.append(String.format(java.util.Locale.ROOT, "%02x", value & 255));
            return result.toString();
        } catch (Exception failure) { throw new IllegalStateException("Cannot encode repair request", failure); }
    }

    private void requireAdmin(M1Client.UserIdentity user) {
        user.require("repair.process");
    }

    private WorkflowException invalid(String message) { return new WorkflowException(400, 10001, message); }
    private WorkflowException conflict() { return new WorkflowException(409, 10005, "当前工单状态不允许该操作，请先核对同步结果"); }
}
