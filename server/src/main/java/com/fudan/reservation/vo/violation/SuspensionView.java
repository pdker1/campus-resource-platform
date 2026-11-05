package com.fudan.reservation.vo.violation;
public class SuspensionView {
    private String id;
    private String studentId;
    private String triggerViolationId;
    private java.time.Instant triggeredAt;
    private java.time.Instant suspendedUntil;
    private Boolean isValid;
    private java.time.Instant invalidatedAt;
    private java.time.Instant createdAt;
    private java.time.Instant updatedAt;
    private java.util.List<String> basisViolationIds;
    public String getId() {return id;}
    public void setId(String value) {this.id=value;}
    public String getStudentId() {return studentId;}
    public void setStudentId(String value) {this.studentId=value;}
    public String getTriggerViolationId() {return triggerViolationId;}
    public void setTriggerViolationId(String value) {this.triggerViolationId=value;}
    public java.time.Instant getTriggeredAt() {return triggeredAt;}
    public void setTriggeredAt(java.time.Instant value) {this.triggeredAt=value;}
    public java.time.Instant getSuspendedUntil() {return suspendedUntil;}
    public void setSuspendedUntil(java.time.Instant value) {this.suspendedUntil=value;}
    public Boolean getIsValid() {return isValid;}
    public void setIsValid(Boolean value) {this.isValid=value;}
    public java.time.Instant getInvalidatedAt() {return invalidatedAt;}
    public void setInvalidatedAt(java.time.Instant value) {this.invalidatedAt=value;}
    public java.time.Instant getCreatedAt() {return createdAt;}
    public void setCreatedAt(java.time.Instant value) {this.createdAt=value;}
    public java.time.Instant getUpdatedAt() {return updatedAt;}
    public void setUpdatedAt(java.time.Instant value) {this.updatedAt=value;}
    public java.util.List<String> getBasisViolationIds() {return basisViolationIds;}
    public void setBasisViolationIds(java.util.List<String> value) {this.basisViolationIds=value;}
}
