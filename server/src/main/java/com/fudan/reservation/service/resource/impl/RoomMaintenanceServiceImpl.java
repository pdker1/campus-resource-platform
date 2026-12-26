package com.fudan.reservation.service.resource.impl;

import com.fudan.reservation.entity.account.StudentProfile;
import com.fudan.reservation.entity.reservation.Reservation;
import com.fudan.reservation.entity.resource.StudyRoom;
import com.fudan.reservation.exception.BusinessException;
import com.fudan.reservation.exception.ErrorCode;
import com.fudan.reservation.mapper.account.AccountMapper;
import com.fudan.reservation.mapper.reservation.ReservationMapper;
import com.fudan.reservation.mapper.resource.RoomMaintenanceMapper;
import com.fudan.reservation.mapper.resource.RoomMapper;
import com.fudan.reservation.service.reservation.ReservationCancellationService;
import com.fudan.reservation.service.reservation.ReservationDueService;
import com.fudan.reservation.service.resource.RoomMaintenanceService;
import com.fudan.reservation.util.Identifiers;
import com.fudan.reservation.vo.resource.MaintenanceSourceView;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.Clock;
import java.time.Instant;
import java.util.List;

@Service
public class RoomMaintenanceServiceImpl implements RoomMaintenanceService {
    private final RoomMapper rooms;
    private final RoomMaintenanceMapper sources;
    private final ReservationMapper reservations;
    private final AccountMapper accounts;
    private final ReservationDueService due;
    private final ReservationCancellationService cancellations;
    private final Clock clock;
    private final TransactionTemplate transactions;

    public RoomMaintenanceServiceImpl(RoomMapper rooms, RoomMaintenanceMapper sources, ReservationMapper reservations,
                                      AccountMapper accounts, ReservationDueService due,
                                      ReservationCancellationService cancellations, Clock clock,
                                      PlatformTransactionManager manager) {
        this.rooms = rooms;
        this.sources = sources;
        this.reservations = reservations;
        this.accounts = accounts;
        this.due = due;
        this.cancellations = cancellations;
        this.clock = clock;
        this.transactions = new TransactionTemplate(manager);
        transactions.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }

    public MaintenanceSourceView read(String roomId, String workOrderId) {
        long room = identifier(roomId, workOrderId);
        MaintenanceSourceView current = sources.view(workOrderId);
        if (current == null) throw new BusinessException(ErrorCode.NOT_FOUND);
        requireSameRoom(current, room);
        return current;
    }

    public MaintenanceSourceView change(String roomId, String workOrderId, String state) {
        long room = identifier(roomId, workOrderId);
        if (!"IN_REPAIR".equals(state) && !"ACCEPTED".equals(state)) throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        while (true) {
            // 到期事实独立提交，管理命令失败不能撤销此前已经发生的节点。
            if ("IN_REPAIR".equals(state)) {
                for (StudentProfile student : reservations.affectedStudents(room, null)) {
                    due.catchUpFor(student.getId(), null, clock.instant());
                }
            }
            try {
                return transactions.execute(transaction -> {
                    try {
                        StudyRoom target = rooms.lock(room);
                        if (target == null) throw new BusinessException(ErrorCode.NOT_FOUND);
                        MaintenanceSourceView current = sources.view(workOrderId);
                        if (current != null) {
                            requireSameRoom(current, room);
                            // 验收终态同时作为墓碑，防止迟到的进入维修重新下架。
                            if ("ACCEPTED".equals(current.getState()) || state.equals(current.getState())) return current;
                        }
                        Instant now = clock.instant();
                        if ("IN_REPAIR".equals(state)) {
                            if ("ARCHIVED".equals(target.getResourceStatus())) throw new BusinessException(ErrorCode.RESOURCE_ARCHIVED);
                            List<StudentProfile> affected = reservations.affectedStudents(room, null);
                            for (StudentProfile student : affected) accounts.lock(student.getAccountId());
                            now = clock.instant();
                            for (StudentProfile student : affected) {
                                if (due.hasDue(student.getId(), now)) throw new CatchUpRequired();
                            }
                            sources.insert(room, workOrderId, state, now, null);
                            List<Reservation> active = reservations.lockAffected(room, null);
                            cancellations.cancelAll(active, "RESOURCE_DISABLED", now);
                        } else if (current == null) {
                            sources.insert(room, workOrderId, state, null, now);
                        } else {
                            sources.accept(workOrderId, now);
                        }
                        return sources.view(workOrderId);
                    } catch (DuplicateKeyException conflict) {
                        throw new BusinessException(ErrorCode.CONFLICT);
                    } catch (DataAccessException failure) {
                        throw new BusinessException(ErrorCode.EXECUTION_FAILED);
                    }
                });
            } catch (CatchUpRequired retry) {
                // 释放空间及账号锁后重新补齐，避免倒序取得资源锁。
            }
        }
    }

    private long identifier(String roomId, String workOrderId) {
        Long room = Identifiers.optional(roomId);
        if (room == null || workOrderId == null || !workOrderId.matches("[A-Za-z0-9_-]{1,64}")) {
            throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        }
        return room;
    }

    private void requireSameRoom(MaintenanceSourceView source, long room) {
        if (!Long.toString(room).equals(source.getRoomId())) throw new BusinessException(ErrorCode.CONFLICT);
    }

    private static class CatchUpRequired extends RuntimeException {}
}
