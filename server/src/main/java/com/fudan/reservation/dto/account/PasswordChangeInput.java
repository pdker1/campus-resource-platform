package com.fudan.reservation.dto.account;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;

public class PasswordChangeInput {
    @NotEmpty @CharacterLength(max = 64)
    private String currentPassword;
    @NotEmpty @CharacterLength(min = 8, max = 64)
    private String newPassword;
    @NotEmpty @CharacterLength(min = 8, max = 64)
    private String confirmPassword;
    public String getCurrentPassword() { return currentPassword; }
    public void setCurrentPassword(String value) { this.currentPassword = value; }
    public String getNewPassword() { return newPassword; }
    public void setNewPassword(String value) { this.newPassword = value; }
    public String getConfirmPassword() { return confirmPassword; }
    public void setConfirmPassword(String value) { this.confirmPassword = value; }
}
