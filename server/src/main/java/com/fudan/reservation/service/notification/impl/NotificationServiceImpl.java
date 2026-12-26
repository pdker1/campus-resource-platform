package com.fudan.reservation.service.notification.impl;

import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.notification.MailQuery;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.notification.MockEmailMapper;
import com.fudan.reservation.service.notification.NotificationService;
import com.fudan.reservation.util.Identifiers;
import com.fudan.reservation.vo.notification.*;
import org.springframework.stereotype.Service;

@Service
public class NotificationServiceImpl implements NotificationService {
    private final MockEmailMapper emails;
    public NotificationServiceImpl(MockEmailMapper emails) { this.emails=emails; }
    public PageResult<MailSummary> list(MailQuery query) {
        Long accountId=Identifiers.optional(query.getRecipientAccountId());
        Long reservationId=Identifiers.optional(query.getReservationId());
        long total=emails.count(accountId,reservationId,query.getTemplateCode());
        return new PageResult<>(emails.list(accountId,reservationId,query.getTemplateCode(),query.getPageSize(),
                ((long)query.getPageNo()-1)*query.getPageSize()),total,query.getPageNo(),query.getPageSize());
    }
    public MailDetail detail(long id) {
        MailDetail detail=emails.detail(id);
        if (detail==null) throw new BusinessException(ErrorCode.NOT_FOUND);
        return detail;
    }
}
