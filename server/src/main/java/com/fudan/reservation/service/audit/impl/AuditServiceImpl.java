package com.fudan.reservation.service.audit.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fudan.reservation.common.PageResult;
import com.fudan.reservation.converter.audit.OperationLogConverter;
import com.fudan.reservation.dto.audit.OperationLogQuery;
import com.fudan.reservation.exception.*;
import com.fudan.reservation.mapper.audit.OperationLogMapper;
import com.fudan.reservation.service.audit.AuditService;
import com.fudan.reservation.util.Identifiers;
import com.fudan.reservation.vo.audit.OperationLogView;
import org.springframework.stereotype.Service;
import java.util.stream.Collectors;

@Service
public class AuditServiceImpl implements AuditService {
    private final OperationLogMapper audit;
    private final ObjectMapper mapper;
    public AuditServiceImpl(OperationLogMapper audit, ObjectMapper mapper) { this.audit=audit; this.mapper=mapper; }
    public PageResult<OperationLogView> list(OperationLogQuery query) {
        if (query.getObjectId()!=null && query.getObjectType()==null) throw new BusinessException(ErrorCode.INVALID_PARAMETER,"筛选对象ID时须同时提供对象类型",null);
        Long id=Identifiers.optional(query.getObjectId());
        long total=audit.count(query.getOperationSource(),query.getActionType(),query.getObjectType(),id);
        return new PageResult<>(audit.list(query.getOperationSource(),query.getActionType(),query.getObjectType(),id,
                query.getPageSize(),((long)query.getPageNo()-1)*query.getPageSize()).stream()
                .map(row -> OperationLogConverter.view(row,mapper)).collect(Collectors.toList()),total,query.getPageNo(),query.getPageSize());
    }
}
