package com.fudan.reservation.vo.audit;



public class OperationLogView {
    private String id;
    private String operatorAccountId;
    private String operationSource;
    private String actionType;
    private String objectType;
    private String objectId;
    private String objectLabel;
    private String reason;
    private com.fasterxml.jackson.databind.JsonNode details;
    private String resultStatus;
    private java.time.Instant occurredAt;
    private java.time.Instant createdAt;
    public String getId() { return id; }
    public void setId(String value) { this.id = value; }
    public String getOperatorAccountId() { return operatorAccountId; }
    public void setOperatorAccountId(String value) { this.operatorAccountId = value; }
    public String getOperationSource() { return operationSource; }
    public void setOperationSource(String value) { this.operationSource = value; }
    public String getActionType() { return actionType; }
    public void setActionType(String value) { this.actionType = value; }
    public String getObjectType() { return objectType; }
    public void setObjectType(String value) { this.objectType = value; }
    public String getObjectId() { return objectId; }
    public void setObjectId(String value) { this.objectId = value; }
    public String getObjectLabel() { return objectLabel; }
    public void setObjectLabel(String value) { this.objectLabel = value; }
    public String getReason() { return reason; }
    public void setReason(String value) { this.reason = value; }
    public com.fasterxml.jackson.databind.JsonNode getDetails() { return details; }
    public void setDetails(com.fasterxml.jackson.databind.JsonNode value) { this.details = value; }
    public String getResultStatus() { return resultStatus; }
    public void setResultStatus(String value) { this.resultStatus = value; }
    public java.time.Instant getOccurredAt() { return occurredAt; }
    public void setOccurredAt(java.time.Instant value) { this.occurredAt = value; }
    public java.time.Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(java.time.Instant value) { this.createdAt = value; }
}
