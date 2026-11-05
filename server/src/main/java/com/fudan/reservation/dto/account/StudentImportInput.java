package com.fudan.reservation.dto.account;

import javax.validation.constraints.*;
import com.fudan.reservation.validation.CharacterLength;
public class StudentImportInput {
    @NotNull
    private org.springframework.web.multipart.MultipartFile file;
    @NotEmpty @CharacterLength(min=8,max=64)
    private String initialPassword;
    public org.springframework.web.multipart.MultipartFile getFile() { return file; }
    public void setFile(org.springframework.web.multipart.MultipartFile value) { this.file = value; }
    public String getInitialPassword() { return initialPassword; }
    public void setInitialPassword(String value) { this.initialPassword = value; }
}
