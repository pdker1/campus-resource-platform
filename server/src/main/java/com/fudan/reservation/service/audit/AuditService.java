package com.fudan.reservation.service.audit;

import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.dto.audit.OperationLogQuery;
import com.fudan.reservation.vo.audit.OperationLogView;

public interface AuditService { PageResult<OperationLogView> list(OperationLogQuery query); }
