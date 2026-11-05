package com.fudan.reservation.converter.audit;

import com.fudan.reservation.dto.audit.OperationLogRow;
import com.fudan.reservation.vo.audit.OperationLogView;
import com.fasterxml.jackson.databind.ObjectMapper;

public final class OperationLogConverter {
    private OperationLogConverter() {}
    public static OperationLogView view(OperationLogRow row, ObjectMapper mapper) {
        OperationLogView view=new OperationLogView();
        view.setId(row.getId());
        view.setOperatorAccountId(row.getOperatorAccountId());
        view.setOperationSource(row.getOperationSource());
        view.setActionType(row.getActionType());
        view.setObjectType(row.getObjectType());
        view.setObjectId(row.getObjectId());
        view.setObjectLabel(row.getObjectLabel());
        view.setReason(row.getReason());
        view.setResultStatus(row.getResultStatus());
        view.setOccurredAt(row.getOccurredAt());
        view.setCreatedAt(row.getCreatedAt());
        try { view.setDetails(row.getDetails()==null?null:mapper.readTree(row.getDetails())); }
        catch (java.io.IOException failure) { throw new IllegalStateException("Invalid audit data"); }
        return view;
    }
}
