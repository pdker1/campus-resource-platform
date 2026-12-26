package com.fudan.reservation.vo.account;


public class StudentView {
    private String id;
    private String accountId;
    private String loginName;
    private String name;
    private String departmentId;
    private String departmentName;
    private String email;
    private String qualificationStatus;
    private java.time.Instant disabledAt;
    private Boolean mustChangePassword;
    private java.time.Instant createdAt;
    private java.time.Instant updatedAt;
    public String getId() { return id; }
    public void setId(String value) { this.id = value; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String value) { this.accountId = value; }
    public String getLoginName() { return loginName; }
    public void setLoginName(String value) { this.loginName = value; }
    public String getName() { return name; }
    public void setName(String value) { this.name = value; }
    public String getDepartmentId() { return departmentId; }
    public void setDepartmentId(String value) { this.departmentId = value; }
    public String getDepartmentName() { return departmentName; }
    public void setDepartmentName(String value) { this.departmentName = value; }
    public String getEmail() { return email; }
    public void setEmail(String value) { this.email = value; }
    public String getQualificationStatus() { return qualificationStatus; }
    public void setQualificationStatus(String value) { this.qualificationStatus = value; }
    public java.time.Instant getDisabledAt() { return disabledAt; }
    public void setDisabledAt(java.time.Instant value) { this.disabledAt = value; }
    public Boolean getMustChangePassword() { return mustChangePassword; }
    public void setMustChangePassword(Boolean value) { this.mustChangePassword = value; }
    public java.time.Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(java.time.Instant value) { this.createdAt = value; }
    public java.time.Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(java.time.Instant value) { this.updatedAt = value; }
}
