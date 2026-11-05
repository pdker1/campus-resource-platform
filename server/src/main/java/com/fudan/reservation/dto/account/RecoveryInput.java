package com.fudan.reservation.dto.account;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;

public class RecoveryInput {
    @NotNull @Pattern(regexp = "STUDENT|ADMIN")
    private String accountType;
    @NotBlank @CharacterLength(max = 32)
    private String loginName;
    @NotNull @Pattern(regexp = "[0-9]{6}")
    private String code;
    @NotEmpty @CharacterLength(min = 8, max = 64)
    private String newPassword;
    @NotEmpty @CharacterLength(min = 8, max = 64)
    private String confirmPassword;
    public String getAccountType() { return accountType; }
    public void setAccountType(String value) { this.accountType = value; }
    public String getLoginName() { return loginName; }
    public void setLoginName(String value) { this.loginName = value; }
    public String getCode() { return code; }
    public void setCode(String value) { this.code = value; }
    public String getNewPassword() { return newPassword; }
    public void setNewPassword(String value) { this.newPassword = value; }
    public String getConfirmPassword() { return confirmPassword; }
    public void setConfirmPassword(String value) { this.confirmPassword = value; }
}
