package com.fudan.reservation.dto.account;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;
public class ManualResetInput {
    @NotNull @AssertTrue(message="请先核验学生身份")
    private Boolean identityVerified;
    @NotBlank @CharacterLength(max=500)
    private String reason;
    @NotEmpty @CharacterLength(min=8,max=64)
    private String temporaryPassword;
    public Boolean getIdentityVerified() { return identityVerified; }
    public void setIdentityVerified(Boolean value) { this.identityVerified = value; }
    public String getReason() { return reason; }
    public void setReason(String value) { this.reason = value; }
    public String getTemporaryPassword() { return temporaryPassword; }
    public void setTemporaryPassword(String value) { this.temporaryPassword = value; }
}
