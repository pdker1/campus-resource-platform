package com.fudan.reservation.service.system.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.reservation.dto.system.ReservationPolicyInput;
import com.fudan.reservation.entity.system.ReservationPolicy;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.system.ReservationPolicyMapper;
import com.fudan.reservation.security.AccountSessionManager;
import com.fudan.reservation.security.ManagementAccess;
import com.fudan.reservation.service.system.ReservationPolicyService;
import com.fudan.reservation.util.Digests;
import com.fudan.reservation.vo.system.ReservationPolicyView;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.Clock;
import java.time.Instant;
import java.util.*;

@Service
public class ReservationPolicyServiceImpl implements ReservationPolicyService {
    private final ReservationPolicyMapper policies;
    private final ManagementAccess access;
    private final AccountSessionManager sessions;
    private final Clock clock;
    private final ObjectMapper json;
    private final TransactionTemplate transactions;
    public ReservationPolicyServiceImpl(ReservationPolicyMapper policies, ManagementAccess access,
            AccountSessionManager sessions, Clock clock, ObjectMapper json, PlatformTransactionManager manager) {
        this.policies = policies; this.access = access; this.sessions = sessions;
        this.clock = clock; this.json = json; this.transactions = new TransactionTemplate(manager);
    }
    public ReservationPolicyView get() {
        access.require("system.settings.manage");
        return new ReservationPolicyView(required(policies.current()));
    }
    public int currentMaxHours() { return required(policies.current()).getMaxSingleHours(); }
    public int lockedMaxHours() { return required(policies.share()).getMaxSingleHours(); }
    private ReservationPolicy required(ReservationPolicy policy) {
        if (policy == null) throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE, "全局预约设置尚未初始化", null);
        return policy;
    }
    public ReservationPolicyView update(ReservationPolicyInput input) {
        access.require("system.settings.manage");
        if (input.getMaxSingleHours() == null || input.getMaxSingleHours() < 1 || input.getMaxSingleHours() > 24
                || input.getExpectedVersion() == null || !input.getExpectedVersion().matches("0|[1-9][0-9]{0,18}")) {
            throw new BusinessException(ErrorCode.INVALID_PARAMETER);
        }
        final long expected;
        try { expected = Long.parseLong(input.getExpectedVersion()); }
        catch (NumberFormatException invalid) { throw new BusinessException(ErrorCode.INVALID_PARAMETER); }
        try {
            return transactions.execute(tx -> {
                ReservationPolicy before = required(policies.lock());
                access.require("system.settings.manage");
                if (before.getVersion() != expected) throw new BusinessException(ErrorCode.CONFLICT,
                        "设置已被其他操作修改，请读取当前设置后再提交", new ReservationPolicyView(before));
                if (before.getMaxSingleHours().equals(input.getMaxSingleHours())) return new ReservationPolicyView(before);
                if (before.getVersion() == Long.MAX_VALUE) throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE);
                long actor = sessions.currentAccount().getId();
                Instant at = clock.instant();
                if (policies.update(before.getId(), input.getMaxSingleHours(), expected, actor, at) != 1) {
                    throw new BusinessException(ErrorCode.CONFLICT);
                }
                Map<String,Object> details = new LinkedHashMap<>();
                details.put("before", Collections.singletonMap("maxSingleHours", before.getMaxSingleHours()));
                details.put("after", Collections.singletonMap("maxSingleHours", input.getMaxSingleHours()));
                details.put("version", Long.toString(expected + 1));
                final String encoded;
                try { encoded = json.writeValueAsString(details); }
                catch (Exception failure) { throw new BusinessException(ErrorCode.EXECUTION_FAILED); }
                policies.audit(actor, before.getId(), encoded, Digests.sha256(UUID.randomUUID().toString()), at);
                return new ReservationPolicyView(required(policies.current()));
            });
        } catch (DataAccessException failure) { throw new BusinessException(ErrorCode.EXECUTION_FAILED); }
    }
}
