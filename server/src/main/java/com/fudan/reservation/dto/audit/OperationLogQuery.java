package com.fudan.reservation.dto.audit;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;

public class OperationLogQuery extends com.fudan.reservation.dto.common.PageQuery {
    @Pattern(regexp = "ADMIN|EMAIL_SELF_SERVICE")
    private String operationSource;
    @Pattern(regexp = "ADMIN_RESET_PASSWORD|EMAIL_RESET_PASSWORD|DISABLE_STUDENT|DISABLE_RESOURCE|ARCHIVE_RESOURCE|REVOKE_VIOLATION|UPDATE_ROOM_RULES|MANAGE_ACCESS|UPDATE_SYSTEM_SETTINGS|RETRY_BOOKING_EMAIL|UPDATE_CLASSROOM_CONFIG")
    private String actionType;
    @Pattern(regexp = "ACCOUNT|STUDENT|ROOM|SEAT|VIOLATION|MANAGEMENT_ROLE|SYSTEM_SETTINGS|MOCK_EMAIL")
    private String objectType;
    @Pattern(regexp = "[1-9][0-9]{0,18}")
    private String objectId;
    public String getOperationSource() { return operationSource; }
    public void setOperationSource(String value) { this.operationSource = value; }
    public String getActionType() { return actionType; }
    public void setActionType(String value) { this.actionType = value; }
    public String getObjectType() { return objectType; }
    public void setObjectType(String value) { this.objectType = value; }
    public String getObjectId() { return objectId; }
    public void setObjectId(String value) { this.objectId = value; }
}
