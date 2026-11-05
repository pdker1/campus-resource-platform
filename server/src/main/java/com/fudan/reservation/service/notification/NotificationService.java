package com.fudan.reservation.service.notification;

import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.notification.MailQuery;
import com.fudan.reservation.vo.notification.*;

public interface NotificationService {
    PageResult<MailSummary> list(MailQuery query);
    MailDetail detail(long id);
}
