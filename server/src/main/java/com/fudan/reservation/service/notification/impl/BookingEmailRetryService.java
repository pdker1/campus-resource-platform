package com.fudan.reservation.service.notification.impl;

import com.fudan.reservation.config.BookingEmailProperties;
import com.fudan.reservation.dto.notification.BookingEmailJob;
import com.fudan.reservation.dto.notification.EmailRetryRequest;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.audit.OperationLogMapper;
import com.fudan.reservation.mapper.notification.BookingEmailDeliveryMapper;
import com.fudan.reservation.security.*;
import com.fudan.reservation.util.Digests;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import java.time.Clock;
import java.util.UUID;

@Service
public class BookingEmailRetryService {
    private final BookingEmailDeliveryMapper deliveries;
    private final BookingEmailProperties properties;
    private final ManagementAccess access;
    private final AccountSessionManager sessions;
    private final OperationLogMapper logs;
    private final Clock clock;
    public BookingEmailRetryService(BookingEmailDeliveryMapper deliveries, BookingEmailProperties properties,
            ManagementAccess access, AccountSessionManager sessions, OperationLogMapper logs, Clock clock) {
        this.deliveries=deliveries; this.properties=properties; this.access=access;
        this.sessions=sessions; this.logs=logs; this.clock=clock;
    }
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public void retry(long mailId, EmailRetryRequest request) {
        access.requireGlobal("notification.manage");
        if (!properties.isEnabled()) throw new BusinessException(ErrorCode.SERVICE_UNAVAILABLE);
        BookingEmailJob locked=deliveries.lockByMail(mailId);
        if (locked==null) throw new BusinessException(ErrorCode.NOT_FOUND);
        if (!("FAILED".equals(locked.getStatus()) || "UNCERTAIN".equals(locked.getStatus())))
            throw new BusinessException(ErrorCode.CONFLICT);
        if ("UNCERTAIN".equals(locked.getStatus()) && !request.isAcceptDuplicateRisk())
            throw new BusinessException(ErrorCode.CONFLICT);
        if (BookingEmailDeliveryService.suppressionReason(deliveries.find(locked.getId()),clock.instant())!=null)
            throw new BusinessException(ErrorCode.CONFLICT);
        if (deliveries.retry(locked.getId(),properties.getMaxAttempts(),clock.instant(),locked.getStatus())!=1)
            throw new BusinessException(ErrorCode.CONFLICT);
        logs.insertManagement(sessions.currentAccount().getId(),"RETRY_BOOKING_EMAIL","MOCK_EMAIL",mailId,
                "预约邮件 #"+mailId,request.getReason().trim(),Digests.sha256("EMAIL_RETRY:"+UUID.randomUUID()),clock.instant());
    }
}
