package com.fudan.reservation.entity.account;

@com.baomidou.mybatisplus.annotation.TableName("student_profile")
public class StudentProfile {
    private Long id;
    private Long accountId;
    private String name;
    private Long departmentId;
    private String qualificationStatus;
    private java.time.Instant disabledAt;
    public Long getId() { return id; }
    public void setId(Long value) { this.id = value; }
    public Long getAccountId() { return accountId; }
    public void setAccountId(Long value) { this.accountId = value; }
    public String getName() { return name; }
    public void setName(String value) { this.name = value; }
    public Long getDepartmentId() { return departmentId; }
    public void setDepartmentId(Long value) { this.departmentId = value; }
    public String getQualificationStatus() { return qualificationStatus; }
    public void setQualificationStatus(String value) { this.qualificationStatus = value; }
    public java.time.Instant getDisabledAt() { return disabledAt; }
    public void setDisabledAt(java.time.Instant value) { this.disabledAt = value; }
}
