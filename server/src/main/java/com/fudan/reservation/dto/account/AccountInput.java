package com.fudan.reservation.dto.account;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;

public class AccountInput {
    @NotNull @Pattern(regexp = "STUDENT|ADMIN")
    private String accountType;
    @NotBlank @CharacterLength(max = 32)
    private String loginName;
    public String getAccountType() { return accountType; }
    public void setAccountType(String value) { this.accountType = value; }
    public String getLoginName() { return loginName; }
    public void setLoginName(String value) { this.loginName = value; }
}
