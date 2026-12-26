package com.fudan.reservation.vo.account;



public class IdentityView {
    private java.util.List<String> permissions = new java.util.ArrayList<>();
    private java.util.Map<String,com.fudan.reservation.security.AccessGrantResolver.Scope> permissionScopes = new java.util.LinkedHashMap<>();
    public java.util.List<String> getPermissions() { return permissions; }
    public void setPermissions(java.util.List<String> value) { permissions=value; }
    public java.util.Map<String,com.fudan.reservation.security.AccessGrantResolver.Scope> getPermissionScopes() { return permissionScopes; }
    public void setPermissionScopes(java.util.Map<String,com.fudan.reservation.security.AccessGrantResolver.Scope> value) { permissionScopes=value; }
    private boolean classroomApplicationEligible;
    public boolean getClassroomApplicationEligible() { return classroomApplicationEligible; }
    public void setClassroomApplicationEligible(boolean value) { classroomApplicationEligible=value; }
    private String accountId;
    private String accountType;
    private String loginName;
    private String email;
    private Boolean mustChangePassword;
    private String studentId;
    private String name;
    private String departmentId;
    private String departmentName;
    private String qualificationStatus;
    public String getAccountId() { return accountId; }
    public void setAccountId(String value) { this.accountId = value; }
    public String getAccountType() { return accountType; }
    public void setAccountType(String value) { this.accountType = value; }
    public String getLoginName() { return loginName; }
    public void setLoginName(String value) { this.loginName = value; }
    public String getEmail() { return email; }
    public void setEmail(String value) { this.email = value; }
    public Boolean getMustChangePassword() { return mustChangePassword; }
    public void setMustChangePassword(Boolean value) { this.mustChangePassword = value; }
    public String getStudentId() { return studentId; }
    public void setStudentId(String value) { this.studentId = value; }
    public String getName() { return name; }
    public void setName(String value) { this.name = value; }
    public String getDepartmentId() { return departmentId; }
    public void setDepartmentId(String value) { this.departmentId = value; }
    public String getDepartmentName() { return departmentName; }
    public void setDepartmentName(String value) { this.departmentName = value; }
    public String getQualificationStatus() { return qualificationStatus; }
    public void setQualificationStatus(String value) { this.qualificationStatus = value; }
}
