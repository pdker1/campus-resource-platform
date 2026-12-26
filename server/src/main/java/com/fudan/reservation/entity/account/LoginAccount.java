package com.fudan.reservation.entity.account;

import com.baomidou.mybatisplus.annotation.TableName;
@TableName("login_account")
public class LoginAccount {
    private Long id;
    private String accountType;
    private String loginName;
    private String email;
    private String passwordHash;
    private Boolean mustChangePassword;
    private Long credentialVersion;
    public Long getId() { return id; }
    public void setId(Long value) { this.id = value; }
    public String getAccountType() { return accountType; }
    public void setAccountType(String value) { this.accountType = value; }
    public String getLoginName() { return loginName; }
    public void setLoginName(String value) { this.loginName = value; }
    public String getEmail() { return email; }
    public void setEmail(String value) { this.email = value; }
    public String getPasswordHash() { return passwordHash; }
    public void setPasswordHash(String value) { this.passwordHash = value; }
    public Boolean getMustChangePassword() { return mustChangePassword; }
    public void setMustChangePassword(Boolean value) { this.mustChangePassword = value; }
    public Long getCredentialVersion() { return credentialVersion; }
    public void setCredentialVersion(Long value) { this.credentialVersion = value; }
}
